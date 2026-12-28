import {compareViews} from './sync.mjs';
import {compileFX,fxSummary} from './skill-effects.mjs';
import {language,categoryLabel,searchRank,descriptionFor} from './locale.mjs';
import {ysmTools, callYsm, inboxTool} from './ysm-tools.mjs';
import {preflightTool, serverLink} from './server-link.mjs';
import {
  buildV2Tools, availableActions, toolSpec, actionMeta, chooseTarget, handlerToEnvelope, failureEnvelope,
  mcpResult, handlerPermissions, hasPermissions, PUBLIC_TOOL_NAMES, V2_CATEGORIES,
  DETAIL_LEVELS, selectFields, extractChanges, API_VERSION,
} from './api-v2.mjs';
import {validatedCast} from './server-tools.mjs';
import {compileScene,sceneSummary} from './scene-link.mjs';
import {combatPreview} from './combat-link.mjs';
import {validatePack} from './resource-audit.mjs';
import {packageVariants, validateHandoff, feedbackFromReceipt} from './server-tools.mjs';
import {
  VERSION, RELAY_VERSION, PROTOCOL_VERSION, assessCompatibility, validToken, tokenFingerprint,
  normalizePermissions, PERMISSION_LEVELS,
} from './protocol.mjs';
import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import {loadPluginBuild} from '../scripts/build-info.mjs';
import { WebSocketServer, WebSocket } from 'ws';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ListToolsResultSchema, CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import Ajv from 'ajv';

