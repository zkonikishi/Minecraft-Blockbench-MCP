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
 await assert.rejects(stageConverter(out),/EEXIST/);
 await assert.rejects(stageConverter(join(base,'bad'),input),/node\.exe/);
});
