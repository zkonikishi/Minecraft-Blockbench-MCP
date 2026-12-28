import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {runtime} from './helpers.mjs';
import {startRelay} from '../relay/server.mjs';
import {VERSION, PROTOCOL_VERSION} from '../relay/protocol.mjs';

const TOKEN = 'test-only-token-not-a-deployed-secret';
const TOKENS = {
  reader: 'reader-token-0123456789abcdef0123456789',
  writer: 'writer-token-0123456789abcdef0123456789',
  exporter: 'exporter-token-0123456789abcdef01234567',
  full: 'full-client-token-0123456789abcdef012345',
  editor: 'editor-bridge-token-0123456789abcdef01234',
};
const ALL_TOOLS = runtime.createRuntime({desktop: true, advanced: true}).list();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let sequence = 0;

function withTimeout(promise, ms, label = 'operation') {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    timer.unref?.();
  })]).finally(() => clearTimeout(timer));
}

async function waitFor(check, {timeout = 2000, interval = 10, label = 'condition'} = {}) {
  const start = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error('Timed out waiting for ' + label);
    await sleep(interval);
  }
}

async function openEditor(relay, options = {}) {
  const {
    id = `editor-${++sequence}`, tools = ALL_TOOLS, token = TOKEN, version = VERSION, protocol = PROTOCOL_VERSION,
    project = {uuid: 'project-' + id, name: 'demo', format: 'free'}, autoPong = true, onCall = null,
  } = options;
  const ws = new WebSocket(`ws://127.0.0.1:${relay.port}/bridge`);
  const closed = once(ws, 'close');
  let resolveReady, rejectReady;
  const readyP = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const state = {calls: [], cancels: [], lastPing: null, autoPong, project, closed: false};
  closed.then(() => { state.closed = true; });
  ws.on('message', raw => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { return; }
    if (message.type === 'ready') resolveReady(message);
    else if (message.type === 'ping') {
      state.lastPing = message;
      if (state.autoPong) ws.send(JSON.stringify({type: 'pong', nonce: message.nonce, sentAt: message.sentAt, project: state.project}));
    } else if (message.type === 'call') {
      state.calls.push(message);
      try { onCall?.(message, state, ws); } catch (error) { rejectReady(error); }
    } else if (message.type === 'cancel') state.cancels.push(message);
  });
  state.respond = (message, payload = {}, {isError = false, extra = [], rawText} = {}) => {
    const text = rawText !== undefined ? rawText : JSON.stringify(payload);
    ws.send(JSON.stringify({type: 'result', id: message.id, result: {isError, content: [{type: 'text', text}, ...extra]}}));
  };
  await once(ws, 'open');
  ws.send(JSON.stringify({type: 'hello', token, version, protocol, editorId: id, repairReceipts:options.repairReceipts===true, tools, project, mode: 'desktop'}));
  const ready = await withTimeout(readyP, 3000, 'editor ready');
  return {ws, state, ready, id, close: () => ws.close()};
}

