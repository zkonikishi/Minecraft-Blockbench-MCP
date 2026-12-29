// Isolated real-Blockbench smoke for the v2 facade. Requires an explicitly
// launched test profile with CDP (see docs/reports/EDITOR-SMOKE.md); never runs
// against a shared editor. Creates one disposable test tab in that profile.
import {writeFileSync, mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';
import {startRelay} from '../relay/server.mjs';
import {operation} from './editor-transport.mjs';
import {VERSION} from '../relay/protocol.mjs';
import {root} from './bundle-options.mjs';

if (!process.argv.includes('--confirm-isolated-desktop')) throw new Error('Pass --confirm-isolated-desktop only after launching a disposable Blockbench test profile');
const plugin = resolve(process.env.MINECRAFT_BLOCKBENCH_PLUGIN_FILE || resolve(root, 'dist/minecraft_blockbench_mcp.js'));
const cdp = process.env.BLOCKBENCH_CDP_URL || 'http://127.0.0.1:39803';
const output = resolve(process.env.BLOCKBENCH_TEST_DIR || resolve(root, '.test-output'));
const evidenceFile = resolve(output, 'editor-smoke-evidence.json');
mkdirSync(output, {recursive: true});
const token = randomBytes(32).toString('hex');
const readerKey = randomBytes(32).toString('hex');
const relay = await startRelay({port: 0, token, pluginFile: plugin,
  clients: [{id: 'reviewer', token: readerKey, permissions: ['read']}]});
const report = {schema: 1, testedAt: new Date().toISOString(), version: VERSION, plugin, cdp,
  editorVerified: false, runtimeVerified: false, calls: [], messages: []};
let client, reader, cdpWs, finished = false;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitUntil(check, ms, label) {
  const started = Date.now();
  while (Date.now() - started < ms) { const value = await check(); if (value) return value; await sleep(100); }
  throw new Error('Timed out waiting for ' + label);
}
try {
  const targets = await (await fetch(`${cdp}/json/list`)).json();
  const target = targets.find(t => t.type === 'page' && t.url.startsWith('file:') && t.title.includes('Blockbench'));
  if (!target) throw new Error('No Blockbench page target at ' + cdp);
  cdpWs = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { cdpWs.once('open', resolve); cdpWs.once('error', reject); });
  let id = 0; const pending = new Map();
  cdpWs.on('message', bytes => {
    const message = JSON.parse(String(bytes));
    if (['Runtime.executionContextsCleared','Inspector.targetCrashed','Inspector.detached'].includes(message.method))
      (report.pageEvents??=[]).push(message.method);
    if (message.id) { pending.get(message.id)?.(message); pending.delete(message.id); }
    if (message.method === 'Runtime.exceptionThrown') report.messages.push({kind: 'exception', details: message.params?.exceptionDetails?.text ?? 'exception'});
    if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params?.type)) {
      report.messages.push({kind: message.params.type, args: (message.params.args || []).slice(0, 2).map(arg => String(arg.value ?? arg.description ?? '')).slice(0, 200)});
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => { pending.delete(n); reject(new Error('CDP timeout: ' + method)); }, 30000);
    pending.set(n, message => { clearTimeout(timer); message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result); });
    cdpWs.send(JSON.stringify({id: n, method, params}));
  });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
    if (r.exceptionDetails) throw new Error('CDP evaluate failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 500));
    return r.result.value;
  };
  await send('Runtime.enable');
  await send('Inspector.enable');
  await evaluate(`(()=>{
    const close=WebSocket.prototype.close;
    globalThis.__bridgeTrace=[];
    WebSocket.prototype.close=function(...args){
      if(this.url.endsWith('/bridge'))__bridgeTrace.push({type:'local',code:args[0],stack:String(new Error().stack).split('\\n').slice(1,7).map(l=>l.split('(')[0].slice(0,80))});
      return close.apply(this,args);
    };
    return true;
  })()`);
  report.application = await evaluate('({version:Blockbench.version,isApp,platform:Blockbench.platform})');
  if (!report.application?.isApp) throw new Error('Target is not the installed Blockbench application');
  await evaluate(`globalThis.__v2SmokeMessages=[];globalThis.__v2SmokeOriginalMessage??=Blockbench.showQuickMessage;Blockbench.showQuickMessage=function(...args){globalThis.__v2SmokeMessages.push(String(args[0]));return globalThis.__v2SmokeOriginalMessage.apply(this,args)};true`);
  await evaluate(`Promise.resolve(new Plugin().loadFromFile({path:${JSON.stringify(plugin)},name:'minecraft_blockbench_mcp.js',content:''},false)).then(()=>true)`);
  await waitUntil(() => evaluate('Boolean(BarItems.minecraft_blockbench_mcp_connect && settings.minecraft_blockbench_mcp_token && settings.minecraft_blockbench_mcp_relay)'), 15000, 'plugin settings and action');
  await evaluate(`settings.minecraft_blockbench_mcp_token.value=${JSON.stringify(token)};settings.minecraft_blockbench_mcp_relay.value=${JSON.stringify(`ws://127.0.0.1:${relay.port}/bridge`)};settings.minecraft_blockbench_mcp_autoconnect.value=true;BarItems.minecraft_blockbench_mcp_connect.trigger();true`);
  await waitUntil(() => relay.connected(), 20000, 'plugin connection to Relay');
  report.connected = true;

  client = new Client({name: 'v2-editor-smoke', version: '2'});
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}/mcp`), {
    requestInit: {headers: {Authorization: `Bearer ${token}`}},
  }));
  // The relay hello precedes the first completed editor round trip. Only
  // poll a read-only probe here. Never replay a project mutation on failure.
  const active = await waitUntil(async () => {
    const response = await client.callTool({name:'mc_status',arguments:{action:'status'}});
    const state = JSON.parse(response.content.find(c=>c.type==='text').text).data;
    const editor = state?.editors?.[0];
    return state?.status === 'ready' && Number.isFinite(editor?.latencyMs) && editor;
  }, 15000, 'first editor heartbeat');
  report.heartbeatConfirmed = active.latencyMs >= 0;
  report.tools = (await client.listTools()).tools.map(tool => tool.name);
  const parse = result => {
    const text = result.content?.find(part => part.type === 'text')?.text;
    try { return JSON.parse(text); } catch { throw new Error('No JSON envelope: ' + String(text).slice(0, 300)); }
  };
  const record = async (name, args, {expectImage = false} = {}) => {
    const started = Date.now();
    const result = await client.callTool({name, arguments: args});
    const env = parse(result);
    const images = (result.content || []).filter(part => part.type === 'image');
    const entry = {tool: name, action: args.action, ok: env.ok, code: env.code, ms: Date.now() - started,
      dataKeys: env.data && typeof env.data === 'object' ? Object.keys(env.data).slice(0, 12) : [], images: images.length,
      dataSample: JSON.stringify(env.data ?? null).slice(0, 1800)};
    report.calls.push(entry);
    if (!env.ok) throw new Error(`${name}.${args.action} failed: ${JSON.stringify(env).slice(0, 800)}`);
    if (expectImage && !images.length) throw new Error(`${name}.${args.action} returned no image content`);
    return {env, result, images};
  };
  const fromOperation = async (legacy, args, options) => {
    const mapping = operation(legacy);
    if (!mapping) throw new Error('Unmapped legacy fixture call: ' + legacy);
    return await record(mapping.tool, {action: mapping.action, args: mapping.provider ? {...args,provider:mapping.provider} : args, detail: options?.detail ?? 'summary', ...(options?.extra ?? {})}, options);
  };
  if (!Array.isArray(report.tools) || report.tools.length < 50 || report.tools.length > 57) throw new Error('Unexpected v2 editor tool count: ' + report.tools?.length);
  const status = await record('mc_status', {action: 'status'});
  if (status.env.data.status !== 'ready' || status.env.data.pluginVersion !== VERSION || status.env.data.protocolVersion !== 2) {
    throw new Error('Status is not ready/protocol-matched: ' + JSON.stringify(status.env.data).slice(0, 500));
  }
  report.editorId = status.env.data.editors?.[0]?.id;
  if(status.env.data.blockbenchVersion!==report.application.version) throw Error('Editor version not forwarded');
  const resolved = parse(await client.callTool({name:'mc_tool_catalog', arguments:{action:'actions',args:{query:'创建方块',brief:true}}}));
  if (resolved.data?.actions?.join()!=='mc_model_create.cube') throw Error('Duplicate cube entries in desktop search');
  report.canonicalSearch = resolved.data.actions;
  for (const [name,action,code] of [['studio_list_outline','outline','UNKNOWN_TOOL'],['mc_model_query','list_outline','UNKNOWN_ACTION']]) {
    const retired=parse(await client.callTool({name,arguments:{action,args:{}}}));
    if (retired.code!==code) throw Error('Retired call was not rejected: '+name+'.'+action);
  }
  report.retiredCallsRejected=true;

  // A second MCP session has its own identity, inventory and read-only scope.
  reader = new Client({name: 'v2-desktop-reviewer', version:'2'});
  await reader.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:' + relay.port + '/mcp'), {
    requestInit: {headers: {Authorization: 'Bearer ' + readerKey}},
  }));
  const inventory = (await reader.listTools()).tools;
  const readerStatus = parse(await reader.callTool({name:'mc_status', arguments:{action:'status'}}));
  const denied = await reader.callTool({name:'mc_project_create', arguments:{action:'create',args:{name:'must_not_create'}}});
  if (readerStatus.data.session.clientId !== 'reviewer' || !report.editorId ||
      readerStatus.data.editors[0].id !== report.editorId || inventory.some(t => t.name === 'mc_project_create') ||
      !denied.isError || parse(denied).code !== 'PERMISSION_DENIED') throw Error('Read-only session isolation failed');
  report.sharedRelay = {readerTools:inventory.length, sameEditor:true, deniedWrite:true};

  // Real editor authoring through the v2 canonical tool layer.
  report.refineOnly=process.argv.includes('--refine-only');
  if(!report.refineOnly){
  const project = await record('mc_project_create', {action: 'create', args: {name: 'v2_editor_smoke', target: 'both', texture_size: 16}});
  report.project = project.env.data?.result?.name ?? project.env.data?.name ?? null;
  if (report.project !== 'v2_editor_smoke' || project.env.data?.format !== 'free') throw new Error('Editor did not create the disposable free project');
  const scaffold = await fromOperation('mc_scaffold_creature', {archetype: 'dragon', hitbox: false}, {detail: 'full'});
  const createdParts = scaffold.env.data?.result?.created;
  if (!Array.isArray(createdParts) || createdParts.length < 10) throw new Error('Dragon scaffold did not create expected parts: ' + JSON.stringify(createdParts).slice(0, 300));
  report.scaffold = {createdParts: createdParts.length, stage: scaffold.env.data?.stage};
  await fromOperation('mc_create_animation_set', {});
  // Exercise the two v2-only animation tools on real Blockbench animation
  // objects, including apply + Undo/Redo and creation/removal of a transition clip.
  const transform = operation('mc_transform_keyframes');
  const linearWalk = [0, .25, .5, .75, 1].map((time, i) => ({time, channel: 'rotation', value: [i * 10, 0, 0]}));
  await record(transform.tool, {action: transform.action, args: {animation: 'walk', node: 'left_front_leg', replace: true, keys: linearWalk}, detail: 'full'});
  const walkDry = await record('mc_animation_optimize', {action: 'optimize', args: {animation: 'walk', tolerance: .01, apply: false}, detail: 'full'});
  const dryData = walkDry.env.data?.report ?? walkDry.env.data;
  if (!(dryData?.keysBefore > dryData?.keysAfter) || dryData?.changed !== true) throw new Error('Animation optimize dry-run did not find redundant real keys: ' + JSON.stringify(walkDry.env.data).slice(0, 500));
  const walkApply = await record('mc_animation_optimize', {action: 'optimize', args: {animation: 'walk', tolerance: .01, apply: true}, detail: 'full'});
  const applyData = walkApply.env.data?.report ?? walkApply.env.data;
  const walkAfter = await record('mc_animation_optimize', {action: 'optimize', args: {animation: 'walk', tolerance: .01, apply: false}, detail: 'full'});
  const afterData = walkAfter.env.data?.report ?? walkAfter.env.data;
  if (afterData?.keysBefore !== applyData?.keysAfter || afterData?.keysAfter !== applyData?.keysAfter) throw new Error('Applied keyframe compression was not read back from the editor');
  await record('mc_project_save', {action: 'undo'});
  const undone = await record('mc_animation_optimize', {action: 'optimize', args: {animation: 'walk', tolerance: .01, apply: false}, detail: 'full'});
  const undoneData = undone.env.data?.report ?? undone.env.data;
  if (undoneData?.keysBefore !== dryData.keysBefore) throw new Error('Undo did not restore the original keyframe count');
  await record('mc_project_save', {action: 'redo'});
  const redone = await record('mc_animation_optimize', {action: 'optimize', args: {animation: 'walk', tolerance: .01, apply: false}, detail: 'full'});
  const redoneData = redone.env.data?.report ?? redone.env.data;
  if (redoneData?.keysBefore !== applyData.keysAfter) throw new Error('Redo did not restore the compressed keyframe count');
  report.animationOptimize = {before: dryData.keysBefore, after: applyData.keysAfter, undoRestored: undoneData.keysBefore, redoRestored: redoneData.keysBefore};
  const linearIdle = [0, .25, .5, .75, 1].map((time, i) => ({time, channel: 'rotation', value: [50 - i * 10, 0, 0]}));
  await record(transform.tool, {action: transform.action, args: {animation: 'idle', node: 'left_front_leg', replace: true, keys: linearIdle}, detail: 'full'});
  const transitionArgs = {from: 'walk', to: 'idle', name: 'walk_to_idle', duration: .5, fps: 8, easing: 'smoothstep', apply: true};
  const transition = await record('mc_animation_transition', {action: 'transition', args: {...transitionArgs, apply: false}, detail: 'full'});
  const transitionDry = transition.env.data?.report ?? transition.env.data;
  if (!(transitionDry?.tracks >= 1) || !(transitionDry?.keys >= 5)) throw new Error('Animation transition dry-run had no shared tracks: ' + JSON.stringify(transition.env.data).slice(0, 500));
  const transitionApply = await record('mc_animation_transition', {action: 'transition', args: transitionArgs, detail: 'full'});
  const transitionData = transitionApply.env.data?.report ?? transitionApply.env.data;
  if (!transitionData?.uuid) throw new Error('Transition apply did not create a new animation');
  const duplicate = parse(await client.callTool({name: 'mc_animation_transition', arguments: {action: 'transition', args: transitionArgs, detail: 'full'}}));
  if (duplicate.ok !== false) throw new Error('Duplicate transition name was unexpectedly accepted');
  await record('mc_project_save', {action: 'undo'});
  const recreated = await record('mc_animation_transition', {action: 'transition', args: transitionArgs, detail: 'full'});
  const recreatedData = recreated.env.data?.report ?? recreated.env.data;
  if (!recreatedData?.uuid) throw new Error('Undo did not remove the transition clip before recreation');
  report.animationTransition = {tracks: transitionDry.tracks, keys: transitionDry.keys, createdUuid: transitionData.uuid, undoRemovedThenRecreated: true};
  await fromOperation('craft_ensure_texture', {name: 'acceptance_texture', width: 128, height: 128, fill: '#358070'});
  await fromOperation('craft_pack_box_uv', {mode: 'face', auto_resize: true});
  const quality = await fromOperation('mc_quality_pass', {target: 'bettermodel'});
  report.quality = {keys: Object.keys(quality.env.data ?? {}), sourceUnchanged: quality.env.data?.sourceUnchanged};
  const audit = quality.env.data.after === 'unchanged' ? quality.env.data.before : quality.env.data.after;
  if (quality.env.data.sourceUnchanged !== true || !audit?.errors || Object.keys(audit.errors).length ||
      audit.warnings?.UV_BOUNDS || quality.env.data.remappedFaces !== 0) {
    throw Error('The desktop atlas required UV repair or had out-of-range coordinates');
  }
  report.quality.uvBoundsWarnings = audit.warnings?.UV_BOUNDS ?? 0;
  report.quality.remappedFaces = quality.env.data.remappedFaces;
  {
    const args={target:'both',brief:true,profile:{usage:'mob',molang_extension:'unknown'}};
    const current=(await record('mc_validate_project',{action:'audit_model',args,detail:'full'})).env.data;
    const preview=(await record('mc_export_model',{action:'export_bbmodel',args,detail:'full'})).env.data;
    if(current?.passed!==true||current?.compatibility?.usage!=='mob'||current.warnings?.ME_HITBOX_MISSING!==1||
       !preview?.previewOnly||preview.report?.compatibility?.usage!=='mob'||preview.report.warnings?.ME_HITBOX_MISSING!==1)
      throw Error('Expected matching profile diagnostics on real editor and export preview');
    report.engineProfile=current.compatibility;
  }
  {
    // Introduce two deterministic faults only on this disposable desktop fixture.
    const fault=await evaluate('(()=>{Modes.options.edit.select();const c=Cube.all[0],copy=new Cube(c.getSaveCopy());copy.init();copy.addTo(c.parent);copy.name=c.name;const face=Cube.all[1].faces.north;face.uv.splice(0,4,-3,1,1,4);Canvas.updateAll();return {count:Cube.all.length,id:Cube.all[1].uuid,copy:copy.uuid}})()');
    const state=()=>evaluate('(()=>{const c=Cube.all.find(c=>c.uuid==='+JSON.stringify(fault.id)+');return {count:Cube.all.length,u:c.faces.north.uv[0],copy:Cube.all.some(c=>c.uuid==='+JSON.stringify(fault.copy)+')}})()');
    const repair=async args=>(await record('mc_model_optimize',{action:'repair',args,detail:'full'})).env.data;
    const forbidden=await reader.callTool({name:'mc_model_optimize',arguments:{action:'repair',args:{}}});
    if(!forbidden.isError)throw Error('Repair was accessible to a read-only client');
    const before=await state();
    const plan=await repair({deduplicate:true});
    if(plan.translatedFaces!==1||plan.removedCubes!==1||!plan.ticket||JSON.stringify(before)!==JSON.stringify(await state()))
      throw Error('Invalid repair preview: '+JSON.stringify({plan,before}));
    if(process.argv.includes('--repeat-plugin')){
      const beforeId=relay.status().editorId;
      await evaluate(`Promise.resolve(new Plugin().loadFromFile({path:${JSON.stringify(plugin)},name:'minecraft_blockbench_mcp.js',content:''},false)).then(()=>true)`);
      await sleep(250);
      if(!beforeId||beforeId!==relay.status().editorId||relay.status().lastDisconnect)
        throw Error('Duplicate file load replaced the active bridge');
      report.sameBridgeAfterReload=true;
    }
    // Isolated profile only: lose exactly one post-commit reply. Do not replay
    // the request. A single native Undo must restore both injected faults.
    const drop=process.argv.includes('--drop-repair-reply');
    if(drop)await evaluate(`(()=>{
      const send=WebSocket.prototype.send;
      globalThis.__lostRepair=0;
      WebSocket.prototype.send=function(frame){
        if(this.url.endsWith('/bridge')&&typeof frame==='string'&&frame.includes('committed')){
          const r=JSON.parse(frame);
          if(r.type==='result'&&JSON.parse(r.result.content[0].text).committed){
            WebSocket.prototype.send=send;
            globalThis.__lostRepair++;
            this.close(4010,'Disposable test');return;
          }
        }
        return send.call(this,frame);
      };
      return true;
    })()`);
    const done=await repair({commit:true,ticket:plan.ticket});
    if(drop){
      const lost=await evaluate('globalThis.__lostRepair');
      const recovered=relay.stats().recoveredRepairs;
      if(lost!==1||recovered!==1)throw Error('Expected one interrupted and recovered repair');
      report.recovery={lost,recovered,disconnect:relay.status().lastDisconnect};
    }
    const fixed=await state();
    if(!done.committed||fixed.count!==fault.count-1||fixed.copy||fixed.u!==0||done.remainingUvBounds!==0)
      throw Error('Invalid native repair: '+JSON.stringify({fixed,done}));
    await record('mc_project_save',{action:'undo'});
    const restored=await state();
    await record('mc_project_save',{action:'redo'});
    const redone=await state();
    if(JSON.stringify(restored)!==JSON.stringify(before)||JSON.stringify(redone)!==JSON.stringify(fixed))
      throw Error('Repair undo/redo mismatch: '+JSON.stringify({before,fixed,restored,redone}));
    report.liveRepair={before,fixed,restored,redone,deniedReadOnly:true};
  }
  const preview = await fromOperation('craft_capture_views', {views: ['iso'], max_edge: 768, format: 'png'}, {expectImage: true});
  const png = preview.images[0];
  const previewFile = resolve(output, 'editor-smoke-preview.png');
  writeFileSync(previewFile, Buffer.from(png.data, 'base64'));
  report.preview = {file: previewFile, mimeType: png.mimeType, bytes: Buffer.byteLength(png.data, 'base64')};
  // A valid PNG may still show only a single face if texture UV dimensions drift.
  const coverage = await evaluate('(async()=>{const image=new Image();image.src="data:image/png;base64,' + png.data +
    '";await image.decode();const ctx=new OffscreenCanvas(image.width,image.height).getContext("2d");' +
    'ctx.drawImage(image,0,0);const rgba=ctx.getImageData(0,0,image.width,image.height).data;' +
    'let count=0;for(let i=3;i<rgba.length;i+=4)if(rgba[i]>127)count++;return count/(image.width*image.height)})()');
  report.preview.opaqueFraction = coverage;
  if (!(coverage > .04 && coverage < .85)) throw Error('Unexpected dragon preview coverage: ' + coverage);
  const pipeline = await record('mc_workflow', {action: 'pipeline', args: {steps: [
    {tool: 'mc_status', action: 'status'},
    {tool: operation('studio_list_outline').tool, action: operation('studio_list_outline').action, args: {}},
  ]}});
  if (!pipeline.env.ok || pipeline.env.data.completed !== 2) throw new Error('Editor v2 pipeline did not complete');
  if (pipeline.env.data.steps !== undefined) throw new Error('Summary pipeline unexpectedly returned verbose step data');
  const [outline, brief] = await Promise.all([
    reader.callTool({name:'mc_model_query', arguments:{action:'outline',args:{}}}),
    client.callTool({name:'mc_status', arguments:{action:'status',args:{brief:true}}}),
  ]);
  const during = parse(brief).data.status;
  const after = parse(await reader.callTool({name:'mc_status', arguments:{action:'status',args:{brief:true}}}));
  report.sharedRelay.statusDuringRead = during;
  report.sharedRelay.statusAfterRead = after.data.status;
  if (!parse(outline).ok || !['busy','ready'].includes(during) || after.data.status !== 'ready') throw Error('Shared relay read failed: ' + JSON.stringify({outline:parse(outline).code, status:parse(brief).data?.status}));
  report.sharedRelay.concurrentRead = true;
  // Real readback: native transaction, multi-view rig generation, loop verification.
  const groups=Array.from({length:2},(_,j)=>Array.from({length:60},(_,k)=>({
    kind:'cube',name:'tile_'+j+'_'+k,parent:'body',from:[k,30+j,0],to:[k+1,31+j,1]
  })));
  const tileCount=()=>evaluate('Cube.all.filter(c=>c.name.startsWith("tile_")).length');
  const batch=await fromOperation('mc_build_batch',{chunks:groups},{detail:'full'});
  if(!batch.env.data.ticket||await tileCount()!==0)throw Error('Bad chunk preview');
  await fromOperation('mc_build_batch',{ticket:batch.env.data.ticket,commit:true},{detail:'full'});
  const applied=await tileCount();
  await record('mc_project_save',{action:'undo'});
  const reverted=await tileCount();
  if(applied!==120||reverted!==0)throw Error('Native multi-chunk undo failed');
  report.chunked={applied,reverted};
  const make=async design=>(await fromOperation('mc_studio',{action:'review',design},{detail:'full'})).env.data;
  const flat=await make({name:'moss_watch',prompt:'原版风格 森林 四足'});
  if(!flat.plan||flat.detail||flat.check?.needsReview)throw Error('Vanilla review failed');
  report.vanilla={parts:flat.cubes,bones:flat.bones,views:flat.check.metrics.length};
  const creature=await make({name:'ember_fox',prompt:'冰霜四足'});
  const deliver=async design=>(await fromOperation('mc_studio',{action:'deliver',design},{detail:'full'})).env.data;
  const boss=await deliver({name:'aurora',prompt:'大型 冰霜 龙',accessories:['crown','middle_legs','pincers'],performance:true});
  const hero=await deliver({name:'lantern_keeper',prompt:'修长 红嫁衣',face:'tapered',combo:{steps:['turn','attack','hurt']},materials:{strength:1.3},props:['bell','fan'],finish:'embroidered',glow:true,performance:true});
  const checks=[boss,hero].map(x=>({walk:x.walk,run:x.runGait,views:x.check?.metrics,bones:x.bones,
    clips:x.clips,needsReview:x.needsReview,glowReady:x.glowReady}));
  report.delivery=checks;report.adjustment=hero.adjustment;
  if(!hero.glowReady||checks.some(x=>x.walk.frames.length!==4||x.views.length!==5||
    x.walk.frames.some(f=>f.state!=='clear')||!x.run?.stable))throw Error('Studio delivery validation failed');
  const readback=await evaluate('(()=>{const clip=Project.animations.find(a=>a.name==="walk");return {parts:Cube.all.length,bones:Group.all.length,tracks:Object.values(clip.animators).filter(a=>/locks|sleeve|hem/.test(a.name)&&a.keyframes.length>0).length}})()');
  report.studio={readback,hero:hero.figurePlan,biped:hero.gait,quadruped:creature.gait,views:hero.check,beastViews:creature.check};
  if(hero.issues.errors!==0||creature.issues.errors!==0||hero.check?.metrics?.length!==5||creature.check?.metrics?.length!==4||
    !hero.gait.stable||!creature.gait.stable||creature.gait.feet!==4||readback.tracks!==10||
    hero.check?.error||creature.check?.error||hero.check?.needsReview||creature.check?.needsReview)
    throw Error('Studio readback or review failed: '+JSON.stringify(report.studio));
  const sequence=await fromOperation('mc_visual_animation',{animation:'combo',times:[0,1.45,2.25],views:['iso'],max_edge:192},{expectImage:true});
  if(sequence.images.length!==3||new Set(sequence.images.map(img=>img.data)).size<2)throw Error('Missing or static combo');
  report.combo={seconds:hero.combo.seconds,captures:sequence.images.length};
  const portraits=await fromOperation('craft_capture_views',{views:['north','iso'],max_edge:720,format:'png'},{expectImage:true});
  portraits.images.forEach((image,i)=>writeFileSync(resolve(output,'figure-'+i+'.png'),Buffer.from(image.data,'base64')));
  if(!hero.adjustment?.accepted||hero.adjustment.before<1||hero.adjustment.after!==0||
    hero.needsReview||boss.needsReview)throw Error('Clearance regression');
  const cues=[{clip:'attack',at:.25,bone:'head',particle:{id:'demo:mist',shape:'helix',count:16}},
    {clip:'attack',at:.5,bone:'body',camera:{view:'iso'},sound:{id:'demo:bell'}}];
  const fx=(await fromOperation('mc_studio_pack',{revision:hero.revision,cues},{detail:'full'})).env.data;
  const shots=await fromOperation('mc_visual_animation',{animation:'attack',times:cues.map(c=>c.at),views:['iso'],max_edge:192},{expectImage:true});
  report.cues=fx.reports.performance;
  if(report.cues.particles!==16||report.cues.sounds!==1||shots.images.length!==2)throw Error('Cue sheet mismatch');
  const ref=(await fromOperation('mc_studio_reference',{current:true,size:192},{detail:'full'})).env.data;
  if(ref.design?.colors.length!==4||ref.design?.reference?.side.length!==32)throw Error('Missing reference');
  report.reference={edge:ref.edge,swatches:ref.swatches};
  const {refineFigure}=await import('./refine-desktop.mjs');
  report.refinedFigure=await refineFigure({evaluate,record,fromOperation,output});
  const hull=await make({...ref.design,geometry:'hull',hullBudget:96,name:'cast'});
  if(hull.issues?.errors!==0||!hull.hull?.merged||hull.hull.merged>96||hull.check?.needsReview)throw Error('Reference hull failed');
  report.hull=hull.hull;
  const mats=(await fromOperation('mc_studio_pack',{revision:hero.revision},{detail:'full'})).env.data;
  report.materials=mats.files.filter(f=>f.path.startsWith('materials/')).map(f=>[f.path,f.bytes]);
  if(report.materials.length!==5||report.materials.some(m=>!m[1]))throw Error('Missing material map');
  const handoff=(await fromOperation('mc_studio_pack',{revision:hero.revision,handoff:true,include_files:true,
    targets:['bettermodel','modelengine','geckolib']},{detail:'full'})).env.data;
  const models=Object.fromEntries(['bettermodel','modelengine'].map(n=>
    [n,JSON.parse(handoff.files.find(f=>f.path.startsWith(n+'/')).content)]));
  await record('mc_server_validate',{action:'validate',args:{manifest:handoff.manifest,models},detail:'full'});
  report.handoff={files:handoff.manifest.inventory.length,gecko:handoff.reports.geckolib.validation};
  const resultBatch=(await fromOperation('mc_studio',{action:'produce',
    design:{performance:true},variants:[{name:'pine',prompt:'森林 四足'},{name:'ice',prompt:'冰霜 四足'}],
    production:{handoff:true}},{detail:'full'})).env.data;
  report.production=resultBatch.counts;
  if(resultBatch.counts.ready!==2||!resultBatch.items.every(i=>i.editorChecked&&i.total===3&&!i.files))
    throw Error('Studio production failed: '+JSON.stringify(resultBatch));
  }
  const {refineDesktop}=await import('./refine-desktop.mjs');
  report.refinement=await refineDesktop({evaluate,record,fromOperation,output,client});
  report.editorVerified = true;
  report.finalMessages = await evaluate('globalThis.__v2SmokeMessages || []');
  finished = true;
} catch (error) {
  report.disconnect=relay.status().lastDisconnect;
  report.error = String(error?.message ?? error).slice(0, 1200);
  process.exitCode = 1;
} finally {
  if (cdpWs?.readyState === WebSocket.OPEN) {
    try {
      if(!finished)await sleep(900);
      const trace=await new Promise(resolve=>{
        const timer=setTimeout(()=>resolve(null),1500);
        const n=900000;
        const read=raw=>{const r=JSON.parse(raw);if(r.id!==n)return;
          clearTimeout(timer);cdpWs.off('message',read);resolve(r.result?.result?.value??null);};
        cdpWs.on('message',read);
        cdpWs.send(JSON.stringify({id:n,method:'Runtime.evaluate',params:{expression:'globalThis.__bridgeTrace',returnByValue:true}}));
      });
      report.bridgeTrace=trace;
      cdpWs.close();
    } catch {}
  }
  await reader?.close().catch(() => {});
  await client?.close().catch(() => {});
  await relay.close();
  await sleep(150);
  writeFileSync(evidenceFile, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({editorVerified: report.editorVerified, application: report.application, toolCount: report.tools?.length, error: report.error, calls: report.calls.map(c => `${c.tool}.${c.action}:${c.code}:${c.ms}ms`), preview: report.preview}, null, 2));
}
