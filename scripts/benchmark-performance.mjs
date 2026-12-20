// Offline performance benchmarks plus real relay latency probes on loopback.
// This does not claim Blockbench-editor or Minecraft game-runtime performance.
import {writeFileSync, mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {build} from 'esbuild';
import {WebSocket} from 'ws';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {bundleOptions, root} from './bundle-options.mjs';
import {startRelay} from '../relay/server.mjs';
import {VERSION, PROTOCOL_VERSION} from '../relay/protocol.mjs';

const docs = resolve(root, 'docs/reports'); mkdirSync(docs, {recursive: true});
const bundleOut = resolve(root, '.test-output/perf-runtime.mjs');
await build({...bundleOptions(), stdin: {contents: 'export {qualityPass} from "./src/quality-pass.ts"; export {diagnoseAnimation} from "./src/animation-quality.ts"; export {simplifyClip} from "./src/animation-optimize.ts"; export {createRuntime} from "./src/runtime.ts";', resolveDir: root, loader: 'ts'}, format: 'esm', outfile: bundleOut});
const rt = await import(pathToFileURL(bundleOut).href);
const now = () => performance.now();
const round = (n, digits = 2) => Number(n.toFixed(digits));
const percentile = (values, p) => { const s = [...values].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; };
const summary = values => ({count: values.length, p50: round(percentile(values, .5)), p95: round(percentile(values, .95)), max: round(Math.max(...values)),
  mean: round(values.reduce((a, b) => a + b, 0) / values.length)});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function cubeModel(n) {
  const elements = Array.from({length: n}, (_, i) => {
    const x = (i % 40) * 3, y = Math.floor(i / 40) * 3;
    const face = {uv: [0, 0, 2, 2], texture: 0};
    return {uuid: 'cube-' + i, name: 'cube-' + i, type: 'cube', from: [x, y, 0], to: [x + 2, y + 2, 2],
      faces: {north: face, south: face, east: face, west: face, up: face, down: face}};
  });
  return {meta: {model_format: 'free'}, resolution: {width: 16, height: 16}, elements,
    groups: [{uuid: 'root', name: 'root', origin: [0, 0, 0], children: []}],
    outliner: [{uuid: 'root', name: 'root', origin: [0, 0, 0], children: elements.map(e => e.uuid)}],
    textures: [{uuid: 'tex', name: 'skin', width: 16, height: 16}], animations: []};
}
function boneModel(n) {
  const groups = [], elements = [], outliner = [];
  for (let i = 0; i < n; i++) {
    const uuid = 'bone-' + i, cube = 'bone-cube-' + i;
    groups.push({uuid, name: 'bone_' + i, origin: [i * 2, 0, 0], children: [cube]});
    elements.push({uuid: cube, name: 'bone_cube_' + i, type: 'cube', from: [i * 2, 0, 0], to: [i * 2 + 1, 1, 1],
      faces: {north: {uv: [0, 0, 1, 1], texture: 0}}});
    outliner.push({uuid, name: 'bone_' + i, origin: [i * 2, 0, 0], children: [cube]});
  }
  return {meta: {model_format: 'free'}, resolution: {width: 16, height: 16}, elements, groups, outliner,
    textures: [{uuid: 'tex', name: 'skin', width: 16, height: 16}], animations: []};
}
function keyClip(count) {
  return {name: 'bench_clip', length: 100, loop: 'once', override: false, animators: {body: {type: 'bone', name: 'body',
    keyframes: Array.from({length: count}, (_, i) => ({channel: 'rotation', time: i * 100 / (count - 1), interpolation: 'linear',
      data_points: [{x: Math.sin(i / 100) * 30, y: 0, z: 0}]}))}}};
}
const qualityOptions = {target: 'bettermodel', mirror_x: 0, tolerance: .01, limit: 5, remap_uv: false, deduplicate: false,
  close_small_loops: false, optimize_geometry: false, include_model: false};
function memory() {
  if (global.gc) global.gc();
  const u = process.memoryUsage(), resource = process.resourceUsage();
  return {rss: u.rss, heapUsed: u.heapUsed, peakRss: resource.maxRSS * 1024};
}
async function runCase(label) {
  const [kind, amountText] = label.split(':');
  const amount = Number(amountText);
  const before = memory();
  if (kind === 'cubes') {
    const generationStart = now();
    const model = cubeModel(amount);
    const generationMs = now() - generationStart;
    let t = now(); const text = JSON.stringify(model); const stringifyMs = now() - t;
    t = now(); JSON.parse(text); const parseMs = now() - t;
    t = now(); const result = rt.qualityPass(model, qualityOptions); const qualityPassMs = now() - t;
    return {case: label, elements: amount, groups: model.groups.length, generationMs: round(generationMs), stringifyMs: round(stringifyMs),
      parseMs: round(parseMs), qualityPassMs: round(qualityPassMs), qualityTotal: result.geometry.shape.total, keys: Object.keys(result).length,
      bytes: Buffer.byteLength(text), memory: {before, after: memory()}};
  }
  if (kind === 'bones') {
    const model = boneModel(amount);
    let t = now(); const result = rt.qualityPass(model, qualityOptions); const qualityPassMs = now() - t;
    return {case: label, bones: amount, elements: model.elements.length, qualityPassMs: round(qualityPassMs),
      measuredCubes: result.geometry.measuredCubes, memory: {before, after: memory()}};
  }
  if (kind === 'keyframes') {
    const clip = keyClip(amount);
    const beforeKeys = clip.animators.body.keyframes.length;
    let t = now(); const diagnosis = rt.diagnoseAnimation(clip); const diagnoseMs = now() - t;
    t = now(); const simplified = rt.simplifyClip(clip, {tolerance: .01}); const simplifyMs = now() - t;
    return {case: label, keyframes: amount, beforeKeys, keysAfter: simplified.report.keysAfter, removed: simplified.report.removed,
      diagnoseMs: round(diagnoseMs), simplifyMs: round(simplifyMs), findings: diagnosis.findings.length,
      memory: {before, after: memory()}};
  }
  throw new Error('Unknown performance case: ' + label);
}

if (process.argv[2] === '--case') {
  const result = await runCase(process.argv[3]);
  console.log('PERF_RESULT ' + JSON.stringify(result));
  process.exit(0);
}

const cases = [];
for (const label of ['cubes:100', 'cubes:1000', 'cubes:5000', 'cubes:10000', 'bones:100', 'bones:500', 'keyframes:10000', 'keyframes:100000']) {
  const child = spawnSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), '--case', label],
    {encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, env: {...process.env, PERF_CHILD: '1'}});
  if (child.status !== 0) throw new Error(`Performance child ${label} failed: ${child.stderr?.slice(0, 500)}`);
  const line = child.stdout.split(/\r?\n/).find(entry => entry.startsWith('PERF_RESULT '));
  if (!line) throw new Error('No result line for ' + label);
  cases.push(JSON.parse(line.slice('PERF_RESULT '.length)));
}

