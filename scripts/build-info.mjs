import {createHash} from 'node:crypto';
import {readFile, readdir, unlink, writeFile} from 'node:fs/promises';
import {basename, dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const sha256 = data => createHash('sha256').update(data).digest('hex');

async function walk(root, current = root, out = []) {
  for (const entry of await readdir(current,{withFileTypes:true})) {
    const full = join(current,entry.name);
    if (entry.isDirectory()) await walk(root,full,out);
    else if (entry.isFile()) out.push(relative(root,full).replaceAll('\\','/'));
    else throw Error('Unsupported symlink or special file in build inputs');
  }
  return out;
}

const hex = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
export function pairId(fingerprints) {
  if (!hex(fingerprints?.relay) || !hex(fingerprints?.plugin)) throw Error('Invalid plugin/relay pairing fingerprints');
  return sha256(JSON.stringify(['bb-mcp-pair-v1', fingerprints.relay, fingerprints.plugin]));
}

// A dev branch may produce many different builds with the same semver.
// These hashes check consistency, not publisher identity. The runtime subset
// travels with a staged copy; only a source checkout has the plugin inputs.
export async function buildFingerprints(root) {
  const digest = async paths => {
    const entries = [];
    paths.sort();
    // Preserve a deterministic byte order while bounding simultaneous disk reads.
    for (let i=0;i<paths.length;i+=4) {
      const batch=paths.slice(i,i+4);
      entries.push(...await Promise.all(batch.map(async path=>[path,sha256(await readFile(join(root,path)))])));
    }
    return sha256(JSON.stringify(entries));
  };
  const codeFiles = async dir => (await walk(join(root,dir)))
    .filter(file => /\.(?:mjs|cjs|js|ts|tsx|json)$/.test(file)).map(file => dir + '/' + file);
  const pkg = JSON.parse(await readFile(join(root,'package.json'),'utf8'));
  const lock = JSON.parse(await readFile(join(root,'package-lock.json'),'utf8'));
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version)
    throw Error('Build package-lock version does not match package.json. Update both lockfile versions before building.');
  const src = await codeFiles('src');
  const common = ['package.json','package-lock.json',...await codeFiles('relay'),
    ...src.filter(path => path.startsWith('src/converters/'))];
  // The YSM runtime (including WASM) is delivered with both distributions.
  const vendor = await walk(join(root,'vendor'));
  const ysm=vendor.filter(p=>p.startsWith('ysmparser/')&&/\.(?:wasm|json|js|mjs)$/.test(p));
  const relay = await digest([...common,...ysm.map(p=>'vendor/'+p)]);
  if (!src.includes('src/main.ts')) {
    if (src.some(path=>!path.startsWith('src/converters/'))||vendor.some(path=>!path.startsWith('ysmparser/')))
      throw Error('Incomplete plugin sources: src/main.ts missing in a source checkout');
    return {relay};
  }
  const scripts = (await codeFiles('scripts')).filter(path =>
    /^scripts\/(?:build(?:-bedrock|-info)?|bundle-options)\.mjs$/.test(path));
  // Include adapted vendor sources, not just the recorded revision. A stale
  // or modified adapter can produce another bundle at an identical semver.
  const adapted=vendor.filter(p=>!p.startsWith('ysmparser/')&&/\.(?:mjs|cjs|js|ts|tsx|json)$/.test(p)).map(p=>'vendor/'+p);
  return {relay, plugin:await digest([...src,...scripts,...adapted,'upstream-lock.json'])};
}

export async function readBuildInfo(output) {
  try { return JSON.parse(await readFile(join(output, 'build-info.json'), 'utf8')); }
  catch { return null; }
}

export async function writeBuildInfo(output, {version, protocolVersion, apiVersion = '2', name = 'minecraft-blockbench-mcp', fingerprints}) {
  if (typeof version !== 'string' || typeof protocolVersion !== 'number') throw new Error('Build info requires version and protocolVersion');
  const paths = (await walk(output)).filter(path => path !== 'build-info.json');
  const files = [];
  for (const path of paths) {
    const data = await readFile(join(output, path));
    files.push({path, bytes: data.length, sha256: sha256(data)});
  }
  const info = {schema: 1, name, version, protocolVersion, apiVersion, builtAt: new Date().toISOString(), fingerprints, ...(fingerprints && {buildId:pairId(fingerprints)}), files};
  await writeFile(join(output, 'build-info.json'), JSON.stringify(info, null, 2) + '\n');
  return info;
}

