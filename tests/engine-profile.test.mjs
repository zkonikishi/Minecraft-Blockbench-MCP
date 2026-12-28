import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runtime,modelFixture,content} from './helpers.mjs';

const audit=(m,profile={},target='both')=>runtime.auditModel(m,target,64,profile);
const count=(r,code)=>r.findings.filter(f=>f.code===code).length;
const keys=m=>m.animations[0].animators['bone-id'].keyframes;

test('mob, projectile and VFX have different requirements without changing legacy defaults',()=>{
 const m=modelFixture();m.animations=[];
 const base=runtime.auditModel(m);
 assert.equal(count(base,'STATE_MISSING'),2);assert(!('compatibility' in base));
 assert.equal(count(audit(m,{usage:'mob'}),'ME_HITBOX_MISSING'),1);
 for(const usage of ['projectile','vfx','prop']){
  const r=audit(m,{usage});assert.equal(count(r,'STATE_MISSING'),0);assert.equal(count(r,'ME_HITBOX_MISSING'),0);
 }
 assert.equal(count(audit(m,{usage:'mob'},'bettermodel'),'ME_HITBOX_MISSING'),0);
});

test('expression diagnostics are per point, axis, frame and bone, never evaluate or echo scripts',()=>{
 const m=modelFixture();keys(m)[0].data_points=[
  {x:' 2e-4 ',y:'math.sin(q.anim_time*180)',z:'query.health'},
  {x:'-0.5',y:'q.anim_time + v.secret',z:'+.4'}
 ];
 const before=structuredClone(m);
 const me=audit(m,{molang_extension:'absent'},'modelengine');
 assert.equal(me.ok,false);assert.equal(count(me,'ME_MOLANG_REQUIRED'),3);
 assert.deepEqual(me.compatibility.axes,{expressions:3,timeOnlyCandidates:1,other:2});
 assert(me.findings.some(f=>f.path.includes('idle')&&f.path.includes('body')&&f.path.endsWith('points.1.y')));
 assert(!JSON.stringify(me).includes('secret'));assert.deepEqual(m,before);
 assert.equal(count(audit(m),'ME_MOLANG_UNVERIFIED'),3);
 assert.equal(count(audit(m,{molang_extension:'present'}),'ME_MOLANG_REQUIRED'),0);
 assert.equal(audit(m,{molang_extension:'absent'},'bettermodel').ok,true);
 assert.equal(runtime.prepareEngineExport(m,'both',true,{molang_extension:'absent'}).report.ok,false);
});

test('timeline checks each line against an explicit skill index, not against a guessed empty server',()=>{
 const m=modelFixture();
 m.animations[0].animators.effects={type:'effect',keyframes:[{channel:'timeline',time:.2,
  data_points:[{script:'mm:Step\r\nmm:Missing\nmeg:foo\nsay private\nmm:<var.skill>\n'},{script:'mm:Step'}]},
  {channel:'sound',time:.2,data_points:[{script:'mm:irrelevant'}]}]};
 const r=audit(m,{skills:['STEP']},'modelengine');
 assert.deepEqual(r.compatibility.timeline,{mm:4,meg:1,bare:1,matched:2,missing:1,dynamic:1,unchecked:0});
 assert.equal(count(r,'MM_SKILL_MISSING'),1);assert.equal(r.ok,false);
 assert(!JSON.stringify(r).includes('private'));
 const unknown=audit(m);assert.equal(unknown.compatibility.timeline.unchecked,3);
 assert.equal(count(unknown,'MM_SKILL_MISSING'),0);
 assert.equal(audit(m,{skills:[]}).compatibility.timeline.missing,3);
 assert.equal(count(audit(m,{skills:[]},'bettermodel'),'MM_SKILL_MISSING'),0);
});