const tools = rt.createRuntime({desktop: true, advanced: true}).list();
const token = 'performance-benchmark-token-0123456789abcdef';
const relay = await startRelay({token, port: 0, heartbeatIntervalMs: 500, pongTimeoutMs: 3000, staleAfterMs: 10000});
const ws = new WebSocket(`ws://127.0.0.1:${relay.port}/bridge`);
let resolveReady; const readyP = new Promise(resolve => resolveReady = resolve);
ws.on('message', raw => {
  const message = JSON.parse(raw.toString());
  if (message.type === 'ready') resolveReady(message);
  else if (message.type === 'ping') ws.send(JSON.stringify({type: 'pong', nonce: message.nonce, sentAt: message.sentAt, project: {uuid: 'perf', name: 'perf'}}));
  else if (message.type === 'call') {
    const payload = {nodes: [], message: 'benchmark editor reply'};
    ws.send(JSON.stringify({type: 'result', id: message.id, result: {content: [{type: 'text', text: JSON.stringify(payload)}]}}));
  }
});
await once(ws, 'open');
ws.send(JSON.stringify({type: 'hello', version: VERSION, protocol: PROTOCOL_VERSION, token, editorId: 'perf-editor', tools,
  project: {uuid: 'perf', name: 'perf'}, mode: 'desktop'}));
