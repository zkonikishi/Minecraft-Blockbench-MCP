import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {WebSocket} from 'ws';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {compareViews} from '../relay/sync.mjs';
import {captureInitial,compileMotion,verifyEditorFrames} from '../relay/motion-reference.mjs';
import {checkTrace,exportTrace} from '../scripts/sync-report.mjs';
import {startRelay} from '../relay/server.mjs';
import {startOrReuseRelay} from '../relay/launcher.mjs';
import {VERSION,PROTOCOL_VERSION} from '../relay/protocol.mjs';
import {pairId,writeBuildInfo,buildFingerprints,verifyBuild} from '../scripts/build-info.mjs';

const sha=data=>createHash('sha256').update(data).digest('hex');
const temp=async t=>{
  const dir=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR||tmpdir(),'rc-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
};
const token=randomBytes(32).toString('hex');
const mcp=async port=>{
  const c=new Client({name:'rc-test',version:'1'});
  await c.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:'+port+'/mcp'),
    {requestInit:{headers:{Authorization:'Bearer '+token}}}));
  return c;
};
const invoke=async(c,name,action,args,detail='full')=>{
  const reply=await c.callTool({name,arguments:{action,args,detail}});
  return JSON.parse(reply.content.find(p=>p.type==='text').text);
};

test('served builds pin verified bytes, reject stale same-version sockets and do not evict the working editor',async t=>{
  const dir=await temp(t),pluginFile=join(dir,'minecraft_blockbench_mcp.js');
  const fingerprints=await buildFingerprints(process.cwd()),id=pairId(fingerprints);
  const stale=pairId({...fingerprints,relay:'b'.repeat(64)});
  const bytes='/*! Minecraft Blockbench MCP | AGPL-3.0-only */\nconst version="'+VERSION+'", id="'+id+'";';
  await writeFile(pluginFile,bytes);
  await writeFile(join(dir,'SHA256SUMS'),sha(bytes)+'  minecraft_blockbench_mcp.js\n');
  const publish=f=>writeBuildInfo(dir,{version:VERSION,protocolVersion:PROTOCOL_VERSION,fingerprints:f});
  await publish({...fingerprints,relay:'b'.repeat(64)});
  await assert.rejects(verifyBuild(dir),/paired build/);
  await assert.rejects(startRelay({token,port:0,pluginFile}),e=>e.code==='BUILD_MISMATCH');
  await publish(fingerprints);
  const relay=await startRelay({token,port:0,pluginFile}),sockets=[];
  let client;
  try{
    const connect=async buildId=>{
      const ws=new WebSocket('ws://127.0.0.1:'+relay.port+'/bridge');
      sockets.push(ws);await once(ws,'open');
      const msg=once(ws,'message');
      ws.send(JSON.stringify({type:'hello',token,editorId:'same',version:VERSION,protocol:PROTOCOL_VERSION,buildId,tools:[]}));
      return JSON.parse(String((await msg)[0]));
    };
    assert.equal((await connect(undefined)).code,'BUILD_MISMATCH');
    client=await mcp(relay.port);
    const status=await invoke(client,'mc_status','status',{});
    assert.equal(status.data.buildStatus,'BUILD_MISMATCH');assert.equal(status.data.buildId,id);
    assert.equal((await connect(id)).buildId,id);
    assert.equal((await connect(stale)).compatible,false);
    assert.equal(relay.connected(),true);
    assert.equal((await invoke(client,'mc_status','status',{})).data.pluginBuild,id);
    assert((await startOrReuseRelay({port:relay.port,token,pluginFile})).reused);
    await writeFile(pluginFile,'later build');
    const served=await fetch('http://127.0.0.1:'+relay.port+'/minecraft_blockbench_mcp.js');
    assert.equal(await served.text(),bytes);
    await assert.rejects(startOrReuseRelay({port:relay.port,token,pluginFile}),e=>e.code==='BUILD_MISMATCH');
    await writeFile(pluginFile,bytes);
  }finally{for(const ws of sockets)ws.terminate();await client?.close();await relay.close()}
  const old=await startRelay({port:0,token});
  try{await assert.rejects(startOrReuseRelay({port:old.port,token,pluginFile}),e=>e.code==='RELAY_BUILD_CONFLICT')}
  finally{await old.close()}
});

