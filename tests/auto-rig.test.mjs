import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,content,modelFixture} from './helpers.mjs';

function setup(t,model=modelFixture()){
  const g=globalThis,prev={Project:g.Project,Codecs:g.Codecs},calls=[];
  g.Project={};g.Codecs={project:{compile({bitmaps}){calls.push(bitmaps);return model;}}};
  t.after(()=>Object.assign(g,prev));
  const r=runtime.createRuntime();
  return {model,calls,async run(args={auto_rig:true}){
    const out=await r.call('mc_export_engine_variants',args);
    if(out.isError)throw Error(out.content[0].text);
    return content(out);
  }};
}
function flat(){
  const m=modelFixture();
  m.meta.format_version='5.0';m.groups=[];m.animations=[];
  m.elements=['torso','head','left_arm','right_arm','left_leg','right_leg'].map((name,i)=>({
    ...m.elements[0],name,uuid:'part-'+i,from:[-2,i,-1],to:[2,6+i,1]}));
  m.outliner=m.elements.map(c=>c.uuid);
  return m;
}
test('ordinary export remains opt-in; brief and full rig agree without modifying source',async t=>{
  const {model,calls,run}=setup(t,flat()),original=structuredClone(model);
  const old=await run({});assert.equal(old.rig,undefined);assert.equal(old.variants[0].model.animations.length,0);
  const brief=await run({auto_rig:true,brief:true}),full=await run();
  assert.deepEqual(calls,[true,false,true]);assert.deepEqual(brief.rig,full.rig);
  assert(brief.variants.every(v=>!v.model));assert.equal(full.rig.generated.length,6);
  assert.equal(full.rig.bound.length,6);assert.deepEqual(model,original);
  assert.deepEqual(await run(),full);
  for(const {model:m,report} of full.variants){
    assert(report.ok,JSON.stringify(report.findings));assert.equal(m.groups.length,7);
    assert.equal(m.elements.length,7);assert.equal(m.animations.length,6);
    assert.deepEqual(m.groups.find(g=>g.name==='head').origin,[0,1,0]);
    assert.deepEqual(m.groups.find(g=>g.name==='left_arm').origin,[0,8,0]);
    const hit=m.groups.find(g=>g.name==='hitbox');
    for(const a of m.animations){
      assert(!a.animators[hit.uuid]);assert(Object.keys(a.animators).length);
      for(const track of Object.values(a.animators)){
        assert.equal(track.keyframes.at(-1).time,a.length);
        if(a.loop==='loop')assert.deepEqual(track.keyframes[0].data_points,track.keyframes.at(-1).data_points);
      }
    }
    assert.equal(m.animations.find(a=>a.name==='death').loop,'hold');
    const walk=Object.values(m.animations.find(a=>a.name==='walk').animators);
    const x=name=>Number(walk.find(b=>b.name===name).keyframes[0].data_points[0].x);
    assert.equal(x('left_leg'),-x('right_leg'));assert.equal(x('left_arm'),-x('left_leg'));
  }
});
test('4.x nested bones, existing tracks and IDs are retained, hitbox never animated',async t=>{
  const {model,run}=setup(t),before=structuredClone(model);
  const out=await run(),m=out.variants[0].model;
  assert.deepEqual(out.rig.preserved,['idle','walk']);assert.deepEqual(m.animations.slice(0,2),before.animations);
  assert.equal(m.outliner[1].name,'hitbox');assert(!m.groups);assert.deepEqual(model,before);
  const second=setup(t,m);const again=await second.run();
  assert.deepEqual(again.rig.generated,[]);assert.equal(again.rig.hitbox,'existing');
  assert.deepEqual(again.variants[0].model,m);
});
test('hitbox-only fits centered square including inflation, ignores shadow and native authoring boxes',async t=>{
  const {model,run}=setup(t);
  Object.assign(model.elements[0],{from:[-4,1,-1],to:[2,9,1],inflate:1});
  model.elements.push({...model.elements[0],uuid:'s',to:[500,500,500]},{uuid:'b',type:'bounding_box'});
  model.outliner.push({name:'shadow',uuid:'shadow-id',children:['s']},'b');
  const out=await run({auto_hitbox:true});
  assert.deepEqual(out.rig.hitbox,{from:[-5,0,-5],to:[5,10,5],eyeHeight:8.5});
  assert.equal(out.removedAuthoringBoxes,1);assert.deepEqual(out.rig.generated,[]);
  assert.deepEqual(out.variants[0].model.animations,model.animations);
});
test('existing limbs are used by UUID; primary box takes precedence over auto fitting',async t=>{
  const {model,run}=setup(t);
  model.animations=[];model.outliner[0].name='left_leg';
  model.outliner=[{name:'root',uuid:'root',children:[...model.outliner,{name:'right_leg',uuid:'right',children:['r']}]},
    {name:'hitbox',uuid:'h',origin:[0,1,0],children:['hc']}];
  model.elements.push({...model.elements[0],uuid:'r'},{...model.elements[0],uuid:'hc'});
  model.elements[0].rotation=[0,45,0];
  const out=await run();
  assert.equal(out.rig.hitbox,'existing');assert.deepEqual(out.rig.created,[]);
  assert.deepEqual(Object.keys(out.variants[0].model.animations[1].animators).sort(),['bone-id','right','root']);
});
test('no guessed bounds for invalid, oversized or rotated shapes; explicit opt-out works',async t=>{
  const {model,run}=setup(t);
  model.elements[0].to[0]=600;await assert.rejects(run(),/1024/);
  model.elements[0].to[0]=2;model.outliner[0].rotation=[0,30,0];
  await assert.rejects(run(),/Rotated/);
  assert.equal((await run({auto_rig:true,auto_hitbox:false})).rig.hitbox,'off');
  model.outliner[0].rotation=[0,0,0];model.elements[0].from[1]=-1;
  await assert.rejects(run(),/grounded/);
});
test('ambiguous bindings, repeated references, ambiguous clips and multiple roots fail closed',async t=>{
  const {model,run}=setup(t,flat());
  model.elements[2].name='head';await assert.rejects(run(),/Ambiguous/);
  model.elements[2].name='left_arm';model.outliner.push('part-0');await assert.rejects(run(),/Repeated/);
  model.outliner.pop();model.animations=[{name:'walk'},{name:'walk'}];await assert.rejects(run(),/Ambiguous/);
  model.animations=[];model.groups=[{uuid:'a',name:'a'},{uuid:'b',name:'b'}];
  model.outliner=[{uuid:'a',children:model.outliner.slice(0,3)},{uuid:'b',children:model.outliner.slice(3)}];
  await assert.rejects(run(),/one visual root/);
});
test('plain empty slots gain tracks while effect or scripted slots stay byte-identical',async t=>{
  const {model,run}=setup(t,flat());
  model.animations=[{name:'idle',length:1,loop:'loop',uuid:'empty',animators:{},override:false},
    {name:'walk',length:1,loop:'loop',uuid:'effect',animators:{effects:{type:'effect',keyframes:[]}},override:false},
    {name:'hurt',length:1,loop:'once',uuid:'scripted',anim_time_update:'query.anim_time',animators:{},override:false}];
  const before=structuredClone(model),out=await run(),clips=out.variants[0].model.animations;
  assert.equal(clips[0].uuid,'empty');assert(Object.keys(clips[0].animators).length);
  assert.deepEqual(clips.slice(1,3),before.animations.slice(1));assert.deepEqual(model,before);
  assert.deepEqual(out.rig.preserved,['walk','hurt']);assert.equal(clips.length,6);
});
test('quadruped leg tracks use opposite phases for front and back and close the loop',async t=>{
  const m=flat();
  for(const [i,n] of ['left_front_leg','left_back_leg','right_front_leg','right_back_leg'].entries())
    m.elements[i+2].name=n;
  const {run}=setup(t,m);
  const walk=(await run()).variants[1].model.animations.find(a=>a.name==='walk');
  const start=Object.fromEntries(Object.values(walk.animators).map(a=>[a.name,+a.keyframes[0].data_points[0].x]));
  assert.equal(start.left_front_leg,-start.left_back_leg);
  assert.equal(start.left_front_leg,start.right_back_leg);
  assert.equal(start.right_front_leg,-start.right_back_leg);
});

