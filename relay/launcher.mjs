// Start one relay per port, or reuse an already running compatible instance.
// Never terminates another process and never starts a duplicate on a held port.
import {startRelay} from './server.mjs';
import {loadPluginBuild} from '../scripts/build-info.mjs';
import {VERSION, RELAY_VERSION, PROTOCOL_VERSION, assessCompatibility} from './protocol.mjs';

function codedError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/**
 * Inspect a loopback port before starting a relay.
 * Returns {running:false} only for a definitively refused connection.
 * Throws a coded error for occupied/incompatible/untrusted services.
 */
export async function probeExistingRelay({port, token, host = '127.0.0.1', timeoutMs = 1500} = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid relay port for reuse probe');
  if (typeof token !== 'string' || token.length < 16) throw new Error('A private client token is required to probe an existing relay');
  const base = `http://${host}:${port}`;
  let healthResponse;
  try {
    healthResponse = await fetch(`${base}/health`, {signal: AbortSignal.timeout(timeoutMs)});
  } catch (error) {
    const cause = error?.cause?.code ?? error?.code;
    if (cause === 'ECONNREFUSED' || cause === 'ENOTFOUND') return {running: false};
    throw codedError('PORT_IN_USE', `Port ${port} did not answer a compatible relay probe; another process may own it. No process was terminated.`);
  }
  if (!healthResponse.ok) throw codedError('PORT_IN_USE', `Port ${port} is occupied by a non-relay HTTP service (status ${healthResponse.status}). No process was terminated.`);
  let health;
  try { health = await healthResponse.json(); } catch { throw codedError('PORT_IN_USE', `Port ${port} is occupied by a service with an unrecognised health response.`); }
  if (health?.service !== 'Minecraft Blockbench MCP') throw codedError('PORT_IN_USE', `Port ${port} is occupied by another service (${health?.service ?? 'unknown'}). No process was terminated.`);
  if (!Number.isInteger(health.protocolVersion)) {
    throw codedError('RELAY_VERSION_CONFLICT', `Port ${port} hosts an older relay (${health.version ?? 'unknown version'}) with no protocol negotiation. Stop it yourself or choose another port; no process was terminated.`);
  }
  const compatibility = assessCompatibility(health.version, health.protocolVersion, {relayVersion: VERSION, relayProtocol: PROTOCOL_VERSION});
  if (!compatibility.compatible) {
    throw codedError('RELAY_VERSION_CONFLICT', `Existing relay on port ${port} is incompatible: relay ${health.version ?? 'unknown'} protocol ${health.protocolVersion}, expected relay ${RELAY_VERSION} protocol ${PROTOCOL_VERSION}. No process was terminated.`);
  }
  let infoResponse;
  try {
    infoResponse = await fetch(`${base}/relay-info`, {headers: {Authorization: `Bearer ${token}`}, signal: AbortSignal.timeout(timeoutMs)});
  } catch {
    throw codedError('PORT_IN_USE', `Port ${port} hosts a relay but its authenticated info endpoint did not answer.`);
  }
  if (infoResponse.status === 401) throw codedError('RELAY_AUTH_MISMATCH', `A compatible relay is already running on port ${port}, but it uses a different token. Reuse requires the same token; no second relay was started.`);
  if (!infoResponse.ok) throw codedError('PORT_IN_USE', `Port ${port} hosts a relay whose info endpoint returned HTTP ${infoResponse.status}.`);
  let info;
  try { info = await infoResponse.json(); } catch { throw codedError('PORT_IN_USE', 'Existing relay returned invalid info JSON'); }
  if (info.service !== 'Minecraft Blockbench MCP' || info.protocolVersion !== PROTOCOL_VERSION || info.version !== health.version) {
    throw codedError('RELAY_VERSION_CONFLICT', 'Existing relay info does not match its health response or this protocol.');
  }
  return {running: true, reusable: true, host, port, url: `${base}/mcp`, relayVersion: info.version, protocolVersion: info.protocolVersion,
    buildId: info.buildId, status: info.status, clientId: info.clientId, editorCount: info.editorCount};
}

/**
 * Probe first, then either reuse or start. `reuse:false` always starts (tests
 * and explicitly isolated instances); a held port still rejects without killing.
 */
export async function startOrReuseRelay(options = {}) {
  const port = options.port ?? 39800;
  if (options.reuse === false || !Number.isInteger(port) || port === 0) {
    return {reused: false, relay: await startRelay(options)};
  }
  const token = options.token ?? (Array.isArray(options.clients) ? options.clients[0]?.token : Object.values(options.clients ?? {})[0]?.token);
  const existing = await probeExistingRelay({port, token});
  if (!existing.running) return {reused: false, relay: await startRelay(options)};
  if (options.pluginFile) {
    const {buildId} = await loadPluginBuild(options.pluginFile);
    if (existing.buildId !== buildId || existing.relayVersion !== VERSION)
      throw codedError('RELAY_BUILD_CONFLICT', 'Existing relay serves another build. Choose its matching plugin or another port. No process was terminated.');
  }
  return {reused: true, relay: null, existing};
}