// Generate observed X rotations, Y rotations and translations analytically,
// without calling the source sampler. Four clients use disjoint display IDs.
function fixture(){
  const group=(name,origin)=>({uuid:'g_'+name,name,origin});
  const groups=[group('hitbox',[0,16,0]),group('body',[0,8,0]),group('west',[-4,12,0]),
    group('east',[4,12,0]),group('flag',[4,8,0]),group('head',[0,16,0])];
  const branch=(s,more=[])=>({uuid:'g_'+s,children:['box_'+s,...more]});
  const outliner=[branch('hitbox'),branch('body'),branch('west'),branch('east',[branch('flag')]),branch('head')];
  const keys=(channel,x,y=0)=>[0,1,2].map(time=>({time,channel,interpolation:'linear',
    data_points:[{x:String(time===1?x:0),y:time===1?y:0,z:0}]}));
  const animators={effects:{type:'effect',keyframes:[{channel:'timeline',time:.3}]}};
  for(const name of ['west','east','head'])animators['g_'+name]={name,type:'bone',
    keyframes:name==='head'?keys('rotation',0,22):[...keys('rotation',70),...keys('position',name==='west'?1:-1)]};
  const model={groups,outliner,animations:[{length:2,name:'bow',loop:'once',animators}]};
  const reference={model,animation:'bow'};
  const timeline=[{tick:6,points:[{x:.5,y:1,z:0,particle:'test'},{x:-.5,y:1,z:0,particle:'test'}]}];
  const dynamic=['west','east','flag','head'];
  const rounds=Array.from({length:4},(_,i)=>{
    const windowStart=1000+5000*i,windowEnd=windowStart+4000;
    const views=Array.from('ABCD',(slot,j)=>{
      const parts=['body',...dynamic].map((bone,k)=>({bone,id:eid(k),offset:[0,0,0]}));
      function eid(k){return j*200+k+4}
      const state=(bone,t)=>{
        const w=1-Math.abs(t-20)/20,a=-70*w*Math.PI/180,d=(4-w)/16;
        const q=[Math.sin(a/2),0,0,Math.cos(a/2)];
        if(bone==='head')return {11:[0,0,0],13:[0,Math.sin(w*11*Math.PI/180),0,Math.cos(w*11*Math.PI/180)]};
        if(bone==='body')return {11:[0,-.5,0],13:[0,0,0,1]};
        if(bone==='flag')return {11:[-d,-.25-.25*Math.cos(a),-.25*Math.sin(a)],13:q};
        return {11:[bone==='west'?d:-d,-.25,0],13:q};
      };
      const initial=parts.map(({id,bone})=>({id,bone,values:state(bone,0)}));
      const start=windowStart+150+7*j;
      const events=[];
      for(let t=1;t<=40;t++){
        const ts=start+50*t;
        for(const {bone,id} of parts.slice(1)){
          const values=state(bone,t);
          if(bone==='head')delete values[11];
          events.push({kind:'move',id,bone,ts,values,changes:bone==='head'?[13]:[11,13]});
        }
        if(t===6){
          events.push({kind:'sound',name:'chime',ts,offset:[0,0,0]});
          for(const x of (j%2?[.5,-.5]:[-.5,.5]))events.push({kind:'particle',ts,name:'test',offset:[x,1,0]});
        }
      }
      events.forEach((e,k)=>{e.seq=i*300+k+1});
      return {slot,parts,events,...(i?{}:{initial})};
    });
    return {windowStart,windowEnd,views};
  });
  return {trace:{timeline,dynamic,triggerTick:6,rounds},reference};
}

test('40 ticks across 16 observer windows, 24 pairs, known FK, one stationary bone and distinct per-client IDs',()=>{
  const {trace,reference}=fixture();
  const only=compareViews(trace);
  assert.equal(only.motionVerified,false);assert.equal(only.scope,'peers-only');
  const r=compareViews(trace,reference);
  assert.equal(r.motionVerified,true);assert.equal(r.visualVerified,false);assert.equal(r.runtimeVerified,false);
  assert.equal(r.windows,16);assert.equal(r.pairChecks,24);assert.equal(r.motion.samples,3280);
  assert.equal(r.motion.maxUpdateBlocks,0);assert.equal(r.motion.maxUpdateDeg,0);
  assert.equal(r.motion.byWindow.length,16);
  assert.equal(r.motion.byWindow[0].heldTranslations,80);
  assert.equal(r.motion.byWindow[0].updates,160);
  assert.equal(r.worstPairP95Ms,21);assert.equal(r.motion.maxPhaseMs,0);
  const v=trace.rounds[0].views[0];
  const pose=v.initial.map((e,i)=>({...e,ts:i,kind:'pose'}));
  assert.deepEqual(captureInitial(pose,v.parts,30),v.initial);
  assert.throws(()=>captureInitial(pose.slice(1),v.parts,30),/INITIAL/);
  assert.throws(()=>captureInitial([...pose,pose[0]],v.parts,30),/INITIAL/);
});

