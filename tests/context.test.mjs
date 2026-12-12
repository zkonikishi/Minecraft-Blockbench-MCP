import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,modelFixture,content} from './helpers.mjs';
import {buildProfile,catalogTool} from '../relay/tool-catalog.mjs';

function fixture(t){
  const previous={Project:globalThis.Project,Codecs:globalThis.Codecs};
  t.after(()=>Object.assign(globalThis,previous));
  const model=modelFixture(),r=runtime.createRuntime(),calls=[];
  globalThis.Project={uuid:'demo'};
  globalThis.Codecs={project:{compile({bitmaps}){
    calls.push(bitmaps);
    const snapshot=structuredClone(model);
    if(!bitmaps)for(const texture of snapshot.textures)delete texture.source;
    return snapshot;
  }}};
  const read=async(args={})=>{
    const res=await r.call('mc_context',args);
    if(res.isError)throw Error(res.content[0].text);
    return content(res);
  };
  return {read,model,r,calls};
}
test('context is per runtime and reachable from compact without expanding check',async t=>{
  const {read,r}=fixture(t),tools=[catalogTool,...r.list()];
  assert(buildProfile(tools,'compact').names.has('mc_context'));
  assert(buildProfile(tools,'project').names.has('mc_context'));
  const context=buildProfile(tools,'context');
  assert.equal(context.tools.length,6);assert(context.names.has('mc_visual_capture'));
  assert(!context.names.has('mc_export_bbmodel'));
  assert(!buildProfile(tools,'check').names.has('mc_context'));
  const {revision}=await read();
  assert((await runtime.createRuntime().call('mc_context',{since:revision})).isError);
  globalThis.Project={uuid:'demo'};
  await assert.rejects(read({since:revision}),/expired/);
});
test('unchanged, single edits, UV-only edits and animation keys return distinct deltas',async t=>{
  const {model,read}=fixture(t);
  const a=await read({limit:0});assert.equal(a.counts.element,1);assert.deepEqual(a.items,[]);
  assert.deepEqual(await read({since:a.revision}),{revision:a.revision,changes:0});
  model.elements[0].from[0]=-5;
  const b=await read({since:a.revision});
  assert.equal(b.changes,1);assert.equal(b.items[0].change,'changed');assert.equal(b.items[0].from[0],-5);
  model.elements[0].faces.north.uv[0]=1;
  model.animations[0].animators['bone-id'].keyframes[0].time=.25;
  const c=await read({since:b.revision});assert.equal(c.changes,2);
  assert.deepEqual(c.items.map(x=>x.kind),['element','animation']);
  assert(!JSON.stringify(c).includes('data:image'));
});
test('new and deleted parts, 5.x group edits, hierarchy moves and reordering are detected',async t=>{
  const {model:m,read}=fixture(t);
  m.groups=[{uuid:'body',name:'body'},{uuid:'head',name:'head'}];
  m.outliner=[{uuid:'body',children:['cube-id']},{uuid:'head',children:[]}];
  const a=await read();
  m.groups[0].name='torso';m.outliner[1].children.push(m.outliner[0].children.pop());
  m.elements.push({...m.elements[0],uuid:'new'});m.outliner[0].children.push('new');
  const b=await read({since:a.revision});
  assert(b.items.some(i=>i.id==='body'&&i.name==='torso'));
  assert(b.items.some(i=>i.id==='cube-id'&&i.parent==='head'));
  assert(b.items.some(i=>i.id==='new'&&i.change==='added'));
  m.elements.pop();m.outliner[0].children=[];
  const c=await read({since:b.revision});
  assert(c.items.some(i=>i.id==='new'&&i.change==='removed'));
  m.outliner.reverse();
  const d=await read({since:c.revision});
  assert(d.items.some(i=>i.kind==='project'));
});
test('stable paging uses cached records even if the live model changes again',async t=>{
  const {read,model,calls}=fixture(t);
  const a=await read();
  model.elements[0].name='second';model.outliner[0].name='first';
  const b=await read({since:a.revision,limit:1});
  assert.equal(b.changes,2);assert.equal(b.nextOffset,1);
  model.elements[0].name='third';
  const page=await read({at:b.revision,since:a.revision,offset:b.nextOffset,limit:1});
  assert.equal(page.items[0].name,'second');assert.equal(page.nextOffset,null);assert.equal(calls.length,2);
  assert.equal((await read({since:b.revision})).items[0].name,'third');
  await assert.rejects(read({offset:1}),/at/);
});
test('pixel mode is inherited, never echoes textures and rejects incompatible baselines',async t=>{
  const {read,model,calls}=fixture(t);
  const plain=await read(),pixels=await read({pixels:true});
  model.textures[0].source='data:image/png;base64,'+'x'.repeat(300000);
  assert.equal((await read({since:plain.revision})).changes,0);
  const changed=await read({since:pixels.revision});
  assert.deepEqual(calls,[false,true,false,true]);
  assert.equal(changed.items[0].kind,'texture');assert.equal(changed.changes,1);
  assert(!JSON.stringify(changed).includes('base64'));
  await assert.rejects(read({since:pixels.revision,pixels:false}),/Pixel mode/);
  await assert.rejects(read({at:plain.revision,since:pixels.revision}),/mix pixel/);
});
test('invalid and evicted snapshots never silently replace a baseline',async t=>{
  const {read,model}=fixture(t);
  const a=await read();
  model.elements.push({...model.elements[0]});
  await assert.rejects(read({since:a.revision}),/duplicate/);
  model.elements.pop();
  assert.equal((await read({since:a.revision})).changes,0);
  for(let i=0;i<3;i++){model.name='version'+i;await read();}
  await assert.rejects(read({since:a.revision}),/expired/);
});
test('change in a later block cannot be hidden by unchanged preceding blocks',async t=>{
  const {read,model}=fixture(t);
  for(let i=0;i<100;i++){
    model.elements.push({...model.elements[0],uuid:'part-'+i});
    model.outliner[0].children.push('part-'+i);
  }
  const a=await read({limit:1});model.elements[91].rotation=[0,30,0];
  const b=await read({since:a.revision});
  assert.equal(b.changes,1);assert.equal(b.items[0].id,'part-90');
  assert.deepEqual(b.items[0].rotation,[0,30,0]);
});

test('1.29/48: 10k elements, changed boundary blocks and stable page reuse',async t=>{
  const {read,model,calls}=fixture(t);
  model.elements=Array.from({length:10000},(_,i)=>({uuid:'part-'+i,type:'cube',name:'cube_'+i,from:[0,i,0],to:[1,i+1,1]}));
  model.outliner[0].children=model.elements.map(e=>e.uuid);
  const start=performance.now();
  const initial=await read({limit:2});
  const after=performance.now();
  assert.equal(initial.counts.element,10000);
  const unchanged=await read({since:initial.revision});
  assert.equal(unchanged.changes,0);
  const end=performance.now();
  for(const i of [30,31,126,127,128,9999])model.elements[i].from[0]=.5;
  const changed=await read({since:initial.revision,limit:3});
  assert.equal(changed.changes,6);
  const page=await read({at:changed.revision,since:initial.revision,offset:3,limit:3});
  assert.deepEqual(page.items.map(i=>i.id),['part-127','part-128','part-9999']);
  assert.equal(calls.length,3);
  console.log('10k context ms (initial, repeat)',Math.round(after-start),Math.round(end-after));
});
