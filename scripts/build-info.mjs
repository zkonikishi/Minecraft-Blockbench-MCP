import {createHash} from 'node:crypto';
import {readFile, readdir, stat, unlink, writeFile} from 'node:fs/promises';
import {dirname, join, relative, resolve, sep} from 'node:path';

const sha256 = data => createHash('sha256').update(data).digest('hex');

async function walk(root, current = root, out = []) {
  for (const name of (await readdir(current)).sort()) {
    const full = join(current, name);
    const st = await stat(full);
    if (st.isDirectory()) await walk(root, full, out);
    else if (st.isFile()) out.push(relative(root, full).replaceAll('\\', '/'));
  }
  return out;
}

// A dev branch may produce many different builds with the same semver.
// These hashes check consistency, not publisher identity. The runtime subset
// travels with a staged copy; only a source checkout has the plugin inputs.
export async function buildFingerprints(root) {
  const digest = async paths => {
    const entries = [];
    for (const path of paths.sort()) entries.push([path, sha256(await readFile(join(root,path)))]);
    return sha256(JSON.stringify(entries));
  };
  const codeFiles = async dir => (await walk(join(root,dir)))
    .filter(file => /\.(?:mjs|cjs|js|ts|tsx|json)$/.test(file)).map(file => dir + '/' + file);
  const src = await codeFiles('src');
  const common = ['package.json','package-lock.json',...await codeFiles('relay'),
    ...src.filter(path => path.startsWith('src/converters/'))];
  const relay = await digest(common);
  if (!src.includes('src/main.ts')) return {relay};
  const scripts = (await codeFiles('scripts')).filter(path =>
    /^scripts\/(?:build(?:-bedrock|-info)?|bundle-options)\.mjs$/.test(path));
  return {relay, plugin:await digest([...src,...scripts])};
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
  const info = {schema: 1, name, version, protocolVersion, apiVersion, builtAt: new Date().toISOString(), fingerprints, files};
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
  if (!Array.isArray(info.files) || !info.files.length) throw new Error('Build info has no files');
  const seen = new Set();
  for (const entry of info.files) {
    if (!entry || typeof entry.path !== 'string' || entry.path.includes('\\') || entry.path.startsWith('/') || entry.path.split('/').includes('..')) throw new Error('Unsafe build-info path');
    if (seen.has(entry.path)) throw new Error('Duplicate build-info path: ' + entry.path);
    seen.add(entry.path);
    const data = await readFile(join(output, entry.path));
    if (data.length !== entry.bytes || sha256(data) !== entry.sha256) throw new Error('Build integrity mismatch: ' + entry.path);
  }
  if (seen.has('build-info.json')) throw new Error('build-info.json must not describe itself');
  const extras = (await walk(output)).filter(path => path !== 'build-info.json' && !seen.has(path));
  if (extras.length) throw new Error('Stale or unexpected build artifacts: ' + extras.slice(0, 8).join(', '));
  const bundle = await readFile(join(output, 'minecraft_blockbench_mcp.js'));
  const sums = (await readFile(join(output, 'SHA256SUMS'), 'utf8')).trim();
  if (sums !== `${sha256(bundle)}  minecraft_blockbench_mcp.js`) throw new Error('SHA256SUMS does not match the built plugin bundle');
  const bundledVersion = JSON.stringify(info.version);
  if (!bundle.toString('utf8').includes('Minecraft Blockbench MCP | AGPL-3.0-only')) throw new Error('Plugin bundle lacks the AGPL build banner');
  if (!bundle.toString('utf8').includes(bundledVersion)) throw new Error('Plugin bundle does not contain the package version ' + info.version);
  return {ok: true, version: info.version, protocolVersion: info.protocolVersion, files: info.files.length,
    bundleSHA256: sha256(bundle), builtAt: info.builtAt, ...(pairRoot ? {pairVerified:true} : {})};
}
