import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {compileScene} from '../relay/scene-link.mjs';
import {validateHandoff} from '../relay/server-tools.mjs';
import {cameraPose,previewHTML} from '../scripts/scene-preview.mjs';
import {sceneLink} from '../scripts/scene-export.mjs';
import {modelFixture} from './helpers.mjs';

function fixture(){
  const model=modelFixture();
  const a=model.animations[0];a.name='rise';a.loop='once';
  a.animators.effects={type:'effect',keyframes:[{time:.5,channel:'timeline',data_points:[{script:'mm:Wind'}]}]};
  const models={modelengine:model,bettermodel:structuredClone(model)};
  const hash=createHash('sha256').update(JSON.stringify(model,null,2)).digest('hex');
  const manifest={schema:1,source:'existing-export',models:{modelengine:hash,bettermodel:hash}};
  const scene={id:'moon',model:model.name,skills:['Wind','Flash'],points:[
    {tick:0,position:[0,1,4],lookAt:[0,1,0]},{tick:20,position:[2,1,0],lookAt:[0,1,0],easing:'STEP'},
    {tick:45,position:[1,2,3],yaw:20,pitch:5}],cues:[
    {kind:'dialogue',tick:28,text:'是你吗？'},{kind:'skill',tick:30,skill:'flash'},{kind:'clip',tick:2,clip:'rise'}]};
  return {models,manifest,scene};
}
function run(patch={},fn){
  const {scene,models:{modelengine:m},manifest}=fixture();
  fn?.(m);
  return compileScene({...scene,...patch},m,manifest);
}
const story={start:'a',entries:['a','b'],nodes:[{entry:'a',text:'谁？',choices:[{label:'听',to:'b'}]},{entry:'b',text:'我。'}]};
test('MM relative camera encodes outgoing holds, correct axes, delay deltas and cleanup',()=>{
  const f=run();
  const camera=f.files['MythicMobs/packs/bb_moon/cutscenes/moon.yml'];
  assert.match(camera,/~,0,1,4,-180,0,20/);
  assert.match(camera,/~,2,1,0,90,0,25,STEP/);
  assert.match(camera,/~,1,2,3,20,5"/);
  const skills=f.files['MythicMobs/packs/bb_moon/skills/moon.yml'];
  assert.match(skills,/onStart=BBS_moon_Begin;onEnd=BBS_moon_Clean/);
  assert.match(skills,/delay 2".*delay 26".*delay 2"/s);
  assert.match(skills,/isInCinematic false/);
  assert.match(skills,/s=rise;remove=true/);
  assert(!skills.includes('Wind'));assert.match(skills,/skill\{s=Flash\}/);
  assert.equal(f.runtimeVerified,false);
  assert.deepEqual(JSON.parse(f.files['review/timeline.json']).callbacks,[{tick:12,clip:'rise',skill:'Wind'}]);
  assert.deepEqual(run().hashes,f.hashes);
});
test('reject camera timing ambiguity, nonfinite coordinates and per-leg splines',()=>{
  const {points}=fixture().scene;
  for(const bad of [{tick:0},{tick:45},{easing:'CATMULL_ROM'},{yaw:1},{position:[0,1,0]},{position:[0,Infinity,3]}]){
    assert.throws(()=>run({points:[points[0],{...points[1],...bad},points[2]]}));
  }
  assert.throws(()=>run({id:'../xx'}));assert.throws(()=>run({world:'a\nb'}));
  assert.throws(()=>run({cues:[{kind:'dialogue',tick:0,text:'a"} @self'}]}));
});
test('reject missing clips, callbacks, duplicate firing, unknown skill and scene overlap',()=>{
  const {cues}=fixture().scene;
  for(const bad of [{kind:'clip',tick:4,clip:'rise'},{kind:'clip',tick:25,clip:'absent'},
    {kind:'skill',tick:12,skill:'wind'},{kind:'skill',tick:0,skill:'gone'},{kind:'dialogue',tick:45,text:'end'}])
    assert.throws(()=>run({cues:[...cues,bad]}));
  assert.throws(()=>run({skills:['Flash']}),/UNKNOWN_SKILL/);
  assert.throws(()=>run({skills:['Flash','Wind','BBS_MOON_PLAY']}),/COLLISION/);
  assert.throws(()=>run({},m=>m.animations[0].loop='loop'),/DURATION/);
  assert.throws(()=>run({},m=>m.animations[0].animators.effects.keyframes[0].data_points[0].script='mm:<dynamic>'),/SCRIPT/);
});
test('Typewriter is an exclusive camera owner, not a second running camera',()=>{
  const tw=run({owner:'typewriter',page:'valley',story});
  assert(Object.keys(tw.files).every(p=>!p.endsWith('.yml')));
  assert.equal(tw.control.play,'/tw cinematic start valley <player>');
  assert.equal(tw.control.cancel,'/tw cinematic stop valley <player>');
  const t=JSON.parse(tw.files['review/typewriter.plan.json']);
  assert.equal(t.nativeImport,false);
  assert.equal(t.story.nodes[1].trigger,'/tw trigger b <player>');
  assert.throws(()=>run({page:'x'}),/OWNER/);
  assert.throws(()=>run({owner:'typewriter'}),/OWNER/);
  assert.throws(()=>run({owner:'typewriter',page:'x @a'}));
});
test('reject cycles, missing targets, unreachable or ambiguous narrative entries',()=>{
  const a=story.nodes[0],b=story.nodes[1];
  for(const nodes of [[a],[a,{...b,choices:[{label:'loop',to:'a'}]}],[{...a,choices:[]},b],[a,a],[{...a,choices:[...a.choices,...a.choices]},b]]){
    assert.throws(()=>run({story:{...story,nodes}}),/STORY_/);
  }
  assert.throws(()=>run({story:{...story,entries:['a']}}),/MISSING_ENTRY/);
});
test('model hash gate precedes scene composition and does not mutate model data',()=>{
  const job=fixture(),old=structuredClone(job);
  const check=validateHandoff(job);
  assert.equal(check.ok,true);assert.deepEqual(job,old);
  assert.equal(check.scene.modelSha256,job.manifest.models.modelengine);
  job.models.modelengine.name='changed';
  assert.equal(validateHandoff(job).scene,undefined);
});
test('offline export reads exact bytes and refuses existing directories',async()=>{
  const {manifest,scene,models}=fixture();
  const dir=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'story-'));
  const o={manifest:join(dir,'handoff.json'),recipe:join(dir,'scene.json'),out:join(dir,'output')};
  await writeFile(o.manifest,JSON.stringify(manifest));await writeFile(o.recipe,JSON.stringify(scene));
  for(const [k,m] of Object.entries(models))await writeFile(join(dir,k+'.bbmodel'),JSON.stringify(m,null,2));
  const r=await sceneLink(o);
  assert.equal(r.filesVerified,true);
  assert.equal(JSON.parse(await readFile(join(o.out,'review','timeline.json'))).duration,45);
  await assert.rejects(sceneLink(o),/EEXIST/);
  await writeFile(join(dir,'modelengine.bbmodel'),JSON.stringify(models.modelengine));
  await assert.rejects(sceneLink({...o,out:undefined}),/SHA-256/);
});
test('preview follows short yaw arcs, outgoing STEP cuts and camera endpoints',()=>{
 const s=JSON.parse(run().files['review/timeline.json']);
 s.points[0].yaw=170;s.points[1].yaw=-170;
 assert.equal(Math.abs(cameraPose(s,10).yaw),180);
 assert.deepEqual(cameraPose(s,44).position,[2,1,0]);
 assert.deepEqual(cameraPose(s,45).position,[1,2,3]);
 assert.deepEqual(cameraPose(s,-1).position,[0,1,4]);
 assert.throws(()=>run({id:'con'}),/SCENE_INPUT/);
});
test('preview escapes HTML payloads independently of scene schema',()=>{
 const film=run({story}),s=JSON.parse(film.files['review/timeline.json']);
 s.model='</script><img src=x>';film.files['review/timeline.json']=JSON.stringify(s);
 const html=previewHTML(film);
 assert.equal(html.match(/<\/script>/g).length,1);
 assert(!html.includes('<img'));
});
