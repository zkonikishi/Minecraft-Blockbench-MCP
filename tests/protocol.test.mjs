import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  VERSION, RELAY_VERSION, PROTOCOL_VERSION, RELAY_PROTOCOL, assessCompatibility, validToken,
  normalizePermissions, tokenFingerprint, versionTuple, PERMISSION_LEVELS,
} from '../relay/protocol.mjs';

test('package.json is the single version and protocol source', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  assert.match(pkg.version, /^3\.\d+\.\d+/);
  assert.equal(pkg.version, VERSION);
  assert.equal(pkg.version, RELAY_VERSION);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.equal(lock.packages[''].license, 'AGPL-3.0-only');
  assert.equal(pkg.license, 'AGPL-3.0-only');
  assert.equal(pkg.mcpProtocol, 2);
  assert.equal(PROTOCOL_VERSION, 2);
  assert.equal(RELAY_PROTOCOL, 2);
  assert.equal(versionTuple(pkg.version), pkg.version.split('-')[0]);
});

test('compatible protocol versions do not require identical minor or patch releases', () => {
  const same = assessCompatibility('3.0.0', 2);
  assert.equal(same.compatible, true); assert.equal(same.status, 'ready'); assert.equal(same.code, 'OK');
  assert.equal(same.relayVersion, VERSION); assert.equal(same.pluginVersion, '3.0.0');
  assert.equal(assessCompatibility('3.1.7', 2).compatible, true);
  assert.equal(assessCompatibility('2.9.0', 2).compatible, false);
  assert.equal(assessCompatibility('2.0.0', 2, {relayVersion: '2.4.1', relayProtocol: 2}).compatible, true);
});

test('version mismatches explain which side needs updating and are never marked compatible', () => {
  const oldPlugin = assessCompatibility('1.58.0', 1);
  assert.equal(oldPlugin.status, 'version_mismatch'); assert.equal(oldPlugin.compatible, false);
  assert.equal(oldPlugin.relayVersion, VERSION); assert.equal(oldPlugin.pluginVersion, '1.58.0');
  assert.match(oldPlugin.suggestion, /Update the Blockbench plugin/);
  const newPlugin = assessCompatibility('4.0.0', 2);
  assert.equal(newPlugin.compatible, false); assert.match(newPlugin.suggestion, /Update the relay/);
  const protocolOld = assessCompatibility('3.0.0', 1);
  assert.equal(protocolOld.compatible, false); assert.match(protocolOld.suggestion, /protocol/);
  const protocolNew = assessCompatibility('3.0.0', 3);
  assert.equal(protocolNew.compatible, false);
  assert.equal(assessCompatibility('not-a-version', 2).compatible, false);
  assert.equal(assessCompatibility(undefined, 2).compatible, false);
  assert.equal(assessCompatibility('3.0.0', '2').compatible, false);
  // Exact legacy pair with no protocol field still works, but is marked degraded-worthy.
  const legacy = assessCompatibility(VERSION, undefined);
  assert.equal(legacy.compatible, true); assert.equal(legacy.warning, 'protocol_unadvertised');
});

test('token validation, fingerprints and permission normalisation never keep raw secrets', () => {
  assert.equal(validToken('REPLACE_WITH_YOUR_RANDOM_TOKEN'), false);
  assert.equal(validToken('short'), false);
  assert.equal(validToken('a'.repeat(16)), true);
  assert.equal(validToken(42), false);
  const a = tokenFingerprint('a'.repeat(16));
  assert.equal(a.length, 64); assert.equal(a, tokenFingerprint('a'.repeat(16))); assert.notEqual(a, tokenFingerprint('b'.repeat(16)));
  assert.deepEqual(ALL_LEVELS, PERMISSION_LEVELS);
  assert.deepEqual(normalizePermissions(['read', 'edit', 'edit', 'root', 9], ['read']), ['read', 'edit']);
  assert.deepEqual(normalizePermissions(undefined, ['read']), ['read']);
});

const ALL_LEVELS = ['read', 'edit', 'export', 'filesystem', 'advanced', 'admin'];

import {configuredClients} from '../relay/client-config.mjs';

test('protected client list cannot silently fall back to a shared token or plaintext list', () => {
  const env = {MINECRAFT_BLOCKBENCH_CLIENTS_DPAPI: 'private-file'};
  const load = () => JSON.stringify({clients: [{id:'reader',permissions:['read']}]});
  assert.equal(configuredClients(env,load)[0].id,'reader');
  for (const key of ['MINECRAFT_BLOCKBENCH_TOKEN','MINECRAFT_BLOCKBENCH_CLIENTS']) {
    assert.throws(() => configuredClients({...env,[key]:'plaintext'},load), {code:'INVALID_CLIENT_CONFIG'});
  }
  assert.deepEqual(configuredClients({MINECRAFT_BLOCKBENCH_CLIENTS:load()}),configuredClients(env,load));
});

test('protected client config failures do not echo provider diagnostics, paths or data', () => {
  for (const load of [()=>'{bad-sensitive',()=>{throw Error('sensitive')},()=> '[]']) {
    assert.throws(()=>configuredClients({MINECRAFT_BLOCKBENCH_CLIENTS_DPAPI:'sensitive'},load),
      e=>e.code==='INVALID_CLIENT_CONFIG' && !e.message.includes('sensitive') && !e.cause);
  }
});
