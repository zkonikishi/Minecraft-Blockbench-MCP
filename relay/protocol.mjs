// Version and protocol negotiation are derived from package.json. This module
// is intentionally free of editor globals so both Relay and tests use it.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
export const RELAY_VERSION = pkg.version;
export const RELAY_PROTOCOL = Number.isInteger(pkg.mcpProtocol) ? pkg.mcpProtocol : 2;
export const VERSION = RELAY_VERSION;
export const PROTOCOL_VERSION = RELAY_PROTOCOL;
export const SUPPORTED_PROTOCOLS = [RELAY_PROTOCOL];

function parseSemver(value) {
  if (typeof value !== 'string') return null;
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value.trim());
  if (!m) return null;
  return {major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), prerelease: m[4] ?? null};
}

export function versionTuple(value) {
  const p = parseSemver(value);
  return p ? `${p.major}.${p.minor}.${p.patch}` : null;
}

/**
 * Assess whether an editor may use this relay. Protocol is the compatibility
 * boundary: minor/patch releases with the same protocol and major version are
 * compatible. An exact-version legacy hello without a protocol is accepted so
 * an upgraded pair is not rejected merely for not advertising the new field;
 * it is marked with a warning instead.
 */
export function assessCompatibility(pluginVersion, pluginProtocol, {
  relayVersion = RELAY_VERSION,
  relayProtocol = RELAY_PROTOCOL,
  expectedBuild, pluginBuild,
} = {}) {
  const relay = parseSemver(relayVersion);
  const plugin = parseSemver(pluginVersion);
  const base = {
    relayVersion,
    pluginVersion: typeof pluginVersion === 'string' ? pluginVersion : null,
    relayProtocol,
    pluginProtocol: Number.isInteger(pluginProtocol) ? pluginProtocol : null,
  };
  const mismatch = (suggestion, code = 'VERSION_MISMATCH') => ({
    ...base, status: 'version_mismatch', compatible: false, code, suggestion,
  });
  if (!relay) return mismatch('Relay package version is invalid; repair the installation');
  if (!plugin) return mismatch('Update the Blockbench plugin to a release matching the relay');
  // A launcher serving a concrete bundle must never pair two iterations
  // of a prerelease just because they advertise compatible protocol numbers.
  if (expectedBuild !== undefined) {
    const actual = typeof pluginBuild === 'string' && /^[0-9a-f]{64}$/.test(pluginBuild) ? pluginBuild : null;
    base.buildId = expectedBuild;
    base.pluginBuild = actual;
    if (!actual || expectedBuild !== actual || pluginVersion !== relayVersion || pluginProtocol !== relayProtocol)
      return mismatch('Build mismatch: relay ' + relayVersion + ' [' + expectedBuild.slice(0,12) +
        '], plugin ' + pluginVersion + ' [' + (actual?.slice(0,12) ?? 'unpaired') +
        ']. Reload the plugin served by this relay, or restart both from one verified build.', 'BUILD_MISMATCH');
  }
  if (pluginProtocol === undefined || pluginProtocol === null) {
    if (pluginVersion === relayVersion && plugin.major === relay.major) {
      return {...base, status: 'ready', compatible: true, code: 'OK', warning: 'protocol_unadvertised'};
    }
    return mismatch('Update the Blockbench plugin; it does not advertise the current protocol');
  }
  if (!Number.isInteger(pluginProtocol) || pluginProtocol < 0) {
    return mismatch('Update the Blockbench plugin; its protocol identifier is invalid');
  }
  if (pluginProtocol !== relayProtocol) {
    if (pluginProtocol < relayProtocol && !SUPPORTED_PROTOCOLS.includes(pluginProtocol)) {
      return mismatch('Update the Blockbench plugin; its protocol is older than this relay');
    }
    return mismatch('Update the Blockbench plugin; its protocol does not match this relay');
  }
  if (plugin.major !== relay.major) {
    return mismatch(plugin.major < relay.major
      ? 'Update the Blockbench plugin; its major version is older than this relay'
      : 'Update the relay; the Blockbench plugin is from a newer major release');
  }
  return {...base, status: 'ready', compatible: true, code: 'OK'};
}

export function tokenFingerprint(value) {
  return createHash('sha256').update(String(value ?? '')).digest('hex');
}

export function validToken(value) {
  return typeof value === 'string' && value.length >= 16 && value !== 'REPLACE_WITH_YOUR_RANDOM_TOKEN' && value.length <= 4096;
}

export const PERMISSION_LEVELS = ['read', 'edit', 'export', 'filesystem', 'advanced', 'admin'];

export function normalizePermissions(value, fallback = ['read']) {
  if (!Array.isArray(value)) return [...fallback];
  const allowed = new Set(PERMISSION_LEVELS);
  return [...new Set(value.filter(p => allowed.has(p)))];
}
