import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {mkdtemp,readFile,writeFile,readdir,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {planPlayback,writePlayback,verifyPlayback} from '../src/converters/ysm/playback.mjs';
import {playbackPage} from '../src/converters/ysm/play-index.mjs';
import {previewMotion,reviewKeys,splineRate} from '../src/converters/ysm/preview-model.mjs';
import {interpolate,editorTime} from '../src/converters/ysm/curve.mjs';
import {sceneFor} from '../src/converters/ysm/scene.mjs';
import {verifyExport} from '../src/converters/ysm/export.mjs';
import {createYsmFixture} from '../scripts/ysm-fixture.mjs';
import {callYsm} from '../relay/ysm-tools.mjs';
import {stageConverter} from '../scripts/stage-ysm-portable.mjs';

const zero=[0,0,0],bone='rig';
const channel=(n,x=0)=>({name:bone,keyframes:Array.from({length:n},(_,i)=>({
 time:i/20,channel:'rotation',data_points:[{x,y:i,z:0}]
}))});
const clip=(name,id,count=2)=>({name,uuid:id,length:1,loop:'loop',animators:{rig:channel(count)}});
function model(){
 return {name:'synthetic',meta:{format_version:'4.10',model_format:'bedrock'},textures:[],
  outliner:[{name:bone,uuid:bone,origin:zero,children:['cube']}],
  elements:[{name:'hat',type:'cube',uuid:'cube',from:zero,to:[1,1,1],origin:zero,faces:{}}],
  animations:[clip('dance','d0',5),clip('dance','d1',3),clip('walk','w',2),clip('wave','a',3),clip('jump','j',1)]};
}
const measure=p=>Buffer.byteLength(JSON.stringify(p));
async function produce(m,options={},scene=sceneFor(m)){
 const saved=new Map();
 const save=(f,p)=>{assert(!saved.has(f));saved.set(f,p);};
 const result=await writePlayback(m,scene,save,measure,{firstKeys:3,maxKeys:6,maxClips:2,...options});
 const hashes=new Map([['OPEN.bbmodel',1],['PLAY.html',1],['play-index.json',1],...[...saved].map(([k,p])=>[k,measure(p)])]);
 verifyPlayback(result.index,result.playback,hashes,m.animations);
 return {...result,hashes,saved};
}

test('1.57 preview volumes keep whole clips by UUID, useful actions first and every animation exactly once',async()=>{
 const m=model(),before=structuredClone(m);
 const {index,playback,saved}=await produce(m);
 assert.deepEqual(m,before);
 assert.deepEqual(index.volumes.map(v=>v.keys),[3,5,6]);
 assert.deepEqual([...saved.keys()],['PLAY.bbmodel','play/part-02.bbmodel','play/part-03.bbmodel']);
 assert.deepEqual(saved.get('PLAY.bbmodel').animations.map(c=>c.name),['walk','jump']);
 assert.equal(index.clips[0].file,'play/part-02.bbmodel');
 assert.equal(index.clips[1].file,'play/part-03.bbmodel');
 assert.equal(playback.clips,5);assert.equal(playback.firstClips,2);assert.equal(playback.keys,14);
 const ids=new Set();
 for(const {file,keys} of index.volumes){
  const p=saved.get(file);assert.equal(p.ysm_numeric_preview.keys,keys);
  assert.equal(p.elements,m.elements);assert.equal(p.outliner,m.outliner);
  for(const a of p.animations){
   const row=index.clips.find(c=>c.uuid===a.uuid);
   assert.equal(row.file,file);assert.equal(row.keys,a.animators.rig.keyframes.length);
   for(const k of a.animators.rig.keyframes){assert(!ids.has(k.uuid));ids.add(k.uuid);}
  }
 }
 assert.equal(ids.size,14);assert.deepEqual((await produce(m)).saved,saved);
});

test('1.57 hard byte/page bounds defer whole actions without affecting originals or later small volumes',async()=>{
 const m=model(),all=await produce(m);
 const small=await produce(m,{maxBytes:measure(all.saved.get('PLAY.bbmodel'))});
 assert.equal(small.playback.volumes,1);assert.equal(small.playback.clips,2);
 assert.equal(small.index.clips.filter(c=>c.reason==='budget').length,3);
 const capped=await produce(m,{maxPages:2});assert.equal(capped.playback.clips,3);
 const none=await produce(m,{maxBytes:0});assert.equal(none.playback.file,null);
 assert.equal(none.playback.skipped,5);assert.equal(none.saved.size,0);
 const scene=sceneFor(m);
 scene.clips.find(c=>c.id==='d0').tracks[0][2]=[[0,0,0,0,2,0,0,0],[100000,1000,0,0,2]];
 const plan=planPlayback(m,scene);
 assert.equal(plan.clips[0].reason,'oversize');
 assert.equal(plan.pages[0].rows.length,4);
 assert.equal(m.animations[0].animators.rig.keyframes.length,5);
});

test('1.57 an action index distinguishes events, runtime-only, drive-only, empty and partial tracks',async()=>{
 const m=model(),a=m.animations;
 const effect={keyframes:[{time:0,channel:'timeline',data_points:[{script:'private_script();'}]}]};
 a[0].animators={effects:effect};
 a[1].animators.rig=channel(1,'v.motion');
 a[2].animators.effects=effect;
 a[2].animators.rig.keyframes.push({time:0,channel:'position',data_points:[{x:'q.need',y:0,z:0}]});
 a[3].animators={};
 const scene=sceneFor(m),drive=scene.clips.find(c=>c.id==='j');
 drive.tracks[0][3]=true;drive.driven=1;
 const {index,playback,saved}=await produce(m,{},scene);
 assert.deepEqual(index.clips.map(c=>c.reason),['events','runtime',undefined,'empty','drive']);
 assert.equal(playback.clips,1);assert.equal(playback.partial,1);
 assert.equal(index.clips[2].events,1);assert.equal(index.clips[2].unresolved,1);
 assert(!JSON.stringify([...saved.values(),index]).includes('private_script'));
 assert.throws(()=>previewMotion(scene,drive),/数值轨道/);
 assert.equal(previewMotion(scene,drive,{drive:true}).data.keys,1);
 a.splice(1);
 const r=await produce(m);assert.equal(r.playback.file,null);assert.equal(r.playback.skipped,1);
 assert(!playbackPage(r.index).includes('private_script'));
});

test('1.57 verification checks source order, reasons, summary and every volume even outside the first page',async()=>{
 const m=model(),{index,playback,hashes}=await produce(m);
 const check=(i=index,p=playback,h=hashes)=>verifyPlayback(i,p,h,m.animations);
 const missing=new Map(hashes);missing.delete('play/part-03.bbmodel');
 assert.throws(()=>check(index,playback,missing),/volume/);
 assert.throws(()=>check(index,playback,new Map([...hashes,['play/part-09.bbmodel',3]])),/Unindexed/);
 for(const change of [
  i=>i.clips.reverse(),i=>i.clips[0].name='changed',i=>i.clips[0].file=null,
  i=>i.clips[1].file='play/part-02.bbmodel',i=>i.volumes[1].keys++,i=>i.volumes[1].bytes++,
  i=>i.volumes[1].file='../OPEN.bbmodel',i=>i.clips[2].unresolved=-1
 ]){
  const bad=structuredClone(index);change(bad);
  assert.throws(()=>check(bad),/playback/i);
 }
 assert.throws(()=>check(index,{...playback,partial:19}),/summary/);
});

test('1.57 the offline directory safely renders untrusted labels, no embedded scripts or project data',async()=>{
 const m=model();m.animations[0].name='</script><img src="missing">&a';
 const {index}=await produce(m),html=playbackPage(index);
 assert.equal(html.match(/<\/script>/g).length,1);
 assert(!html.includes('<img'));assert(!html.includes('innerHTML'));
 assert(!html.includes('ysm_archive'));assert(html.includes('FX.html#clip='));
 assert(html.includes("default-src 'none'"));
 new Script(html.split('<script>')[1].split('</script>')[0]);
});

test('drive-only expressions bake separately, respecting input knots, steps and zero-length clips',async()=>{
 const {bakePhysics,drivePhysics}=await import('../src/converters/ysm/physics.mjs');
 const m=model();m.animations.splice(1);
 const a=m.animations[0];a.length=0;
 a.animators.rig={type:'bone',name:bone,keyframes:[
  {channel:'rotation',time:0,interpolation:'step',data_points:[{x:'ysm.head_pitch / 9',y:'-query.yaw_speed',z:0}]},
  {channel:'rotation',time:1,data_points:[{x:7,y:0,z:0}]}
 ]};
 const raw=JSON.stringify(m),base=bakePhysics(m.animations);
 assert.equal(base.stats.unresolved,0);
 const inputs=[{name:'ysm.head_pitch',points:[[0,0],[.123,18],[1,9]]},{name:'q.yaw_speed',value:3}];
 const d=drivePhysics(m.animations,base,inputs,m.outliner);
 assert.equal(d.stats.direct,1);
 const curve=d.document.animations['animation.ysm_drive.0'].bones.rig.rotation;
 assert.deepEqual(curve[.123],[2,-3,0]);
 assert.deepEqual(curve[1],{pre:[1,-3,0],post:[7,0,0]});
 const scene=sceneFor(m,base,d),c=scene.clips[0];
 assert.equal(planPlayback(m,scene).clips[0].reason,'drive');
 assert.throws(()=>previewMotion(scene,c),/数值轨道/);
 const copy=previewMotion(scene,c,{drive:true});
 assert.equal(copy.animation.length,6);assert(copy.data.drive);
 assert.equal(JSON.stringify(m),raw);
 assert.equal(drivePhysics(m.animations,base,[]).stats.baked,0);
 assert.equal(drivePhysics(m.animations,base,inputs.slice(0,1)).stats.baked,0);
});

test('direct inputs cannot replace source channels or turn scripts and unknowns into numeric guesses',async()=>{
 const {bakePhysics,drivePhysics}=await import('../src/converters/ysm/physics.mjs');
 const m=model();
 for(const [i,x] of ['1 ? 2 : ysm.head_pitch','ysm.head_pitch + q.unknown','v.a=ysm.head_pitch','ysm.head_pitch','ysm.head_pitch'].entries()){
  m.animations[i].animators.rig={type:'bone',...channel(1,x),rotation_global:i===3};
 }
 const base=bakePhysics(m.animations),extra=drivePhysics(m.animations,base);
 assert.equal(extra.stats.baked,1);assert.equal(extra.stats.direct,1);
 assert.deepEqual(Object.keys(extra.document.animations),['animation.ysm_drive.4']);
 const s=sceneFor(m,base,extra),r=planPlayback(m,s);
 assert.equal(r.clips[0].skippedDrive,0);assert.equal(r.clips[0].keys,1);
 assert.equal(r.clips[4].reason,'drive');assert.equal(r.pages[0].rows.length,1);
});

test('event navigation is bounded, stable for ties, model-specific and free of scripts or sound paths',async()=>{
 const {eventCues,fxPage}=await import('../src/converters/ysm/viewer.mjs');
 const e=(time,channel,model='OPEN.bbmodel')=>({model,clip:'cue',uuid:'same',channel,time,
  points:[{script:'private_script();',file:'private_sound.ogg'}]});
 const data=[e(2,'sound'),e(.33,'timeline'),e(.33,'particle'),e(0,'other','part'),e(NaN,'sound'),e(-1,'sound')];
 const groups=[...eventCues(data).values()];
 assert.deepEqual(groups,[{total:3,items:[[.33,0],[.33,2],[2,1]]},{total:1,items:[[0,3]]}]);
 const large=[...eventCues(Array(5000).fill(data[0])).values()][0];
 assert.equal(large.total,5000);assert.equal(large.items.length,4096);
 const html=fxPage(data.slice(0,3),new Map(),{}, {},new Map(),{path:'OPEN.bbmodel',clips:[]});
 assert(!html.includes('private_'));assert(html.includes('"cues":{"items":[[0.33,0],[0.33,2],[2,1]]'));
 new Script(html.split('<script>')[1].split('</script>')[0]);
});

test('literal inputs are bounded and clip-local; form hints require a unique matching player',async()=>{
 const {literalWrites,initialInputs}=await import('../src/converters/ysm/expressions.mjs');
 const {formExamples}=await import('../src/converters/ysm/presentation.mjs');
 assert.deepEqual([...literalWrites('Variable.A= -2; v.b=1.2e-1;')],[['v.a',-2],['v.b',.12]]);
 for(const bad of ['v.x=1;run();','v.x=1;v.X=2','v.x=q.life_time','v.x=1e10','v.x==1','v.x+=2'])assert.equal(literalWrites(bad),null);
 const m=model();m.ysm_recovery={source:'player'};
 const radio={type:'radio',value:'v.roaming.mode',labels:{A:'v.roaming.mode=1',Default:'v.roaming.mode=2;v.roaming.layer=1;'}};
 const config={spec:2,files:{player:{model:{main:'player'}}},properties:{extra_animation_buttons:[{config_forms:[radio]}]}};
 const file={path:'ysm.json',data:Buffer.from(JSON.stringify(config)).toString('base64')};
 const hints=formExamples(m,[file]);
 assert.equal(hints.get('v.roaming.layer'),1);assert.equal(hints.get('v.roaming.mode'),2);
 assert.equal(formExamples(m,[file,file]).size,0);
 assert.equal(formExamples({...m,ysm_recovery:{source:'other'}},[file]).size,0);
 const key=(time,script)=>({time,channel:'timeline',data_points:[{script}]});
 const clip={animators:{effects:{keyframes:[key(0,'v.x=4;v.roaming.mode=3;'),key(1,'v.x+=2;')]}}};
 assert.deepEqual([...initialInputs(clip,hints)],[['v.roaming.layer',1],['v.roaming.mode',3]]);
 assert.equal(hints.get('v.roaming.mode'),2);
});

test('drive project keeps assumptions out of PLAY, verifies counts and respects byte limits',async()=>{
 const {drivePhysics,bakePhysics}=await import('../src/converters/ysm/physics.mjs');
 const m=model(),a=m.animations[0];
 a.animators.rig={type:'bone',...channel(1,'v.amp*math.sin(query.anim_time*360)')};
 a.animators.effects={keyframes:[{time:0,channel:'timeline',data_points:[{script:'v.amp=12;'}]}]};
 const second=m.animations[1];second.animators.rig={type:'bone',...channel(1,'v.amp')};
 const base=bakePhysics(m.animations);
 assert.equal(drivePhysics(m.animations,base).stats.direct,0);
 const extra=drivePhysics(m.animations,base,undefined,m.outliner,new Map());
 assert.equal(extra.stats.direct,1);assert.equal(extra.rows[0].examples['v.amp'],12);
 const scene=sceneFor(m,base,extra);
 const {index,playback,saved,hashes}=await produce(m,{},scene);
 assert.equal(index.clips[0].reason,'drive');assert.equal(index.clips[1].reason,'runtime');
 assert.equal(index.clips[0].file,null);assert.equal(index.clips[0].estimateKeys,21);
 assert.equal(playback.driveClips,1);assert.equal(playback.drive,'DRIVE.bbmodel');
 const project=saved.get(playback.drive);
 assert(project.ysm_numeric_preview.drive);assert.equal(project.animations.length,1);
 assert.equal(project.animations[0].animators.rig.keyframes[5].data_points[0].x,12);
 assert(!JSON.stringify(project).includes('v.amp'));assert(!project.ysm_archive);
 for(const [file,part] of saved)if(file!==playback.drive)assert(!part.animations.some(c=>c.uuid===a.uuid));
 const missing=new Map(hashes);missing.delete(playback.drive);
 assert.throws(()=>verifyPlayback(index,playback,missing,m.animations),/drive/);
 const corrupt=structuredClone(index);corrupt.clips[0].estimateKeys++;
 assert.throws(()=>verifyPlayback(corrupt,playback,hashes,m.animations),/drive/);
 const limited=await produce(m,{maxBytes:index.volumes.reduce((n,v)=>n+v.bytes,0)},scene);
 assert.equal(limited.playback.drive,undefined);assert.equal(limited.saved.size,index.volumes.length);
});

test('particle window retains old live particles behind dense expired bursts and across seeks',async()=>{
 const {particleWindow}=await import('../src/converters/ysm/motion.mjs');
 const points=[{t:0,life:5},...Array.from({length:13000},(_,i)=>({t:1+i/13000,life:.1})),{t:4,life:1}];
 const at=particleWindow(points);
 for(const t of [4,0,5,6,2.07,3,1,4.5]){
  assert.deepEqual([...at(t)],points.filter(p=>p.t<=t&&t-p.t<=p.life).reverse());
 }
});

function switchFixture(){
 const m=model(),[a,b]=m.animations;
 a.name='parallel0';a.length=0;
 a.animators.rig={type:'bone',name:bone,keyframes:[
  {time:0,channel:'scale',data_points:[{x:'v.show',y:'v.show',z:'v.show'}]}
 ]};
 const write=(time,script)=>({channel:'timeline',time,data_points:[{script}]});
 b.animators.effects={keyframes:[write(0,'v.show=1;'),write(.8,'v.show=1;'),write(.2,'variable.show=0;')]};
 return {m,a,b,write};
}

test('state links sort timeline steps, preserve PLAY and make a separate mixed DRIVE copy',async()=>{
 const {linkStates}=await import('../src/converters/ysm/state-links.mjs');
 const {m,a,b}=switchFixture(),raw=JSON.stringify(m);
 const scene=sceneFor(m),c=scene.clips.find(x=>x.id===b.uuid);
 const old=previewMotion(scene,c,{},150000,()=>0);
 linkStates(m,scene);
 assert.equal(c.driven,1);assert.deepEqual(c.stateLinks,[{layer:a.uuid,group:bone,times:[0,.2,.8]}]);
 const ordinary=previewMotion(scene,c,{},150000,()=>0);
 assert.deepEqual(ordinary.animation,old.animation);
 assert.deepEqual(ordinary.data,{...old.data,skippedDrive:1});
 const keys=previewMotion(scene,c,{drive:true}).animation.animators.rig.keyframes.filter(k=>k.channel==='scale');
 assert.deepEqual(keys.map(k=>[k.time,k.interpolation,k.data_points[0].x]),[[0,'step',1],[.2,'step',0],[.8,'step',1]]);
 const {index,playback,hashes,saved}=await produce(m,{},scene),entry=index.clips[1];
 assert.equal(entry.linkedScales,1);assert.equal(entry.estimateKeys,entry.keys+3);
 assert.deepEqual(entry.layers,[a.uuid]);
 assert(saved.get(entry.file).animations.some(x=>x.uuid===b.uuid));
 assert.equal(saved.get(playback.drive).animations[0].uuid,b.uuid);
 assert(!JSON.stringify(saved.get(playback.drive)).includes('v.show'));
 const bad=structuredClone(index);bad.clips[1].layers=['unknown'];
 assert.throws(()=>verifyPlayback(bad,playback,hashes,m.animations),/layer link/);
 assert.equal(JSON.stringify(m),raw);
});

test('controller input requires a unique direct binding and never supplies other clips',async()=>{
 const {linkStates}=await import('../src/converters/ysm/state-links.mjs');
 const {m,b}=switchFixture();
 b.animators.effects.keyframes.shift();
 const state={on_entry:'v.show=1;',animations:[{animation:b.uuid,blend_value:''}]};
 m.animation_controllers=[{states:[state]}];
 function run(){const s=sceneFor(m);linkStates(m,s);return s.clips.filter(c=>c.stateLinks).map(c=>c.id);}
 assert.deepEqual(run(),[b.uuid]);
 state.animations[0].blend_value='q.weight';assert.deepEqual(run(),[]);
 state.animations[0].blend_value='1';m.animation_controllers[0].states.push(state);
 assert.deepEqual(run(),[]);
});

test('state links reject late starts, competing writes, ambiguous layers and explicit source scale',async()=>{
 const {linkStates}=await import('../src/converters/ysm/state-links.mjs');
 for(const change of [
  ({b})=>b.animators.effects.keyframes.shift(),
  ({b,write})=>b.animators.effects.keyframes.push(write(.2,'v.show=1;')),
  ({b,write})=>b.animators.effects.keyframes.push(write(.3,'v.show=q.dynamic;')),
  ({b,write})=>b.animators.effects.keyframes.push(write(.4,'v.show=0;run();')),
  ({a})=>a.loop='once',
  ({m,a})=>m.animations.push({...a,uuid:'dup',name:'pre_parallel4'}),
  ({b})=>b.animators.rig.keyframes.push({channel:'scale',time:0,data_points:[{x:1,y:1,z:1}]})
 ]){
  const f=switchFixture();change(f);
  const scene=sceneFor(f.m);linkStates(f.m,scene);
  assert(!scene.clips.some(c=>c.stateLinks));
 }
});

test('assignment signals do not become pose data or expose scripts in the action index',()=>{
 const m=model(),a=m.animations[0];
 a.animators.rig=channel(1,'v.write=math.sin(query.anim_time)');
 const {clips}=planPlayback(m,sceneFor(m));
 assert.equal(clips[0].signal,true);assert.equal(clips[0].reason,'runtime');
 assert(!JSON.stringify(clips).includes('v.write'));
 a.animators.rig.keyframes[0].data_points[0].z=2;
 assert.equal(planPlayback(m,sceneFor(m)).clips[0].signal,undefined);
});

const spline=(time,x,post=x)=>({time,interpolation:'catmullrom',data_points:[[x,0,0],[post,0,0]]});
const pose=(k,t)=>interpolate(k,editorTime(k,t),v=>v,true)[0];

test('1.57 adaptive sampling keeps every 20 Hz tick, both sides of a jump and the error bound on slow spans',()=>{
 const k=[spline(0,0),spline(12,1,2),spline(30,4)];
 assert.equal(splineRate(k,0,false),20);
 const stats={keys:0,baked:0},before=structuredClone(k);
 const derived=reviewKeys(k,false,stats);
 assert.equal(stats.keys,601);assert.equal(stats.baked,1);assert.deepEqual(k,before);
 assert.deepEqual(derived.find(r=>r.time===12).data_points,k[1].data_points);
 for(let i=0;i<=3600;i++){
  const t=i/120,delta=Math.abs(pose(k,t)-pose(derived,t));
  if(i%6===0)assert.equal(delta,0);
  assert(delta<=.00005,'error at '+t+': '+delta);
 }
 const fast=[spline(.01,0),spline(.26,180)];
 assert.equal(splineRate(fast,0,false),120);
 const constant=[spline(0,2),spline(20000,2)];
 assert.equal(reviewKeys(constant,false,{keys:0,baked:0}).length,2);
 assert.throws(()=>reviewKeys([spline(0,0),spline(1e16,1)],false,{keys:0,baked:0}),RangeError);
});

test('1.57 preflight count matches actual generated keys across grid-adjacent knots, loops and step edges',()=>{
 for(const time of [.0001,.008333333,.0500001,.1,.2499,.3333,1.01,20.0004]){
  for(const loop of [false,true]){
   const k=[spline(0,1),spline(time,3,4),spline(time+.02,-1),spline(time+.9,0)];
   k[2].interpolation='step';k[1].data_points.pop();
   const pre={keys:0,baked:0},stats={keys:0,baked:0};
   reviewKeys(k,loop,pre,150000,true);
   const baked=reviewKeys(k,loop,stats);
   assert.deepEqual(pre,stats);assert.equal(baked.length,pre.keys);
   assert(baked.every((row,i)=>!i||row.time>baked[i-1].time));
   assert.equal(baked.at(-2).interpolation,'step');
  }
 }
});

test('1.57 compact MCP preview lookup verifies the file before filtering on UUID or name',async()=>{
 const dir=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'play-mcp-'));
 await writeFile(join(dir,'synthetic.ysm'),createYsmFixture());
 const call=args=>callYsm('mc_ysm_export',args,dir);
 const result=JSON.parse((await call({})).content[0].text);
 assert.equal(result.catalog,'PLAY.html');assert.equal(result.playClips,1);
 assert.equal(result.playVolumes,1);assert(!result.playback);
 const page={output:result.output,section:'play',limit:1};
 const first=JSON.parse((await call({page})).content[0].text);
 assert.equal(first.total,1);assert.equal(first.rows[0].name,'idle');assert.equal(first.rows[0].file,result.play);
 assert.equal(first.next,null);assert(!('animators' in first.rows[0]));
 for(const clip of ['idle',first.rows[0].uuid]){
  const match=JSON.parse((await call({page:{...page,clip}})).content[0].text);
  assert.deepEqual(match,first);
 }
 assert.equal(JSON.parse((await call({page:{...page,clip:'unknown'}})).content[0].text).total,0);
 const path=join(dir,result.output,'play-index.json');
 const data=JSON.parse(await readFile(path,'utf8'));
 data.clips[0].title='display';
 await writeFile(path,JSON.stringify(data));
 assert((await call({page})).isError);
 await assert.rejects(verifyExport(join(dir,result.output)),/play-index/);
});

