import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import http from 'node:http';
import {once} from 'node:events';
import {mkdir, mkdtemp, writeFile, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {writeBuildInfo, verifyBuild, readBuildInfo, prunePreviousBuild} from '../scripts/build-info.mjs';
import {startRelay} from '../relay/server.mjs';
import {startOrReuseRelay, probeExistingRelay} from '../relay/launcher.mjs';
import {manage, verifyTree} from '../scripts/manage.mjs';
import {VERSION, PROTOCOL_VERSION} from '../relay/protocol.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const tokenA = 'launcher-test-token-0123456789abcdef0123456789';
const tokenB = 'different-test-token-0123456789abcdef01234567';
const tempRoot = () => mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR, 'v2-'));

test('build-info verifies every artifact, the bundle digest, version and AGPL banner, and detects stale files', async () => {
  const dir = await tempRoot();
  try {
    const bundle = '/*! Minecraft Blockbench MCP | AGPL-3.0-only */\nconst VERSION="1.2.3";\n';
    await writeFile(join(dir, 'minecraft_blockbench_mcp.js'), bundle);
    await writeFile(join(dir, 'SHA256SUMS'), `${sha(bundle)}  minecraft_blockbench_mcp.js\n`);
    await writeFile(join(dir, 'LICENSE'), 'AGPL');
    const info = await writeBuildInfo(dir, {version: '1.2.3', protocolVersion: 2});
    assert.equal(info.files.length, 3);
    const ok = await verifyBuild(dir, {expectedVersion: '1.2.3'});
    assert.equal(ok.ok, true); assert.equal(ok.version, '1.2.3'); assert.equal(ok.bundleSHA256, sha(bundle));
    await assert.rejects(verifyBuild(dir, {expectedVersion: '2.0.0'}), /does not match/);
    await writeFile(join(dir, 'stale-old-version.js'), 'old');
    await assert.rejects(verifyBuild(dir), /Stale or unexpected/);
    // Only files recorded in the previous build manifest may be pruned.
    const previous = await readBuildInfo(dir);
    const current = {files: info.files};
    const pruned = await prunePreviousBuild(dir, {...previous, files: [...previous.files, {path: 'stale-old-version.js'}]}, current);
    assert.deepEqual(pruned.removed, ['stale-old-version.js']);
    await writeFile(join(dir, 'minecraft_blockbench_mcp.js'), bundle + '// tampered');
    await assert.rejects(verifyBuild(dir), /integrity mismatch/);
  } finally { await rm(dir, {recursive: true, force: true}); }
});

test('launcher reuses a compatible running relay, rejects wrong credentials and never kills the owner', async () => {
  const relay = await startRelay({token: tokenA, port: 0});
  try {
    const existing = await probeExistingRelay({port: relay.port, token: tokenA});
    assert.equal(existing.running, true); assert.equal(existing.reusable, true);
    assert.equal(existing.relayVersion, VERSION); assert.equal(existing.protocolVersion, PROTOCOL_VERSION);
    assert.equal(existing.url, `http://127.0.0.1:${relay.port}/mcp`);
    const reused = await startOrReuseRelay({token: tokenA, port: relay.port});
    assert.equal(reused.reused, true); assert.equal(reused.relay, null);
    await assert.rejects(probeExistingRelay({port: relay.port, token: tokenB}), error => error.code === 'RELAY_AUTH_MISMATCH');
    await assert.rejects(startOrReuseRelay({token: tokenB, port: relay.port}), error => error.code === 'RELAY_AUTH_MISMATCH');
    await assert.rejects(startRelay({token: tokenA, port: relay.port}), error => error.code === 'PORT_IN_USE' && /no process was terminated/i.test(error.message));
    assert.equal(relay.connected(), false);
    const health = await fetch(`http://127.0.0.1:${relay.port}/health`).then(r => r.json());
    assert.equal(health.service, 'Minecraft Blockbench MCP'); assert.equal(health.version, VERSION);
    // A non-relay HTTP service on the port must be reported as occupied, not reused or killed.
    const other = http.createServer((req, res) => { res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({service: 'other'})); });
    await new Promise(resolve => other.listen(0, '127.0.0.1', resolve));
    try {
      await assert.rejects(probeExistingRelay({port: other.address().port, token: tokenA}), error => error.code === 'PORT_IN_USE');
    } finally { other.close(); }
  } finally { await relay.close(); }
});

