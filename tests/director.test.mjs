import {test} from 'node:test';

import {directorSession} from '../scripts/director-session.mjs';
import {checkLibrary} from '../scripts/scene-export.mjs';
import {rehearsal} from '../scripts/scene-rehearsal.mjs';

test('native library check rejects renamed existing pages and case-folded entry collisions before writing',async()=>{
  const root=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'pages-')),r=accepted(job());
  const file=join(root,'other.json');
  await writeFile(file,JSON.stringify({name:'other',id:'other',entries:[{id:'unrelated'}]}));
  assert.deepEqual(await checkLibrary(root,r),{checked:1,newPages:3,collisions:0,readOnly:true});
  for(const data of [{id:'BB_ARRIVAL',name:'other',entries:[]},
    {name:'other',id:'other',entries:[{id:'BB_ARRIVAL_SPEAKER'}]}]){
    await writeFile(file,JSON.stringify(data));
    await assert.rejects(checkLibrary(root,r),/TW_LIBRARY_CONFLICT/);
    assert.deepEqual(JSON.parse(await readFile(file,'utf8')),data);
  }
});
test('host opens both tracks on one tick; partial start, skip, death, reentry and failed cleanup never advance story',()=>{
  const t=json(accepted(job()),'review/timeline.json');
  for(const mode of ['complete','skip','death','disconnect','cancel','replaced','partial','gap','lost','no-proof','cleanup','during-open']){
    const active=[],closed=[];let released=0;
    const session=directorSession(t,{reserve:({viewer,actors})=>{
      assert.equal(viewer,'tester');assert.equal(actors.length,2);
      return {release(){released++;},open({kind}){
        if(mode==='partial'&&kind==='actors')throw Error('missing');
        if(mode==='during-open')session.abort('disconnect');
        active.push(kind);
        return {close(){closed.push(kind);return mode!=='cleanup';},
          active:f=>mode!=='lost'||f!==23,completed:i=>i===t.duration&&mode!=='no-proof'};
      }};
    }});
    session.start('tester');
    assert.throws(()=>session.start('tester'));
    if(mode==='gap')session.advance(2);
    if(['skip','death','disconnect','cancel','replaced'].includes(mode))session.abort(mode);
    for(let i=1;i<=t.duration;i++)session.advance(i);
    session.abort('cancel');
    assert.equal(released,1);assert.deepEqual(closed,active.reverse());
    const end=session.status();
    assert.equal(end.state,mode==='complete'?'complete':'aborted',mode);
    assert.equal(Boolean(end.next),mode==='complete');
  }
});
test('rehearsal creates private copies per role, shifts keys, strips scripts and rejects dynamic transforms',()=>{
  const j=job(),s=j.scene;
  s.actors[1].model='pilot';delete j.cast;
  const t=json(accepted(j),'review/timeline.json');
  const m=j.models.modelengine;
  Object.assign(m,{resolution:{width:16,height:16},textures:[{source:'data:image/png;base64,YQ==',path:'/private'}],
    groups:[{uuid:'arm',name:'arm',origin:[0,10,0]}],outliner:[{uuid:'arm',children:['box']}],
    elements:[{uuid:'box',name:'body',faces:{up:{uv:[0,0,1,1],texture:0}},from:[0,0,0],to:[1,1,1]}]});
  const k=m.animations[0].animators.arm.keyframes[0];k.interpolation='linear';
  const data=new Map([['pilot',m]]),copy=structuredClone(m);
  const r=rehearsal(t,data);
  assert.equal(r.outliner.length,2);assert.equal(r.textures.length,1);
  assert.notEqual(r.elements[0].uuid,r.elements[1].uuid);
  assert.equal(r.elements[1].from[0],32);
  assert.deepEqual(copy,m);
  assert.doesNotMatch(JSON.stringify(r),/mm:|private/);
  assert.equal(Object.values(r.animations[0].animators)[0].keyframes[1].time,.65);
  k.data_points[0].x='query.anim_time';assert.throws(()=>rehearsal(t,data),/DYNAMIC_AXIS/);
});

