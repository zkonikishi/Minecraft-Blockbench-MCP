// Reproducible token benchmark. Uses the real o200k_base tokenizer from
// gpt-tokenizer, a captured v1.58.0 tools list, and the actual relay transport
// with fixed mock editor replies so both paths solve the same workload.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {build} from 'esbuild';
import {WebSocket} from 'ws';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {countTokens} from 'gpt-tokenizer';
import {bundleOptions, root} from './bundle-options.mjs';
import {buildV2Tools, legacyLookup, LEGACY_COVERAGE, API_VERSION} from '../relay/api-v2.mjs';
import {VERSION, PROTOCOL_VERSION} from '../relay/protocol.mjs';
import {startRelay} from '../relay/server.mjs';
import {catalogTool} from '../relay/tool-catalog.mjs';
import {ysmTools} from '../relay/ysm-tools.mjs';
import {preflightTool} from '../relay/server-link.mjs';

const docs = resolve(root, 'docs/reports');
mkdirSync(docs, {recursive: true});
const out = resolve(root, '.test-output/bench-runtime.mjs');
await build({...bundleOptions(), stdin: {contents: 'export {createRuntime} from "./src/runtime.ts";', resolveDir: root, loader: 'ts'},
  format: 'esm', outfile: out});
const {createRuntime} = await import(pathToFileURL(out).href + '?v=' + Date.now());
const currentEditorTools = createRuntime({desktop: true, advanced: true}).list();
const localTools = [catalogTool, ...ysmTools, preflightTool];
const baseline = JSON.parse(readFileSync(resolve(docs, 'baseline-v1.58.0-editor-tools.json'), 'utf8'));
const baselineTools = [...baseline, ...localTools];
const v2Tools = buildV2Tools([...currentEditorTools, ...localTools], ['read', 'edit', 'export', 'filesystem', 'advanced', 'admin']);
const tokens = value => countTokens(JSON.stringify(value));
const schemaBaseline = tokens({tools: baselineTools});
const schemaV2 = tokens({tools: v2Tools});

const flow = [
  {legacy: 'mc_create_project', args: {name: 'bench_creature', target: 'both', texture_size: 16},
    payload: {ok: true, name: 'bench_creature', target: 'both', texture_size: 16}},
  {legacy: 'mc_build_batch', args: {commit: true, ops: [
    {kind: 'group', name: 'body'},
    {kind: 'cube', name: 'torso', parent: 'body', from: [-3, 0, -2], to: [3, 8, 2]},
    {kind: 'cube', name: 'head', parent: 'body', from: [-3, 8, -2], to: [3, 12, 2]},
  ]}, payload: {ok: true, applied: 3, created: 3, names: ['body', 'torso', 'head'], undoSteps: 1}},
  {legacy: 'studio_create_texture', args: {name: 'skin', width: 64, height: 64},
    payload: {ok: true, uuid: 'tex-bench-skin', name: 'skin', width: 64, height: 64}},
  {legacy: 'studio_apply_texture', args: {id: 'torso', texture: 'skin'},
    payload: {ok: true, id: 'torso', texture: 'skin'}},
  {legacy: 'mc_quality_pass', args: {brief: true},
    payload: {ok: true, target: 'bettermodel', brief: true, visualVerified: false, runtimeVerified: false,
      after: {engine: {ok: true, errors: {total: 0, counts: {}}, warnings: {total: 0, counts: {}}},
        motion: {clips: 0, inspected: 0, skipped: 0, total: 0, counts: {}}},
      geometry: {measuredCubes: 2, skippedRotated: 0, shape: {total: 0, counts: {}}, uv: {total: 0, counts: {}}},
      next: ['Inspect the model and playback in the target engine']}},
  {legacy: 'mc_export_engine_variants', args: {brief: true},
    payload: {previewOnly: true, runtimeVerified: false, variants: [
      {target: 'bettermodel', report: {ok: true, errors: {}, warnings: {}, remappedFaces: 18}},
      {target: 'modelengine', report: {ok: true, errors: {}, warnings: {}, remappedFaces: 0}},
    ]}},
];
const fixtures = new Map(flow.map(step => [step.legacy, step.payload]));
const token = 'benchmark-only-token-0123456789abcdef0123456789';
const relay = await startRelay({token, port: 0, serverMcpRoot: 'not-a-server-build', heartbeatIntervalMs: 500, pongTimeoutMs: 3000, staleAfterMs: 10000});
const ws = new WebSocket(`ws://127.0.0.1:${relay.port}/bridge`);
let resolveReady;
const readyP = new Promise(resolve => resolveReady = resolve);
ws.on('message', raw => {
  const message = JSON.parse(raw.toString());
  if (message.type === 'ready') resolveReady(message);
  else if (message.type === 'ping') ws.send(JSON.stringify({type: 'pong', nonce: message.nonce, sentAt: message.sentAt, project: {uuid: 'bench', name: 'bench_creature'}}));
  else if (message.type === 'call') {
    const payload = fixtures.get(message.name) ?? {ok: true, tool: message.name};
    ws.send(JSON.stringify({type: 'result', id: message.id, result: {content: [{type: 'text', text: JSON.stringify(payload)}]}}));
  }
});
await once(ws, 'open');
ws.send(JSON.stringify({type: 'hello', version: VERSION, protocol: PROTOCOL_VERSION, token, editorId: 'benchmark-editor',
  tools: currentEditorTools, project: {uuid: 'bench', name: 'bench_creature', format: 'free'}, mode: 'desktop'}));