test('3.8 tick collisions stay within one channel and animator and never deduplicate effects',()=>{
 const m=modelFixture();const k=keys(m);
 for(const [channel,time] of [['rotation',.021],['position',.021],['rotation',.026],['rotation',.05]])k.push({...k[0],channel,time});
 m.animations[0].animators.effects={type:'effect',keyframes:[0,.01].map(time=>({channel:'timeline',time,data_points:[{script:'mm:Step'}]}))};
 const before=structuredClone(m);const r=audit(m,{},'bettermodel');
 assert.equal(count(r,'BM_SAME_TICK'),2);assert.equal(count(r,'BM_OFF_TICK'),4);
 assert.equal(r.compatibility.timeline.mm,2);assert.deepEqual(m,before);
 assert.equal(count(audit(m,{},'modelengine'),'BM_OFF_TICK'),0);
 assert.equal(count(audit(m,{bettermodel:'legacy'}),'BM_SAME_TICK'),0);
});

test('texture roles follow actual face slots, not duplicate IDs or filenames',()=>{
 const m=modelFixture();m.textures[0].name='dress_e.png';
 m.textures.push({...m.textures[0],uuid:'second',name:'dress.png',render_mode:'emissive'});
 m.elements[0].faces.north.texture=1;
 const r=audit(m);assert.equal(count(r,'EMISSIVE_SUFFIX_UNBOUND'),1);
 assert.equal(r.compatibility.materials.emissiveFaces,1);
 m.elements[0].faces.north.texture='texture-id';m.elements[0].light_emission=6;
 const other=audit(m);assert.equal(count(other,'EMISSIVE_SUFFIX_UNBOUND'),0);
 assert.equal(other.compatibility.materials.emissiveFaces,0);
 assert.equal(other.compatibility.materials.litElements,1);
});

test('public audit args validate profile and keep brief diagnostics bounded',async()=>{
 const rt=runtime.createRuntime();const model=modelFixture();keys(model)[0].data_points[0].x='q.anim_time';
 const r=content(await rt.call('mc_audit_model',{model,target:'modelengine',profile:{molang_extension:'absent'},brief:true}));
 assert.equal(r.errors.ME_MOLANG_REQUIRED,1);assert.equal(r.compatibility.axes.expressions,1);
 assert.equal(r.runtimeVerified,false);assert(!JSON.stringify(r).includes('base64'));
 const bad=await rt.call('mc_audit_model',{model,profile:{usage:'ignore'}});
 assert.equal(bad.isError,true);
});

test('dual previews and payloads share identical gates; non-mob profiles never auto-fit hitboxes',async()=>{
 const saved=[globalThis.Codecs,globalThis.Project];
 try{
  const model=modelFixture(),rt=runtime.createRuntime();
  keys(model)[0].data_points[0].z='v.health';
  globalThis.Project={uuid:'test'}; globalThis.Codecs={project:{compile:()=>structuredClone(model)}};
  const profile={usage:'projectile',molang_extension:'absent'};
  for(const brief of [true,false]){
   const result=await rt.call('mc_export_engine_variants',{brief,profile});
   assert(!result.isError,JSON.stringify(result));
   const {variants:[bm,me]}=content(result);
   assert.equal(bm.report.ok,true);assert.equal(me.report.ok,false);
   assert.equal(me.report.compatibility.usage,'projectile');
   assert.equal(me.report.compatibility.axes.expressions,1);
   if(brief)assert.equal(me.report.errors.ME_MOLANG_REQUIRED,1);
   else assert.equal(count(me.report,'ME_MOLANG_REQUIRED'),1);
  }
  for(const option of ['auto_hitbox','auto_rig']){
   const rejected=await rt.call('mc_export_engine_variants',{profile,[option]:true});
   assert.equal(rejected.isError,true);
  }
 }finally{
  for(const [i,k] of ['Codecs','Project'].entries())if(saved[i]===undefined)delete globalThis[k];else globalThis[k]=saved[i];
 }
});

test('bad authoring data yields findings instead of stopping the batch',()=>{
 const m=modelFixture();
 m.animations[0].animators.bad=null;
 keys(m).push(null,{time:1.05,channel:'position',data_points:[]});
 const r=audit(m);
 for(const code of ['ANIMATOR_INVALID','KEYFRAME_INVALID','KEYFRAME_TIME'])assert.equal(count(r,code),1);
 assert(r.findings.some(f=>f.code==='KEYFRAME_TIME'&&f.path.endsWith('keys.2@1.05')));
});