const withRecovery={auto_rig:true,recovery:true};
test('recovery is opt-in, deterministic and joins the root endpoints with a smooth ramp',async t=>{
  const {run,model}=setup(t,flat()),before=structuredClone(model);
  await assert.rejects(run({recovery:true}),/requires auto_rig/);
  assert.equal((await run()).rig.generated.length,6);
  const out=await run(withRecovery),brief=await run({...withRecovery,brief:true});
  assert.deepEqual(brief.rig,out.rig);assert.equal(brief.rig.generated.at(-1),'recover');
  assert.deepEqual(await run(withRecovery),out);assert.deepEqual(before,model);
  for(const {model:m,report} of out.variants){
    assert(report.ok);const [root]=m.groups.filter(b=>b.name==='body');
    const clip=n=>m.animations.find(a=>a.name===n),keys=n=>clip(n).animators[root.uuid].keyframes;
    const k=keys('recover');assert.equal(k.length,7);
    assert.deepEqual(k[0].data_points,keys('death').at(-1).data_points);
    assert.deepEqual(k.at(-1).data_points,keys('attack')[0].data_points);
    assert.equal(k.at(-1).time,.75);assert.equal(clip('recover').loop,'once');
    assert.equal(Object.keys(clip('recover').animators).length,1);
    const z=k.map(v=>Number(v.data_points[0].z));
    assert(z.every((v,i)=>!i||v<z[i-1]));
    assert(z[0]-z[1]<z[2]-z[3]);
  }
});
test('a previously exported rig can gain a bridge to an authored starting angle without changing its clips',async t=>{
  const m=(await setup(t,flat()).run()).variants[0].model;
  const attack=m.animations.find(a=>a.name==='attack');
  const body=m.groups.find(g=>g.name==='body');
  attack.animators[body.uuid].keyframes[0].data_points[0].x='-3';
  const before=structuredClone(m);
  const {run}=setup(t,m);
  const copy=(await run(withRecovery)).variants[0].model;
  assert.deepEqual(copy.animations.slice(0,6),before.animations);
  assert.equal(copy.animations[6].animators[body.uuid].keyframes.at(-1).data_points[0].x,'-3');
  assert.deepEqual(m,before);
});
test('scripted, ambiguous and incomplete transitions are not guessed; existing recover is preserved',async t=>{
  const m=(await setup(t,flat()).run()).variants[0].model;
  const {run}=setup(t,m),death=m.animations.find(a=>a.name==='death');
  const keys=Object.values(death.animators)[0].keyframes;
  const last=keys.pop();await assert.rejects(run(withRecovery),/endpoints/);
  keys.push(last);last.data_points[0].x='query.anim_time';
  await assert.rejects(run(withRecovery),/numeric endpoints/);
  m.animations.push({...structuredClone(death),name:'recover',uuid:'manual'});
  const out=await run(withRecovery);assert(out.rig.preserved.includes('recover'));
  assert.deepEqual(m.animations,out.variants[0].model.animations);
  m.animations.push({...death,name:'recover'});await assert.rejects(run(withRecovery),/Ambiguous/);
});

