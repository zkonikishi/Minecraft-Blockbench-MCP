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
import {stageModels} from './server-mcp-link.mjs';
import {operation} from './editor-transport.mjs';
import {root} from './bundle-options.mjs';

if (!process.argv.includes('--confirm-isolated-desktop')) throw new Error('Pass --confirm-isolated-desktop for an isolated test profile');
const {values: o} = parseArgs({options: {out: {type: 'string'}, 'plugin-file': {type: 'string'}, cdp: {type: 'string'}, 'dev9-only': {type:'boolean'}, 'complex-only': {type:'boolean'}, 'confirm-isolated-desktop': {type: 'boolean'}}});
if (!o.out) throw new Error('Missing --out');
const out = resolve(o.out), cdpBase = o.cdp ?? 'http://127.0.0.1:39803';
const plugin = resolve(o['plugin-file'] ?? resolve(root, 'dist/minecraft_blockbench_mcp.js'));
const token = randomBytes(32).toString('hex'), sleep = ms => new Promise(r => setTimeout(r, ms));
let relay = await startRelay({port: 0, token, pluginFile: plugin});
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
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++next; const timer = setTimeout(() => reject(Error('CDP timeout ' + method)), o['dev9-only']?120000:30000);
    pending.set(id, msg => { clearTimeout(timer); msg.error ? reject(Error(JSON.stringify(msg.error))) : resolve(msg.result); }); cdp.send(JSON.stringify({id, method, params})); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw Error('CDP evaluate failed ' + JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result.value; };
  if(!o['dev9-only'])await send('Runtime.enable');
  evidence.application = await evaluate('({version:Blockbench.version,isApp,platform:Blockbench.platform})');
  await evaluate(`Promise.resolve(new Plugin().loadFromFile({path:${JSON.stringify(plugin)},name:'minecraft_blockbench_mcp.js',content:''},false)).then(()=>true)`);
  await waitUntil(() => evaluate('Boolean(BarItems.minecraft_blockbench_mcp_connect && settings.minecraft_blockbench_mcp_token && settings.minecraft_blockbench_mcp_relay)'), o['dev9-only']?60000:15000, 'plugin settings');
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
  if(!active.buildId||active.buildId!==active.pluginBuild||active.buildStatus!=='OK'||active.relayVersion!==active.pluginVersion)
    throw Error('Plugin handshake did not confirm the served build');
  evidence.pair={buildId:active.buildId,relay:active.relayVersion,plugin:active.pluginVersion};
  const record = async (name, args, options = {}) => {
    const started = Date.now(); const result = await client.callTool({name, arguments: args}); const env = parse(result);
    evidence.calls.push({tool: name, action: args.action, ok: env.ok, code: env.code, ms: Date.now() - started});
    if (!env.ok) throw Error(`${name}.${args.action}: ${JSON.stringify(env).slice(0, 800)}`);
    return env;
  };
  const byId = async (old, args, options = {}) => { const m = operation(old); if (!m) throw Error('Not mapped: ' + old); return await record(m.tool, {action: m.action, args: m.provider ? {...args,provider:m.provider} : args, detail: options.detail ?? 'summary'}); };
  if(!o['dev9-only']&&!o['complex-only']){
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
    const keys=angles.map((angle,i)=>({time:animation==='attack'&&i===1 ? 0.513 : i/2,channel:'rotation',value:[angle,0,0]}));
    await byId('mc_transform_keyframes',{animation,node,replace:true,keys});
  }
  await byId('craft_ensure_texture', {name: 'acceptance_skin', width: 128, height: 128, fill: '#358070'});
  await byId('craft_pack_box_uv', {mode: 'face', auto_resize: true});
  const combat={id:'trial',model:'mcp_editor_export',plugins:['MythicMobs','MythicDungeons','ModelEngine'],
    skills:['BenchImpact','BenchWindup'],animations:{attack:{clip:'attack',skill:'BenchImpact',delayTicks:8},damaged:{clip:'hurt'}}};
  const profile={usage:'mob',molang_extension:'unknown',skills:combat.skills,adapt:{model_id:combat.model,
    align_ticks:true,default_override:false,callbacks:[{clip:'attack',tick:4,skill:'BenchWindup'}]}};
  const exported = await byId('mc_export_engine_variants', {profile}, {detail: 'full'});
  const scene={id:'arrival',model:combat.model,easing:'CATMULL_ROM',skills:combat.skills,
    points:[{tick:0,position:[3,1,6],lookAt:[0,1,0]},{tick:25,position:[1,2,4],lookAt:[0,1,0]},
      {tick:60,position:[-2,2,3],lookAt:[0,1,0],easing:'STEP'},{tick:70,position:[0,1,5],lookAt:[0,1,0]},
      {tick:100,position:[0,2,8],lookAt:[0,1,0]}],
    cues:[{tick:0,kind:'clip',clip:'spawn'},{tick:22,kind:'dialogue',text:'你也听见山谷里的回声了吗？'},
      {tick:40,kind:'clip',clip:'attack'},{tick:50,kind:'skill',skill:'BenchImpact'}],
    story:{start:'crossroads',entries:['crossroads','listen','return_home'],nodes:[
      {entry:'crossroads',text:'风里有一个声音。',choices:[{label:'侧耳细听',to:'listen'},{label:'沿原路返回',to:'return_home'}]},
      {entry:'listen',text:'回声指向谷底。',quest:'valley_echo'},{entry:'return_home',text:'山门在你身后合上。'}]}};
  writeFileSync(resolve(out,'scene.json'),JSON.stringify(scene,null,2));
  const packaged = await record('mc_server_package',{action:'package',args:{profile,combat,scene},detail:'full'});
  const film=packaged.data.scene;
  if(film?.duration!==100||film?.callbacks!==1||!film.files?.['review/typewriter.plan.json'])throw Error('Missing scene in live package');
  const {files:sceneFiles,...sceneReceipt}=film;
  evidence.scene=sceneReceipt;
  if(packaged.data?.manifest?.schema!==1)throw Error('Missing editor package manifest');
  evidence.manifest=packaged.data.manifest;
  mkdirSync(out, {recursive: true});
  evidence.combat=packaged.data.combat;
  if(evidence.combat?.events.length!==2||evidence.combat.callbacks!==1)throw Error('Incorrect combat plan');
  writeFileSync(resolve(out,'combat.json'),JSON.stringify(combat,null,2));
  const profileFile=resolve(out,'profile.json');
  writeFileSync(profileFile,JSON.stringify(profile,null,2));
  const live=await stageModels({profile:profileFile,out:resolve(out,combat.model)},true,{
    MINECRAFT_BLOCKBENCH_PORT:String(relay.port),MINECRAFT_BLOCKBENCH_TOKEN:token
  });
  if(JSON.stringify(live)!==JSON.stringify(evidence.manifest))throw Error('CLI and MCP manifest disagree');
  evidence.liveHandoff=true;
  evidence.variants = [];
  for (const v of exported.data.variants) {
    if (!v.report?.ok || v.report.compatibility?.usage!=='mob' || !v.model) throw Error('Export report rejected: ' + v.target);
    const {width,height} = v.model.resolution;
    const tex = v.model.textures[0];
    if (tex.uv_width !== width || tex.uv_height !== height ||
        v.model.elements.some(el => Object.values(el.faces ?? {}).some(face =>
          face.uv?.some((n,i) => !Number.isFinite(n) || n<0 || n>(i%2 ? height : width)))))
      throw Error('Invalid UV extent in ' + v.target + ': '+ JSON.stringify([width,height,tex.uv_width,tex.uv_height]));
    const frames=Object.fromEntries(v.model.animations.map(a=>[a.name,Object.values(a.animators??{}).flatMap(b=>b.keyframes??[]).length]));
    const me=v.target==='modelengine',attack=v.model.animations.find(a=>a.name==='attack');
    const middle=Object.values(attack.animators).flatMap(t=>t.keyframes??[]).filter(k=>k.channel==='rotation')[1].time;
    if(Math.abs(middle-(me?0.513:0.5))>1e-6 || (attack.animators.effects?.keyframes?.[0]?.data_points[0]?.script==='mm:BenchWindup')!==me)
      throw Error('Engine adaptation failed: '+v.target+' '+middle);
    if (v.report.findings?.some(f=>f.code==='ANIMATION_EMPTY') || tracks.some(([name])=>frames[name]!==((me&&name==='attack')?4:3)))
      throw Error('Expected three real keys per clip: '+JSON.stringify(frames));
    const bytes = Buffer.from(JSON.stringify(v.model, null, 2));
    const filename = v.filename ?? (v.target + '.bbmodel');
    writeFileSync(resolve(out, filename), bytes);
    evidence.variants.push({target: v.target, middle, uvBoundsChecked:true, frames, width,height, filename, bytes: bytes.length, elements: v.model.elements?.length ?? 0,
      animations: v.model.animations?.length ?? 0, textures: v.model.textures?.length ?? 0, sha256: (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex'),
      report: {ok: v.report.ok, counts: v.report.counts, findings: v.report.findings}});
  }
  if (!evidence.application.isApp || evidence.variants.length !== 2 ||
      !['bettermodel','modelengine'].every(t => evidence.variants.some(v => v.target === t))) throw Error('Missing desktop engine export');
  // Complete all exports while the source tab is active. Loading a variant switches Project.
  const jobs=['batch_alpha','batch_beta'].map((name,i)=>({name,model:exported.data.variants[i].model}));
  const multi=await byId('mc_prepare_variants',{jobs:[...jobs,{name:'bad_item',model:{}}],brief:false},{detail:'full'});
  if(multi.data.ready!==2||multi.data.items[2].ok||multi.data.items.slice(0,2).some(item=>
      item.variants.length!==2||item.variants.some(v=>v.model?.model_identifier!==item.name)))
    throw Error('Real editor batch failed');
  evidence.batch={ready:multi.data.ready,rejected:multi.data.items[2].code};
  const files=[{path:'pack.mcmeta',json:{pack:{pack_format:55,description:'Editor fixture'}}},
    {path:'assets/bench/items/dragon.json',json:{model:{type:'minecraft:model',model:'bench:item/dragon'}}},
    {path:'assets/bench/models/item/dragon.json',json:{textures:{layer0:'bench:item/dragon'}}},
    {path:'assets/bench/textures/item/dragon.png',base64:exported.data.variants[0].model.textures[0].source.split(',')[1]}];
  const args={manifest:evidence.manifest,models:Object.fromEntries(exported.data.variants.map(v=>[v.target,v.model])),
    combat,scene,pack:{files,items:['bench:dragon']}};
  evidence.validation=(await record('mc_server_validate',{action:'validate',args,detail:'full'})).data;
  if(JSON.stringify(evidence.validation.scene?.hashes)!==JSON.stringify(film.hashes))throw Error('Scene hashes diverged');
  const gated=await record('mc_server_package',{action:'package',args:{profile,combat,pack:args.pack},detail:'full'});
  if(!gated.data?.pack?.ok||JSON.stringify(gated.data.manifest)!==JSON.stringify(live))throw Error('Pack gate changed handoff');
  const denied=parse(await client.callTool({name:'mc_server_package',arguments:{action:'package',
    args:{profile,combat,pack:{files:files.slice(0,3)}}}}));
  if(denied.ok||denied.code!=='VALIDATION_FAILED'||!denied.data?.pack?.counts?.MISSING_TEXTURES)
    throw Error('Pack gate did not reject missing texture');
  evidence.packGate=true;
  for(const bad of [{scene:{...scene,cues:[{tick:20,kind:'clip',clip:'missing'}]}},
    {scene:{...scene,cues:[{tick:20,kind:'sound',sound:'bench:missing'}]}},{combat:{...combat,skills:[]}}, {combat:{...combat,animations:{attack:{clip:'absent'}}}},
    {pack:{files:files.slice(0,3)}}]){
    const r=parse(await client.callTool({name:'mc_server_validate',arguments:{action:'validate',args:{...args,...bad}}}));
    if(r.ok||r.code!=='VALIDATION_FAILED')throw Error('Validation did not reject invalid data');
    (evidence.rejections??=[]).push(r.data?.pack?.errors?r.data.pack.counts:r.data?.issues);
  }
  for (const v of evidence.variants) {
    if(evidence.manifest.models[v.target]!==v.sha256)throw Error('Handoff hash differs from editor export: '+v.target);
    const file = resolve(out,v.filename);
    // Read from disk via the installed desktop app, not from the export payload.
    v.reopened = await evaluate('(async()=>{const path=' + JSON.stringify(file) +
      ';const files=await new Promise(resolve=>Blockbench.read([path],{readtype:"text"},resolve));const data=JSON.parse(files[0].content);' +
      'const old=Project.uuid; await Codecs.project.load(data,{path});' +
      'return {hasCue:Project.animations.some(a=>a.name==="attack"&&a.animators.effects?.keyframes?.some(k=>k.data_points?.some(p=>p.script==="mm:BenchWindup"))),newTab:Project.uuid!==old,elements:Project.elements.length,animations:Project.animations.length,textures:Project.textures.length,frames:Object.fromEntries(Project.animations.map(a=>[a.name,Object.values(a.animators).flatMap(b=>b.keyframes??[]).length]))}})()');
    if (v.reopened.hasCue!==(v.target==='modelengine') || !v.reopened.newTab || tracks.some(([name])=>v.reopened.frames[name]!==v.frames[name]) || !['elements','animations','textures'].every(key => v[key]>0 && v[key]===v.reopened[key]))
      throw Error('Desktop readback did not match ' + v.target + ': '+ JSON.stringify(v.reopened));
  }
  evidence.director=await (await import('./editor-director.mjs')).exerciseDirector({
    record,byId,out,client,evaluate,dragon:{manifest:live,models:args.models},stage:opts=>stageModels(opts,true,{
      MINECRAFT_BLOCKBENCH_PORT:String(relay.port),MINECRAFT_BLOCKBENCH_TOKEN:token
    })
  });
  evidence.motion=await (await import('./editor-molang.mjs')).exerciseMotion({evaluate,record,byId,out,client});
  }else evidence.focus='dev9';
  if(o['complex-only']){
    evidence.focus='complex';
    evidence.complex=await (await import('./editor-complex.mjs')).exerciseComplex({evaluate,record,byId,out});
  }else evidence.dev9=await (await import('./editor-dev9.mjs')).exerciseDev9({evaluate,record,byId,out,client,stage:opts=>stageModels(opts,true,{
    MINECRAFT_BLOCKBENCH_PORT:String(relay.port),MINECRAFT_BLOCKBENCH_TOKEN:token
  })});
  // Disposable QA relay only. Force loss of the real transport, not a fake
  // UI reconnect. No model edits are issued during or after the restart.
  const snapshot=()=>evaluate('JSON.stringify([Project.uuid,Group.all.map(g=>g.uuid),Cube.all.map(c=>c.uuid),Animation.all.map(a=>a.uuid)])');
  const pre=await snapshot(),port=relay.port;
  const began=Date.now();
  await client.close();await relay.close();
  relay=await startRelay({port,token,pluginFile:plugin});
  await waitUntil(()=>relay.connected(),30000,'automatic editor reconnect');
  client=new Client({name:'post-reconnect-probe',version:'1'});
  await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:'+port+'/mcp'),{requestInit:{headers:{Authorization:'Bearer '+token}}}));
  const after=await waitUntil(async()=>{
    const env=parse(await client.callTool({name:'mc_status',arguments:{action:'status'}}));
    const editors=env.data?.editors;
    return env.data?.status==='ready'&&editors?.length===1&&Number.isFinite(editors[0].latencyMs)&&editors[0];
  },20000,'fresh heartbeat after relay restart');
  if(pre!==await snapshot()||!active.id||active.id!==after.id)throw Error('Editor identity or project changed');
  if(after.pluginBuild!==active.buildId||after.buildId!==active.buildId||after.buildStatus!=='OK')throw Error('Build changed after reconnect');
  evidence.reconnect={sameBuild:true,ms:Date.now()-began,sameEditor:true,sameProjectAndParts:true,latencyMs:after.latencyMs};
  evidence.ok = true;
  writeFileSync(resolve(out, 'editor-engine-export-evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ok: evidence.ok, application: evidence.application, variants: evidence.variants, calls: evidence.calls.map(c => `${c.tool}.${c.action}:${c.ms}ms`)}, null, 2));
} catch (error) {
  evidence.error = String(error?.message ?? error).slice(0, 1500); process.exitCode = 1; console.error(evidence.error);
  try { mkdirSync(out, {recursive: true}); writeFileSync(resolve(out, 'editor-engine-export-evidence.json'), JSON.stringify(evidence, null, 2) + '\n'); } catch {}
} finally {
  cdp?.close(); await client?.close().catch(() => {}); await relay.close(); await sleep(150);
}