import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validateHandoff} from '../relay/server-tools.mjs';
import {previewHTML} from '../scripts/scene-preview.mjs';
import {sceneLink} from '../scripts/scene-export.mjs';
import {mkdir,mkdtemp,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';

function handoff(name){
  const models={},manifest={schema:1,source:'existing-export',models:{}};
  for(const engine of ['modelengine','bettermodel']){
    const model={name,elements:[{}],animations:[{name:'wave',length:1,loop:'once',animators:{
      arm:{keyframes:[{channel:'rotation',time:.4,data_points:[{x:15}]}]},
      effects:{keyframes:[{channel:'timeline',time:.5,data_points:[{script:'mm:Pulse'}]}]}}}]};
    models[engine]=model;
    manifest.models[engine]=createHash('sha256').update(JSON.stringify(model,null,2)).digest('hex');
  }
  return {models,manifest};
}
function job(){
  return {...handoff('pilot'),cast:{mate:handoff('mate')},scene:{
    id:'arrival',model:'pilot',world:'stage',owner:'typewriter',origin:[2,63,0],
    typewriter:{speaker:'舟子'},
    points:[{tick:0,position:[0,65,6],focus:'host'},{tick:28,position:[4,66,5],focus:'guest',easing:'STEP'},
      {tick:40,position:[5,65,2],focus:'host'},{tick:80,position:[5,65,3],focus:'guest'}],
    actors:[{id:'host',model:'pilot',position:[0,0,0]},{id:'guest',model:'mate',position:[2,0,0]}],
    cues:[{kind:'clip',actor:'guest',clip:'wave',tick:5},{kind:'clip',clip:'wave',tick:5},
      {kind:'dialogue',title:'渡口',text:'走吧。',tick:1,end:36},{kind:'sound',sound:'demo:wave',tick:13},
      {kind:'dialogue',text:'好。',tick:41,end:79}],skills:['Pulse'],
    story:{start:'ask',entries:['ask','yes','no'],nodes:[
      {entry:'ask',text:'上船吗？',choices:[{label:'好',to:'yes'},{label:'等等',to:'no'}]},
      {entry:'yes',text:'开船！'},{entry:'no',text:'等等。'}]}}};
}
function accepted(j){
  const r=validateHandoff(j);
  assert(r.ok,r.issues.join(';'));return r.scene;
}
const json=(r,file)=>JSON.parse(r.files[file]);
test('director: real TW shape, camera cuts, subtitle timing, branch bindings and no duplicate MM outputs',()=>{
  const j=job(),orig=structuredClone(j),r=accepted(j);
  assert.deepEqual(j,orig);assert.deepEqual(r.hashes,accepted(j).hashes);
  assert.equal(r.nativePages,3);assert.equal(r.actors,2);assert.equal(r.models,2);
  assert.equal(r.callbacks,2);assert.equal(r.runtimeVerified,false);
  const page=json(r,'Typewriter/pages/bb_arrival.json');
  const [cam,title,sound]=page.entries;
  assert.equal(cam.type,'camera_cinematic');assert.equal(cam.segments.length,2);
  for(const seg of cam.segments){
    assert.equal(seg.path.reduce((n,p)=>n+p.duration.value,0),seg.endFrame-seg.startFrame);
    assert.equal(seg.path.at(-1).duration.value,0);
  }
  assert.equal(cam.segments[0].path.at(-1).location.world,'stage');
  assert.equal(cam.segments[0].path.at(-1).location.x,4);
  assert.equal(cam.segments[1].path[0].location.x,5);
  assert.equal(title.segments[0].endFrame,36);
  assert.equal(sound.segments[0].sound.soundId.value,'demo:wave');
  const nodes=json(r,'Typewriter/pages/bb_arrival_story.json').entries;
  assert.equal(nodes[0].options[1].triggers[0],nodes[2].id);
  const yaml=r.files['MythicMobs/packs/bb_arrival/skills/arrival.yml'];
  assert.doesNotMatch(yaml,/cinematicCamera|message\{|sound\{|skill\{s=Pulse/);
  assert.match(yaml,/signal\{s=BBS_arrival_Role_guest_5\} @Children/);
  assert.match(yaml,/Role_guest_End/);
  assert.match(r.files['MythicMobs/packs/bb_arrival/mobs/arrival.yml'],/mid=mate;s=wave/);
  assert.match(previewHTML(r),/guest/);
});
test('hybrid: orbit camera owned only by MM; actor signals group simultaneous skills',()=>{
  const j=job(),s=j.scene;
  delete s.points;s.owner='mythicmobs';
  s.orbit={focus:'guest',duration:80,sweep:180,radius:6};
  s.cues.push({kind:'skill',skill:'Pulse',actor:'guest',tick:5});
  const r=accepted(j);
  const yaml=r.files['MythicMobs/packs/bb_arrival/skills/arrival.yml'];
  assert.equal(yaml.match(/signal\{s=BBS_arrival_Role_guest_5\}/g).length,1);
  assert.match(yaml,/cinematicCamera/);assert.doesNotMatch(yaml,/message\{|sound\{/);
  assert.equal(r.points,17);
  assert(!r.files['Typewriter/pages/bb_arrival.json'].includes('camera_cinematic'));
});
test('actor and page gates fail closed before export',()=>{
  for(const fn of [j=>delete j.cast,j=>j.cast.mate.models.bettermodel.elements.push({}),
    j=>j.cast.pilot=handoff('pilot'),j=>j.scene.actors[1].id='host',j=>j.scene.cues[0].actor='no',
    j=>j.scene.cues[0].actor='host',j=>j.scene.cues[2].end=42,j=>j.scene.cues[2].text='<tag>',
    j=>j.scene.cues[3].end=87,j=>j.scene.points[0].focus='unknown',j=>delete j.scene.origin,
    j=>j.scene.page='preexisting',j=>j.scene.world='~',j=>j.scene.actors[1].model='../escape',
    j=>j.scene.cues.push({kind:'skill',tick:15,skill:'Pulse',actor:'guest'})]){
    const j=job();fn(j);const r=validateHandoff(j);assert(!r.ok&&r.scene===undefined,String(fn));
  }
});
test('CLI: sibling model bytes pinned, no substitution, new destination only',async()=>{
  const j=job(),root=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'cast-'));
  for(const [name,h] of [['pilot',j],['mate',j.cast.mate]]){
    const dir=join(root,name);await mkdir(dir);
    await writeFile(join(dir,'handoff.json'),JSON.stringify(h.manifest));
    for(const [engine,m] of Object.entries(h.models))await writeFile(join(dir,engine+'.bbmodel'),JSON.stringify(m,null,2));
  }
  const o={manifest:join(root,'pilot/handoff.json'),recipe:join(root,'scene.json'),out:join(root,'out')};
  await writeFile(o.recipe,JSON.stringify(j.scene));
  const r=await sceneLink(o);assert.equal(Object.keys(r.modelFiles).length,2);
  assert.deepEqual(await readFile(join(o.out,'MythicMobs/packs/bb_arrival/models/mate.bbmodel')),await readFile(join(root,'mate/modelengine.bbmodel')));
  await assert.rejects(sceneLink(o),/EEXIST/);
  await writeFile(join(root,'mate/modelengine.bbmodel'),'{}');
  await assert.rejects(sceneLink(o),/CAST_HASH/);
});