test('four clients agreeing on a mirrored, mistimed, reset or corrupted motion cannot validate the source',()=>{
  for(const [reason,change] of [
    ['POSITION',v=>{for(const e of v.initial)if(['west','east'].includes(e.bone))e.values[11][0]*=-1}],
    ['POSITION',v=>{v.events[2].values[11][1]+=.125}],
    ['ROTATION',v=>{v.events[0].values[13][0]*=-1}],
    ['UNIT',v=>{v.events[0].values[13]=[0,0,0,0]}],
    ['FRAMES',v=>{v.events.splice(0,4)}],
    ['PHASE',v=>{for(const e of v.events)if(e.kind==='move')e.ts+=300;v.events.sort((a,b)=>a.ts-b.ts);v.events.forEach((e,i)=>e.seq=i+1)}],
    ['INITIAL',v=>{v.initial.pop()}],
    ['RESET',v=>{v.events.at(-1).kind='pose'}],
    ['FLAGS',v=>{v.events[0].changes=[13]}],
    ['TRANSFORM',v=>{v.events[0].changes.push(12);v.events[0].values[12]=[1,1,1]}]
  ]){
    const {trace,reference}=fixture();
    trace.rounds[0].views.forEach(change);
    assert.equal(compareViews(trace).ok,true,reason);
    const report=checkTrace(trace,reference);
    assert.equal(report.ok,false);
    assert.match(report.code,new RegExp(reason));
    assert.equal(report.motionFailure.round,1);
    assert.equal(report.motionVerified,false);
  }
  const {trace,reference}=fixture();
  trace.rounds[1].views[0].initial=trace.rounds[0].views[0].initial;
  assert.throws(()=>compareViews(trace,reference),/SYNC_RESET/);
  delete trace.rounds[1].views[0].initial;
  trace.rounds[3].views[3].events[0].values[13][0]*=-1;
  assert.throws(()=>compareViews(trace,reference),/SYNC_POSE/);
});

test('strict input cannot silently fall back; mismatched bind, ambiguous clock and unevaluable keys fail closed',()=>{
  const {trace,reference}=fixture();
  assert.throws(()=>compareViews({...trace,requireMotion:true}),/SOURCE_REQUIRED/);
  assert.throws(()=>compareViews({...trace,reference}),/SOURCE_EXTERNAL/);
  for(const mutate of [
    r=>r.animation='other',r=>r.sha256='0'.repeat(64),r=>r.anchorBone='head',
    r=>r.model.groups[2].name='east',r=>r.model.outliner.push(r.model.outliner[0]),
    r=>r.model.animations[0].loop='loop',r=>r.model.animations[0].animators.g_west.name='east',
    r=>r.model.animations[0].animators.g_east.keyframes[0].interpolation='bezier',
    r=>r.model.animations[0].animators.g_west.keyframes[0].data_points[0].x='query.life_time',
    r=>r.model.animations[0].animators.g_east.keyframes[0].time=.0005,
    r=>r.model.animations[0].animators.g_east.keyframes[1].time=2
  ]){
    const copy=structuredClone(reference);mutate(copy);
    assert.throws(()=>compileMotion(copy),/SYNC_SOURCE_/);
  }
  for(const kind of ['death','unsafe_health','STOP','abortReturn','reconnect','disconnected']){
    const v=structuredClone(trace);
    v.rounds[2].views[1].events[0].kind=kind;
    assert.throws(()=>compareViews(v,reference),/CONTINUITY/);
  }
  trace.rounds[1].triggerTick=8;
  assert.throws(()=>compareViews(trace),/PLAN_DRIFT/);
});

test('a static vertical anchor is explicit, common and cannot hide one moving part',()=>{
  const {trace,reference}=fixture();
  for(const {views} of trace.rounds)for(const v of views)for(const e of [...(v.initial??[]),...v.events]){
    if(e.values?.[11])e.values[11][1]+=2.8;
  }
  assert.throws(()=>compareViews(trace,reference),/POSITION/);
  reference.anchorBone='body';
  const s=compareViews(trace,reference).motion;
  assert.equal(s.anchorY,2.8);assert.equal(s.placement,'relative-y');
  trace.rounds[0].views[3].initial[2].values[11][1]+=.1;
  assert.throws(()=>compareViews(trace,reference),/POSITION/);
});