async function makeRelease(dir, version, marker) {
  await mkdir(join(dir, 'scripts'), {recursive: true});
  await mkdir(join(dir, 'relay'), {recursive: true});
  await mkdir(join(dir, 'dist'), {recursive: true});
  await mkdir(join(dir, 'node_modules/dummy'), {recursive: true});
  const pkg = {name: 'minecraft-blockbench-mcp', version, license: 'AGPL-3.0-only', private: true, scripts: {}, dependencies: {}};
  const lock = {name: pkg.name, version, lockfileVersion: 3, packages: {
    '': {name: pkg.name, version, license: pkg.license, dependencies: {}},
    'node_modules/dummy': {name: 'dummy', version: '1.0.0'}, 'node_modules/dummy2': {dev: true},
  }};
  const bundle = `bundle-${version}-${marker}`;
  const contents = {
    'package.json': JSON.stringify(pkg), 'package-lock.json': JSON.stringify(lock), 'scripts/doctor.mjs': '//doctor',
    'relay/cli.mjs': '//cli', 'dist/minecraft_blockbench_mcp.js': bundle,
    'dist/SHA256SUMS': `${sha(bundle)}  minecraft_blockbench_mcp.js\n`, 'node_modules/dummy/package.json': JSON.stringify({name: 'dummy', version: '1.0.0'}),
  };
  const files = [];
  for (const [path, data] of Object.entries(contents)) {
    await writeFile(join(dir, path), data);
    files.push({path, bytes: Buffer.byteLength(data), sha256: sha(data)});
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify({version, files}, null, 2));
  return dir;
}

test('install, upgrade, repair and rollback preserve a verified active build and keep private config untouched', async () => {
  const tmp = await tempRoot();
  try {
    const home = join(tmp, 'home');
    const a = await makeRelease(join(tmp, 'a'), '2.0.0', 'A');
    const b = await makeRelease(join(tmp, 'b'), '2.1.0-dev', 'B');
    const bFixed = await makeRelease(join(tmp, 'b-fixed'), '2.1.0-dev', 'B-fixed');
    await mkdir(home);
    await writeFile(join(home, '.env'), 'MINECRAFT_BLOCKBENCH_TOKEN=keep-me-private\n');
    await assert.rejects(manage('repair', home, {source: b, verifyRelease: false}), /Choose install first/);
    const badHome = join(a, 'child-home'); await mkdir(badHome);
    await assert.rejects(manage('install', badHome, {source: a, verifyRelease: false}), /beside/);
    const installed = await manage('install', home, {source: a, verifyRelease: false});
    assert.equal(installed.version, '2.0.0'); assert.equal(installed.previous, null); assert.equal(installed.portable, true);
    const upgraded = await manage('upgrade', home, {source: b, verifyRelease: false});
    assert.equal(upgraded.version, '2.1.0-dev'); assert.equal(upgraded.previous, '2.0.0');
    const status = await manage('status', home, {source: b});
    assert.equal(status.version, '2.1.0-dev'); assert.equal(status.previous, '2.0.0');
    // Simulate corruption of the active install: repair replaces only the active
    // build and preserves the previous rollback target.
    const active = join(home, 'versions', status.path.split(/[\\/]/).at(-1));
    await writeFile(join(active, 'dist', 'minecraft_blockbench_mcp.js'), 'corrupt');
    await assert.rejects(manage('status', home, {source: b}), /checksum mismatch|integrity/i);
    const repaired = await manage('repair', home, {source: bFixed, verifyRelease: false});
    assert.equal(repaired.version, '2.1.0-dev'); assert.equal(repaired.previous, '2.0.0');
    assert.equal(await readFile(join(home, 'versions', repaired.path.split(/[\\/]/).at(-1), 'dist', 'minecraft_blockbench_mcp.js'), 'utf8'), 'bundle-2.1.0-dev-B-fixed');
    const rolled = await manage('rollback', home, {source: a});
    assert.equal(rolled.version, '2.0.0');
    assert.equal(await readFile(join(home, 'versions', rolled.path.split(/[\\/]/).at(-1), 'dist', 'minecraft_blockbench_mcp.js'), 'utf8'), 'bundle-2.0.0-A');
    // Failed upgrade leaves the selected build and private configuration intact.
    const bad = await makeRelease(join(tmp, 'bad'), '2.2.0-dev', 'BAD');
    await writeFile(join(bad, 'dist', 'minecraft_blockbench_mcp.js'), 'not what the manifest says');
    await assert.rejects(manage('upgrade', home, {source: bad, verifyRelease: false}), /checksum mismatch/i);
    const afterBad = await manage('status', home, {source: a});
    assert.equal(afterBad.version, '2.0.0'); assert.equal(await readFile(join(home, '.env'), 'utf8'), 'MINECRAFT_BLOCKBENCH_TOKEN=keep-me-private\n');
    await assert.rejects(manage('install', home, {source: a, verifyRelease: false}), /Already installed/);
  } finally { await rm(tmp, {recursive: true, force: true}); }
});