test('1.57 standalone staging copies only converter files; single, batch, cache and error paths work without MCP',async()=>{
 const base=await mkdtemp(join(tmpdir(),'bbmcp-ysm-')),out=join(base,'tool 中文 !'),input=join(base,'input');
 await mkdir(input);
 const file=join(input,'demo.ysm');await writeFile(file,createYsmFixture());
 const staged=await stageConverter(out);
 assert.equal(staged.runtime,null);assert.equal(staged.version,JSON.parse(await readFile('package.json','utf8')).version);
 const paths=await readdir(out,{recursive:true});
 for(const bad of ['.env','node_modules','dist','relay','导出','.ysm','.bbmodel'])assert(!paths.some(p=>p.includes(bad)),bad);
 assert(paths.includes('一键转换.cmd'));
 const list=(await readFile(join(out,'SHA256SUMS.txt'),'utf8')).trim().split('\n');
 assert.equal(list.length+1,staged.files);
 for(const line of list){
  const [sha,path]=line.split('  ');
  assert.equal(createHash('sha256').update(await readFile(join(out,path))).digest('hex'),sha);
 }
 const {dropFiles}=await import(pathToFileURL(join(out,'scripts','ysm-drop.mjs')).href);
 const target=join(out,'导出'),messages=[],send=(...args)=>messages.push(args.join(' '));
 const run=files=>dropFiles(files,target,send,send);
 assert.equal(await run([]),0);
 assert.equal(await run([join(input,'missing.ysm'),file]),1);
 const results=await readdir(target);assert.equal(results.length,1);
 assert.equal((await verifyExport(join(target,results[0]))).play,'PLAY.bbmodel');
 assert.equal(await run([input]),0);assert.equal(await run([input]),0);
 assert(messages.some(m=>m.includes('cached')));assert(messages.some(m=>m.includes('PLAY.html')));
 const codec=join(out,'scripts','bedrock-animation.mjs');
 const {exportBedrock}=await import(pathToFileURL(codec));
 const play=join(target,results[0],'PLAY.bbmodel');
 const clip=join(base,'new.animation.json');
 const {spawnSync}=await import('node:child_process');
 // Exercise a non-canonical argv path on every platform, including Windows.
 const {symlink}=await import('node:fs/promises');
 const alias=join(base,'linked scripts');
 await symlink(join(out,'scripts'),alias,process.platform==='win32'?'junction':'dir');
 const exportClip=()=>spawnSync(process.execPath,[join(alias,'bedrock-animation.mjs'),play,clip,'idle'],{encoding:'utf8'});
 const exported=exportClip();assert.equal(exported.status,0,exported.stderr);
 assert.equal(JSON.parse(exported.stdout).clips,1);
 const invalid=spawnSync(process.execPath,[join(alias,'ysm-drop.mjs'),join(input,'missing.ysm')],{encoding:'utf8'});
 assert.equal(invalid.status,1,invalid.stderr);
 assert.deepEqual(JSON.parse(await readFile(clip,'utf8')).animations.idle.bones.body.rotation['1.0'],[0,15,0]);
 assert.equal(exportClip().status,1);
 const frame={channel:'rotation',time:.7917,interpolation:'linear',data_points:[{x:12,y:-13,z:14}]};
 const walk={name:'walk',uuid:'a',snapping:20,length:1,loop:'hold',animators:{
  leg:{name:'old',type:'bone',keyframes:[frame]},effects:{type:'effect',keyframes:[{}]}
 }};
 const project={meta:{format_version:'5.0'},groups:[{uuid:'leg',name:'leg'}],animations:[walk]};
 const {animation,summary}=exportBedrock(project,['a']);
 assert.equal(summary.omittedKeys,1);
 assert.equal(animation.animations.walk.loop,'hold_on_last_frame');
 assert.deepEqual(animation.animations.walk.bones.leg.rotation['0.7917'],[-12,13,14]);
 assert.throws(()=>exportBedrock(project,['unknown']),/not found/);
 // Regression: a long clip must not spread its timestamps into Math.max.
 const long={...walk,animators:{...walk.animators,effects:{type:'effect',keyframes:Array(160000).fill({time:1})}}};
 const large=exportBedrock({...project,animations:[long]});
 assert.equal(large.summary.omittedKeys,160000);
 assert.equal(large.summary.keys,1);
 project.animations.push({...walk,uuid:'b'});
 assert.throws(()=>exportBedrock(project,['walk']),/duplicate/);
 const both=exportBedrock(project);
 assert.deepEqual(both.summary.renamed,[{uuid:'b',from:'walk',to:'walk__2'}]);
 assert.deepEqual(Object.keys(both.animation.animations),['walk','walk__2']);
 assert.deepEqual(exportBedrock(project,['b']).summary.renamed,[]);
 const clash={...project,animations:[...project.animations,{...walk,name:'walk__2',uuid:'c'}]};
 assert.equal(exportBedrock(clash).summary.renamed[0].to,'walk__3');
 walk.animators.leg.keyframes.push({...frame,time:.79171});
 assert.throws(()=>exportBedrock(project,['a']),/collide/);
 await assert.rejects(stageConverter(out),/EEXIST/);
 await assert.rejects(stageConverter(join(base,'bad'),input),/node\.exe/);
});