test('CLI report binds bytes to an external handoff, refuses replacement and never exports labels',async t=>{
  const dir=await temp(t),{trace,reference}=fixture();
  const file=join(dir,'trace.json'),modelengine=join(dir,'model.bbmodel'),manifest=join(dir,'handoff.json'),out=join(dir,'ok');
  const bytes=JSON.stringify(reference.model,null,2)+'\n';
  await writeFile(modelengine,bytes);
  await writeFile(manifest,JSON.stringify({schema:1,models:{modelengine:sha(bytes)}}));
  for(const r of trace.rounds)r.views[1].slot='not-a-public-label';
  await writeFile(file,JSON.stringify(trace));
  const opts={trace:file,modelengine,manifest,out,animation:reference.animation};
  const report=await exportTrace(opts);
  assert(report.ok&&report.motionVerified);assert.equal(report.motion.sourceSHA256,sha(bytes));
  assert.equal(report.motion.byWindow,undefined);
  assert(!/not-a-public-label/.test(await readFile(join(out,'sync.json'),'utf8')));
  await assert.rejects(exportTrace(opts),e=>e.code==='EEXIST');
  await writeFile(modelengine,bytes+' ');
  const wrong=await exportTrace({...opts,out:join(dir,'wrong')});
  assert.equal(wrong.code,'SYNC_SOURCE_HASH');
});

test('a held component is counted separately; suppressed major motion fails even when all streams omit it',()=>{
  const {trace,reference}=fixture();
  // Preserve the same tick count via the other primary tracks.
  for(const v of trace.rounds[0].views){
    v.events.splice(2,1);
    v.events.forEach((e,i)=>e.seq=i+1);
  }
  assert(compareViews(trace).ok);
  const r=checkTrace(trace,reference);
  assert.equal(r.code,'SYNC_SOURCE_ROTATION');assert.equal(r.motionFailure.kind,'held');
  assert.equal(r.motionFailure.tick,1);
  const both=fixture();
  for(const round of both.trace.rounds)for(const v of round.views){
    for(const event of v.events)if(event.kind==='move')event.values[13]=event.values[13].map(n=>-n);
  }
  assert(compareViews(both.trace,both.reference).motionVerified);
});

test('independent editor matrices use the hitbox origin; swapping equal-rotation arms is not a match',()=>{
  const {reference,trace}=fixture();
  const view=trace.rounds[0].views[0],plan=compileMotion(reference);
  const current=new Map(view.initial.map(e=>[e.bone,e.values]));
  const frames=Array.from({length:41},(_,t)=>{
    for(const e of view.events.filter(e=>e.kind==='move'&&e.ts===1150+t*50))
      Object.assign(current.get(e.bone),e.values);
    const groups=[{name:'hitbox',p:[0,16,0],q:[0,0,0,1]}];
    for(const [name,v] of current)groups.push({name,
      p:v[11].map((x,k)=>[0,16,0][k]+x*[-16,16,-16][k]),q:v[13].map((x,k)=>x*[-1,1,-1,1][k])});
    return {tick:t,time:t/20,groups};
  });
  assert.equal(verifyEditorFrames(plan,frames).samples,205);
  const [a,b]=['east','west'].map(name=>frames[20].groups.find(g=>g.name===name));
  [a.p,b.p]=[b.p,a.p];
  assert.throws(()=>verifyEditorFrames(plan,frames),e=>e.message==='SYNC_EDITOR_POSE'&&e.motion.tick===20);
});

test('real MCP transport returns compact source coverage and anonymous failure coordinates',async()=>{
  const {trace,reference}=fixture();
  const relay=await startRelay({port:0,token});
  let client;
  try{
    client=await mcp(relay.port);
    const call=()=>invoke(client,'mc_server_feedback','feedback',{sync:trace,reference},'summary');
    const good=await call();
    assert.equal(good.ok,true,JSON.stringify(good).slice(0,300));
    assert.equal(good.data.motionVerified,true);
    assert.equal(good.data.motion.byWindow,undefined);
    for(const v of trace.rounds[3].views)v.events[0].values[13][0]*=-1;
    const bad=await call();
    assert.equal(bad.ok,false);assert.equal(bad.data.motion.round,4);
    assert.equal(bad.data.motion.tick,1);
  }finally{await client?.close();await relay.close()}
});