async function connectClient(relay, {path = '/mcp', token = TOKEN, name = 'v2-test'} = {}) {
  const client = new Client({name, version: VERSION});
  await withTimeout(client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}${path}`), {
    requestInit: {headers: {Authorization: `Bearer ${token}`}},
  })), 3000, 'client connect');
  return client;
}

const parse = result => JSON.parse(result.content.find(part => part.type === 'text').text);
const echoCall = (message, state) => state.respond(message, {
  created: 1, updated: 2, deleted: 0, count: 7, tool: message.name, status: 'passed',
  model: {elements: Array.from({length: 50}, (_, i) => ({i}))}, runtimeVerified: true,
});

test('default /mcp is the compact v2 API with envelopes, detail levels, catalog discovery and scoped action counts', async () => {
  const relay = await startRelay({token: TOKEN, port: 0, serverMcpRoot: 'not-a-server-build', heartbeatIntervalMs: 200, pongTimeoutMs: 1000, staleAfterMs: 5000});
  const clients = [];
  let editor;
  try {
    editor = await openEditor(relay, {onCall: echoCall});
    const client = await connectClient(relay); clients.push(client);
    const listed = (await client.listTools()).tools;
    assert.ok(listed.length >= 50 && listed.length <= 57, String(listed.length));
    assert.equal(listed.some(tool => tool.name.startsWith('studio_') || tool.name.startsWith('craft_') || tool.name.startsWith('anim_')), false);
    for (const tool of listed) {
      assert.equal(tool.inputSchema.properties.detail.default, 'summary');
      assert.ok(Buffer.byteLength(JSON.stringify(tool)) < 1500, tool.name);
    }
    const status = parse(await client.callTool({name: 'mc_status', arguments: {action: 'status'}}));
    assert.equal(status.ok, true); assert.equal(status.code, 'OK'); assert.equal(status.data.status, 'ready');
    assert.equal(status.data.relayVersion, VERSION); assert.equal(status.data.protocolVersion, PROTOCOL_VERSION);
    assert.equal(status.data.pluginVersion, VERSION); assert.equal(status.runtimeVerified, false);
    assert.equal(status.data.editors.length, 1); assert.equal(status.data.editors[0].id, editor.id);
    assert(status.data.session.sessionId && status.data.session.clientId === 'shared');
    assert.equal(status.changes, undefined); assert.equal(status.warnings, undefined);

    const catalog = parse(await client.callTool({name: 'mc_tool_catalog', arguments: {action: 'list'}}));
    assert.equal(catalog.data.total, listed.length);
    assert.equal(catalog.data.categories.length, 11);
    assert.equal(catalog.data.categories.reduce((n, c) => n + c.count, 0), listed.length);
    const actions = parse(await client.callTool({name: 'mc_tool_catalog', arguments: {action: 'actions', args: {tool: 'mc_model_create', query: 'cube', limit: 2}}}));
    assert(actions.data.total >= 1); assert(actions.data.actions[0].name.includes('cube'));
    assert(actions.data.actions.every(action => Array.isArray(action.permission)));
    const describe = parse(await client.callTool({name: 'mc_tool_catalog', arguments: {action: 'describe', args: {tool: 'mc_project_create', action: 'create'}}}));
    assert.equal(describe.data.tool, 'mc_project_create'); assert(describe.data.targets.includes('mc_create_project'));
    assert(describe.data.schema.some(entry => entry.target === 'mc_create_project' && entry.schema.type === 'object'));
    const coverage = parse(await client.callTool({name: 'mc_tool_catalog', arguments: {action: 'coverage'}}));
    assert.equal(coverage.data.declaredPublicTools, 57); assert(coverage.data.currentActions > listed.length);

    const created = parse(await client.callTool({name: 'mc_project_create', arguments: {action: 'create', args: {name: 'hero'}}}));
    assert.equal(created.ok, true); assert.equal(created.changes.created, 1); assert.equal(created.changes.updated, 2);
    assert.equal(created.runtimeVerified, false); assert.equal(created.data.model.elements._omitted, true);
    assert.equal(created.data.tool, 'mc_create_project');
    assert.deepEqual(created.next, ['mc_model_create', 'mc_project_save']);
    assert.equal(editor.state.calls.at(-1).name, 'mc_create_project');
    const createdViaAnim = parse(await client.callTool({name: 'mc_project_create', arguments: {action: 'create', args: {name: 'hero', format: 'java_block', texture_width: 64, texture_height: 64}}}));
    assert.equal(createdViaAnim.data.tool, 'anim_new_project');
    assert.equal(editor.state.calls.at(-1).name, 'anim_new_project');
    const full = parse(await client.callTool({name: 'mc_project_create', arguments: {action: 'create', args: {name: 'hero'}, detail: 'full'}}));
    assert.equal(full.data.model.elements.length, 50); assert.equal(full.runtimeVerified, false);
    const minimal = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}, detail: 'minimal', fields: ['count', 'tool']}}));
    assert.deepEqual(minimal.data, {count: 7, tool: 'studio_list_outline'});
    assert.equal(minimal.runtimeVerified, false);
    assert.equal(editor.state.calls.at(-1).name, 'studio_list_outline');

    const unknown = await client.callTool({name: 'mc_model_create', arguments: {action: 'no_such_action', args: {}}});
    assert.equal(unknown.isError, true); assert.equal(parse(unknown).code, 'UNKNOWN_ACTION');
    const before = editor.state.calls.length;
    const invalid = await client.callTool({name: 'mc_model_create', arguments: {action: 'cube', args: {provider:'studio'}}});
    assert.equal(invalid.isError, true); assert.equal(parse(invalid).code, 'INVALID_ARGUMENTS');
    assert.equal(editor.state.calls.length, before);
    const badTop = await client.callTool({name: 'mc_status', arguments: {action: 'status', unknown: true}});
    assert.equal(parse(badTop).code, 'INVALID_ARGUMENTS');
  } finally {
    for (const client of clients) await client.close();
    editor?.close();
    await relay.close();
  }
});

test('per-client permissions gate tools, actions and exports without blocking read-only probes', async () => {
  const relay = await startRelay({port: 0, clients: [
    {id: 'reader', token: TOKENS.reader, permissions: ['read']},
    {id: 'writer', token: TOKENS.writer, permissions: ['read', 'edit']},
    {id: 'exporter', token: TOKENS.exporter, permissions: ['read', 'export']},
    {id: 'editor', token: TOKENS.editor, permissions: ['read', 'edit', 'export', 'filesystem', 'admin']},
  ], heartbeatIntervalMs: 200, pongTimeoutMs: 2000, staleAfterMs: 5000});
  const clients = [];
  let editor;
  try {
    editor = await openEditor(relay, {token: TOKENS.editor, onCall: echoCall});
    const reader = await connectClient(relay, {token: TOKENS.reader, name: 'reader'}); clients.push(reader);
    const writer = await connectClient(relay, {token: TOKENS.writer, name: 'writer'}); clients.push(writer);
    const exporter = await connectClient(relay, {token: TOKENS.exporter, name: 'exporter'}); clients.push(exporter);
    const readerNames = (await reader.listTools()).tools.map(tool => tool.name);
    assert.equal(readerNames.includes('mc_project_create'), false);
    assert.equal(readerNames.includes('mc_model_create'), false);
    assert(readerNames.includes('mc_validate_project') && readerNames.includes('mc_review_visual'));
    assert(readerNames.includes('mc_server_validate') && readerNames.includes('mc_server_feedback'));
    assert.equal(readerNames.includes('mc_server_package'), false, 'package needs export permission');
    const readStatus = parse(await reader.callTool({name: 'mc_status', arguments: {action: 'status'}}));
    assert.equal(readStatus.data.session.clientId, 'reader'); assert.deepEqual(readStatus.data.session.permissions, ['read']);
    const denied = await reader.callTool({name: 'mc_project_create', arguments: {action: 'create', args: {name: 'hero'}}});
    assert.equal(denied.isError, true); assert.equal(parse(denied).code, 'PERMISSION_DENIED');
    const material = parse(await reader.callTool({name: 'mc_tool_catalog', arguments: {action: 'actions', args: {tool: 'mc_material_pbr'}}}));
    assert(material.data.actions.length > 0); assert(material.data.actions.every(action => action.permission.includes('read')));
    assert.equal(material.data.actions.some(action => action.name === 'create_pbr_material'), false);
    const query = parse(await reader.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}}));
    assert.equal(query.ok, true); assert.equal(editor.state.calls.at(-1).name, 'studio_list_outline');

    const writerNames = (await writer.listTools()).tools.map(tool => tool.name);
    assert(writerNames.includes('mc_project_create') && writerNames.includes('mc_model_create'));
    assert.equal(writerNames.includes('mc_export_model'), false);
    assert.equal(writerNames.includes('mc_server_package'), false, 'package needs export permission');
    const written = parse(await writer.callTool({name: 'mc_project_create', arguments: {action: 'create', args: {name: 'hero'}}}));
    assert.equal(written.ok, true);
    const exportDenied = await writer.callTool({name: 'mc_export_model', arguments: {action: 'export_bbmodel', args: {}}});
    assert.equal(parse(exportDenied).code, 'PERMISSION_DENIED');

    const exporterNames = (await exporter.listTools()).tools.map(tool => tool.name);
    assert(exporterNames.includes('mc_export_model')); assert.equal(exporterNames.includes('mc_project_create'), false);
    assert(exporterNames.includes('mc_server_package'));
    const exported = parse(await exporter.callTool({name: 'mc_export_model', arguments: {action: 'export_bbmodel', args: {}}}));
    assert.equal(exported.ok, true); assert.equal(editor.state.calls.at(-1).name, 'mc_export_bbmodel');
    assert.equal(editor.state.calls.at(-1).arguments.brief, true);
  } finally {
    for (const client of clients) await client.close();
    editor?.close();
    await relay.close();
  }
});

test('workflow pipeline batches several v2 steps in one call, preflights before executing and reports partial failure', async () => {
  const relay = await startRelay({token: TOKEN, port: 0, heartbeatIntervalMs: 500, pongTimeoutMs: 3000, staleAfterMs: 5000});
  let editor, client;
  try {
    editor = await openEditor(relay, {onCall: echoCall});
    client = await connectClient(relay);
    const ok = parse(await client.callTool({name: 'mc_workflow', arguments: {action: 'pipeline', args: {steps: [
      {tool: 'mc_project_create', action: 'create', args: {name: 'hero'}},
      {tool: 'mc_model_query', action: 'outline', args: {}},
    ]}}}));
    assert.equal(ok.ok, true); assert.equal(ok.code, 'OK'); assert.equal(ok.data.total, 2); assert.equal(ok.data.completed, 2);
    assert.equal(ok.data.failed, 0); assert.equal(ok.data.skipped, 0); assert.equal(ok.data.steps, undefined);
    assert.equal(ok.changes.created, 2); assert.equal(ok.runtimeVerified, false);
    assert.deepEqual(editor.state.calls.map(call => call.name), ['mc_create_project', 'studio_list_outline']);

    // The second step's action does not exist: preflight rejects before step 1.
    const before = editor.state.calls.length;
    const rejected = parse(await client.callTool({name: 'mc_workflow', arguments: {action: 'pipeline', args: {steps: [
      {tool: 'mc_project_create', action: 'create', args: {name: 'never'}},
      {tool: 'mc_model_create', action: 'not_an_action', args: {}},
    ]}}}));
    assert.equal(rejected.ok, false); assert.equal(rejected.data.step, 1);
    assert.equal(editor.state.calls.length, before, 'preflight failure must not execute earlier steps');

    // Invalid args are caught by the step executor: earlier valid step has
    // already run, later steps are skipped, and the failure index is explicit.
    const partial = parse(await client.callTool({name: 'mc_workflow', arguments: {action: 'pipeline', args: {steps: [
      {tool: 'mc_project_create', action: 'create', args: {name: 'first'}},
      {tool: 'mc_model_create', action: 'cube', args: {provider:'studio'}},
      {tool: 'mc_project_save', action: 'undo', args: {}},
    ]}}}));
    assert.equal(partial.ok, false); assert.equal(partial.code, 'INVALID_ARGUMENTS');
    assert.equal(partial.data.failedAt, 1); assert.equal(partial.data.completed, 1); assert.equal(partial.data.skipped, 1);
    assert.equal(partial.changes.created, 1);
    assert.deepEqual(editor.state.calls.map(call => call.name), ['mc_create_project', 'studio_list_outline', 'mc_create_project']);
    const nested = parse(await client.callTool({name: 'mc_workflow', arguments: {action: 'pipeline', args: {steps: [
      {tool: 'mc_workflow', action: 'pipeline', args: {steps: [{tool: 'mc_status', action: 'status', args: {}}]}},
    ]}}}));
    assert.equal(nested.ok, false); assert.equal(nested.code, 'NESTED_PIPELINE');
    // stopOnError:false keeps going and reports all outcomes.
    const continuing = parse(await client.callTool({name: 'mc_workflow', arguments: {action: 'pipeline', args: {stopOnError: false, steps: [
      {tool: 'mc_model_create', action: 'cube', args: {provider:'studio'}},
      {tool: 'mc_model_query', action: 'outline', args: {}},
    ]}}}));
    assert.equal(continuing.ok, false); assert.equal(continuing.data.steps.length, 2);
    assert.equal(continuing.data.completed, 1); assert.equal(continuing.data.failed, 1); assert.equal(continuing.data.skipped, 0);
  } finally {
    await client?.close(); editor?.close(); await relay.close();
  }
});

test('multiple editors are addressable; ambiguous calls refuse to guess', async () => {
  const relay = await startRelay({token: TOKEN, port: 0, heartbeatIntervalMs: 500, pongTimeoutMs: 3000, staleAfterMs: 5000});
  const clients = [];
  let alpha, beta;
  try {
    alpha = await openEditor(relay, {id: 'alpha', onCall: echoCall});
    beta = await openEditor(relay, {id: 'beta', onCall: echoCall});
    const client = await connectClient(relay); clients.push(client);
    const ambiguous = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}}));
    assert.equal(ambiguous.ok, false); assert.equal(ambiguous.code, 'EDITOR_REQUIRED');
    assert.equal(alpha.state.calls.length + beta.state.calls.length, 0);
    const routed = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}, editor: 'alpha'}}));
    assert.equal(routed.ok, true); assert.equal(alpha.state.calls.length, 1); assert.equal(beta.state.calls.length, 0);
    const wrong = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}, editor: 'missing'}}));
    assert.equal(wrong.code, 'UNKNOWN_EDITOR');
    const status = parse(await client.callTool({name: 'mc_status', arguments: {action: 'status'}}));
    assert.deepEqual(status.data.editors.map(editor => editor.id).sort(), ['alpha', 'beta']);
    const targeted = await connectClient(relay, {path: '/mcp?editor=beta', name: 'scoped'}); clients.push(targeted);
    const scopedResult = await targeted.callTool({name: 'mc_model_query', arguments: {action:'outline'}});
    assert(!scopedResult.isError, scopedResult.content[0].text);
    assert.equal(beta.state.calls.length, 1); assert.equal(alpha.state.calls.length, 1);
  } finally {
    for (const client of clients) await client.close();
    alpha?.close(); beta?.close();
    await relay.close();
  }
});

test('minor-compatible plugins connect; mismatched plugins are diagnosed and expose no editor-dependent tools', async () => {
  const relay = await startRelay({token: TOKEN, port: 0, heartbeatIntervalMs: 300, pongTimeoutMs: 2000, staleAfterMs: 5000});
  let oldEditor, goodEditor, client;
  try {
    oldEditor = await openEditor(relay, {id: 'old', version: '1.58.0', protocol: 1, autoPong: false});
    assert.equal(oldEditor.ready.compatible, false); assert.equal(oldEditor.ready.status, 'version_mismatch');
    assert.equal(oldEditor.ready.relayVersion, VERSION); assert.equal(oldEditor.ready.pluginVersion, '1.58.0');
    assert.match(oldEditor.ready.suggestion, /plugin/i);
    assert.equal(relay.connected(), false);
    client = await connectClient(relay);
    const status = parse(await client.callTool({name: 'mc_status', arguments: {action: 'status'}}));
    assert.equal(status.data.status, 'version_mismatch'); assert.equal(status.data.pluginVersion, '1.58.0');
    assert.equal(status.data.compatible, false); assert(status.data.suggestion);
    const before = (await client.listTools()).tools.map(tool => tool.name);
    assert.equal(before.includes('mc_project_create'), false);
    oldEditor.close(); await oldEditor.closed;
    await waitFor(() => relay.status().editors.length === 0, {label: 'mismatch editor disconnect'});

    // A newer minor release with the same major/protocol is compatible.
    goodEditor = await openEditor(relay, {id: 'good', version: VERSION, protocol: PROTOCOL_VERSION, onCall: echoCall});
    assert.equal(goodEditor.ready.compatible, true); assert.equal(goodEditor.ready.protocol, PROTOCOL_VERSION);
    assert.equal(relay.connected(), true);
    await waitFor(async () => (await client.listTools()).tools.some(tool => tool.name === 'mc_project_create'), {label: 'refreshed v2 tools'});
    const status2 = parse(await client.callTool({name: 'mc_status', arguments: {action: 'status'}}));
    assert.equal(status2.data.status, 'ready'); assert.equal(status2.data.pluginVersion, VERSION);
    // Exact-version legacy hello without protocol is accepted with a warning.
    const noProtocol = await openEditor(relay, {id: 'legacy-exact', version: VERSION, protocol: null, autoPong: false});
    assert.equal(noProtocol.ready.compatible, true);
    assert.equal(noProtocol.ready.protocol, PROTOCOL_VERSION);
    const degraded = parse(await client.callTool({name: 'mc_status', arguments: {action: 'status'}}));
    assert.equal(degraded.data.status, 'degraded');
    assert(degraded.data.editors.some(editor => editor.warning === 'protocol_unadvertised'));
  } finally {
    await client?.close();
    oldEditor?.close(); goodEditor?.close();
    await relay.close();
  }
});

test('heartbeat marks a blocked editor unresponsive quickly and late pong restores it', async () => {
  const relay = await startRelay({token: TOKEN, port: 0, heartbeatIntervalMs: 80, pongTimeoutMs: 300, staleAfterMs: 2500,
    timeouts: {read: 500, edit: 500, export: 1000, heavy: 1000}});
  let editor, client;
  try {
    editor = await openEditor(relay, {onCall: echoCall});
    client = await connectClient(relay);
    const ok = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}}));
    assert.equal(ok.ok, true);
    editor.state.autoPong = false;
    await waitFor(() => relay.status().editors[0]?.status === 'unresponsive', {timeout: 1500, label: 'unresponsive detection'});
    const failed = await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}});
    assert.equal(failed.isError, true); assert.equal(parse(failed).code, 'EDITOR_UNRESPONSIVE');
    assert(editor.state.lastPing, 'heartbeat ping was not observed');
    editor.state.autoPong = true;
    editor.ws.send(JSON.stringify({type: 'pong', nonce: editor.state.lastPing.nonce, sentAt: editor.state.lastPing.sentAt, project: editor.state.project}));
    await waitFor(() => relay.status().editors[0]?.status === 'ready', {timeout: 1000, label: 'editor recovery'});
    const recovered = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}}));
    assert.equal(recovered.ok, true);
    assert.equal(relay.status().editors[0].latencyMs >= 0, true);
  } finally {
    await client?.close(); editor?.close(); await relay.close();
  }
});

test('tiered timeouts open a breaker, never auto-retry, and a half-open probe closes it after cooldown', async () => {
  const relay = await startRelay({token: TOKEN, port: 0, heartbeatIntervalMs: 1000, pongTimeoutMs: 2000, staleAfterMs: 5000,
    timeouts: {read: 60, edit: 80, export: 500, heavy: 500}, failureThreshold: 2, circuitCooldownMs: 200, lockTtlMs: 300});
  let editor, client;
  let ignoreCalls = 2;
  try {
    editor = await openEditor(relay, {onCall: (message, state) => {
      if (ignoreCalls > 0) { ignoreCalls--; return; }
      state.respond(message, {ok: true, note: 'late or later reply'});
    }});
    client = await connectClient(relay);
    const timed = await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}});
    let env = parse(timed);
    assert.equal(env.ok, false); assert.equal(env.code, 'EDITOR_TIMEOUT'); assert.equal(env.runtimeVerified, false);
    assert.equal(editor.state.calls.length, 1);
    await sleep(20);
    assert.equal(editor.state.calls.length, 1, 'timed-out write/read was retried automatically');
    const second = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}}));
    assert.equal(second.code, 'EDITOR_TIMEOUT');
    const callCount = editor.state.calls.length;
    const before = Date.now();
    const open = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}}));
    assert.equal(open.code, 'CIRCUIT_OPEN'); assert.ok(Date.now() - before < 50);
    assert.equal(editor.state.calls.length, callCount, 'circuit-open call must not reach the editor');
    await sleep(230);
    const probe = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}}));
    assert.equal(probe.ok, true); assert.equal(editor.state.calls.length, callCount + 1);
    const after = parse(await client.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}}));
    assert.equal(after.ok, true);
    // A timed-out mutation keeps its lock, blocks concurrent writers and is
    // released after the lock TTL so the next explicit attempt can proceed.
    let ignoreProject = true;
    editor.state.calls.length = 0;
    // Swap behaviour by pushing a synthetic gate via project call name.
    const original = editor.ws.listeners('message')[0];
    editor.ws.removeListener('message', original);
    editor.ws.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'ping') { editor.state.lastPing = message; editor.ws.send(JSON.stringify({type: 'pong', nonce: message.nonce, sentAt: message.sentAt, project: editor.state.project})); }
      else if (message.type === 'call') { editor.state.calls.push(message); if (message.name !== 'mc_create_project' || !ignoreProject) editor.state.respond(message, {ok: true}); }
      else if (message.type === 'cancel') editor.state.cancels.push(message);
    });
    const timedWrite = parse(await client.callTool({name: 'mc_project_create', arguments: {action: 'create', args: {name: 'hero'}}}));
    assert.equal(timedWrite.code, 'EDITOR_TIMEOUT');
    assert.equal(editor.state.calls.length, 1);
    assert.equal(relay.status().editors[0].locks.length, 1);
    const blocked = parse(await client.callTool({name: 'mc_project_create', arguments: {action: 'create', args: {name: 'hero'}}}));
    assert.equal(blocked.code, 'PROJECT_LOCKED');
    await sleep(340);
    ignoreProject = false;
    const retry = parse(await client.callTool({name: 'mc_project_create', arguments: {action: 'create', args: {name: 'hero'}}}));
    assert.equal(retry.ok, true);
  } finally {
    await client?.close(); editor?.close(); await relay.close();
  }
});

test('client cancellation reaches the editor and a cancelled write reports outcome unknown instead of success', async () => {
  const relay = await startRelay({token: TOKEN, port: 0, heartbeatIntervalMs: 1000, pongTimeoutMs: 2000, staleAfterMs: 5000,
    timeouts: {read: 5000, edit: 5000, export: 5000, heavy: 5000}});
  let editor, client;
  try {
    editor = await openEditor(relay);
    client = await connectClient(relay);
    const controller = new AbortController();
    const pending = client.callTool({name: 'mc_project_create', arguments: {action: 'create', args: {name: 'hero'}}}, undefined, {signal: controller.signal});
    await waitFor(() => editor.state.calls.length === 1, {label: 'write reaching editor'});
    controller.abort();
    await assert.rejects(pending, error => /cancel|abort/i.test(String(error)));
    await waitFor(() => editor.state.cancels.length === 1, {label: 'cancel message reaching editor'});
    assert.equal(editor.state.calls.length, 1);
    assert.equal(relay.stats().cancels >= 1, true);
    assert.equal(relay.status().editors[0].locks.length, 1, 'cancelled synchronous write must stay locked until resolved');
    editor.state.respond(editor.state.calls[0], {ok: true, note: 'late success'});
    await waitFor(() => relay.status().editors[0].locks.length === 0 && relay.stats().pending === 0, {label: 'late result cleanup'});
    assert.equal(editor.state.calls.length, 1, 'cancelled write must not be replayed');
  } finally {
    await client?.close(); editor?.close(); await relay.close();
  }
});

test('queue limit rejects excess calls and stateful clients receive independent sessions', async () => {
  const relay = await startRelay({token: TOKEN, port: 0, maxPending: 1, heartbeatIntervalMs: 1000, pongTimeoutMs: 2000, staleAfterMs: 5000,
    timeouts: {read: 5000, edit: 5000, export: 5000, heavy: 5000}});
  const clients = [];
  let editor;
  try {
    editor = await openEditor(relay);
    const a = await connectClient(relay, {name: 'a'}); clients.push(a);
    const b = await connectClient(relay, {name: 'b'}); clients.push(b);
    const sa = parse(await a.callTool({name: 'mc_status', arguments: {action: 'status'}}));
    const sb = parse(await b.callTool({name: 'mc_status', arguments: {action: 'status'}}));
    assert.notEqual(sa.data.session.sessionId, sb.data.session.sessionId);
    assert.equal(sa.data.clientCount, 1); assert.equal(sa.data.sessionCount, 2);
    const first = a.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}});
    await waitFor(() => editor.state.calls.length === 1, {label: 'first pending call'});
    const queued = await b.callTool({name: 'mc_model_query', arguments: {action: 'outline', args: {}}});
    assert.equal(queued.isError, true); assert.equal(parse(queued).code, 'QUEUE_FULL');
    editor.state.respond(editor.state.calls[0], {ok: true});
    assert.equal(parse(await first).ok, true);
    assert.equal(editor.state.calls.length, 1);
  } finally {
    for (const client of clients) await client.close();
    editor?.close(); await relay.close();
  }
});

test('v2 Server helpers package live editor exports, validate hashes and classify feedback without claiming runtime success', async () => {
  const relay = await startRelay({token: TOKEN, port: 0, heartbeatIntervalMs: 500, pongTimeoutMs: 3000, staleAfterMs: 5000});
  const models = {bettermodel: {name: 'bm_model', elements: [{uuid: 'bm-cube'}]}, modelengine: {name: 'me_model', elements: [{uuid: 'me-cube'}]}};
  let editor, client;
  try {
    editor = await openEditor(relay, {onCall: (message, state) => {
      if (message.name === 'mc_export_engine_variants') {
        assert.equal(message.arguments.brief, false);
        state.respond(message, {variants: [
          {target: 'bettermodel', model: models.bettermodel, report: {ok: true, errors: {}, warnings: {}, remappedFaces: 2}},
          {target: 'modelengine', model: models.modelengine, report: {ok: true, errors: {}, warnings: {}, remappedFaces: 0}},
        ]});
      } else state.respond(message, {ok: true});
    }});
    client = await connectClient(relay);
    const names = (await client.listTools()).tools.map(tool => tool.name);
    for (const name of ['mc_server_package', 'mc_server_validate', 'mc_server_feedback']) assert(names.includes(name), name);
    const feedback = parse(await client.callTool({name: 'mc_server_feedback', arguments: {action: 'feedback', args: {receipt: {protocolObserved: true, itemDisplayCount: 1, error: 'texture missing'}}}}));
    assert.equal(feedback.ok, true); assert.equal(feedback.data.status, 'failed');
    assert(feedback.data.findings.some(item => item.area === 'texture')); assert.equal(feedback.runtimeVerified, false);
    // A four-party check must pass through the public MCP envelope, not
    // only the comparison helper. A failed pair reveals timings, not labels.
    const sync = {
      triggerTick: 6, dynamic: ['arm'], timeline: [{tick:6,points:[{particle:'end_rod',x:1,y:2,z:3}]}],
      rounds:[1000,6000].map(offset=>({windowStart:offset,windowEnd:offset+800,
        views:Array.from('ABCD',(slot,i)=>{
          const id=10+i, ts=offset+20*i;
          return {slot,parts:[{bone:'arm',id,offset:[0,0,0]}],
            events:[{kind:'sound',name:'chime',offset:[0,0,0],ts},
              {kind:'particle',name:'end_rod',offset:[1,2,3],ts},
              {kind:'move',ts,id,bone:'arm',changes:[13],values:{13:[0,0,0,1]}}]};
        })}))
    };
    const audit=async ()=>parse(await client.callTool({name:'mc_server_feedback',arguments:{action:'feedback',args:{sync},detail:'full'}}));
    const paired=await audit();
    assert(paired.ok,JSON.stringify(paired).slice(0,250));
    assert.equal(paired.data.results.length,2);assert(paired.data.results.every(r=>r.pairs.length===6));
    assert.equal(paired.data.worstPairP95Ms,60);assert.equal(paired.runtimeVerified,false);
    const concise=parse(await client.callTool({name:'mc_server_feedback',arguments:{action:'feedback',args:{sync}}}));
    assert.equal(concise.data.results[1].pairCount,6);
    assert(!concise.data.results[0].pairs);
    assert(JSON.stringify(concise).length<JSON.stringify(paired).length*.5);
    const late=sync.rounds[1].views[3];late.slot='PRIVATE_TEST_VIEW';late.events.forEach(e=>{e.ts+=60});
    const rejected=await audit();
    assert.equal(rejected.ok,false);
    assert.match(JSON.stringify(rejected),/SYNC_SKEW/);
    assert(!JSON.stringify(rejected).includes('PRIVATE_TEST_VIEW'));
    assert.equal(rejected.data.pairs.length,6);
    assert.equal(rejected.data.pairs[2].p95Ms,120);
    const brief=parse(await client.callTool({name:'mc_server_feedback',arguments:{action:'feedback',args:{sync}}}));
    assert.equal(brief.data.message,'SYNC_SKEW');assert.equal(brief.data.round,2);
    assert.deepEqual(brief.data.pairs,[{pair:3,p95Ms:120,maxMs:120}]);

    const packaged = parse(await client.callTool({name: 'mc_server_package', arguments: {action: 'package', args: {}}}));
    assert.equal(packaged.ok, true); assert.equal(packaged.data.manifest.schema, 1);
    assert.deepEqual(Object.keys(packaged.data.manifest.models).sort(), ['bettermodel', 'modelengine']);
    assert.equal(editor.state.calls.at(-1).name, 'mc_export_engine_variants');
    const ignored=parse(await client.callTool({name:'mc_server_package',arguments:{action:'package',args:{profile:{usage:'mob'}}}}));
    assert.equal(ignored.code,'EXPORT_REJECTED','cannot accept a profile silently ignored by an older editor');
    assert.deepEqual(editor.state.calls.at(-1).arguments.profile,{usage:'mob'});
    const valid = parse(await client.callTool({name: 'mc_server_validate', arguments: {action: 'validate', args: {manifest: packaged.data.manifest, models}}}));
    assert.equal(valid.ok, true); assert.equal(valid.data.hashesMatch, true); assert.equal(valid.data.modelsValid, true);
    assert.equal(valid.runtimeVerified, false); assert.equal(valid.data.verification.serverVerified, false);
    const invalid = await client.callTool({name: 'mc_server_validate', arguments: {action: 'validate', args: {manifest: packaged.data.manifest, models: {bettermodel: {name: 'tampered', elements: []}, modelengine: models.modelengine}}}});
    assert.equal(invalid.isError, true); const failed = parse(invalid);
    assert.equal(failed.code, 'VALIDATION_FAILED'); assert.equal(failed.data.ok, false); assert.equal(failed.data.hashesMatch, false);
    // A read-only client may validate and interpret feedback but does not see the export-package action.
  } finally {
    await client?.close(); editor?.close(); await relay.close();
  }
});

test('scoped health reports the selected window even when another plugin is incompatible', async () => {
  const relay = await startRelay({token: TOKEN, port: 0});
  let old, good, client;
  try {
    old = await openEditor(relay, {id:'old', version:'1.56.0', protocol:1});
    good = await openEditor(relay, {id:'good'});
    client = await connectClient(relay);
    const status = async editor => parse(await client.callTool({name:'mc_status', arguments:{action:'status', editor}})).data;
    assert.equal((await status('good')).status, 'ready');
    assert.equal((await status('old')).status, 'version_mismatch');
    assert.equal((await status('missing')).status, 'disconnected');
    assert.equal((await status()).status, 'version_mismatch');
  } finally {
    await client?.close(); old?.close(); good?.close(); await relay.close();
  }
});

test('deadline notifies the plugin once; lock covers the whole active write and post-timeout grace', async () => {
  const relay = await startRelay({token:TOKEN, port:0, timeouts:{edit:850}, lockTtlMs:250});
  let editor, client, observer;
  try {
    editor = await openEditor(relay);
    client = await connectClient(relay);
    observer = await connectClient(relay);
    const request = {name:'mc_project_create', arguments:{action:'create', args:{name:'hero'}}};
    const pending = client.callTool(request);
    await waitFor(() => editor.state.calls.length);
    const sent = editor.state.calls[0];
    await sleep(300);
    assert.equal(parse(await observer.callTool(request)).code,'PROJECT_LOCKED');
    assert.equal(parse(await pending).code,'EDITOR_TIMEOUT');
    await waitFor(() => editor.state.cancels.length === 1);
    assert.equal(editor.state.cancels[0].id, sent.id);
    assert.ok(Number.isSafeInteger(sent.deadlineAt) && sent.deadlineAt <= Date.now()+20);
    assert.equal(relay.status().editors[0].status, 'busy');
    assert.equal(relay.status().editors[0].uncertainWrites, 1);
    assert.equal(parse(await observer.callTool(request)).code,'PROJECT_LOCKED');
    editor.state.respond(sent,{ok:true});
    await waitFor(() => !relay.stats().pending);
    assert.equal(relay.status().editors[0].status, 'ready');
    assert.equal(editor.state.calls.length,1);
  } finally {
    await client?.close(); await observer?.close(); editor?.close(); await relay.close();
  }
});

test('stale pong cannot revive a stalled window; heartbeat timeout cancels queued editor work', async () => {
  const relay = await startRelay({token:TOKEN, port:0, heartbeatIntervalMs:70, pongTimeoutMs:350, staleAfterMs:4000});
  let editor, client;
  try {
    editor = await openEditor(relay);
    client = await connectClient(relay);
    await waitFor(() => editor.state.lastPing);
    const first = editor.state.lastPing;
    editor.state.autoPong = false;
    const pending = client.callTool({name:'mc_model_query', arguments:{action:'outline'}});
    await waitFor(() => editor.state.calls.length);
    assert.equal(parse(await pending).code,'EDITOR_UNRESPONSIVE');
    const pong = ping => editor.ws.send(JSON.stringify({type:'pong',nonce:ping.nonce,sentAt:ping.sentAt}));
    pong(first);
    await sleep(70);
    assert.equal(relay.status().status,'unresponsive');
    assert.deepEqual(editor.state.cancels.map(m=>m.id), [editor.state.calls[0].id]);
    pong(editor.state.lastPing);
    await waitFor(() => relay.status().status==='ready');
  } finally {
    await client?.close(); editor?.close(); await relay.close();
  }
});

test('aborting a half-open read probe does not wedge the breaker', async () => {
  const relay = await startRelay({token:TOKEN,port:0,timeouts:{read:300},failureThreshold:1,circuitCooldownMs:90});
  let editor, client;
  try {
    editor = await openEditor(relay,{onCall:(msg,state)=>{if(state.calls.length===3)state.respond(msg,{count:1});}});
    client = await connectClient(relay);
    const read = {name:'mc_model_query',arguments:{action:'outline'}};
    assert.equal(parse(await client.callTool(read)).code,'EDITOR_TIMEOUT');
    await sleep(120);
    const controller = new AbortController();
    const probe = client.callTool(read,undefined,{signal:controller.signal});
    await waitFor(() => editor.state.calls.length===2);
    controller.abort();
    await assert.rejects(probe,/cancel|abort/i);
    await waitFor(() => relay.stats().pending===0);
    assert.equal(parse(await client.callTool(read)).ok,true);
  } finally {
    await client?.close(); editor?.close(); await relay.close();
  }
});

test('pipeline preflights every editor binding and never switches windows after disconnect', async () => {
  const relay = await startRelay({token:TOKEN, port:0});
  let a,b,c;
  try {
    a = await openEditor(relay,{id:'alpha',onCall:echoCall});
    b = await openEditor(relay,{id:'beta',onCall:echoCall});
    c = await connectClient(relay);
    const write = {tool:'mc_project_create',action:'create',args:{name:'hero'}};
    const batch = (...steps) => c.callTool({name:'mc_workflow',arguments:{action:'pipeline',args:{steps,stopOnError:false}}});
    const missing = parse(await batch({...write,editor:'alpha'},{...write,editor:'missing'}));
    assert.equal(missing.code,'UNKNOWN_EDITOR');
    assert.equal(missing.data.step,1);
    assert.equal(a.state.calls.length,0);
    // On the first step the selected window disconnects and a replacement
    // window is already available. Never redirect a subsequent implicit write.
    b.close(); await waitFor(()=>relay.status().editors.length===1);
    a.close(); await waitFor(()=>relay.status().editors.length===0);
    a = await openEditor(relay,{id:'alpha'});
    const pending = batch({...write,editor:'alpha'},write);
    await waitFor(()=>a.state.calls.length);
    b = await openEditor(relay,{id:'beta',onCall:echoCall});
    a.close();
    const failed = parse(await pending);
    assert.equal(failed.ok,false);
    assert.equal(failed.data.skipped,1);
    assert.equal(b.state.calls.length,0);
  } finally {
    await c?.close();a?.close();b?.close();await relay.close();
  }
});

test('summary pipeline returns only requested step fields and preserves original array indices', async () => {
  const relay=await startRelay({token:TOKEN,port:0});
  let editor,client;
  try {
    editor=await openEditor(relay,{onCall:echoCall});
    client=await connectClient(relay);
    const step={tool:'mc_model_query',action:'outline'};
    const batch=parse(await client.callTool({name:'mc_workflow',arguments:{action:'pipeline',
      args:{steps:[step,{...step,fields:['model.elements.49.i','count']},step]}}}));
    assert.equal(batch.data.completed,3);
    assert.equal(batch.data.steps.length,1);
    assert.equal(batch.data.steps[0].index,1);
    assert.deepEqual(batch.data.steps[0].data,{model:{elements:{49:{i:49}}},count:7});
    assert.equal(batch.runtimeVerified,false);
    const health=parse(await client.callTool({name:'mc_status',arguments:{action:'status',args:{brief:true}}}));
    assert.equal(health.data.status,'ready');
    assert.equal(health.data.pluginVersion,VERSION);
    assert.equal(health.data.session,undefined);
    assert.equal(health.data.editors,undefined);
    assert.equal(editor.state.calls.length,3);
  } finally {await client?.close();editor?.close();await relay.close();}
});

test('summary workflow keeps requested values without a second editor call or automatic retries', async () => {
  const relay=await startRelay({token:TOKEN,port:0});
  let editor,client;
  try {
    editor=await openEditor(relay,{onCall:echoCall});
    client=await connectClient(relay);
    const step={tool:'mc_model_query',action:'outline'};
    const result=parse(await client.callTool({name:'mc_workflow',arguments:{action:'pipeline',
      args:{steps:[step,step]},fields:['steps.1.data.count']}}));
    assert.deepEqual(result.data,{steps:{1:{data:{count:7}}}});
    assert.equal(editor.state.calls.length,2);
  } finally {await client?.close();editor?.close();await relay.close();}
});

test('per-window tool discovery, status and unified dispatch use the selected provider schema', async () => {
  const relay=await startRelay({token:TOKEN,port:0});
  let wide,narrow,client;
  try {
    wide=await openEditor(relay,{id:'wide',onCall:echoCall});
    const tool={name:'studio_create_project',description:'Minimal provider',inputSchema:{
      type:'object',properties:{name:{type:'string'}},required:['name'],additionalProperties:false}};
    narrow=await openEditor(relay,{id:'narrow',tools:[tool],onCall:echoCall});
    client=await connectClient(relay,{path:'/mcp?editor=narrow'});
    const list=(await client.listTools()).tools;
    assert.ok(list.some(t=>t.name==='mc_project_create'));
    assert.ok(!list.some(t=>t.name==='mc_model_query'));
    const health=parse(await client.callTool({name:'mc_status',arguments:{action:'status'}}));
    assert.equal(health.data.editorId,'narrow');
    assert.equal(health.data.toolCount,list.length);
    const desc=parse(await client.callTool({name:'mc_tool_catalog',arguments:{action:'describe',
      args:{tool:'mc_project_create',action:'create'}}}));
    assert.deepEqual(desc.data.targets,['studio_create_project']);
    assert.deepEqual(desc.data.schema.map(t=>t.target),desc.data.targets);
    const result=parse(await client.callTool({name:'mc_project_create',arguments:{action:'create',args:{name:'one'}}}));
    assert.equal(result.ok,true);assert.equal(wide.state.calls.length,0);
    assert.equal(narrow.state.calls[0].name,'studio_create_project');
  } finally {await client?.close();wide?.close();narrow?.close();await relay.close();}
});

test('brief catalog collapses names and describes required keys without embedding entire schemas', async () => {
  const relay=await startRelay({token:TOKEN,port:0});
  let editor,client;
  try {
    editor=await openEditor(relay);client=await connectClient(relay);
    const catalog=async(action,args)=>parse(await client.callTool({name:'mc_tool_catalog',arguments:{action,args}})).data;
    const args={tool:'mc_project_create',action:'create'};
    const full=await catalog('describe',args);
    const brief=await catalog('describe',{...args,brief:true});
    assert.equal(brief.schema,undefined);
    assert.deepEqual(brief.providers,full.schema.map(s=>({target:s.target,required:s.schema.required??[]})));
    const actions=await catalog('actions',{tool:'mc_project_create',brief:true});
    assert.ok(actions.actions.includes('create'));
    assert.equal(editor.state.calls.length,0);
  } finally {await client?.close();editor?.close();await relay.close();}
});

test('2.1 workflow search and unified actions are scoped to permission, provider and selected editor', async()=>{
  const relay=await startRelay({port:0,token:TOKEN,lang:'ja',clients:[{id:'onlyRead',token:TOKENS.reader,permissions:['read']}]});
  let a,b,c,r;
  try{
    const spec=(name,type)=>({name,inputSchema:{type:'object',properties:{n:{type}},additionalProperties:false}});
    const one=spec('studio_place_cube','integer'), two=spec('anim_add_cube','string');
    a=await openEditor(relay,{id:'both',tools:[one,two],onCall:echoCall});
    b=await openEditor(relay,{id:'one',tools:[one],onCall:echoCall});
    c=await connectClient(relay);r=await connectClient(relay,{token:TOKENS.reader});
    const call=async(client,name,action,args,editor='both')=>parse(await client.callTool({name,arguments:{action,args,editor}}));
    const categories=await call(c,'mc_tool_catalog','list',{lang:'ja-JP'});
    assert.equal(categories.data.categories[0].label,'接続状態と診断');
    const english=await call(c,'mc_tool_catalog','list',{lang:'en',category:'model'});
    assert.match(english.data.tools.find(t=>t.name==='mc_model_create').description,/cubes/);
    const search=(client,query,editor)=>call(client,'mc_tool_catalog','actions',{query,brief:true},editor);
    for(const term of ['创建方块','add cube','キューブを作成','studio_place_cube']){
      assert.deepEqual((await search(c,term)).data.actions,['mc_model_create.cube']);
      assert.deepEqual((await search(r,term)).data.actions,[]);
    }
    assert.equal((await search(c,'anim_add_cube','one')).data.total,0);
    const cube=(action,args,editor)=>call(c,'mc_model_create',action,args,editor);
    assert((await cube('cube',{n:'size'})).ok);
    assert.equal(a.state.calls.at(-1).name,'anim_add_cube');
    assert.equal((await cube('place_cube',{n:2})).code,'UNKNOWN_ACTION');
    assert((await cube('cube',{n:2})).ok);
    assert.equal(a.state.calls.at(-1).name,'studio_place_cube');
    assert((await cube('cube',{provider:'anim',n:2})).ok===false);
    assert((await cube('add_cube',{n:'size'},'one')).ok===false);
    assert((await call(r,'mc_model_create','add_cube',{n:'size'})).ok===false);
    assert.equal(a.state.calls.length,2);
    assert.equal(b.state.calls.length,0);
    assert(!(await call(c,'mc_workflow','pipeline',{steps:[{tool:'mc_model_create',action:'place_cube',args:{n:1}}]})).ok);
    assert((await call(c,'mc_workflow','pipeline',{steps:[{tool:'mc_model_create',action:'cube',args:{n:1}}]})).ok);
    assert.equal(a.state.calls.length,3);
  }finally{await c?.close();await r?.close();a?.close();b?.close();await relay.close();}
});

test('lost repair reply: reconnect without reissuing the write, identity checked and lock held',async()=>{
  const relay=await startRelay({port:0,token:TOKEN,clients:[{id:'other',token:TOKENS.editor,permissions:['read']}]});
  const peers=[];let client;
  const open=async opts=>{
    const e=await openEditor(relay,{id:'desk',repairReceipts:true,...opts});peers.push(e);return e;
  };
  try{
    const editor=await open();
    client=await connectClient(relay);
    const req={name:'mc_model_optimize',arguments:{action:'repair',args:{commit:true,ticket:'a'.repeat(32)},detail:'full'}};
    const pending=client.callTool(req);
    await waitFor(()=>editor.state.calls.length);
    const [call]=editor.state.calls;
    editor.ws.terminate();await waitFor(()=>!relay.connected());
    const other=await open({token:TOKENS.editor});
    other.state.respond(call,{committed:false});
    assert.equal(parse(await client.callTool(req)).code,'PROJECT_LOCKED');
    assert.equal(other.state.calls.length,0);
    other.close();await waitFor(()=>!relay.connected());
    const reconnected=await open();
    reconnected.state.respond(call,{committed:true});
    const response=parse(await pending);
    assert.equal(response.data.committed,true);
    assert.equal(reconnected.state.calls.length,0);
    assert.equal(relay.stats().recoveredRepairs,1);
    assert.equal(relay.stats().pending,0);
  }finally{await client?.close();for(const p of peers)p.close();await relay.close();}
});
test('missing receipt fails closed; a reconnect does not repeat a repair',async()=>{
  const relay=await startRelay({port:0,token:TOKEN,timeouts:{edit:320,heavy:320,read:320,export:320}});
  let client,replacement;
  const editor=await openEditor(relay,{id:'desk',repairReceipts:true});
  try{
    client=await connectClient(relay);
    const pending=client.callTool({name:'mc_model_optimize',arguments:{action:'repair',args:{commit:true,ticket:'a'.repeat(32)}}});
    await waitFor(()=>editor.state.calls.length);
    editor.ws.terminate();await waitFor(()=>!relay.connected());
    replacement=await openEditor(relay,{id:'desk',repairReceipts:true});
    const r=parse(await pending);
    assert.equal(r.code,'EDITOR_DISCONNECTED');assert.match(r.data.message,/outcome unknown/);
    assert.equal(replacement.state.calls.length,0);assert.equal(relay.stats().pending,0);
    assert.equal(relay.stats().unconfirmedRepairs,1);
  }finally{await client?.close();editor.close();replacement?.close();await relay.close();}
});