const ALL_PERMISSIONS = [...PERMISSION_LEVELS];
const fail = (message, code, extra = {}) => ({isError: true, code, content: [{type: 'text', text: message}], ...extra});
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const bool = (value, fallback) => typeof value === 'boolean' ? value : fallback;
const nonNegative = (value, fallback, limit = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= 0 && value <= limit ? value : fallback;
const positive = (value, fallback, limit = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value > 0 && value <= limit ? value : fallback;

function assertOptions(options) {
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) throw new Error('Invalid loopback port');
  if (!Number.isSafeInteger(options.maxPayload) || options.maxPayload < 1024 || options.maxPayload > 256 * 1024 * 1024) throw new Error('Invalid bridge payload limit');
}

/** Pure health label for an editor snapshot. */
function editorStatus(editor, calls) {
  if (!editor.compatibility.compatible) return 'version_mismatch';
  if (!editor.ws || editor.ws.readyState !== WebSocket.OPEN) return 'disconnected';
  if (editor.unresponsive) return 'unresponsive';
  if (editor.circuit.openUntil > 0) return 'degraded';
  if (!editor.heartbeatEnabled) return 'degraded';
  for (const call of calls.values()) if (call.editor === editor && (!call.settled || call.abandoned)) return 'busy';
  return 'ready';
}

/** A loopback MCP endpoint shared by the desktop and Web plugin. */
export async function startRelay(options = {}) {
  const token = options.token;
  const lang = language(options.lang ?? process.env.MINECRAFT_BLOCKBENCH_LANG ?? 'zh');
  const port = options.port ?? 39800;
  const requestTimeout = positive(options.requestTimeout ?? 120000, 120000, 3600000);
  const plugin = options.pluginFile ? await loadPluginBuild(options.pluginFile) : null;
  const serverMcpRoot = options.serverMcpRoot ?? process.env.BLOCKBENCH_SERVER_MCP_ROOT;
  const maxPayload = options.maxPayload ?? 128 * 1024 * 1024;
  assertOptions({port, maxPayload});

  const heartbeatIntervalMs = positive(options.heartbeatIntervalMs ?? 2000, 2000, 600000);
  const pongTimeoutMs = positive(options.pongTimeoutMs ?? 5000, 5000, 600000);
  const staleAfterMs = positive(options.staleAfterMs ?? 30000, 30000, 3600000);
  const maxEditors = positive(options.maxEditors ?? 16, 16, 128);
  const maxSessions = positive(options.maxSessions ?? 128, 128, 4096);
  const sessionTtlMs = positive(options.sessionTtlMs ?? 30 * 60 * 1000, 30 * 60 * 1000, 24 * 3600000);
  const maxPending = positive(options.maxPending ?? 64, 64, 1024);
  const failureThreshold = positive(options.failureThreshold ?? 3, 3, 100);
  const circuitCooldownMs = positive(options.circuitCooldownMs ?? 10000, 10000, 3600000);
  const lockTtlMs = positive(options.lockTtlMs ?? 300000, 300000, 24 * 3600000);
  const requestedTimeouts = isObject(options.timeouts) ? options.timeouts : {};
  const tier = name => positive(requestedTimeouts[name] ?? (name === 'read' ? Math.min(5000, requestTimeout)
    : name === 'edit' ? Math.min(30000, requestTimeout) : requestTimeout), requestTimeout, 3600000);
  const timeouts = {read: tier('read'), edit: tier('edit'), export: tier('export'), heavy: tier('heavy')};

  // ---- Authentication: a legacy shared token or per-client credentials -----
  const authEntries = [];
  const addAuth = (id, secret, permissions, fallback) => {
    if (!validToken(secret)) throw new Error('MINECRAFT_BLOCKBENCH_TOKEN must be a private token of at least 16 characters, not the example placeholder');
    if (typeof id !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(id)) throw new Error('Invalid client id');
    const hash = tokenFingerprint(secret);
    if (authEntries.some(entry => entry.hash === hash)) throw new Error('Duplicate client token');
    if (authEntries.some(entry => entry.id === id)) throw new Error('Duplicate client id: ' + id);
    authEntries.push({id, hash, permissions: normalizePermissions(permissions, fallback)});
  };
  if (Array.isArray(options.clients)) {
    for (const item of options.clients) {
      if (!isObject(item)) throw new Error('Invalid client entry');
      addAuth(item.id, item.token, item.permissions, ['read']);
    }
  } else if (isObject(options.clients)) {
    for (const [id, item] of Object.entries(options.clients)) {
      if (!isObject(item)) throw new Error('Invalid client entry');
      addAuth(id, item.token, item.permissions, ['read']);
    }
  }
  if (token !== undefined) {
    if (!validToken(token)) {
      if (!authEntries.length) throw new Error('MINECRAFT_BLOCKBENCH_TOKEN must be a private token of at least 16 characters, not the example placeholder');
      throw new Error('MINECRAFT_BLOCKBENCH_TOKEN must be a private token of at least 16 characters, not the example placeholder');
    }
    addAuth('shared', token, options.legacyPermissions ?? ALL_PERMISSIONS, ALL_PERMISSIONS);
  }
  if (!authEntries.length) throw new Error('MINECRAFT_BLOCKBENCH_TOKEN must be a private token of at least 16 characters, not the example placeholder');
  const authByHash = new Map(authEntries.map(entry => [entry.hash, entry]));

  const authenticate = req => {
    const header = req.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
    return authByHash.get(tokenFingerprint(header.slice(7))) ?? null;
  };

  // ---- Relay-local and editor state ---------------------------------------
  const origins = new Set(['https://web.blockbench.net', 'https://www.blockbench.net', 'https://blockbench.net', 'null', 'file://']);
  const trustedOrigin = origin => !origin || origins.has(origin) || /^http:\/\/(127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin);
  const inbox = process.env.BLOCKBENCH_YSM_INBOX;
  const link = serverMcpRoot ? serverLink(serverMcpRoot) : null;
  const localTools = [...ysmTools, ...(inbox ? [inboxTool] : []), ...(link ? [preflightTool] : [])];
  const editors = new Map();
  const editorSockets = new Map();
  const calls = new Map();
  const mcpSessions = new Map();
  let editorSequence = 0;
  let inventoryVersion = 0;
  let lastDisconnect=null;
  let lastMismatch = null;
  let lastAuthFailureAt = null;
  let closing = false;
  const stats = {recoveredRepairs:0,unconfirmedRepairs:0,authFailures: 0, requests: 0, timeouts: 0, cancels: 0, lockConflicts: 0, queueRejections: 0};
  const v2InventoryCache = new Map();
  const ajv = new Ajv({strict: false, allErrors: true, validateFormats: false});
  const validators = new WeakMap();
  const wsServer = new WebSocketServer({noServer: true, maxPayload});

  const invalidate = () => {
    inventoryVersion++;
    v2InventoryCache.clear();
  };

  const activeHandlers = editorId => {
    const map = new Map(localTools.map(tool => [tool.name, tool]));
    for (const editor of editors.values()) {
      if (!editor.compatibility.compatible || !editor.ws || editor.ws.readyState !== WebSocket.OPEN) continue;
      if (editorId !== undefined && editor.id !== editorId) continue;
      for (const tool of editor.tools) if (!map.has(tool.name)) map.set(tool.name, tool);
    }
    return [...map.values()];
  };

  const permissionSignature = permissions => [...new Set(permissions)].sort().join(',');

  const v2Inventory = (permissions, editorId) => {
    const scope = editorId === undefined ? '*' : editors.has(editorId) ? editorId : '?';
    const key = `${scope}|${inventoryVersion}|${permissionSignature(permissions)}`;
    if (!v2InventoryCache.has(key)) v2InventoryCache.set(key, buildV2Tools(activeHandlers(editorId), permissions, lang));
    return v2InventoryCache.get(key);
  };

  function validatorFor(spec) {
    let validate = validators.get(spec.inputSchema);
    if (validate === undefined) {
      try { validate = ajv.compile(spec.inputSchema ?? {type: 'object'}); } catch { validate = null; }
      validators.set(spec.inputSchema, validate);
    }
    return validate;
  }

  function validateActionArgs(target, spec, args) {
    if (!isObject(args)) return {ok: false, issues: [{instancePath: '', keyword: 'type', message: 'must be object'}]};
    if (!spec) return {ok: true};
    const validate = validatorFor(spec);
    if (!validate) return {ok: true};
    if (validate(args)) return {ok: true};
    return {ok: false, issues: (validate.errors ?? []).slice(0, 8).map(e => ({
      instancePath: e.instancePath || '/', keyword: e.keyword, message: e.message,
    }))};
  }

  const countCallsFor = editor => {
    let pending = 0;
    for (const call of calls.values()) if (call.editor === editor && !call.settled) pending++;
    return pending;
  };

  function editorSnapshot(editor, permissions) {
    const comp = editor.compatibility;
    const status = editorStatus(editor, calls);
    return {
      id: editor.id,
      status,
      mode: editor.mode ?? null, blockbenchVersion: editor.blockbenchVersion ?? null,
      compatible: comp.compatible,
      ...(plugin ? {buildId:plugin.buildId, pluginBuild:comp.pluginBuild, buildStatus:comp.code} : {}),
      relayVersion: VERSION,
      relayProtocol: PROTOCOL_VERSION,
      pluginVersion: comp.pluginVersion,
      pluginProtocol: comp.pluginProtocol,
      ...(comp.suggestion ? {suggestion: comp.suggestion} : {}),
      ...(comp.warning ? {warning: comp.warning} : {}),
      project: editor.project ?? null,
      toolCount: editor.tools.length,
      connectedAt: editor.connectedAt,
      lastPongAt: editor.lastPongAt,
      latencyMs: editor.latencyMs,
      pending: countCallsFor(editor),
      uncertainWrites: [...calls.values()].filter(call => call.editor === editor && call.abandoned).length,
      locks: [...editor.locks.values()].map(lock => ({
        project: lock.project, owner: lock.clientId, since: lock.startedAt, expiresAt: lock.expiresAt,
      })),
    };
  }

  function overallStatus() {
    const list = [...editors.values()];
    if (list.some(editor => editorStatus(editor, calls) === 'version_mismatch')) return 'version_mismatch';
    if (list.some(editor => editorStatus(editor, calls) === 'unresponsive')) return 'unresponsive';
    if (list.some(editor => editorStatus(editor, calls) === 'degraded')) return 'degraded';
    if (list.some(editor => editorStatus(editor, calls) === 'busy')) return 'busy';
    if (list.some(editor => editorStatus(editor, calls) === 'ready')) return 'ready';
    if (lastMismatch) return 'version_mismatch';
    if (lastAuthFailureAt) return 'authentication_failed';
    return 'disconnected';
  }

  function statusSnapshot(session, rawEditor) {
    const permissions = session?.permissions ?? ['read'];
    let list = [...editors.values()].filter(editor => editor.ws && editor.ws.readyState === WebSocket.OPEN);
    if (rawEditor) list = list.filter(editor => editor.id === rawEditor);
    const snapshots = list.map(editor => editorSnapshot(editor, permissions));
    const data = {
      ...(plugin ? {buildId:plugin.buildId} : {}),
      status: rawEditor ? (snapshots[0]?.status ?? 'disconnected') : overallStatus(),
      relayVersion: VERSION,
      protocolVersion: PROTOCOL_VERSION,
      apiVersion: API_VERSION,
      compatible: snapshots.length ? snapshots.every(editor => editor.compatible) : false,
      session: session ? {sessionId: session.id, clientId: session.clientId, permissions: [...session.permissions]} : null,
      editors: snapshots,
      clientCount: new Set([...mcpSessions.values()].map(s => s.clientId)).size,
      sessionCount: mcpSessions.size,
      toolCount: v2Inventory(permissions, rawEditor).length,
      pendingRequests: rawEditor ? (snapshots[0]?.pending ?? 0) + (snapshots[0]?.uncertainWrites ?? 0) : calls.size,
      runtimeVerified: false,
    };
    if (snapshots.length === 1) {
      const only = snapshots[0];
      Object.assign(data, {
        editorId: only.id, blockbenchVersion: only.blockbenchVersion, pluginVersion: only.pluginVersion, pluginProtocol: only.pluginProtocol, relayProtocol: only.relayProtocol,
        project: only.project, mode: only.mode,
      });
      if (plugin) Object.assign(data, {pluginBuild:only.pluginBuild, buildStatus:only.buildStatus});
      if (only.suggestion) data.suggestion = only.suggestion;
      if (only.warning) data.warning = only.warning;
    }
    if(lastDisconnect&&(!rawEditor||lastDisconnect.editorId===rawEditor))
      data.lastDisconnect={...lastDisconnect};
    if (!snapshots.length && lastMismatch && (!rawEditor || lastMismatch.editorId === rawEditor)) {
      Object.assign(data, {
        ...(plugin ? {pluginBuild:lastMismatch.pluginBuild, buildStatus:lastMismatch.code} : {}),
        status: 'version_mismatch', pluginVersion: lastMismatch.pluginVersion, pluginProtocol: lastMismatch.pluginProtocol,
        relayProtocol: PROTOCOL_VERSION, compatible: false, suggestion: lastMismatch.suggestion, editorId: lastMismatch.editorId,
      });
    }
    if (!snapshots.length && lastAuthFailureAt) data.lastAuthenticationFailureAt = lastAuthFailureAt;
    return data;
  }

  // ---- Public v2 built-ins -------------------------------------------------
  function checkKeys(args, allowed) {
    if (!isObject(args)) return false;
    return Object.keys(args).every(key => allowed.includes(key));
  }

  function handleCatalog(catalogAction, args, ctx) {
    const brief = bool(args.brief, false);
    const offset = nonNegative(args.offset, 0);
    const limit = positive(args.limit, 25, 100);
    const specs = activeHandlers(ctx.editor);
    const tools = v2Inventory(ctx.permissions, ctx.editor);
    if (catalogAction === 'list') {
      if (!checkKeys(args, ['category', 'query', 'offset', 'limit', 'brief', 'lang'])) return {env: failureEnvelope('INVALID_ARGUMENTS', 'Invalid catalog filter')};
      if (args.query !== undefined && (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 100)) {
        return {env: failureEnvelope('INVALID_ARGUMENTS', 'Invalid catalog query')};
      }
      const query = args.query?.trim().toLowerCase();
      const cats = V2_CATEGORIES.map(c => {
        const present = tools.filter(t => c.tools.includes(t.name));
        return {id: c.id, label: categoryLabel(c,args.lang??lang), title: c.title, count: present.length, tools: present.map(t => t.name)};
      });
      if (args.category === undefined && query === undefined) {
        if (!checkKeys(args, ['brief','lang'])) {
          return {env: failureEnvelope('INVALID_ARGUMENTS', 'Use category/query with offset and limit')};
        }
        return {env: null, data: {apiVersion: API_VERSION, total: tools.length, categories: brief ? cats.map(c => ({id: c.id, count: c.count})) : cats}};
      }
      if (args.category !== undefined && !V2_CATEGORIES.some(c => c.id === args.category)) {
        return {env: failureEnvelope('INVALID_ARGUMENTS', 'Unknown category')};
      }
      let filtered = args.lang ? tools.map(t => ({...t, description:descriptionFor(t.name, toolSpec(t.name).description,args.lang)})) : tools;
      if (args.category !== undefined) {
        const cat = V2_CATEGORIES.find(c => c.id === args.category);
        filtered = filtered.filter(t => cat.tools.includes(t.name));
      }
      if (query) {
        const catFor = name => V2_CATEGORIES.find(c => c.tools.includes(name));
        filtered = filtered.filter(t => {
          const cat = catFor(t.name);
          return `${t.name} ${t.description} ${cat?.label ?? ''} ${cat?categoryLabel(cat,args.lang??lang):''} ${cat?.title ?? ''}`.toLowerCase().includes(query);
        });
      }
      const page = filtered.slice(offset, offset + limit);
      return {env: null, data: {total: filtered.length, offset, nextOffset: offset + limit < filtered.length ? offset + limit : null,
        tools: page.map(t => brief ? t.name : {name: t.name, description: t.description, category: V2_CATEGORIES.find(c => c.tools.includes(t.name))?.id})}};
    }
    if (catalogAction === 'actions') {
      if (!checkKeys(args, ['tool', 'query', 'offset', 'limit', 'brief'])) return {env: failureEnvelope('INVALID_ARGUMENTS', 'Invalid actions filter')};
      if (args.tool === undefined) {
        if (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 100)
          return {env:failureEnvelope('INVALID_ARGUMENTS','Provide a tool or an action query')};
        const query=args.query.trim().toLowerCase(), rows=[];
        const inventory = new Set(specs.map(t=>t.name));
        for (const tool of tools) {
          for (const action of availableActions(tool.name,specs,ctx.permissions)) {
            const targets=(action.targets??[]).filter(t=>inventory.has(t));
            const rank=searchRank(tool.name,action.name,targets,query);
            if (rank) rows.push({rank,tool:tool.name,action:action.name,permission:action.permission});
          }
        }
        rows.sort((a,b)=>b.rank-a.rank);
        return {env:null,data:{total:rows.length,offset,nextOffset:offset+limit<rows.length?offset+limit:null,
          actions:rows.slice(offset,offset+limit).map(({tool,action,permission})=>
            brief?tool+'.'+action:{tool,action,permission})}};
      }
      if (typeof args.tool !== 'string' || !args.tool) return {env: failureEnvelope('INVALID_ARGUMENTS', 'actions requires tool')};
      const all = availableActions(args.tool, specs, ctx.permissions);
      if (!all.length && !PUBLIC_TOOL_NAMES.includes(args.tool)) return {env: failureEnvelope('UNKNOWN_TOOL', 'Unknown public tool: ' + args.tool)};
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const rows = all.filter(a => !q || `${a.name} ${a.description}`.toLowerCase().includes(q));
      const page = rows.slice(offset, offset + limit).map(a => brief ? a.name : ({name: a.name, description: a.description,
        permission: a.permission, ...(a.builtin ? {builtin: true} : {})}));
      return {env: null, data: {tool: args.tool, total: rows.length, offset, nextOffset: offset + limit < rows.length ? offset + limit : null, actions: page}};
    }
    if (catalogAction === 'describe') {
      if (!checkKeys(args, ['tool', 'action', 'brief'])) return {env: failureEnvelope('INVALID_ARGUMENTS', 'Invalid describe filter')};
      if (typeof args.tool !== 'string' || !args.tool) return {env: failureEnvelope('INVALID_ARGUMENTS', 'describe requires tool')};
      const base = tools.find(t => t.name === args.tool);
      if (!base) return {env: failureEnvelope('UNKNOWN_TOOL', 'Tool not available to this client: ' + args.tool)};
      const all = availableActions(args.tool, specs, ctx.permissions);
      const wanted = args.action;
      if (wanted !== undefined) {
        if (typeof wanted !== 'string') return {env: failureEnvelope('INVALID_ARGUMENTS', 'action must be a string')};
        const action = all.find(a => a.name === wanted);
        if (!action) return {env: failureEnvelope('UNKNOWN_ACTION', `Action not available: ${args.tool}.${wanted}`)};
        const meta = actionMeta(args.tool, wanted);
        const schemas = [];
        for (const target of meta?.targets ?? []) {
          const spec = specs.find(t => t.name === target);
          if (spec) schemas.push({target, schema: spec.inputSchema});
        }
        if (brief) return {env:null, data:{tool:args.tool, action:wanted, permission:action.permission,
          providers:schemas.map(({target,schema}) => ({target,required:schema.required ?? []}))}};
        return {env: null, data: {tool: args.tool, action: wanted, description: action.description || base.description,
          permission: action.permission, targets: schemas.map(s => s.target), schema: schemas}};
      }
      const names = all.map(a => a.name);
      return {env: null, data: {tool: args.tool, description: base.description, actions: names,
        ...(brief ? {} : {details: all.map(a => ({name: a.name, description: a.description, permission: a.permission}))})}};
    }
    if (catalogAction === 'coverage') {
      if (!checkKeys(args, ['brief'])) return {env: failureEnvelope('INVALID_ARGUMENTS', 'coverage takes no arguments')};
      const present = new Set(specs.map(t => t.name));
      return {env: null, data: {
        declaredPublicTools: V2_CATEGORIES.reduce((n, c) => n + c.tools.length, 0),
        currentActions: tools.reduce((n,t) => n + availableActions(t.name, present, ctx.permissions).length, 0),
        categories: V2_CATEGORIES.map(c => ({id: c.id, tools: c.tools.length})),
        currentPublicTools: tools.length, inventoryVersion, apiVersion: API_VERSION, protocolVersion: PROTOCOL_VERSION,
      }};
    }
    return {env: failureEnvelope('UNKNOWN_ACTION', 'Unknown catalog action: ' + catalogAction)};
  }

  async function handlePipeline(args, ctx, detail, fields, started) {
    const reject = (code, message, data) => ({env: failureEnvelope(code, message, {data})});
    if (ctx.pipelineDepth > 0) return reject('NESTED_PIPELINE', 'A pipeline step cannot start another pipeline');
    if (!checkKeys(args, ['steps', 'stopOnError'])) return reject('INVALID_ARGUMENTS', 'pipeline accepts steps and stopOnError only');
    if (!Array.isArray(args.steps) || args.steps.length < 1 || args.steps.length > 25) {
      return reject('INVALID_ARGUMENTS', 'pipeline.steps must be an array of 1..25 steps');
    }
    const stopOnError = bool(args.stopOnError, true);
    const publicNow = new Set(v2Inventory(ctx.permissions).map(tool => tool.name));
    const specsNow = activeHandlers();
    // Bind editor-backed steps before the first write. A reconnect with
    // the same editor id is a different socket, not a safe continuation.
    const bindings = new Map();
    const localNames = new Set(localTools.map(t => t.name));
    // Preflight every step's shape and availability before executing the first.
    for (let i = 0; i < args.steps.length; i++) {
      const step = args.steps[i];
      if (!isObject(step) || !checkKeys(step, ['tool', 'action', 'args', 'detail', 'fields', 'editor'])) {
        return reject('INVALID_ARGUMENTS', `Invalid pipeline step ${i}: only tool, action, args, detail, fields, editor are allowed`, {step: i});
      }
      if (typeof step.tool !== 'string' || !step.tool || typeof step.action !== 'string' || !step.action) {
        return reject('INVALID_ARGUMENTS', `Pipeline step ${i} requires string tool and action`, {step: i});
      }
      if (step.args !== undefined && !isObject(step.args)) return reject('INVALID_ARGUMENTS', `Pipeline step ${i} args must be an object`, {step: i});
      if (step.detail !== undefined && !DETAIL_LEVELS.includes(step.detail)) return reject('INVALID_ARGUMENTS', `Pipeline step ${i} has invalid detail`, {step: i});
      if (step.fields !== undefined && (!Array.isArray(step.fields) || step.fields.length > 64 || step.fields.some(f => typeof f !== 'string' || !f || f.length > 160))) {
        return reject('INVALID_ARGUMENTS', `Pipeline step ${i} has invalid fields`, {step: i});
      }
      if (step.editor !== undefined && (typeof step.editor !== 'string' || !step.editor || step.editor.length > 64)) return reject('INVALID_ARGUMENTS', `Pipeline step ${i} has invalid editor`, {step: i});
      if (!publicNow.has(step.tool)) {
        return reject(PUBLIC_TOOL_NAMES.includes(step.tool) ? 'PERMISSION_DENIED' : 'UNKNOWN_TOOL', `Pipeline step ${i}: tool is not available to this client: ${step.tool}`, {step: i});
      }
      const actions = availableActions(step.tool, specsNow, ctx.permissions);
      if (!actions.some(action => action.name === step.action)) {
        return reject(actionMeta(step.tool, step.action) ? 'ACTION_UNAVAILABLE' : 'UNKNOWN_ACTION', `Pipeline step ${i}: action is not available: ${step.tool}.${step.action}`, {step: i});
      }
      if (step.tool === 'mc_workflow' && step.action === 'pipeline') return reject('NESTED_PIPELINE', 'Nested pipelines are not allowed', {step: i});
      const selected = actions.find(a => a.name === step.action);
      const needsEditor = step.tool === 'mc_server_package' ||
        selected.targets?.some(name => !localNames.has(name));
      if (needsEditor) {
        const {editor, failure} = selectEditor({editor: step.editor ?? ctx.editor});
        if (failure) return reject(failure.code, failure.content[0].text, {step:i, message:failure.content[0].text});
        if (!editor.compatibility.compatible) return reject('VERSION_MISMATCH', 'Incompatible editor', {step:i});
        if (editor.unresponsive) return reject('EDITOR_UNRESPONSIVE', 'Editor is unresponsive', {step:i});
        if (!availableActions(step.tool, editor.tools, ctx.permissions).some(a => a.name === step.action)) {
          return reject('ACTION_UNAVAILABLE', 'Action unavailable in selected editor', {step:i});
        }
        bindings.set(i, editor);
      }
    }
    const results = [];
    const requestedSteps = fields?.some(field => field === 'steps' || field.startsWith('steps.'));
    const selectedResults = [];
    const aggregate = {created: 0, updated: 0, deleted: 0};
    const warnings = [];
    const images = [];
    let failedAt = null, firstFailure = null;
    const childDetail = detail === 'full' || detail === 'debug' ? detail : detail === 'minimal' ? 'minimal' : 'summary';
    for (let i = 0; i < args.steps.length; i++) {
      const step = args.steps[i];
      const bound = bindings.get(i);
      if (bound && (editors.get(bound.id) !== bound || bound.ws.readyState !== WebSocket.OPEN)) {
        failedAt ??= i;
        firstFailure ??= {code:'EDITOR_CHANGED', data:{message:'Editor connection changed before step ' + i}};
        break;
      }
      const raw = {action: step.action, args: step.args ?? {}, detail: step.detail ?? childDetail,
        ...(step.fields !== undefined ? {fields: step.fields} : {}),
        editor: bound?.id ?? step.editor ?? ctx.editor};
      if (ctx.signal?.aborted) {
        failedAt ??= i;
        firstFailure ??= {code: 'CANCELLED', data: {message: 'Pipeline cancelled before step ' + i}};
        break;
      }
      const result = await invokeV2(ctx.session, step.tool, raw, {signal: ctx.signal, pipelineDepth: ctx.pipelineDepth + 1});
      let env;
      try { env = JSON.parse(result.content.find(part => part.type === 'text').text); }
      catch { env = failureEnvelope('INVALID_STEP_RESPONSE', `Pipeline step ${i} returned no valid envelope`); }
      for (const part of result.content.filter(part => part.type !== 'text')) images.push(part);
      aggregate.created += env.changes?.created ?? 0;
      aggregate.updated += env.changes?.updated ?? 0;
      aggregate.deleted += env.changes?.deleted ?? 0;
      if (Array.isArray(env.warnings)) warnings.push(...env.warnings.map(w => `step ${i}: ${w}`));
      const explicit = step.detail !== undefined || Boolean(step.fields?.length);
      const includeData = explicit || requestedSteps || detail === 'full' || detail === 'debug';
      const stepChanges = env.changes;
      const entry = {tool: step.tool, action: step.action, ok: env.ok === true, code: env.code,
        ...(includeData ? {data: env.data === undefined ? null : env.data} : {}),
        ...(includeData && stepChanges ? {changes: stepChanges} : {}),
        ...(includeData && env.warnings?.length ? {warnings: env.warnings} : {})};
      results.push(entry);
      if (explicit) selectedResults.push({index:i, ...entry});
      if (!env.ok) {
        failedAt ??= i;
        firstFailure ??= env;
        // An uncertain mutation or lost bridge is not a recoverable step
        // error, even in best-effort mode. Never continue on another project.
        if (stopOnError || ['EDITOR_DISCONNECTED','EDITOR_CHANGED','EDITOR_UNRESPONSIVE','EDITOR_SEND_FAILED',
          'EDITOR_TIMEOUT','CANCELLED_OUTCOME_UNKNOWN','CANCELLED'].includes(env.code)) break;
      }
    }
    const includeSteps = detail === 'full' || detail === 'debug' || failedAt !== null || requestedSteps;
    let data = {total: args.steps.length, completed: results.filter(step => step.ok).length,
      failed: results.filter(step => !step.ok).length, skipped: args.steps.length - results.length};
    if (failedAt !== null) data.failedAt = failedAt;
    if (firstFailure && firstFailure.data?.message) data.error = firstFailure.data.message;
    if (includeSteps) data.steps = results;
    else if (selectedResults.length) data.steps = selectedResults;
    if (fields) data = selectFields(data, fields);
    const ok = failedAt === null;
    const env = {ok, code: ok ? 'OK' : (firstFailure?.code ?? 'PIPELINE_FAILED'), data, runtimeVerified: false};
    if (aggregate.created || aggregate.updated || aggregate.deleted) env.changes = aggregate;
    if (warnings.length) env.warnings = warnings;
    if (!ok && firstFailure?.data?.message) env.data.error = firstFailure.data.message;
    if (detail === 'debug') env.debug = {tool: 'mc_workflow', action: 'pipeline', durationMs: Date.now() - started, pipelineDepth: ctx.pipelineDepth};
    return {env, images};
  }

  function handleStatus(args, ctx, rawEditor) {
    if (!checkKeys(args, ['brief'])) return {env: failureEnvelope('INVALID_ARGUMENTS', 'Unknown status argument')};
    const data = statusSnapshot(ctx.session, rawEditor);
    if (args.brief === true) {
      const {status,relayVersion,pluginVersion,protocolVersion,editorId,compatible,pendingRequests,suggestion} = data;
      return {env:null, data:{status,relayVersion,pluginVersion,protocolVersion,editorId,compatible,pendingRequests,suggestion,
        ...(data.editors.length > 1 ? {editors:data.editors.map(({id,status,pluginVersion}) => ({id,status,pluginVersion}))} : {})}};
    }
    return {env:null,data};
  }

  async function handleServerBuiltin(tool, action, args, ctx, detail, fields, started) {
    const invalid = (message, data) => failureEnvelope('INVALID_ARGUMENTS', message, {data});
    const withSounds=(pack,scene)=>!scene?.sounds?.length||!pack||typeof pack!=='object'||Array.isArray(pack)||
      (pack.sounds!==undefined&&!Array.isArray(pack.sounds)) ? pack : {...pack,sounds:[...new Set([...(pack.sounds??[]),...scene.sounds])]};
    const project = data => {
      let out = data.scene&&detail!=='full'&&detail!=='debug'?{...data,scene:sceneSummary(data.scene)}:data;
      if(out.fx&&detail!=='full'&&detail!=='debug')out={...out,fx:fxSummary(out.fx)};
      if (detail === 'minimal' && tool === 'mc_server_package') out = {manifest: out.manifest,...(out.fx?{fx:out.fx}:{}), ...(out.scene?{scene:out.scene}:{}), ...(out.pack?{pack:{ok:out.pack.ok,counts:out.pack.counts}}:{}), files: out.files?.map(({target, bytes, sha256}) => ({target, bytes, sha256}))};
      if (fields) out = selectFields(out, fields);
      return out;
    };
    if (tool === 'mc_server_validate') {
      if (!checkKeys(args, ['manifest', 'models', 'filesBase64','combat','pack','scene','cast','fx'])) return invalid('Expected manifest, models, filesBase64, combat, scene, cast, fx or pack');
      const result = Object.keys(args).length===1 && args.pack!==undefined ? {ok:true,issues:[]} : validateHandoff(args);
      if(args.pack!==undefined){
        result.pack=validatePack(withSounds(args.pack,result.scene));
        if(!result.pack.ok){result.ok=false;result.issues.push('Resource pack check failed');}
      }
      if (result.ok !== true) {
        const env = failureEnvelope('VALIDATION_FAILED', 'Handoff, combat or resource pack did not validate', {data: project(result)});
        return env;
      }
      return {ok: true, code: 'OK', data: project(result), runtimeVerified: false};
    }
    if (tool === 'mc_server_feedback') {
      if(args.sync!==undefined){
        if(!checkKeys(args,['sync','reference']))return invalid('Use sync or receipt separately');
        const verbose=detail==='debug'||detail==='full'||fields?.length;
        // Keep the default feedback compact even for eight four-player rounds.
        const compact=({pairs,worstPair,...rest})=>({...rest,
          ...(pairs?{pairCount:pairs.length}:{}),
          ...(worstPair?{worstPair:{slots:worstPair.slots,p95Ms:worstPair.p95Ms,maxMs:worstPair.maxMs}}:{})});
        try{
          const stats=compareViews(args.sync,args.reference);
          if(!verbose&&stats.motion)delete stats.motion.byWindow;
          const data=verbose?stats:stats.results?{...stats,results:stats.results.map(compact)}:compact(stats);
          return {ok:true,code:'OK',data:project(data),runtimeVerified:false};
        }catch(e){
          const message=/^SYNC_[A-Z_]+$/.test(e.message)?e.message:'Invalid observer input';
          if(e.motion)return failureEnvelope('VALIDATION_FAILED',message,{data:{message,motion:e.motion,motionVerified:false}});
          if(!e.sync)return failureEnvelope('VALIDATION_FAILED',message);
          const data=verbose?e.sync:{round:e.sync.round??1,skew:e.sync.skew,pairs:e.sync.pairs
            .filter(p=>p.p95Ms>100||p.maxMs>250).map(({pair,p95Ms,maxMs})=>({pair,p95Ms,maxMs}))};
          // failureEnvelope replaces the message whenever data is supplied.
          return failureEnvelope('VALIDATION_FAILED',message,{data:{...project(data),message}});
        }
      }
      if (!checkKeys(args, ['receipt'])) return invalid('Expected receipt or sync');
      const result = feedbackFromReceipt({receipt: args.receipt});
      if (result.ok === false) return invalid('receipt must be an object', {data: project(result)});
      return {ok: true, code: 'OK', data: project(result), runtimeVerified: false};
    }
    if (tool === 'mc_server_package') {
      if (!checkKeys(args, ['profile','combat','pack','scene','cast','fx'])) return invalid('Expected profile, combat, scene, cast, fx or pack');
      const {combat,pack,scene,cast,fx,...editorArgs}=args;
      if(cast!==undefined&&scene===undefined)return invalid('cast requires scene');
      const audit=pack===undefined?undefined:validatePack(pack);
      if(audit&&!audit.ok)return failureEnvelope('VALIDATION_FAILED','Resource pack check failed',{data:{pack:audit}});
      const result = await invokeHandler('mc_export_engine_variants', {brief: false, ...editorArgs}, ctx);
      if (result.isError) return handlerToEnvelope(result, {tool, action, detail, fields, durationMs: Date.now() - started});
      let exported;
      try { exported = JSON.parse(result.content?.find(part => part.type === 'text')?.text); }
      catch { return failureEnvelope('INVALID_EDITOR_RESPONSE', 'Editor export did not return JSON'); }
      if (args.profile !== undefined && !['modelengine','bettermodel'].every(target =>
        exported?.variants?.find?.(v => v?.target === target)?.report?.compatibility?.usage === (args.profile?.usage ?? 'generic')))
        return failureEnvelope('EXPORT_REJECTED', 'Editor did not confirm the requested audit profile on both variants');
      if(args.profile?.adapt && !exported.variants.every(v=>v?.report?.adaptation))
        return failureEnvelope('EXPORT_REJECTED','Editor did not confirm per-engine adaptation');
      const packed = packageVariants(exported);
      if(audit)packed.pack=audit;
      if (!packed.ok) return failureEnvelope('EXPORT_REJECTED', 'Editor export is not a valid dual-engine handoff', {data: project(packed)});
      if(fx!==undefined){
        try{packed.fx=compileFX(fx,exported.variants.find(v=>v.target==='modelengine').model);}
        catch(e){return failureEnvelope('FX_REJECTED',e.message.slice(0,320));}
      }
      if(scene!==undefined){
        try{packed.scene=compileScene(scene,exported.variants.find(v=>v.target==='modelengine').model,packed.manifest,validatedCast(cast));}
        catch(e){return failureEnvelope('SCENE_REJECTED',e.message);}
        if(pack!==undefined&&packed.scene.sounds.length){
          packed.pack=validatePack(withSounds(pack,packed.scene));
          if(!packed.pack.ok)return failureEnvelope('VALIDATION_FAILED','Scene sounds missing',{data:{pack:packed.pack}});
        }
      }
      if(combat!==undefined){
        try{packed.combat=combatPreview(combat,Object.fromEntries(exported.variants.map(v=>[v.target,v.model])),packed.manifest);}
        catch(e){return failureEnvelope('COMBAT_REJECTED',e.message);}
      }
      const env = {ok: true, code: 'OK', data: project(packed), runtimeVerified: false};
      if (detail === 'debug') env.debug = {tool, action, durationMs: Date.now() - started, apiVersion: API_VERSION};
      return env;
    }
    return failureEnvelope('UNKNOWN_ACTION', 'Unknown Server helper action: ' + action);
  }

  function catalogBuiltin(tool, action, args, ctx, detail, rawEditor) {
    if (tool === 'mc_status' && action === 'status') return handleStatus(args, ctx, rawEditor);
    if (tool === 'mc_tool_catalog') return handleCatalog(action, args, ctx);
    return {env: failureEnvelope('UNKNOWN_ACTION', `Unknown built-in action: ${tool}.${action}`)};
  }

  // ---- Editor selection and call lifecycle --------------------------------
  const openEditors = () => [...editors.values()].filter(e => e.ws?.readyState === WebSocket.OPEN);

  function selectEditor(ctx) {
    if (ctx.editor !== undefined) {
      const editor = editors.get(ctx.editor);
      if (!editor) return {failure: fail(`Unknown editor: ${ctx.editor}. Connected editors: ${openEditors().map(e => e.id).join(', ') || 'none'}`, 'UNKNOWN_EDITOR')};
      return {editor};
    }
    const open = openEditors();
    const compatible = open.filter(e => e.compatibility.compatible);
    if (!compatible.length) {
      const bad = open.find(e => !e.compatibility.compatible);
      if (bad) return {failure: fail(`Version mismatch: relay ${VERSION}, plugin ${bad.compatibility.pluginVersion}. ${bad.compatibility.suggestion}`, 'VERSION_MISMATCH')};
      if (lastMismatch) return {failure: fail(`Version mismatch: relay ${VERSION}, plugin ${lastMismatch.pluginVersion}. ${lastMismatch.suggestion}`, 'VERSION_MISMATCH')};
      return {failure: fail('Blockbench disconnected. Load the plugin, then Tools → Connect Minecraft MCP.', 'EDITOR_DISCONNECTED')};
    }
    if (compatible.length > 1) {
      return {failure: fail(`Multiple editors are connected (${compatible.map(e => e.id).join(', ')}). Pass editor:"<id>" to choose one.`, 'EDITOR_REQUIRED')};
    }
    return {editor: compatible[0]};
  }

  function releaseLock(call) {
    const editor = call.editor;
    if (!call.lockKey || !editor) return;
    const lock = editor.locks.get(call.lockKey);
    if (lock && lock.requestId === call.id) editor.locks.delete(call.lockKey);
    call.lockKey = null;
  }

  function cleanupCall(call) {
    if (call.timer) { clearTimeout(call.timer); call.timer = null; }
    if (call.abortCleanup) { call.abortCleanup(); call.abortCleanup = null; }
    releaseLock(call);
    calls.delete(call.id);
  }

  function recordFailure(editor) {
    const c = editor.circuit;
    c.failures++;
    c.probeInFlight = false;
    if (c.failures >= failureThreshold) c.openUntil = Date.now() + circuitCooldownMs;
  }
  function recordSuccess(editor) {
    const c = editor.circuit;
    c.failures = 0; c.openUntil = 0; c.probeInFlight = false;
    editor.lastSuccessAt = Date.now();
  }

  // The caller can stop waiting before the editor has stopped working.
  // Notify the original socket once and keep exclusive ownership of an
  // uncertain write until its result, disconnect or post-interruption TTL.
  function interruptCall(call, code, message) {
    if (calls.get(call.id) !== call || call.settled) return;
    call.settled = true;
    if (call.timer) { clearTimeout(call.timer); call.timer = null; }
    if (call.abortCleanup) { call.abortCleanup(); call.abortCleanup = null; }
    if (call.probe) call.editor.circuit.probeInFlight = false;
    if (code === 'EDITOR_TIMEOUT') {
      stats.timeouts++;
      recordFailure(call.editor);
    } else if (code.startsWith('CANCELLED')) stats.cancels++;
    try {
      if (call.ws.readyState === WebSocket.OPEN) call.ws.send(JSON.stringify({type: 'cancel', id: call.id}));
    } catch { /* disconnected: do not replay */ }
    call.resolve(fail(message, code));
    if (!call.mutating) { cleanupCall(call); return; }
    call.abandoned = true;
    call.expireAt = Date.now() + lockTtlMs;
    const lock = call.editor.locks.get(call.lockKey);
    if (lock?.requestId === call.id) lock.expiresAt = call.expireAt;
    call.timer = setTimeout(() => {
      if (calls.get(call.id) === call) cleanupCall(call);
    }, lockTtlMs);
    call.timer.unref?.();
  }

  function cancelCall(call) {
    if (call.mutating) interruptCall(call, 'CANCELLED_OUTCOME_UNKNOWN',
      'Request cancelled; the editor may still be executing this write. Inspect project state before retrying.');
    else interruptCall(call, 'CANCELLED', 'Request cancelled.');
  }

  function settleCall(call, result) {
    if (call.timer) { clearTimeout(call.timer); call.timer = null; }
    if (call.abortCleanup) { call.abortCleanup(); call.abortCleanup = null; }
    if (calls.get(call.id) === call) calls.delete(call.id);
    releaseLock(call);
    if (!call.settled) {
      call.settled = true;
      if (result && !result.isError) recordSuccess(call.editor);
      else if (result && result.isError) {
        // A valid tool-level error still proves the editor processed the call.
        if (result.code !== 'EDITOR_TIMEOUT' && result.code !== 'EDITOR_UNRESPONSIVE') recordSuccess(call.editor);
      }
      call.resolve(result);
    }
    // A late result releases only its own lock. It cannot close a newer breaker.
  }

  function failPendingForEditor(editor, message, code) {
    for (const call of [...calls.values()]) {
      if (call.editor !== editor) continue;
      if (call.recoverable&&!call.settled&&!closing) {
        // Only an authenticated reply carrying the original opaque request ID
        // can finish this write. No call is ever reissued on the new socket.
        call.recovering=true;
        clearTimeout(call.timer);
        call.timer=setTimeout(()=>{
          if(calls.get(call.id)!==call||call.settled)return;
          stats.unconfirmedRepairs++;
          call.settled=true;
          cleanupCall(call);
          call.resolve(fail('Repair outcome unknown after disconnect. Inspect the original project before retrying.','EDITOR_DISCONNECTED'));
        },Math.max(0,Math.min(4000,call.startedAt+call.timeoutMs-Date.now())));
        call.timer.unref?.();
        continue;
      }
      if (!call.settled) {
        call.settled = true;
        if (call.timer) { clearTimeout(call.timer); call.timer = null; }
        call.resolve(fail(message, code));
      }
      cleanupCall(call);
    }
    editor.locks.clear();
  }

  function settleUnresponsive(editor) {
    for (const call of calls.values()) {
      if (call.editor === editor) interruptCall(call, 'EDITOR_UNRESPONSIVE',
        'Editor is unresponsive; the operation outcome is unknown. Check Blockbench before retrying.');
    }
  }

  function markUnresponsive(editor) {
    if (!editor || editor.unresponsive || editor.ws?.readyState !== WebSocket.OPEN) return;
    editor.unresponsive = true;
    editor.pongOutstanding = false;
    if (editor.pongTimer) { clearTimeout(editor.pongTimer); editor.pongTimer = null; }
    settleUnresponsive(editor);
    if (editor.staleTimer) clearTimeout(editor.staleTimer);
    editor.staleTimer = setTimeout(() => {
      if (editor.unresponsive && editor.ws?.readyState === WebSocket.OPEN) {
        try { editor.ws.close(1011, 'Editor unresponsive'); } catch {}
        try { editor.ws.terminate(); } catch {}
      }
    }, staleAfterMs);
    editor.staleTimer.unref?.();
  }

  function pingEditor(editor) {
    if (closing || !editor.heartbeatEnabled || editor.ws?.readyState !== WebSocket.OPEN) return;
    if (editor.unresponsive) return;
    if (editor.pongOutstanding) return;
    const now = Date.now();
    editor.pingNonce = randomUUID();
    editor.pingSentAt = now;
    editor.pongOutstanding = true;
    try { editor.ws.send(JSON.stringify({type: 'ping', nonce: editor.pingNonce, sentAt: now})); }
    catch { markUnresponsive(editor); return; }
    editor.pongTimer = setTimeout(() => markUnresponsive(editor), pongTimeoutMs);
    editor.pongTimer.unref?.();
  }

  function startHeartbeat(editor) {
    if (editor.compatibility.warning === 'protocol_unadvertised') {
      editor.heartbeatEnabled = false;
      return;
    }
    editor.heartbeatEnabled = true;
    editor.lastPongAt = Date.now();
    editor.heartbeatTimer = setInterval(() => pingEditor(editor), heartbeatIntervalMs);
    editor.heartbeatTimer.unref?.();
  }

  function cleanupEditor(editor, reasonCode) {
    if (editor.heartbeatTimer) clearInterval(editor.heartbeatTimer);
    if (editor.pongTimer) clearTimeout(editor.pongTimer);
    if (editor.staleTimer) clearTimeout(editor.staleTimer);
    editor.heartbeatTimer = editor.pongTimer = editor.staleTimer = null;
    if (editors.get(editor.id) === editor) editors.delete(editor.id);
    editorSockets.delete(editor.ws);
    if (!editor.compatibility.compatible) {
      lastMismatch = {
        editorId: editor.id, relayVersion: VERSION, pluginVersion: editor.compatibility.pluginVersion,
        pluginProtocol: editor.compatibility.pluginProtocol, relayProtocol: PROTOCOL_VERSION,
        code:editor.compatibility.code, pluginBuild:editor.compatibility.pluginBuild,
        compatible: false, suggestion: editor.compatibility.suggestion, at: Date.now(),
      };
    }
    if(!closing&&editor.compatibility.compatible)lastDisconnect={
      editorId:editor.id,at:Date.now(),code:reasonCode,pending:countCallsFor(editor),
      cause:editor.unresponsive?'unresponsive':reasonCode===4001?'replaced':reasonCode===1006?'transport_lost':'socket_closed'};
    failPendingForEditor(editor, 'Blockbench disconnected during execution; inspect state before retrying.', 'EDITOR_DISCONNECTED');
    editor.locks.clear();
    invalidate();
  }

  async function callEditorTool(name, args, ctx) {
    if (!isObject(args)) return fail('Arguments must be an object', 'INVALID_ARGUMENTS');
    const selected = selectEditor(ctx);
    if (selected.failure) return selected.failure;
    const editor = selected.editor;
    if (!editor.compatibility.compatible) {
      return fail(`Version mismatch: relay ${VERSION}, plugin ${editor.compatibility.pluginVersion}. ${editor.compatibility.suggestion}`, 'VERSION_MISMATCH');
    }
    if (editor.ws.readyState !== WebSocket.OPEN) return fail('Blockbench disconnected. Load the plugin, then Tools → Connect Minecraft MCP.', 'EDITOR_DISCONNECTED');
    if (editor.unresponsive) return fail('Editor is unresponsive; the operation outcome is unknown. Check Blockbench before retrying.', 'EDITOR_UNRESPONSIVE');
    const circuit = editor.circuit;
    const now = Date.now();
    let probe = false;
    if (circuit.openUntil > 0) {
      if (now < circuit.openUntil) return fail('Editor is temporarily unavailable after repeated failures (circuit open). Inspect its state before retrying.', 'CIRCUIT_OPEN');
      if (circuit.probeInFlight) return fail('Editor circuit is half-open; wait for the probe call to finish.', 'CIRCUIT_OPEN');
      probe = true;
    }
    const spec = editor.toolMap.get(name) ?? activeHandlers().find(tool => tool.name === name);
    if (!spec || !editor.toolMap.has(name)) {
      return fail(`Action unavailable: editor ${editor.id} does not provide ${name}`, 'ACTION_UNAVAILABLE');
    }
    if (!hasPermissions(ctx.permissions ?? [], handlerPermissions(name, spec))) return fail('Permission denied for ' + name, 'PERMISSION_DENIED');
    if (calls.size >= maxPending) { stats.queueRejections++; return fail('Too many outstanding requests', 'QUEUE_FULL'); }
    if (ctx.signal?.aborted) { return fail('Request cancelled before execution.', 'CANCELLED'); }
    const need = handlerPermissions(name, spec);
    const mutating = need.includes('edit') || need.includes('advanced');
    const id = randomUUID();
    const projectKey = editor.project?.uuid ?? editor.project?.name ?? 'untitled';
    const lockKey = `${editor.id}\u0000${projectKey}`;
    if(mutating&&[...calls.values()].some(c=>c.recovering&&c.editor.id===editor.id))
      return fail('Waiting for an interrupted repair receipt. Inspect status before editing.', 'PROJECT_LOCKED');
    if (mutating) {
      let lock = editor.locks.get(lockKey);
      if (lock && lock.expiresAt <= now) {
        const previous = calls.get(lock.requestId);
        if (!previous || previous.abandoned) {
          if (previous) cleanupCall(previous);
          else editor.locks.delete(lockKey);
          lock = null;
        }
      }
      if (lock) {
        stats.lockConflicts++;
        return fail(`Project is locked by client ${lock.clientId} (since ${new Date(lock.startedAt).toISOString()}). Retry after it finishes or the lock expires.`, 'PROJECT_LOCKED',
          {lock: {project: lock.project, owner: lock.clientId, since: lock.startedAt, expiresAt: lock.expiresAt}});
      }
    }
    if (probe) circuit.probeInFlight = true;
    const timeoutMs = ctx.timeoutMs ?? timeouts.edit;
    return await new Promise(resolve => {
      const call = {
        id, editor, ws: editor.ws, sessionId: ctx.sessionId ?? null, clientId: ctx.clientId ?? 'unknown',
        target: name, action: ctx.action, tool: ctx.tool, mutating, lockKey: mutating ? lockKey : null,
        startedAt: now, settled: false, abandoned: false, timer: null, abortCleanup: null, resolve,
        recoverable:editor.repairReceipts&&name==='mc2_model_repair'&&args.commit===true,
        timeoutMs, probe,
      };
      if (mutating) {
        editor.locks.set(lockKey, {project: projectKey, owner: ctx.clientId ?? 'unknown', clientId: ctx.clientId ?? 'unknown',
          sessionId: ctx.sessionId ?? null, requestId: id, target: name, startedAt: now, expiresAt: now + timeoutMs + lockTtlMs});
      }
      calls.set(id, call);
      call.timer = setTimeout(() => interruptCall(call, 'EDITOR_TIMEOUT',
        'Tool response timed out. The editor may still be executing; inspect its state before retrying.'), timeoutMs);
      call.timer.unref?.();
      if (ctx.signal) {
        const onAbort = () => cancelCall(call);
        if (ctx.signal.aborted) { cancelCall(call); return; }
        ctx.signal.addEventListener('abort', onAbort, {once: true});
        call.abortCleanup = () => ctx.signal.removeEventListener('abort', onAbort);
      }
      try {
        editor.ws.send(JSON.stringify({type: 'call', id, name, arguments: args, timeoutMs, deadlineAt: now + timeoutMs}));
      } catch {
        cleanupCall(call);
        recordFailure(editor);
        call.settled = true;
        resolve(fail('Bridge send failed; operation outcome is unknown. Inspect the editor before retrying.', 'EDITOR_SEND_FAILED'));
      }
    });
  }

  // ---- Private handler dispatch ---------------------------------------------
  function selectTargetSpec(name) {
    return activeHandlers().find(tool => tool.name === name) ?? null;
  }

  async function invokeHandler(name, args, ctx) {
    const spec = activeHandlers(ctx.editor).find(t => t.name === name);
    if (!spec) return fail('Handler unavailable: ' + name, 'ACTION_UNAVAILABLE');
    if (!hasPermissions(ctx.permissions ?? [], handlerPermissions(name, spec))) return fail('Permission denied for ' + name, 'PERMISSION_DENIED');
    if (name === preflightTool.name && link) {
      const exporter = selectTargetSpec('mc_export_engine_variants');
      const preview = exporter?.inputSchema?.properties?.brief?.type === 'boolean'
        ? () => invokeHandler(exporter.name, {brief: true, remap_uv: true}, {...ctx, permissions: ALL_PERMISSIONS, internal: true})
        : null;
      return link.call(args ?? {}, preview);
    }
    if (ysmTools.some(tool => tool.name === name) || (inbox && name === inboxTool.name)) return callYsm(name, args, inbox);
    return callEditorTool(name, args, ctx);
  }

  async function invokeV2(session, name, rawArgs, extra) {
    const started = Date.now();
    const permissions = session.permissions;
    const ctx = {sessionId: session.id, clientId: session.clientId, permissions, session, editor: session.editor, signal: extra?.signal,
      pipelineDepth: Number.isInteger(extra?.pipelineDepth) ? extra.pipelineDepth : 0};
    const makeFailure = (code, message, data) => mcpResult(failureEnvelope(code, message, {data, tool: name, detail: 'summary'}));
    if (!isObject(rawArgs)) return makeFailure('INVALID_ARGUMENTS', 'Arguments must be an object');
    if (Object.keys(rawArgs).some(key => !['action', 'args', 'detail', 'fields', 'editor'].includes(key))) {
      return makeFailure('INVALID_ARGUMENTS', 'Only action, args, detail, fields and editor are accepted at the top level');
    }
    if (typeof rawArgs.action !== 'string' || !rawArgs.action) return makeFailure('INVALID_ARGUMENTS', 'action is required');
    const detail = rawArgs.detail ?? 'summary';
    if (!DETAIL_LEVELS.includes(detail)) return makeFailure('INVALID_ARGUMENTS', 'detail must be minimal, summary, full or debug');
    let fields;
    if (rawArgs.fields !== undefined) {
      if (!Array.isArray(rawArgs.fields) || rawArgs.fields.length > 64 || rawArgs.fields.some(f => typeof f !== 'string' || !f || f.length > 160)) {
        return makeFailure('INVALID_ARGUMENTS', 'fields must be an array of dot-path strings');
      }
      fields = rawArgs.fields;
    }
    if (rawArgs.editor !== undefined && (typeof rawArgs.editor !== 'string' || !rawArgs.editor || rawArgs.editor.length > 64)) {
      return makeFailure('INVALID_ARGUMENTS', 'editor must be an editor id string');
    }
    if (rawArgs.editor !== undefined) ctx.editor = rawArgs.editor;
    const args = rawArgs.args ?? {};
    if (!isObject(args)) return makeFailure('INVALID_ARGUMENTS', 'args must be an object');
    const tools = v2Inventory(permissions);
    const publicTool = tools.find(t => t.name === name);
    if (!publicTool) {
      if (!PUBLIC_TOOL_NAMES.includes(name) && !tools.some(t => t.name === name)) return makeFailure('UNKNOWN_TOOL', 'Unknown public tool: ' + name);
      return makeFailure('PERMISSION_DENIED', 'Tool is not available to this client: ' + name);
    }
    const action = actionMeta(name, rawArgs.action);
    if (!action) return makeFailure('UNKNOWN_ACTION', `Unknown action: ${name}.${rawArgs.action}`);
    const actions = availableActions(name, activeHandlers(), permissions);
    const allowedAction = actions.find(item => item.name === rawArgs.action);
    if (allowedAction?.builtin) {
      if (name === 'mc_workflow' && rawArgs.action === 'pipeline') {
        const result = await handlePipeline(args, ctx, detail, fields, started);
        if (result.env) return mcpResult(result.env, result.images ?? []);
      }
      if (['mc_server_package', 'mc_server_validate', 'mc_server_feedback'].includes(name)) {
        return mcpResult(await handleServerBuiltin(name, rawArgs.action, args, ctx, detail, fields, started));
      }
      const result = catalogBuiltin(name, rawArgs.action, args, ctx, detail, ctx.editor);
      if (result.env) return mcpResult(result.env);
      let data = result.data;
      if (detail === 'minimal' && !fields?.length) data = {status: data.status, ...(data.apiVersion ? {apiVersion: data.apiVersion} : {}), ...(data.total !== undefined ? {total: data.total} : {})};
      if (fields) data = selectFields(data, fields);
      const env = {ok: true, code: 'OK', data, runtimeVerified: false};
      if (detail === 'debug') env.debug = {tool: name, action: rawArgs.action, durationMs: Date.now() - started, apiVersion: API_VERSION};
      return mcpResult(env);
    }
    if (!allowedAction) {
      const targetAvailable = action.targets.some(selectTargetSpec);
      if (!targetAvailable) return makeFailure('ACTION_UNAVAILABLE', `Action is not available in the connected editor: ${name}.${rawArgs.action}`);
      return makeFailure('PERMISSION_DENIED', 'Permission denied for action ' + name + '.' + rawArgs.action);
    }
    const specs = activeHandlers(ctx.editor);
    if (ctx.editor !== undefined && !action.targets?.some(name => specs.some(s => s.name === name))) {
      const selected = selectEditor(ctx);
      if (selected.failure) return mcpResult(handlerToEnvelope(selected.failure));
      if (!selected.editor.compatibility.compatible) return makeFailure('VERSION_MISMATCH', selected.editor.compatibility.suggestion);
      return makeFailure('ACTION_UNAVAILABLE', 'Action is not available in the selected window');
    }
    let target;
    if (action.unified) {
      target = chooseTarget(action, args, specs, (spec,clean) => validateActionArgs(spec.name,spec,clean).ok);
      if (!target) return makeFailure('INVALID_ARGUMENTS', `Arguments do not match any provider for ${name}.${rawArgs.action}; try args.provider`);
    } else target = action.targets?.[0];
    const targetSpec = specs.find(spec => spec.name === target);
    if (!targetSpec) return makeFailure('ACTION_UNAVAILABLE', `Underlying tool is not available: ${target}`);
    const callArgs = {...args};
    if (action.unified) delete callArgs.provider;
    if (targetSpec.inputSchema?.properties?.brief?.type === 'boolean' && callArgs.brief === undefined) {
      const keepFull = callArgs.download === true || callArgs.include_model === true;
      callArgs.brief = (detail === 'full' || detail === 'debug' || keepFull) ? false : true;
    }
    const validation = validateActionArgs(target, targetSpec, callArgs);
    if (!validation.ok) {
      const env = failureEnvelope('INVALID_ARGUMENTS', `Invalid arguments for ${name}.${rawArgs.action} (${target})`, {data: {issues: validation.issues}, tool: name, action: rawArgs.action, detail});
      return mcpResult(env);
    }
    const toolCategory = V2_CATEGORIES.find(category => category.tools.includes(name))?.id;
    const heavy = Boolean(action.internal) || ['io', 'server', 'ysm'].includes(toolCategory) || name === 'mc_model_batch';
    const tierName = heavy ? 'heavy' : (allowedAction.permission?.includes('edit') ? 'edit' : 'read');
    const subCtx = {...ctx, tool: name, action: rawArgs.action, detail, tier: tierName, timeoutMs: timeouts[tierName]};
    const warnings = [];
    if (selectEditor(subCtx).editor && !selectEditor(subCtx).editor.heartbeatEnabled) warnings.push('editor_responsiveness_unverified');
    const result = await invokeHandler(target, callArgs, subCtx);
    let env = handlerToEnvelope(result, {tool: name, action: rawArgs.action, target, detail, fields, durationMs: Date.now() - started, extraWarnings: warnings});
    const images = (result.content ?? []).filter(part => part.type !== 'text');
    return mcpResult(env, images);
  }

  // ---- Stateful Streamable HTTP MCP sessions -------------------------------
  function parseEndpoint(rawUrl) {
    const url = new URL(rawUrl ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;
    const editor = typeof url.searchParams.get('editor') === 'string' && url.searchParams.get('editor') ? url.searchParams.get('editor').slice(0, 64) : undefined;
    if (pathname === '/mcp' || pathname === '/mcp/v2') return {editor};
    return null;
  }

  function makeMcpServer(session) {
    const server = new Server({name: 'minecraft-blockbench-mcp', version: VERSION}, {capabilities: {tools: {}}});
    server.setRequestHandler(ListToolsRequestSchema, async () => {
      return {tools: v2Inventory(session.permissions, session.editor)};
    });
    server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
      stats.requests++;
      if (session.closed || closing) {
        const text = 'MCP session is closed';
        return mcpResult(failureEnvelope('SESSION_CLOSED', text));
      }
      session.lastSeen = Date.now();
      return invokeV2(session, request.params.name, request.params.arguments ?? {}, extra);
    });
    return server;
  }

  function closeSession(session, reason) {
    if (!session || session.closed) return;
    session.closed = true;
    mcpSessions.delete(session.id);
    for (const call of [...calls.values()]) {
      if (call.sessionId !== session.id) continue;
      cancelCall(call);
    }
  }

  async function readBody(req, limit) {
    const length = Number(req.headers['content-length']);
    if (Number.isFinite(length) && length > limit) {
      req.resume();
      throw Object.assign(new Error('Request body too large'), {status: 413});
    }
    return await new Promise((resolve, reject) => {
      const chunks = []; let size = 0; let failed = false;
      req.on('data', chunk => {
        if (failed) return;
        size += chunk.length;
        if (size > limit) { failed = true; reject(Object.assign(new Error('Request body too large'), {status: 413})); req.resume(); return; }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (failed) return;
        if (!size) { resolve(undefined); return; }
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(Object.assign(new Error('Invalid JSON body'), {status: 400})); }
      });
      req.on('error', reject);
    });
  }

  const isInitialize = body => isObject(body) && body.method === 'initialize';

  async function handleMcp(req, res, endpoint, client) {
    let body;
    if (req.method === 'POST') {
      try { body = await readBody(req, 48 * 1024 * 1024); }
      catch (error) {
        res.writeHead(error.status ?? 400, {'Content-Type': 'application/json'}).end(JSON.stringify({jsonrpc: '2.0', error: {code: -32600, message: error.message}, id: null}));
        return;
      }
    }
    const sid = req.headers['mcp-session-id'];
    const sessionHeader = Array.isArray(sid) ? sid[0] : sid;
    let session;
    if (req.method === 'POST' && !sessionHeader && isInitialize(body)) {
      if (mcpSessions.size >= maxSessions) { res.writeHead(503).end('Too many MCP sessions'); return; }
      const id = randomUUID();
      let transport;
      let server;
      session = {
        id, clientId: client.id, permissions: [...client.permissions],
        createdAt: Date.now(), lastSeen: Date.now(), editor: endpoint.editor, requestEditor: endpoint.editor,
        clientInfo: body?.params?.clientInfo ?? null, closed: false, transport: null, server: null,
      };
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => id, enableJsonResponse: true, maxRequestBodySize: 48 * 1024 * 1024,
        onsessioninitialized: initializedId => { mcpSessions.set(initializedId, session); },
      });
      server = makeMcpServer(session);
      session.transport = transport; session.server = server;
      transport.onclose = () => { if (!session.closed) closeSession(session, 'transport closed'); };
      mcpSessions.set(id, session);
      try {
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
      } catch (error) {
        closeSession(session, 'initialize failed');
        try { await server.close(); } catch {}
        if (!res.headersSent) res.writeHead(500).end('MCP initialization failed');
      }
      return;
    }
    if (!sessionHeader) {
      res.writeHead(400, {'Content-Type': 'application/json'}).end(JSON.stringify({jsonrpc: '2.0', error: {code: -32000, message: 'Missing Mcp-Session-Id; send an initialize request first'}, id: null}));
      return;
    }
    session = mcpSessions.get(sessionHeader);
    if (!session) { res.writeHead(404, {'Content-Type': 'application/json'}).end(JSON.stringify({jsonrpc: '2.0', error: {code: -32001, message: 'Unknown or expired MCP session'}, id: null})); return; }
    if (session.clientId !== client.id) { res.writeHead(403).end('Session does not belong to this client'); return; }
    session.lastSeen = Date.now();
    session.editor = endpoint.editor ?? session.editor;
    try {
      if (req.method === 'POST') await session.transport.handleRequest(req, res, body);
      else if (req.method === 'GET') await session.transport.handleRequest(req, res);
      else if (req.method === 'DELETE') {
        await session.transport.handleRequest(req, res);
        closeSession(session, 'client deleted session');
        try { await session.server.close(); } catch {}
      } else res.writeHead(405, {Allow: 'POST, GET, DELETE'}).end();
    } catch (error) {
      if (!res.headersSent) res.writeHead(500).end('MCP request failed');
    }
  }

  // ---- HTTP + WebSocket server --------------------------------------------
  const housekeeping = setInterval(() => {
    const now = Date.now();
    for (const session of [...mcpSessions.values()]) {
      if (now - session.lastSeen > sessionTtlMs) {
        closeSession(session, 'session expired');
        try { session.transport?.close(); } catch {}
        try { void session.server?.close(); } catch {}
      }
    }
    for (const call of [...calls.values()]) {
      if (call.abandoned && call.expireAt && now > call.expireAt) cleanupCall(call);
    }
  }, Math.min(1000, Math.max(50, Math.floor(Math.min(heartbeatIntervalMs, pongTimeoutMs) / 2))));
  housekeeping.unref?.();

  const app = http.createServer(async (req, res) => {
    const host = req.headers.host || '';
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host)) { res.writeHead(403).end(); return; }
    if (!trustedOrigin(req.headers.origin)) { res.writeHead(403).end(); return; }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/minecraft_blockbench_mcp.js' && req.method === 'GET' && plugin) {
      try { const code = plugin.bytes; res.writeHead(200, {'Content-Type': 'application/javascript', 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Cache-Control': 'no-store'}).end(code); }
      catch { res.writeHead(404).end(); }
      return;
    }
    if (url.pathname === '/health' && req.method === 'GET') {
      const base = {service: 'Minecraft Blockbench MCP', ok: true, version: VERSION, protocolVersion: PROTOCOL_VERSION};
      if (process.env.BLOCKBENCH_HEALTH_DETAIL === '1') base.status = overallStatus();
      res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(base)); return;
    }
    if (url.pathname === '/relay-info' && req.method === 'GET') {
      const client = authenticate(req);
      if (!client) { stats.authFailures++; lastAuthFailureAt = Date.now(); res.writeHead(401, {'WWW-Authenticate': 'Bearer realm="minecraft-blockbench-mcp"'}).end(); return; }
      res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({
        service: 'Minecraft Blockbench MCP', version: VERSION, protocolVersion: PROTOCOL_VERSION, apiVersion: API_VERSION,
        buildId:plugin?.buildId, status: overallStatus(), clientId: client.id, editorCount: [...editors.values()].filter(e => e.ws?.readyState === WebSocket.OPEN).length,
        sessionCount: mcpSessions.size,
      })); return;
    }
    const endpoint = parseEndpoint(req.url);
    if (!endpoint) { res.writeHead(404).end(); return; }
    const client = authenticate(req);
    if (!client) {
      stats.authFailures++; lastAuthFailureAt = Date.now();
      res.writeHead(401, {'WWW-Authenticate': 'Bearer realm="minecraft-blockbench-mcp"'}).end(); return;
    }
    if (req.method === 'POST' && !(Number(req.headers['content-length']) > 48 * 1024 * 1024)) {
      // Session validation and body parsing happen in handleMcp; non-POST
      // requests (GET/DELETE) are supported for stateful sessions there.
      const headerEditor = req.headers['x-mc-editor'];
      if (typeof headerEditor === 'string' && headerEditor && !endpoint.editor) endpoint.editor = headerEditor.slice(0, 64);
    }
    await handleMcp(req, res, endpoint, client);
  });

  app.on('upgrade', (req, socket, head) => {
    const host = req.headers.host || '';
    if (req.url !== '/bridge' || !/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host) || !trustedOrigin(req.headers.origin)) { socket.destroy(); return; }
    wsServer.handleUpgrade(req, socket, head, ws => {
      let editor = null;
      let authenticated = false;
      const timer = setTimeout(() => ws.close(1008, 'Authentication timeout'), 5000);
      ws.on('error', () => {});
      ws.on('message', raw => {
        let data;
        try { data = JSON.parse(raw.toString()); } catch { ws.close(1008, 'Invalid JSON'); return; }
        if (!isObject(data)) { ws.close(1008, 'Expected message object'); return; }
        if (!authenticated) {
          if (data.type !== 'hello' || typeof data.token !== 'string') { ws.close(1008, 'Authentication failed'); return; }
          const matching = authEntries.find(entry => {
            const hash = Buffer.from(tokenFingerprint(data.token), 'hex');
            return timingSafeEqual(hash, Buffer.from(entry.hash, 'hex'));
          });
          if (!matching) { stats.authFailures++; lastAuthFailureAt = Date.now(); ws.close(1008, 'Authentication failed'); return; }
          const catalogue = ListToolsResultSchema.safeParse({tools: data.tools});
          if (!catalogue.success || catalogue.data.tools.length > 512 ||
              catalogue.data.tools.some(t => localTools.some(local => local.name === t.name)) ||
              new Set(catalogue.data.tools.map(t => t.name)).size !== catalogue.data.tools.length) {
            ws.close(1008, 'Invalid tool catalogue'); return;
          }
          const preferredId = typeof data.editorId === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(data.editorId) ? data.editorId : `editor-${++editorSequence}`;
          if (editors.size >= maxEditors && !editors.has(preferredId)) { ws.close(1013, 'Too many editors connected'); return; }
          const compatibility = assessCompatibility(data.version, data.protocol, {expectedBuild:plugin?.buildId,pluginBuild:data.buildId});
          const old = editors.get(preferredId);
          if (old?.compatibility.compatible && !compatibility.compatible && old.ws !== ws) {
            clearTimeout(timer);
            ws.send(JSON.stringify({type:'ready',version:VERSION,protocol:PROTOCOL_VERSION,...compatibility}));
            ws.close(1008, 'Incompatible replacement editor');
            return;
          }
          if (old && old.ws !== ws) { try { old.ws.close(4001, 'Editor reconnected'); } catch {} }
          editor = {
            repairReceipts:data.repairReceipts===true,authKey:matching.hash,
            id: preferredId, ws, protocol: Number.isInteger(data.protocol) ? data.protocol : 1,
            blockbenchVersion: typeof data.blockbenchVersion==='string' && /^\d+\.\d+\.\d+(?:[-.][a-zA-Z0-9.]+)?$/.test(data.blockbenchVersion) ? data.blockbenchVersion.slice(0,48) : null,
            compatibility, mode: typeof data.mode === 'string' ? data.mode.slice(0, 32) : null,
            project: isObject(data.project) ? {uuid: data.project.uuid ?? null, name: data.project.name ?? null, format: data.project.format ?? null} : null,
            connectedAt: Date.now(), lastPongAt: null, lastSuccessAt: null, latencyMs: null, unresponsive: false,
            heartbeatEnabled: false, pongOutstanding: false, pingNonce: null, pingSentAt: 0,
            heartbeatTimer: null, pongTimer: null, staleTimer: null,
            tools: compatibility.compatible ? catalogue.data.tools : [],
            toolMap: new Map((compatibility.compatible ? catalogue.data.tools : []).map(t => [t.name, t])),
            circuit: {failures: 0, openUntil: 0, probeInFlight: false},
            locks: new Map(),
          };
          clearTimeout(timer);
          authenticated = true;
          editors.set(preferredId, editor);
          editorSockets.set(ws, editor);
          invalidate();
          if (compatibility.compatible) {
            lastMismatch = null;
            lastAuthFailureAt = null;
            startHeartbeat(editor);
            try { ws.send(JSON.stringify({type: 'ready', version: VERSION, protocol: PROTOCOL_VERSION, editorId: preferredId,
              compatible: true, buildId:plugin?.buildId, repairReceipts:true, heartbeatIntervalMs, pongTimeoutMs})); } catch {}
          } else {
            try { ws.send(JSON.stringify({type: 'ready', version: VERSION, protocol: PROTOCOL_VERSION, editorId: preferredId,
              compatible: false, code:compatibility.code, status: 'version_mismatch', relayVersion: VERSION, pluginVersion: compatibility.pluginVersion,
              relayProtocol: PROTOCOL_VERSION, pluginProtocol: compatibility.pluginProtocol, suggestion: compatibility.suggestion})); } catch {}
          }
          return;
        }
        if (!editor) return;
        if (data.type === 'pong') {
          // A delayed reply may recover a stalled editor, but only for the
          // current probe. Replayed pongs cannot clear a later outage.
          if (!editor.pingNonce || data.nonce !== editor.pingNonce) return;
          editor.pingNonce = null;
          editor.lastPongAt = Date.now();
          editor.latencyMs = Math.max(0, editor.lastPongAt - editor.pingSentAt);
          if (data.project === null) editor.project = null;
          editor.unresponsive = false;
          editor.pongOutstanding = false;
          if (editor.pongTimer) { clearTimeout(editor.pongTimer); editor.pongTimer = null; }
          if (editor.staleTimer) { clearTimeout(editor.staleTimer); editor.staleTimer = null; }
          if (isObject(data.project)) editor.project = {
            uuid: data.project.uuid ?? null, name: data.project.name ?? null, format: data.project.format ?? null,
          };
          return;
        }
        if (data.type === 'result' && typeof data.id === 'string') {
          const call = calls.get(data.id);
          if(!call)return;
          const recovery=call.editor!==editor;
          if(recovery&&(!call.recovering||call.settled||!editor.compatibility.compatible||
              !editor.repairReceipts||editor.id!==call.editor.id||editor.authKey!==call.editor.authKey))return;
          const parsed = CallToolResultSchema.safeParse(data.result);
          if(call.recoverable&&parsed.success){
            if(recovery)stats.recoveredRepairs++;
            try{ws.send(JSON.stringify({type:'repair_ack',id:data.id}));}catch{}
          }
          const result = parsed.success ? parsed.data : fail('Editor returned invalid MCP content', 'INVALID_EDITOR_RESPONSE');
          settleCall(call, result);
        }
      });
      ws.on('close', code => {
        clearTimeout(timer);
        if (!editor) return;
        if (ws !== editor.ws) return;
        cleanupEditor(editor, code);
      });
    });
  });

  app.requestTimeout = 150000;
  app.headersTimeout = 15000;
  try {
    await new Promise((resolve, reject) => { app.once('error', reject); app.listen(port, '127.0.0.1', resolve); });
  } catch (error) {
    clearInterval(housekeeping);
    link?.close();
    try { wsServer.close(); } catch {}
    if (error?.code === 'EADDRINUSE') {
      const occupied = new Error(`Port ${port} on 127.0.0.1 is already in use; no process was terminated. Probe the existing service and reuse it only when compatible.`);
      occupied.code = 'PORT_IN_USE';
      throw occupied;
    }
    throw error;
  }

  return {
    port: app.address().port,
    connected: () => [...editors.values()].some(editor => editor.compatibility.compatible && editor.ws.readyState === WebSocket.OPEN),
    stats: () => ({pending: calls.size, transports: mcpSessions.size,
      sessions: mcpSessions.size, editors: editors.size, inventoryVersion, ...stats}),
    status: () => statusSnapshot(null),
    async close() {
      if (closing) return;
      closing = true;
      clearInterval(housekeeping);
      link?.close();
      for (const call of [...calls.values()]) {
        if (!call.settled) { call.settled = true; call.resolve(fail('Relay stopped', 'RELAY_STOPPED')); }
        cleanupCall(call);
      }
      for (const editor of editors.values()) {
        if (editor.heartbeatTimer) clearInterval(editor.heartbeatTimer);
        if (editor.pongTimer) clearTimeout(editor.pongTimer);
        if (editor.staleTimer) clearTimeout(editor.staleTimer);
        try { editor.ws.close(1012, 'Relay restarting'); } catch {}
        try { editor.ws.terminate(); } catch {}
      }
      editors.clear(); editorSockets.clear();
      for (const session of [...mcpSessions.values()]) {
        closeSession(session, 'relay stopped');
        try { await session.transport?.close(); } catch {}
        try { await session.server?.close(); } catch {}
      }
      mcpSessions.clear();
      for (const ws of wsServer.clients) { try { ws.terminate(); } catch {} }
      wsServer.close();
      app.closeAllConnections();
      await new Promise(resolve => app.close(resolve));
    },
  };
}