test('same-version development builds reject mismatched relay, protocol and stale plugin sources', async () => {
  const dir=await tempRoot(), dist=join(dir,'dist');
  try {
    for(const folder of ['src','relay','scripts','dist','vendor']) await mkdir(join(dir,folder));
    const pkg={version:'2.0.0',mcpProtocol:2};
    await writeFile(join(dir,'package.json'),JSON.stringify(pkg));
    await writeFile(join(dir,'package-lock.json'),JSON.stringify({version:pkg.version,packages:{'':pkg}}));
    await writeFile(join(dir,'upstream-lock.json'),'{}');
    await writeFile(join(dir,'relay/server.mjs'),'// relay A');
    await writeFile(join(dir,'src/main.ts'),'// plugin A');
    const {buildFingerprints,pairId}=await import('../scripts/build-info.mjs');
    const fingerprints=await buildFingerprints(dir);
    const plugin='/*! Minecraft Blockbench MCP | AGPL-3.0-only */\nconst VERSION="2.0.0"; const BUILD="'+pairId(fingerprints)+'";';
    await writeFile(join(dist,'minecraft_blockbench_mcp.js'),plugin);
    await writeFile(join(dist,'SHA256SUMS'),sha(plugin)+'  minecraft_blockbench_mcp.js\n');
    const opts={version:pkg.version,protocolVersion:2};
    await writeBuildInfo(dist,opts);
    await assert.rejects(verifyBuild(dist,{pairRoot:dir}),/pairing/i);
    await writeBuildInfo(dist,{...opts,fingerprints});
    const check=()=>verifyBuild(dist,{pairRoot:dir});
    assert.equal((await check()).ok,true);
    await writeFile(join(dir,'package-lock.json'),'{}');
    await assert.rejects(check(),/package-lock version/);
    await writeFile(join(dir,'package-lock.json'),JSON.stringify({version:pkg.version,packages:{'':pkg}}));
    await writeFile(join(dir,'vendor/adapter.ts'),'// changed adapter');
    await assert.rejects(check(),/plugin sources/);
    await rm(join(dir,'vendor/adapter.ts'));
    await writeFile(join(dir,'relay/server.mjs'),'// relay B');
    await assert.rejects(check(),/relay mismatch/i);
    await writeFile(join(dir,'relay/server.mjs'),'// relay A');
    await writeFile(join(dir,'src/main.ts'),'// plugin B');
    await assert.rejects(check(),/plugin sources/i);
    await writeFile(join(dir,'src/main.ts'),'// plugin A');
    await writeFile(join(dir,'package.json'),JSON.stringify({...pkg,mcpProtocol:3}));
    await assert.rejects(check(),/protocol/i);
  } finally {await rm(dir,{recursive:true,force:true});}
});