test('Blockbench split group definitions survive scene construction and playback volumes',async()=>{
 const m=model(),inline=sceneFor(m);
 const [{children,...rest}]=m.outliner;
 m.groups=[rest];m.outliner=[{uuid:bone,children}];
 const scene=sceneFor(m);
 assert.deepEqual(scene.groups,inline.groups);assert.deepEqual(scene.cubes,inline.cubes);
 const {saved}=await produce(m);
 assert.deepEqual(saved.get('PLAY.bbmodel').groups,m.groups);
 assert.throws(()=>sceneFor({...m,groups:[rest,rest]}),/Ambiguous/);
 assert.throws(()=>sceneFor({...m,outliner:[...m.outliner,...m.outliner]}),/Repeated/);
});

test('2.3: inventory and exclusion counts match source, still verify older indexes',async()=>{
 const m=model(),r=await produce(m,{maxBytes:0});
 assert.equal(r.index.inventory.bones,1);assert.equal(r.index.inventory.cubes,1);
 assert.equal(r.index.exclusions.budget,m.animations.length);
 const check=()=>verifyPlayback(r.index,r.playback,r.hashes,m.animations);
 r.index.exclusions.budget++;assert.throws(check,/inventory/);
 delete r.index.inventory;delete r.index.exclusions;check();
});