await readyP;
const clients = [];
async function connect(path) {
  const client = new Client({name: 'token-benchmark', version: '2'});
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}${path}`), {
    requestInit: {headers: {Authorization: `Bearer ${token}`}}}));
  clients.push(client); return client;
}
const parse = result => JSON.parse(result.content.find(part => part.type === 'text').text);
try {
  const legacy = await connect('/mcp/legacy');
  const v2 = await connect('/mcp');
  const legacyList = (await legacy.listTools()).tools;
  const v2List = (await v2.listTools()).tools;
  const executeFlow = async (client, name, args) => {
    const request = {name, arguments: args};
    const result = await client.callTool(request);
    if (result.isError) throw new Error(`${name} failed: ${result.content[0]?.text}`);
    return {requestTokens: tokens(request), responseTokens: tokens(result), isError: result.isError === true};
  };
  // Paired, same-session v2 discovery requests. Keep these out of the
  // six-step modeling workload and do not use them as billing estimates.
  const discovery = {};
  for (const [name, action, args] of [
    ['mc_status','status',{}],
    ['mc_tool_catalog','actions',{tool:'mc_model_create'}],
    ['mc_tool_catalog','describe',{tool:'mc_project_create',action:'create'}],
  ]) {
    const sample = async brief => {
      const request = {name,arguments:{action,args:brief ? {...args,brief:true} : args}};
      const result = await v2.callTool(request);
      if (result.isError || !parse(result).ok) throw new Error('Discovery failed: ' + action);
      return {data:parse(result).data, tokens:tokens(result)};
    };
    const regular = await sample(false), compact = await sample(true);
    const needed = data => action === 'status' ? [data.status,data.compatible,data.pluginVersion,data.relayVersion] :
      action === 'actions' ? data.actions.map(a => a.name ?? a) :
      data.providers ?? data.schema.map(s => ({target:s.target,required:s.schema.required ?? []}));
    if (JSON.stringify(needed(regular.data)) !== JSON.stringify(needed(compact.data)) ||
        compact.tokens >= regular.tokens) throw new Error('Brief response regression: ' + action);
    discovery[action] = {regular:regular.tokens,brief:compact.tokens};
  }
  const legacySteps = [];
  for (const step of flow) legacySteps.push(await executeFlow(legacy, step.legacy, step.args));
  const directSteps = [];
  const mapped = flow.map(step => {
    const target = legacyLookup(step.legacy);
    if (!target) throw new Error('Unmapped baseline tool: ' + step.legacy);
    return {tool: target.tool, action: target.action, args: step.args};
  });
  for (const step of mapped) {
    directSteps.push(await executeFlow(v2, step.tool, {action: step.action, args: step.args, detail: 'summary'}));
  }
  // Pipeline path: the same six steps in one MCP call.
  const pipelineArgs = {action: 'pipeline', args: {steps: mapped.map(step => ({tool: step.tool, action: step.action, args: step.args}))}, detail: 'summary'};
  const pipelineResult = await v2.callTool({name: 'mc_workflow', arguments: pipelineArgs});
  if (pipelineResult.isError) throw new Error('Pipeline benchmark failed: ' + pipelineResult.content[0]?.text);
  const pipelineEnvelope = parse(pipelineResult);
  if (!pipelineEnvelope.ok || pipelineEnvelope.data.completed !== flow.length) throw new Error('Pipeline benchmark did not complete all steps');
  const pipeline = {requestTokens: tokens({name: 'mc_workflow', arguments: pipelineArgs}), responseTokens: tokens(pipelineResult)};
  const aggregate = steps => ({
    calls: steps.length, requestTokens: steps.reduce((n, s) => n + s.requestTokens, 0),
    responseTokens: steps.reduce((n, s) => n + s.responseTokens, 0),
    operationTokens: steps.reduce((n, s) => n + s.requestTokens + s.responseTokens, 0),
  });
  const legacyAgg = aggregate(legacySteps), directAgg = aggregate(directSteps);
  const baselineSchemaTokens = schemaBaseline, v2SchemaTokens = schemaV2;
  const baselineTask = baselineSchemaTokens + legacyAgg.operationTokens;
  const directTask = v2SchemaTokens + directAgg.operationTokens;
  const pipelineTask = v2SchemaTokens + pipeline.requestTokens + pipeline.responseTokens;
  const pct = (before, after) => Number(((1 - after / before) * 100).toFixed(2));
  const report = {
    schema: 1, version: VERSION, protocolVersion: PROTOCOL_VERSION, apiVersion: API_VERSION,
    measuredAt: new Date().toISOString(), tokenizer: 'gpt-tokenizer 4.1.2 default o200k_base',
    baseline: {gitTag: 'v1.58.0', commit: '04877b841cafc4e08daf9f01986ff548b33eb0cf',
      capturedEditorTools: baseline.length, decodedToolCount: baselineTools.length},
    method: {
      sameTask: true,
      fixtures: 'Fixed mock editor reply per tool; identical payload for legacy and v2 calls.',
      schemaBasis: 'JSON encoding of the complete tools/list result ({tools:[...]}) before transport envelope.',
      responseBasis: 'JSON encoding of the complete MCP CallToolResult returned to the client (text content plus images if any).',
      requestBasis: 'JSON encoding of the tool call name and arguments sent by the client.',
      taskBasis: 'Initial tools/list token cost plus every request and response token for the same six-step modeling task.',
      caveat: 'Measured token counts are tokenizer counts for a controlled workload, not an end-to-end LLM billing measurement; no live game-runtime claim.',
    },
    toolCounts: {baseline: baselineTools.length, v2: v2Tools.length, actualLegacyList: legacyList.length, actualV2List: v2List.length,
      reductionPercent: pct(baselineTools.length, v2Tools.length)},
    toolSchemaTokens: {baseline: baselineSchemaTokens, v2: v2SchemaTokens, reductionPercent: pct(baselineSchemaTokens, v2SchemaTokens)},
    responseTokens: {legacy: legacyAgg.responseTokens, v2Direct: directAgg.responseTokens, v2Pipeline: pipeline.responseTokens,
      directReductionPercent: pct(legacyAgg.responseTokens, directAgg.responseTokens),
      pipelineReductionPercent: pct(legacyAgg.responseTokens, pipeline.responseTokens)},
    callCounts: {legacy: flow.length, v2Direct: flow.length, v2Pipeline: 1,
      directReductionPercent: pct(flow.length, flow.length), pipelineReductionPercent: pct(flow.length, 1)},
    completeTaskTokens: {legacy: baselineTask, v2Direct: directTask, v2Pipeline: pipelineTask,
      directReductionPercent: pct(baselineTask, directTask), pipelineReductionPercent: pct(baselineTask, pipelineTask)},
    discovery,
    details: {legacy: legacySteps, v2Direct: directSteps, v2Pipeline: pipeline},
    targets: {toolCountReduction: 80, schemaReduction: 65, responseReduction: 60, callReduction: 50, taskReduction: 50},
    meets: {
      toolCountReduction: pct(baselineTools.length, v2Tools.length) >= 80,
      schemaReduction: pct(baselineSchemaTokens, v2SchemaTokens) >= 65,
      responseReductionDirect: pct(legacyAgg.responseTokens, directAgg.responseTokens) >= 60,
      responseReductionPipeline: pct(legacyAgg.responseTokens, pipeline.responseTokens) >= 60,
      callReductionPipeline: pct(flow.length, 1) >= 50,
      taskReductionDirect: pct(baselineTask, directTask) >= 50,
      taskReductionPipeline: pct(baselineTask, pipelineTask) >= 50,
    },
    runtimeVerified: false,
  };
  writeFileSync(resolve(docs, 'token-benchmark.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({discovery, toolCounts: report.toolCounts, toolSchemaTokens: report.toolSchemaTokens,
    responseTokens: report.responseTokens, callCounts: report.callCounts, completeTaskTokens: report.completeTaskTokens, meets: report.meets}, null, 2));
  if (!report.meets.schemaReduction || !report.meets.toolCountReduction) process.exitCode = 1;
} finally {
  for (const client of clients) await client.close();
  ws.terminate();
  await relay.close();
}