/** Remove only files recorded in the previous build manifest that the new build did not produce. */
export async function prunePreviousBuild(output, previous, current) {
  if (!previous || !Array.isArray(previous.files)) return {removed: [], oldVersion: null, changedVersion: false};
  const keep = new Set(current.files.map(file => file.path));
  const removed = [];
  for (const file of previous.files) {
    if (keep.has(file.path)) continue;
    const full = resolve(output, file.path);
    const rel = relative(resolve(output), full);
    if (rel.startsWith('..') || rel.includes(':')) throw new Error('Refusing unsafe stale build path: ' + file.path);
    try { await unlink(full); removed.push(file.path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return {removed, oldVersion: previous.version ?? null, changedVersion: previous.version !== current.version};
}

export async function verifyBuild(output, {expectedVersion, pairRoot} = {}) {
  const info = JSON.parse(await readFile(join(output, 'build-info.json'), 'utf8'));
  if (info.schema !== 1 || info.name !== 'minecraft-blockbench-mcp') throw new Error('Invalid build-info identity');
  if (expectedVersion !== undefined && info.version !== expectedVersion) throw new Error(`Build info version ${info.version} does not match package ${expectedVersion}`);
  if (pairRoot) {
    const pkg = JSON.parse(await readFile(join(pairRoot,'package.json'),'utf8'));
    if (info.version !== pkg.version || info.protocolVersion !== (pkg.mcpProtocol ?? 2))
      throw new Error('Build version or protocol mismatch. Rebuild plugin and relay together.');
    if (!info.fingerprints?.relay || !info.fingerprints?.plugin)
      throw new Error('Missing build pairing data. Rebuild before packaging.');
    const current = await buildFingerprints(pairRoot);
    if (current.relay !== info.fingerprints.relay)
      throw new Error('Plugin/relay mismatch: relay, converter or package changed. Rebuild before packaging.');
    if (current.plugin && current.plugin !== info.fingerprints.plugin)
      throw new Error('Stale plugin sources or build scripts. Rebuild before packaging.');
  }
  if (info.fingerprints && pairId(info.fingerprints) !== info.buildId) throw Error('Missing or stale build identity; rebuild both components.');
  if (!Array.isArray(info.files) || !info.files.length) throw new Error('Build info has no files');
  const seen = new Set();
  const actual = new Set(await walk(output));
  for (const entry of info.files) {
    if (!entry || typeof entry.path !== 'string' || entry.path.includes('\\') || entry.path.startsWith('/') || entry.path.split('/').includes('..')) throw new Error('Unsafe build-info path');
    if (!actual.has(entry.path)) throw Error('Missing or unsafe build file: '+entry.path);
    if (seen.has(entry.path)) throw new Error('Duplicate build-info path: ' + entry.path);
    seen.add(entry.path);
    const data = await readFile(join(output, entry.path));
    if (data.length !== entry.bytes || sha256(data) !== entry.sha256) throw new Error('Build integrity mismatch: ' + entry.path);
  }
  if (seen.has('build-info.json')) throw new Error('build-info.json must not describe itself');
  const extras = [...actual].filter(path => path !== 'build-info.json' && !seen.has(path));
  if (extras.length) throw new Error('Stale or unexpected build artifacts: ' + extras.slice(0, 8).join(', '));
  for (const required of ['minecraft_blockbench_mcp.js','SHA256SUMS']) {
    if (!seen.has(required)) throw Error('Build inventory is missing ' + required);
  }
  const bundle = await readFile(join(output, 'minecraft_blockbench_mcp.js'));
  if (info.buildId && !bundle.includes(JSON.stringify(info.buildId))) throw Error('Plugin bundle does not contain the paired build identity');
  const sums = (await readFile(join(output, 'SHA256SUMS'), 'utf8')).trim();
  if (sums !== `${sha256(bundle)}  minecraft_blockbench_mcp.js`) throw new Error('SHA256SUMS does not match the built plugin bundle');
  const bundledVersion = JSON.stringify(info.version);
  if (!bundle.toString('utf8').includes('Minecraft Blockbench MCP | AGPL-3.0-only')) throw new Error('Plugin bundle lacks the AGPL build banner');
  if (!bundle.toString('utf8').includes(bundledVersion)) throw new Error('Plugin bundle does not contain the package version ' + info.version);
  return {ok: true, version: info.version, protocolVersion: info.protocolVersion, files: info.files.length,
    buildId:info.buildId, bundleSHA256: sha256(bundle), builtAt: info.builtAt, ...(pairRoot ? {pairVerified:true} : {})};
}

// Pin verified bytes for the lifetime of this relay. Rebuilding the source
// checkout must not silently change the plugin served by an older process.
export async function loadPluginBuild(file, root = fileURLToPath(new URL('..', import.meta.url))) {
  try {
    const path = file instanceof URL ? fileURLToPath(file) : resolve(file);
    if (basename(path) !== 'minecraft_blockbench_mcp.js') throw Error('Select minecraft_blockbench_mcp.js from a complete build directory.');
    const {buildId, bundleSHA256} = await verifyBuild(dirname(path), {pairRoot:root});
    const bytes = await readFile(path);
    if (!buildId || sha256(bytes) !== bundleSHA256) throw Error('Plugin changed while starting the relay.');
    return {buildId, bytes};
  } catch (e) {
    throw Object.assign(Error('Cannot start this plugin/relay pair. ' + (e.code === 'ENOENT' ? 'Incomplete build.' : e.message) +
      ' Run npm run build in the source checkout or reinstall the complete distribution.'), {code:'BUILD_MISMATCH'});
  }
}
