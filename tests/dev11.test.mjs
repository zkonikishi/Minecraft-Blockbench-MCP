import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime as r} from './helpers.mjs';
import {compareViews} from '../relay/sync.mjs';
import {bake,fxSchema} from '../relay/skill-effects.mjs';
import {fxHTML} from '../scripts/fx-export.mjs';
import {shutters} from '../scripts/editor-complex.mjs';

const recipe=fxSchema.parse({id:'Light',model:'guard',clip:'pulse',tick:6,layers:[
  {id:'trail',shape:'comet',count:6,start:0,end:12,every:3,tilt:9,turns:.8,rise:1.92,spread:.68,particle:'end_rod'},
  {id:'petal',shape:'lotus',count:8,petals:4,start:6,end:18,every:3,rise:-1.15,particle:'soul_fire_flame'}
]});
test('Animated paired tails and opening petals use the same bounded, tilted clock as the offline editor',()=>{
  const f=bake(recipe,40);
  assert.deepEqual(f,bake(structuredClone(recipe),40));
  assert.equal(f.points,70);assert.equal(f.peak,14);
  assert.deepEqual(f.timeline.map(r=>r.tick),[6,9,12,15,18,21,24]);
  assert.equal(f.yaml.match(/particles\{/g).length,70);
  assert.equal(f.yaml.match(/delay 3/g).length,6);
  for(const row of f.timeline){
    assert.equal(new Set(row.points.map(({x,y,z})=>[x,y,z].join())).size,row.points.length);
    assert(row.points.every(p=>[p.x,p.y,p.z].every(Number.isFinite)));
  }
  const h=fxHTML({recipe,last:40});
  for(const word of ['comet','lotus','v_top','solo','tilt','petals'])assert(h.includes(word));
  assert(!h.includes('https://'));assert.doesNotThrow(()=>new Function(h.split('<script>')[1].split('</script>')[0]));
  for(const [i,key,val] of [[1,'count',7],[0,'count',3],[0,'tilt',91],[1,'petals',0],[1,'end',35]]){
    const q=structuredClone(recipe);q.layers[i][key]=val;
    assert.throws(()=>bake(fxSchema.parse(q),40));
  }
});
function take(start=1000){
  const {timeline}=bake(recipe,40);
  const views=Array.from('ABCD',(slot,i)=>{
    const ts=start+i*9,id=200+i;
    const events=[{ts,kind:'sound',name:'chime',offset:[0,-1,0]},
      ...timeline.flatMap(row=>row.points.map(p=>({ts:ts+50*(row.tick-6),kind:'particle',name:p.particle,offset:[p.x,p.y-1,p.z]}))),
      ...Array.from({length:40},(_,j)=>({ts:ts+50*j,kind:'move',id,bone:'cape',changes:[13],values:{13:[Math.sin(j),0,0,Math.cos(j)]}}))];
    events.sort((a,b)=>a.ts-b.ts);events.forEach((e,j)=>{e.seq=j+3});
    return {slot,parts:[{bone:'cape',id,offset:[0,0,0]}],events};
  });
  return {views,timeline,dynamic:['cape'],triggerTick:6,windowStart:start-50,windowEnd:start+2800};
}
test('Four observers produce six independent latency profiles, repeated casts preserve local bindings',()=>{
  const f=take(),a=compareViews(f);
  assert.equal(a.pairs.length,6);assert.deepEqual(a.worstPair.slots,['A','D']);
  assert.equal(a.worstPair.motion.samples,40);assert.equal(a.worstPair.particles.samples,70);
  assert.equal(a.worstPair.soundMs,27);assert.equal(a.skew.samples,666);
  const {timeline,dynamic,triggerTick}=f;
  const rounds=[take(),take(5000),take(9000),take(13000)];
  const input={timeline,dynamic,triggerTick,rounds};
  const ok=compareViews(input);
  assert.equal(ok.results.length,4);assert.equal(ok.worstPairP95Ms,27);
  rounds[2].views.reverse();assert(compareViews(input).ok);
  rounds[2].views[0].parts[0].id=710;
  for(const e of rounds[2].views[0].events)if(e.kind==='move')e.id=710;
  assert.throws(()=>compareViews(input),/SYNC_REBIND/);
  assert.throws(()=>compareViews({...input,rounds:[take(),take(1200)]}),/SYNC_OVERLAP/);
});
test('An outlier stream cannot hide in the pooled p95',()=>{
  const f=take();
  const m=f.views[3].events.filter(e=>e.kind==='move');
  for(const e of m.slice(-6))e.ts+=77; // 104ms only for the A-D pair
  assert.throws(()=>compareViews(f),e=>e.message==='SYNC_SKEW'&&e.sync.skew.p95Ms<100&&
    e.sync.pairs.filter(x=>x.p95Ms>100).length===1&&e.sync.pairs.every(x=>!x.slots));
});
test('Sequence gaps, duplicate transforms, ambiguous particle coordinates and registration errors fail closed',()=>{
  for(const mutate of [
    f=>f.views[2].events[3].seq++,
    f=>f.views[2].events.find(e=>e.kind==='move').changes.push(13),
    f=>f.views[1].events.find(e=>e.kind==='particle').offset[0]+=.00012,
    f=>f.timeline[1].tick=f.timeline[0].tick,
    f=>f.views[0].parts[0].bone='',
    f=>f.views[3].events.at(-1).ts=f.windowEnd
  ]){
    const f=take();mutate(f);assert.throws(()=>compareViews(f),/SYNC_/);
  }
});
test('Repeated coordinates match once per tick, including a point near a rounding boundary',()=>{
  const f=take();
  const point=f.timeline[0].points[0];
  point.x=.00049;
  f.timeline[1].points[0]={...point};
  for(const view of f.views){
    const p=view.events.filter(e=>e.kind==='particle');
    p[0].offset[0]=.00056;p[6].offset=[...p[0].offset];
  }
  assert(compareViews(f).ok);
  f.timeline[0].points[1]={...point,x:.00060};
  assert.throws(()=>compareViews(f),/SYNC_AMBIGUOUS_POINT/);
});
test('1,024 cubes and 80 bones use deterministic identifiers for A/B timing',()=>{
  const a=shutters('fixture');
  assert.deepEqual(a,shutters('fixture'));assert.equal(a.model.elements.length,1024);
  assert.equal(a.model.groups.length,80);assert.equal(a.repairs.length,8);
});

test('Offline report keeps seats anonymous, preserves failed cast and rejects disconnect markers',async t=>{
  const {checkTrace,exportTrace,renderTrace}=await import('../scripts/sync-report.mjs');
  const {writeFile,mkdtemp,unlink,rmdir,readFile}=await import('node:fs/promises');
  const {join}=await import('node:path');
  const {tmpdir}=await import('node:os');
  const dir=await mkdtemp(join(tmpdir(),'bb-sync-')),trace=join(dir,'test.json'),out=join(dir,'report');
  t.after(async()=>{
    for(const file of [trace,join(out,'sync.md'),join(out,'sync.json')])await unlink(file).catch(()=>{});
    await rmdir(out).catch(()=>{});await rmdir(dir);
  });
  const {timeline,dynamic,triggerTick}=take();
  const input={timeline,dynamic,triggerTick,rounds:[take(),take(5500)]};
  for(const row of input.rounds)row.views[2].slot='Name not for reporting';
  const good=checkTrace(input);
  assert.equal(good.rounds,2);assert.equal(good.observers,4);
  assert(!JSON.stringify(good).includes('not for reporting'));
  assert.match(renderTrace(good),/S1 \/ S3/);
  const broken=structuredClone(input);
  broken.rounds[0].views[3].events.push({kind:'disconnect',ts:3290,seq:broken.rounds[0].views[3].events.at(-1).seq+1});
  assert.equal(checkTrace(broken).code,'SYNC_CONTINUITY');
  input.rounds[1].views[2].events.forEach(e=>e.ts+=110);
  await writeFile(trace,JSON.stringify(input),{flag:'wx'});
  const failure=await exportTrace({trace,out});
  assert.equal(failure.code,'SYNC_SKEW');assert.equal(failure.round,2);
  for(const name of ['sync.md','sync.json']){
    const data=await readFile(join(out,name),'utf8');
    assert(!data.includes('not for reporting'));assert.match(data,/SYNC_SKEW/);
  }
  await assert.rejects(exportTrace({trace,out}),/EEXIST/);
});

const basis=[[1,0,0],[0,1,0],[0,0,1]];
function matrix(translation=[0,0,0],columns=basis){
  return [...columns.flatMap(a=>[...a,0]),...translation,1];
}
function rig(t){
  const saved=[globalThis.Group,globalThis.Outliner];
  globalThis.Group={all:[]};globalThis.Outliner={elements:[]};
  t.after(()=>{
    for(const [i,key] of ['Group','Outliner'].entries()){
      if(saved[i]===undefined)delete globalThis[key];else globalThis[key]=saved[i];
    }
  });
  const position={count:2,getX:i=>i-.5,getY:i=>i-.5,getZ:i=>i-.5};
  const geometry={attributes:{position}};
  const world=()=>({matrixWorld:{elements:matrix()},updateWorldMatrix(){}});
  const add=(name,x,parent)=>{
    const g={name,uuid:name+'-id',mesh:{parent:world()},parent};
    const e={uuid:'e-'+name,name:'cube_'+name,type:'cube',parent:g,mesh:{...world(),geometry}};
    e.mesh.matrixWorld.elements[12]=x;
    Group.all.push(g);Outliner.elements.push(e);
    return {g,e};
  };
  const left=add('arm',.4),right=add('strap',-.42),post=add('pillar',0),far=add('distant',20);
  const clip={uuid:'clip-id',name:'latch',length:1,animators:{}};
  const config=moving=>({animation:'latch',moving,against:['pillar','distant'],axis:'x',fps:10,max_shift:2,gap:.04});
  const jobs=[config('arm'),config('strap')];
  const model={animations:[clip]};
  const calls=[];
  const sample=async(id,times,visit)=>{calls.push([id,times]);for(const time of times)await visit(time)};
  let serial=0;
  return {model,clip,left,right,post,far,add,config,jobs,calls,sample,uid:()=>String(++serial)};
}
test('Disjoint parts share poses and obstacle matrices without losing off-grid knots or mixing FPS',async t=>{
  const {model,clip,post,jobs,calls,sample,uid}=rig(t);let count=0;
  post.e.mesh.updateWorldMatrix=()=>count++;
  clip.animators['arm-id']={keyframes:[{time:.235,channel:'rotation',data_points:[{x:'0',y:'1',z:'0'}]}]};
  jobs[1].fps=20;
  const {reports,stats}=await r.refineMotions(model,jobs,sample,uid);
  assert.equal(stats.batches,1);assert.equal(calls.length,1);
  assert.equal(count,22);assert.equal(stats.poses,22);assert.equal(stats.requested,33);
  assert.equal(stats.pruned,33);
  assert.deepEqual(reports.map(x=>x.samples),[12,21]);
  assert(reports.every(x=>!x.blocked&&x.maxShift<.65&&x.collidingSamples===x.samples));
  const second=await r.refineMotions(model,jobs,sample,uid,true);
  assert(second.stats.poses>stats.poses);
  assert.equal(count,22+second.stats.poses);
});
test('An obstacle moved earlier starts a new authoring batch, never a stale key schedule',async t=>{
  const {model,jobs,calls,sample,uid}=rig(t);
  jobs[1].against=['arm'];
  await r.refineMotions(model,jobs,sample,uid);
  assert.equal(calls.length,2);
  const old=JSON.stringify(model);
  await assert.rejects(r.refineMotions(model,[jobs[0],{...jobs[0],moving:'arm-id'}],sample,uid),/Combine/);
  assert.equal(JSON.stringify(model),old);
});
test('Wrong or missing native times cannot silently satisfy a pose count',async t=>{
  const {model,jobs,uid}=rig(t);
  for(const drop of [a=>a.slice(1),a=>a.slice(0,-1),a=>a.map(x=>x===.5?.4:x)]){
    const sample=async(id,times,visit)=>{for(const time of drop(times))await visit(time)};
    await assert.rejects(r.refineMotions(model,jobs,sample,uid),/Incomplete/);
  }
});
test('Culling retains initially clear solids inside the permitted shift, including a sheared parent',async t=>{
  const {model,jobs,left,far,sample,uid}=rig(t);
  far.e.mesh.matrixWorld.elements[12]=1.95;
  left.g.mesh.parent.matrixWorld.elements=matrix([0,0,0],[[2,.17,0],basis[1],basis[2]]);
  jobs[0].max_shift=.6;
  const {reports,stats}=await r.refineMotions(model,[jobs[0]],sample,uid);
  assert.equal(stats.pruned,0);
  assert(reports[0].blocked); // only the newly reached solid prevents positive X
});
test('Randomized sheared verification matches the full 15-axis reference for every sampled offset',async t=>{
  const {model,jobs,left,post,uid}=rig(t);
  let state=177;
  const next=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/2**32);
  function set(obj,near){
    const center=[0,1,2].map(()=>(next()-.5)*(near?1.6:10));
    const a=next()*Math.PI*2,x=Math.cos(a),y=Math.sin(a);
    const cols=[[x,y,.2*next()],[-y,x,.3*next()],[next()*.36,.2*next(),1.3]];
    const scaled=cols.map(row=>{const scale=.15+2*next();return row.map(v=>v*scale)});
    obj.e.mesh.matrixWorld.elements=matrix(center,scaled);
    return {center,edges:scaled.map(row=>row.map(v=>v/2))};
  }
  const j={...jobs[0],axis:'auto',against:['pillar'],fps:60};
  let count=0,pruned=0;
  for(let k=0;k<12;k++){
    let depth=0,n=0;
    const sample=async(id,times,visit)=>{
      for(const time of times){
        const near=next()<.45;
        const a=set(left,near),b=set(post,near);
        const ref=r.separationRanges(a,b,basis,j.gap).depth;
        depth=Math.max(ref,depth);if(ref>1e-6)n++;
        await visit(time);count++;
      }
    };
    const out=await r.refineMotions(model,[j],sample,uid,true);
    assert.equal(out.reports[0].collidingSamples,n);
    assert(Math.abs(out.reports[0].peakDepth-depth)<1e-9);
    pruned+=out.stats.pruned;
  }
  assert.equal(count,1452);assert(pruned>500&&pruned<count);
});