function grounded(){
  const m=flat();
  for(const c of m.elements.slice(-2))Object.assign(c,{from:[-2,0,-2],to:[2,10,2]});
  return m;
}
const planted={auto_rig:true,planted:true};
test('planted walk keeps support stationary, lifts before rotating, and clears the floor throughout the loop',async t=>{
  const {run,model}=setup(t,grounded()),before=structuredClone(model);
  const out=await run(planted);
  assert.deepEqual(model,before);assert.equal(out.rig.planted,true);
  assert.deepEqual((await run({...planted,brief:true})).rig,out.rig);
  assert.deepEqual(out.variants[0].model.animations,out.variants[1].model.animations);
  const walk=out.variants[0].model.animations.find(a=>a.name==='walk');
  const sample=(name,channel,axis,time)=>{
    const track=Object.values(walk.animators).find(b=>b.name===name);
    const keys=track.keyframes.filter(k=>k.channel===channel);
    assert.equal(keys[0].time,0);assert.equal(keys.at(-1).time,1);
    assert.deepEqual(keys[0].data_points,keys.at(-1).data_points);
    const i=keys.findIndex(k=>k.time>=time);
    const v=k=>Number(k.data_points[0][axis]);
    if(!i)return v(keys[0]);
    const a=keys[i-1],b=keys[i];
    return v(a)+(v(b)-v(a))*(time-a.time)/(b.time-a.time);
  };
  let swings=0;
  for(let f=0;f<=240;f++){
    const time=f/240;
    const root=sample('body','position','y',time);
    for(const name of ['left_leg','right_leg']){
      const angle=sample(name,'rotation','x',time)*Math.PI/180;
      const y=root+sample(name,'position','y',time);
      const bottom=y+10*(1-Math.cos(angle))-2*Math.abs(Math.sin(angle));
      assert(bottom>=-1e-5);
      if(bottom<=.25)assert(Math.abs(angle)<1e-6);
      if(name==='left_leg'?time>=.5:time<=.5)assert(Math.abs(y)<1e-5);
      if(Math.abs(angle)>.25)swings++;
    }
  }
  assert(swings>20);
});
test('planted quadrupeds alternate diagonal pairs',async t=>{
  const m=grounded();
  for(const [i,name] of ['left_front_leg','left_back_leg','right_front_leg','right_back_leg'].entries())
    Object.assign(m.elements[i+2],{name,from:[-2,0,-2],to:[2,10,2]});
  const out=await setup(t,m).run(planted);
  const walk=out.variants[0].model.animations.find(a=>a.name==='walk');
  const turns=Object.fromEntries(Object.values(walk.animators).filter(a=>a.name.endsWith('_leg')).map(a=>
    [a.name,a.keyframes.find(k=>k.channel==='rotation'&&+k.data_points[0].x===20).time]));
  assert.equal(turns.left_front_leg,4/24);assert.equal(turns.left_back_leg,16/24);
  assert.equal(turns.right_front_leg,turns.left_back_leg);assert.equal(turns.right_back_leg,turns.left_front_leg);
});
test('planted rejects unsupported rigs and never silently rewrites authored motion',async t=>{
  const {model,run}=setup(t,grounded());
  await assert.rejects(run({planted:true}),/requires auto_rig/);
  const c=model.elements.at(-1);c.from[1]=1;
  await assert.rejects(run(planted),/grounded/);
  c.from[1]=0;c.name='other';
  await assert.rejects(run(planted),/paired/);
  c.name='right_leg';c.to[2]=20;
  await assert.rejects(run(planted),/proportions/);
  c.to[2]=2;
  const authored=(await run()).variants[0].model,before=structuredClone(authored);
  await assert.rejects(setup(t,authored).run(planted),/authored walk/);
  assert.deepEqual(authored,before);
});
test('recovery offset pads opposite ends at exact tick boundaries and keeps both engine curves intact',async t=>{
  const {run,model}=setup(t,grounded()),before=structuredClone(model);
  const neutral=await run(withRecovery);
  assert.deepEqual(await run({...withRecovery,recovery_offset_ticks:0}),neutral);
  const track=m=>Object.values(m.animations.at(-1).animators)[0].keyframes;
  const reference=track(neutral.variants[0].model);
  for(const ticks of [-3,-1,1,2,3]){
    const args={...withRecovery,recovery_offset_ticks:ticks};
    const out=await run(args),brief=await run({...args,brief:true});
    assert.deepEqual(out.rig,brief.rig);assert(brief.variants.every(v=>!v.model&&v.report.ok));
    assert.equal(out.rig.recoveryTicks,15+Math.abs(ticks));
    for(const {target,model:m,report} of out.variants){
      assert(report.ok);const keys=track(m);
      const delay=(ticks>0)===(target==='bettermodel');
      assert.equal(keys.length,8);assert.equal(new Set(keys.map(k=>k.uuid)).size,8);
      assert.equal(keys[0].time,0);assert.equal(keys.at(-1).time,out.rig.recoveryTicks/20);
      assert.equal(m.animations.at(-1).length,keys.at(-1).time);
      for(const [i,k] of reference.entries()){
        const adjusted=keys[i+Number(delay)];
        assert.deepEqual(adjusted.data_points,k.data_points);
        assert.equal(adjusted.time*40,k.time*40+(delay?2*Math.abs(ticks):0));
      }
    }
  }
  assert.deepEqual(model,before);
});
test('offset is bounded, requires generated recovery, and protects existing bridges',async t=>{
  const {run}=setup(t,grounded());
  await assert.rejects(run({...planted,recovery_offset_ticks:1}),/requires recovery/);
  for(const v of [-4,.5,4])await assert.rejects(run({...withRecovery,recovery_offset_ticks:v}));
  const m=(await run(withRecovery)).variants[0].model;
  await assert.rejects(setup(t,m).run({...withRecovery,recovery_offset_ticks:1}),/authored recover/);
});