await readyP;
const client = new Client({name: 'perf-benchmark', version: '2'});
await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}/mcp`), {requestInit: {headers: {Authorization: `Bearer ${token}`}}}));
const timings = {localStatusMs: [], editorReadMs: [], disconnectedMs: []};
try {
  for (let i = 0; i < 120; i++) {
    const start = now(); const r = await client.callTool({name: 'mc_status', arguments: {action: 'status'}});
    if (r.isError) throw new Error('status failed: ' + r.content[0].text);
    timings.localStatusMs.push(now() - start);
  }
  for (let i = 0; i < 100; i++) {
    const start = now(); const r = await client.callTool({name: 'mc_model_query', arguments: {action: 'list_outline', args: {}}});
    if (r.isError) throw new Error('editor read failed: ' + r.content[0].text);
    timings.editorReadMs.push(now() - start);
  }
  const closed = once(ws, 'close'); ws.close(); await closed;
  await sleep(30);
  for (let i = 0; i < 12; i++) {
    const start = now(); await client.callTool({name: 'mc_model_query', arguments: {action: 'list_outline', args: {}}});
    timings.disconnectedMs.push(now() - start);
  }
} finally { await client.close(); await relay.close(); }

// Default heartbeat timings: detect an unresponsive editor and measure recovery.
const hbRelay = await startRelay({token, port: 0});
const hbWs = new WebSocket(`ws://127.0.0.1:${hbRelay.port}/bridge`);
let autoPong = true, resolveHbReady, lastPing = null;
const hbReady = new Promise(resolve => resolveHbReady = resolve);
hbWs.on('message', raw => {
  const message = JSON.parse(raw.toString());
  if (message.type === 'ready') resolveHbReady(message);
  else if (message.type === 'ping') {
    lastPing = message;
    if (autoPong) hbWs.send(JSON.stringify({type: 'pong', nonce: message.nonce, sentAt: message.sentAt, project: {uuid: 'hb'}}));
  }
});
await once(hbWs, 'open');
hbWs.send(JSON.stringify({type: 'hello', version: VERSION, protocol: PROTOCOL_VERSION, token, editorId: 'hb-editor', tools, project: {uuid: 'hb'}, mode: 'desktop'}));
await hbReady;
let detectionMs, recoveryMs;
try {
  await sleep(150);
  autoPong = false;
  const started = now();
  while (hbRelay.status().editors[0]?.status !== 'unresponsive') { if (now() - started > 12000) throw new Error('unresponsive was not detected within 12s'); await sleep(40); }
  detectionMs = now() - started;
  autoPong = true;
  const recoveredStart = now();
  hbWs.send(JSON.stringify({type: 'pong', nonce: lastPing.nonce, sentAt: lastPing.sentAt, project: {uuid: 'hb'}}));
  while (hbRelay.status().editors[0]?.status !== 'ready') { if (now() - recoveredStart > 5000) throw new Error('editor did not recover'); await sleep(10); }
  recoveryMs = now() - recoveredStart;
} finally { hbWs.terminate(); await hbRelay.close(); }

const local = summary(timings.localStatusMs), editor = summary(timings.editorReadMs), fault = summary(timings.disconnectedMs);
const targets = {
  relayLocalStatusP95Ms: {target: 100, actual: local.p95, pass: local.p95 <= 100},
  editorStatusP95Ms: {target: 500, actual: editor.p95, pass: editor.p95 <= 500},
  faultStatusReturnMaxMs: {target: 3000, actual: fault.max, pass: fault.max <= 3000},
  unresponsiveDetectionMs: {target: 10000, actual: round(detectionMs), pass: detectionMs <= 10000},
  pongRecoveryMs: {target: 10000, actual: round(recoveryMs), pass: recoveryMs <= 10000},
  editorReconnectAfterOutageMs: {target: 10000, actual: null, pass: null, measured: false,
    reason: 'Requires a live Blockbench editor outage/reconnect; plugin backoff cap (4s) is covered only statically.'},
};
const report = {schema: 1, measuredAt: new Date().toISOString(), version: VERSION, protocolVersion: PROTOCOL_VERSION,
  platform: process.platform, node: process.version, tokenizer: null,
  verification: {staticVerified: true, editorVerified: false, runtimeVerified: false},
  modelAndAnimationCases: cases,
  textureAndDecodeCases: [
    {case: 'texture:2048x2048', status: 'notRun', reason: 'No pure image decoder or Blockbench canvas in this offline environment; not measured.'},
    {case: 'texture:4096x4096', status: 'notRun', reason: 'No pure image decoder or Blockbench canvas in this offline environment; not measured.'},
  ],
  relayLatencyMs: {localStatus: local, editorRead: editor, disconnectedFault: fault,
    unresponsiveDetectionMs: round(detectionMs), pongRecoveryMs: round(recoveryMs)},
  targets,
  notes: ['Offline pure-function timings run in isolated child processes; peakRss is process.resourceUsage().maxRSS (includes Node runtime).',
    'No baseline-before measurements exist for these pure functions in this change set; no speed-up percentage is claimed.',
    'Relay latency uses loopback Streamable HTTP with a responsive mock editor; values exclude real Blockbench rendering.'],
  runtimeVerified: false,
};
writeFileSync(resolve(docs, 'performance-benchmark.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({cases: cases.map(c => ({case: c.case, ms: c.qualityPassMs ?? c.simplifyMs ?? null, peakRss: c.memory?.after?.peakRss})),
  relayLatencyMs: report.relayLatencyMs, targets, notRun: report.textureAndDecodeCases.map(c => c.case)}, null, 2));
