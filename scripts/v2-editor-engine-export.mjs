// Exports a disposable real Blockbench project through the default v2 API so
// game-engine acceptance uses a genuine editor-authored bbmodel, not the small
// runtime fixture. Requires an isolated Blockbench Desktop profile with CDP.
import {writeFileSync, mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {parseArgs} from 'node:util';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';
import {startRelay} from '../relay/server.mjs';
import {operation} from './editor-transport.mjs';
import {root} from './bundle-options.mjs';

if (!process.argv.includes('--confirm-isolated-desktop')) throw new Error('Pass --confirm-isolated-desktop for an isolated test profile');
const {values: o} = parseArgs({options: {out: {type: 'string'}, 'plugin-file': {type: 'string'}, cdp: {type: 'string'}, 'confirm-isolated-desktop': {type: 'boolean'}}});
if (!o.out) throw new Error('Missing --out');
const out = resolve(o.out), cdpBase = o.cdp ?? 'http://127.0.0.1:39803';
const plugin = resolve(o['plugin-file'] ?? resolve(root, 'dist/minecraft_blockbench_mcp.js'));
const token = randomBytes(32).toString('hex'), sleep = ms => new Promise(r => setTimeout(r, ms));
const relay = await startRelay({port: 0, token, pluginFile: plugin});
const evidence = {schema: 1, testedAt: new Date().toISOString(), plugin, out, ok: false, calls: []};
let client, cdp;
async function waitUntil(check, ms, label) { const start = Date.now(); while (Date.now() - start < ms) { const v = await check(); if (v) return v; await sleep(100); } throw Error('Timed out: ' + label); }
try {
  const targets = await (await fetch(cdpBase + '/json/list')).json();
  const target = targets.find(t => t.type === 'page' && t.url.startsWith('file:') && t.title.includes('Blockbench'));
  if (!target) throw Error('No Blockbench page');
  cdp = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r, j) => { cdp.once('open', r); cdp.once('error', j); });
  let next = 0; const pending = new Map();
  cdp.on('message', bytes => { const msg = JSON.parse(String(bytes)); if (msg.id) { pending.get(msg.id)?.(msg); pending.delete(msg.id); } });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++next; const timer = setTimeout(() => reject(Error('CDP timeout ' + method)), 30000);
    pending.set(id, msg => { clearTimeout(timer); msg.error ? reject(Error(JSON.stringify(msg.error))) : resolve(msg.result); }); cdp.send(JSON.stringify({id, method, params})); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw Error('CDP evaluate failed ' + JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result.value; };
  await send('Runtime.enable');
  evidence.application = await evaluate('({version:Blockbench.version,isApp,platform:Blockbench.platform})');
  await evaluate(`Promise.resolve(new Plugin().loadFromFile({path:${JSON.stringify(plugin)},name:'minecraft_blockbench_mcp.js',content:''},false)).then(()=>true)`);
  await waitUntil(() => evaluate('Boolean(BarItems.minecraft_blockbench_mcp_connect && settings.minecraft_blockbench_mcp_token && settings.minecraft_blockbench_mcp_relay)'), 15000, 'plugin settings');
  await evaluate(`settings.minecraft_blockbench_mcp_token.value=${JSON.stringify(token)};settings.minecraft_blockbench_mcp_relay.value=${JSON.stringify(`ws://127.0.0.1:${relay.port}/bridge`)};settings.minecraft_blockbench_mcp_autoconnect.value=true;BarItems.minecraft_blockbench_mcp_connect.trigger();true`);
  await waitUntil(() => relay.connected(), 20000, 'editor relay connection');
  client = new Client({name: 'v2-editor-engine-export', version: '2'});
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}/mcp`), {requestInit: {headers: {Authorization: `Bearer ${token}`}}}));
  const parse = result => JSON.parse(result.content.find(part => part.type === 'text').text);
  // The relay hello precedes the first completed editor round trip. Only
  // poll a read-only probe here. Never replay a project mutation on failure.
  const active = await waitUntil(async () => {
    const response = await client.callTool({name:'mc_status',arguments:{action:'status'}});
    const state = JSON.parse(response.content.find(c=>c.type==='text').text).data;
    const editor = state?.editors?.[0];
    return state?.status === 'ready' && Number.isFinite(editor?.latencyMs) && editor;
  }, 15000, 'first editor heartbeat');
  evidence.heartbeatConfirmed = active.latencyMs >= 0;
  const record = async (name, args, options = {}) => {
    const started = Date.now(); const result = await client.callTool({name, arguments: args}); const env = parse(result);
    evidence.calls.push({tool: name, action: args.action, ok: env.ok, code: env.code, ms: Date.now() - started});
    if (!env.ok) throw Error(`${name}.${args.action}: ${JSON.stringify(env).slice(0, 800)}`);
    return env;
  };
  const byId = async (old, args, options = {}) => { const m = operation(old); if (!m) throw Error('Not mapped: ' + old); return await record(m.tool, {action: m.action, args: m.provider ? {...args,provider:m.provider} : args, detail: options.detail ?? 'summary'}); };
  await record('mc_project_create', {action: 'create', args: {name: 'mcp_editor_export', target: 'both', texture_size: 16}});
  await byId('mc_scaffold_creature', {archetype: 'dragon', hitbox: true});
  await byId('mc_create_animation_set', {});
  // Real keyframe round-trip: slot counts alone would allow six empty clips.
  const tracks = [
    ['idle','head',[0,6,0]], ['walk','left_front_leg',[-20,20,-20]],
    ['spawn','neck',[-30,8,0]], ['death','body',[0,20,60]],
    ['attack','jaw',[0,35,0]], ['hurt','head',[0,-14,0]],
  ];
  for (const [animation,node,angles] of tracks) {
    const keys=angles.map((angle,i)=>({time:i/2,channel:'rotation',value:[angle,0,0]}));
    await byId('mc_transform_keyframes',{animation,node,replace:true,keys});
  }
  await byId('craft_ensure_texture', {name: 'acceptance_skin', width: 128, height: 128, fill: '#358070'});
  await byId('craft_pack_box_uv', {mode: 'face', auto_resize: true});
  const exported = await byId('mc_export_engine_variants', {}, {detail: 'full'});
  mkdirSync(out, {recursive: true});
  evidence.variants = [];
  for (const v of exported.data.variants) {
    if (!v.report?.ok || !v.model) throw Error('Export report rejected: ' + v.target);
    const {width,height} = v.model.resolution;
    const tex = v.model.textures[0];
    if (tex.uv_width !== width || tex.uv_height !== height ||
        v.model.elements.some(el => Object.values(el.faces ?? {}).some(face =>
          face.uv?.some((n,i) => !Number.isFinite(n) || n<0 || n>(i%2 ? height : width)))))
      throw Error('Invalid UV extent in ' + v.target + ': '+ JSON.stringify([width,height,tex.uv_width,tex.uv_height]));
    const frames=Object.fromEntries(v.model.animations.map(a=>[a.name,Object.values(a.animators??{}).flatMap(b=>b.keyframes??[]).length]));
    if (v.report.findings?.some(f=>f.code==='ANIMATION_EMPTY') || tracks.some(([name])=>frames[name]!==3))
      throw Error('Expected three real keys per clip: '+JSON.stringify(frames));
    const bytes = Buffer.from(JSON.stringify(v.model, null, 2));
    const filename = v.filename ?? (v.target + '.bbmodel');
    writeFileSync(resolve(out, filename), bytes);
    evidence.variants.push({target: v.target, uvBoundsChecked:true, frames, width,height, filename, bytes: bytes.length, elements: v.model.elements?.length ?? 0,
      animations: v.model.animations?.length ?? 0, textures: v.model.textures?.length ?? 0, sha256: (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex'),
      report: {ok: v.report.ok, counts: v.report.counts, findings: v.report.findings}});
  }
  if (!evidence.application.isApp || evidence.variants.length !== 2 ||
      !['bettermodel','modelengine'].every(t => evidence.variants.some(v => v.target === t))) throw Error('Missing desktop engine export');
  for (const v of evidence.variants) {
    const file = resolve(out,v.filename);
    // Read from disk via the installed desktop app, not from the export payload.
    v.reopened = await evaluate('(async()=>{const path=' + JSON.stringify(file) +
      ';const files=await new Promise(resolve=>Blockbench.read([path],{readtype:"text"},resolve));const data=JSON.parse(files[0].content);' +
      'const old=Project.uuid; await Codecs.project.load(data,{path});' +
      'return {newTab:Project.uuid!==old,elements:Project.elements.length,animations:Project.animations.length,textures:Project.textures.length,frames:Object.fromEntries(Project.animations.map(a=>[a.name,Object.values(a.animators).flatMap(b=>b.keyframes??[]).length]))}})()');
    if (!v.reopened.newTab || tracks.some(([name])=>v.reopened.frames[name]!==v.frames[name]) || !['elements','animations','textures'].every(key => v[key]>0 && v[key]===v.reopened[key]))
      throw Error('Desktop readback did not match ' + v.target + ': '+ JSON.stringify(v.reopened));
  }
  evidence.ok = true;
  writeFileSync(resolve(out, 'editor-engine-export-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ok: evidence.ok, application: evidence.application, variants: evidence.variants, calls: evidence.calls.map(c => `${c.tool}.${c.action}:${c.ms}ms`)}, null, 2));
} catch (error) {
  evidence.error = String(error?.message ?? error).slice(0, 1500); process.exitCode = 1; console.error(evidence.error);
  try { mkdirSync(out, {recursive: true}); writeFileSync(resolve(out, 'editor-engine-export-evidence.json'), JSON.stringify(evidence, null, 2) + '\n'); } catch {}
} finally {
  cdp?.close(); await client?.close().catch(() => {}); await relay.close(); await sleep(150);
}