test('continuous clip has one key per join and no early arm motion',async t=>{
  const {run,model}=setup(t,grounded()),before=structuredClone(model);
  const args={...withRecovery,continuous:true,walk_ticks:10};
  const out=await run(args);
  for(const {model:m,report} of out.variants){
    assert(report.ok);
    const clip=m.animations.at(-1);
    assert.equal(clip.name,'fall_rise');assert.equal(clip.length,2.5);
    const tracks=Object.values(clip.animators);
    const body=tracks.find(b=>b.name==='body').keyframes;
    for(const [time,z] of [[1,85],[1.75,0],[2.5,0]]){
      const boundary=body.filter(k=>k.time===time);
      assert.equal(boundary.length,1);assert.equal(+boundary[0].data_points[0].z,z);
    }
    const arm=tracks.find(b=>b.name==='left_arm').keyframes;
    assert.deepEqual(arm.slice(0,2).map(k=>k.time),[0,1.75]);
    assert(arm.slice(0,2).every(k=>+k.data_points[0].x===0));
    const walk=m.animations.find(a=>a.name==='walk');
    assert.equal(walk.length,.5);assert.equal(walk.snapping,48);
    assert(Object.values(walk.animators).every(a=>a.keyframes.at(-1).time===.5));
  }
  assert.deepEqual(model,before);
  await assert.rejects(run({...args,recovery_offset_ticks:1}),/continuous/);
  await assert.rejects(run({...args,walk_ticks:3}));
  await assert.rejects(setup(t,out.variants[0].model).run({...withRecovery,continuous:true}),/generated|existing/);
});
test('walk cadence rescales multi-channel planted loops without modifying existing clips',async t=>{
  const {run}=setup(t,grounded());
  for(const ticks of [10,15,20,30,40]){
    const {variants}=await run({...planted,walk_ticks:ticks});
    const walk=variants[0].model.animations.find(a=>a.name==='walk');
    assert.equal(walk.length,ticks/20);
    for(const a of Object.values(walk.animators))for(const k of a.keyframes)
      assert(Math.abs(k.time*walk.snapping-Math.round(k.time*walk.snapping))<1e-6);
  }
  await assert.rejects(setup(t).run({auto_rig:true,walk_ticks:10}),/authored/);
});
