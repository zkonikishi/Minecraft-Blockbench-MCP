import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,modelFixture,content} from './helpers.mjs';
import {catalog} from '../relay/tool-catalog.mjs';
const editor=runtime.createRuntime();
async function check(model,args={}){
  const result=await editor.call('mc_quality_pass',{...(model?{model}:{}),...args});
  assert(!result.isError,result.content[0].text);
  return content(result);
}
function pair(){
  const model=modelFixture();
  model.animations=[];
  model.groups=[{uuid:'l',name:'left_leg',origin:[3,4,0]},{uuid:'r',name:'right_leg',origin:[-3,4,0]}];
  model.outliner=model.groups.map(g=>({uuid:g.uuid,children:[g.uuid+'-cube']}));
  const cube=model.elements[0];
  model.elements=[{...cube,uuid:'l-cube',from:[2,0,-1],to:[4,4,1]},
    {...structuredClone(cube),uuid:'r-cube',from:[-4,0,-1],to:[-2,4,1]}];
  return model;
}

test('quality pass is discoverable, defaults to a compact read-only preview and can use the open project',async t=>{
  const model=pair(),original=structuredClone(model);
  for(const [key,value] of Object.entries({Project:{uuid:'opened'},Codecs:{project:{compile:()=>model}}})){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
    globalThis[key]=value;
  }
  const item=editor.list().find(x=>x.name==='mc_quality_pass');
  assert(item.annotations.readOnlyHint);
  assert(catalog({query:'质检',category:'review'},editor.list()).tools.some(x=>x.name===item.name));
  const result=await check();
  assert.equal(result.geometry.pairedBones,1);assert.equal(result.geometry.shape.total,0);
  assert.deepEqual(result.geometry.unrotatedSize,[8,4,2]);assert(!('model' in result));
  assert(!result.visualVerified&&!result.runtimeVerified);assert.deepEqual(model,original);
  assert((await editor.call(item.name,{limit:0})).isError);
  assert((await editor.call(item.name,{model:{}})).isError);
});

test('both 4.x and 5.x pivots, pair extents and offsets are checked without guessing corrections',async()=>{
  for(const inline of [false,true]){
    const m=pair();
    m.elements[1].to[1]=6;
    m.groups[1].origin=[-12,14,0];
    if(inline){m.outliner=m.outliner.map((n,i)=>({...n,...m.groups[i]}));delete m.groups;}
    const q=await check(m,{include_model:true,limit:2});
    const s=q.geometry.shape;
    assert.equal(s.counts.PAIR_PIVOT,1);assert.equal(s.counts.PAIR_CENTER,1);
    assert.equal(s.counts.PAIR_SIZE,1);assert.equal(s.counts.PIVOT_DISTANT,1);
    assert.equal(s.examples.length,2);assert.equal(s.omitted,s.total-2);assert.deepEqual(q.model,m);
  }
});

test('custom mirror plane works; rotated assemblies and helper bones are not used as anatomy',async()=>{
  const m=pair();
  for(const c of m.elements){c.from[0]+=7;c.to[0]+=7;}
  for(const b of m.groups)b.origin[0]+=7;
  assert.equal((await check(m,{mirror_x:7})).geometry.shape.total,0);
  m.groups[0].rotation=[0,30,0];m.groups[1].name='hitbox';
  const q=await check(m);
  assert.equal(q.geometry.skippedRotated,1);assert.equal(q.geometry.pairedBones,0);
  assert.equal(q.geometry.unrotatedSize,null);
});

test('texture review honors rotation, flipped UV, disabled faces and per-texture dimensions',async()=>{
  const m=pair(),faces=m.elements[0].faces;
  Object.assign(m.textures[0],{width:16,height:16,uv_width:32,uv_height:32,frame_time:1,fps:12});
  faces.north={texture:0,uv:[16,0,0,4],rotation:90};
  faces.south={texture:0,uv:[0,0,16,4]};
  faces.east={texture:0,uv:[0,0,1,2]};
  faces.west={texture:0,uv:[0,0,0,6]};
  faces.up={texture:null,uv:[0,0,0,0]};
  const original=structuredClone(m);
  const q=await check(m,{target:'bettermodel',include_model:true});
  assert.equal(q.before.engine.errors.counts.BETTERMODEL_UV_SPACE,1);
  assert(q.after.engine.ok);
  assert.deepEqual(q.geometry.uv.counts,{UV_STRETCH:1,UV_SUBPIXEL:1,UV_COLLAPSED:1});
  assert.equal(q.geometry.uv.examples[0].face,'south');
  assert.equal(q.model.textures[0].uv_width,16);assert.deepEqual(q.model.elements[0].faces.up,faces.up);
  assert.deepEqual(m,original);
  assert.deepEqual((await check(m,{target:'modelengine',include_model:true})).model,m);
  assert(!(await check(m,{remap_uv:false})).after.engine.ok);
});

const key=(time,x,uuid)=>({time,uuid,channel:'rotation',interpolation:'linear',data_points:[{x,y:0,z:0}]});
function moving(){
  const m=modelFixture();
  m.animations[0].animators['bone-id'].keyframes=[key(0,'0','start'),key(.5,10,'middle'),key(.5,10,'copy'),key(1,.2,'last')];
  return m;
}
test('identical numeric keys collapse on the copy, tiny loop repair is opt-in and idempotent',async()=>{
  const m=moving(),before=structuredClone(m);
  const report=await check(m);
  assert.equal(report.before.motion.counts.DUPLICATE_TIME,1);
  assert.equal(report.after.motion.counts.DUPLICATE_TIME,undefined);
  assert.equal(report.after.motion.counts.LOOP_SEAM,1);
  const q=await check(m,{close_small_loops:true,include_model:true});
  assert.equal(q.after.motion.counts.LOOP_SEAM,undefined);
  assert.deepEqual(q.changes.tracks.counts,{DEDUPLICATE_KEYS:1,CLOSE_SMALL_LOOP:1});
  const keys=q.model.animations[0].animators['bone-id'].keyframes;
  assert.deepEqual(keys.map(k=>k.uuid),['start','middle','last']);
  assert.deepEqual(keys[2].data_points,keys[0].data_points);
  assert.deepEqual(m,before);
  assert.equal((await check(q.model,{close_small_loops:true})).changes.tracks.total,0);
  assert.deepEqual((await check(m,{deduplicate:false,include_model:true})).model,before);
});

test('conflicting duplicates, expressions, pre/post, Bezier, effects and deliberate full turns stay intact',async()=>{
  for(const alter of [k=>k[1].data_points[0].x=11,k=>k[1].data_points[0].x='query.anim_time',
      k=>k[1].data_points.push({x:1,y:0,z:0}),k=>k[0].interpolation='bezier',
      k=>{k.splice(2,1);k.at(-1).data_points[0].x=360;}]){
    const m=moving(),clip=m.animations[0];
    alter(clip.animators['bone-id'].keyframes);
    clip.animators.effects={type:'effect',keyframes:[key(0,0,'sound-a'),key(0,0,'sound-b')]};
    const result=await check(m,{close_small_loops:true,include_model:true});
    assert.deepEqual(result.model,m);assert.equal(result.changes.tracks.total,0);
  }
});

function duplicates(){
  const m=pair(),base=m.elements[0];
  for(const uuid of ['dup1','dup2']){
    m.elements.push({...structuredClone(base),uuid});
    m.outliner[0].children.push(uuid);
  }
  return m;
}

test('opt-in compaction removes exact siblings only on the copy and is idempotent',async()=>{
  const m=duplicates(),original=structuredClone(m);
  const normal=await check(m,{include_model:true});
  assert.deepEqual(normal.model,m);assert(!normal.changes.geometry&&!normal.geometry.atlas);
  const args={optimize_geometry:true,limit:1};
  const preview=await check(m,args);
  assert(!preview.model);assert.equal(preview.changes.geometry.removed,2);
  const q=await check(m,{...args,include_model:true});
  assert.deepEqual(q.changes.geometry,{removed:2,examples:[{keep:'l-cube',remove:'dup1'}],omitted:1});
  assert.equal(q.model.elements.length,2);assert.deepEqual(q.model.outliner[0].children,['l-cube']);
  assert(q.after.engine.ok);assert.deepEqual(m,original);
  assert.equal((await check(q.model,args)).changes.geometry.removed,0);
});

test('compaction preserves references, different parents, visibility, locks, UVs and helper bones',async()=>{
  const edits=[
    m=>{m.collections=[{children:['dup1']}];},
    m=>{m.animations=[{name:'idle',length:1,animators:{dup1:{type:'bone',keyframes:[]}}}];},
    m=>{m.outliner[0].children.pop();m.outliner[1].children.push('dup1');},
    m=>{m.elements[2].faces.north.uv=[0,0,1,2];},
    m=>{m.groups[0].name='b_head';},
    m=>{m.groups[0].locked=true;},
    m=>{m.elements.forEach(e=>{e.visibility=false;});}
  ];
  for(const edit of edits){
    const m=duplicates();m.elements.pop();m.outliner[0].children.pop();edit(m);
    const q=await check(m,{include_model:true,optimize_geometry:true});
    assert.equal(q.changes.geometry.removed,0,String(edit));assert.deepEqual(q.model,m);
  }
});
test('ambiguous outliner references block compaction; inline 4.x groups compact normally',async()=>{
  const m=duplicates();m.outliner=m.outliner.map((g,i)=>({...g,...m.groups[i]}));delete m.groups;
  assert.equal((await check(m,{optimize_geometry:true})).changes.geometry.removed,2);
  m.outliner[0].children.push('dup2');
  const result=await check(m,{optimize_geometry:true,include_model:true});
  assert(result.changes.geometry.skipped);assert.deepEqual(result.model,m);
});

test('atlas coverage clips, unflips, unions overlaps and excludes disabled faces',async()=>{
  const m=modelFixture();m.elements[0].faces={
    north:{texture:0,uv:[-4,0,8,8]},south:{texture:'texture-id',uv:[12,8,4,0]},
    up:{texture:'0',uv:[0,0,8,8]},down:{texture:null,uv:[0,0,16,16]},
    east:{texture:0,uv:[20,20,30,30]},west:{texture:0,uv:[12,0,16,4]}
  };
  const q=await check(m,{optimize_geometry:true,include_model:true});
  assert.deepEqual(q.geometry.atlas.examples,[{slot:0,inBoundsFaces:4,coverage:112/256}]);
  assert.deepEqual(q.model,m);
});
test('UV union matches a discrete reference for generated integer rectangles',async()=>{
  const m=modelFixture(),filled=new Set();let seed=123;
  const n=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%21-2;};
  const faces={};
  for(let i=0;i<12;i++){
    const [x,y,u,v]=[n(),n(),n(),n()];
    faces['f'+i]={texture:0,uv:[x,y,u,v]};
    for(let a=Math.max(0,Math.min(x,u));a<Math.min(16,Math.max(x,u));a++)
      for(let b=Math.max(0,Math.min(y,v));b<Math.min(16,Math.max(y,v));b++)filled.add(a*16+b);
  }
  m.elements[0].faces=faces;
  assert.equal((await check(m,{optimize_geometry:true})).geometry.atlas.examples[0].coverage,filled.size/256);
});
test('lazy texture index preserves slot, UUID, ID and first-match precedence per invocation',()=>{
  const items=[{uuid:'A',id:'B'},{uuid:'B',id:2},{uuid:'B',id:2},{id:'1'}];
  const lookup=runtime.textureLookup(items);
  for(const id of ['A','B','1','0',0,1,'2',2,'03',null,false,'','__proto__','absent'])
    assert.equal(lookup(id),runtime.faceTexture(items,id));
  assert.equal(runtime.textureLookup(items.slice().reverse())('B'),items[2]);
});
test('report-only track edits never write the input and UV previews match copy export',async()=>{
  const m=moving(),before=structuredClone(m);
  const q=await check(m,{close_small_loops:true});
  assert.equal(q.changes.tracks.total,2);assert.deepEqual(m,before);
  Object.assign(m.textures[0],{uv_width:32,uv_height:32});
  const src=structuredClone(m),opt={target:'bettermodel'};
  const {model,...expected}=await check(m,{...opt,include_model:true});
  assert.deepEqual(await check(m,opt),expected);
  assert.deepEqual(m,src);assert.notDeepEqual(model,m);
});

test('atlas synchronization is restricted to full Generic cube repacks with one texture',()=>{
  const tex={uuid:'a',width:128,height:64};
  const Project={format:{id:'free'},elements:[{uuid:'x'},{uuid:'y'}]};
  const Texture={all:[tex]}, host={Project,Texture}, both=new Set(['x','y']);
  assert.equal(runtime.repackAtlas('a',both,true,host),tex);
  assert.equal(runtime.repackAtlas('b',both,true,host),undefined);
  assert.equal(runtime.repackAtlas('a',both,false,host),undefined);
  assert.equal(runtime.repackAtlas('a',new Set(['x']),true,host),undefined);
  assert.equal(runtime.repackAtlas('a',new Set(['x','z']),true,host),undefined);
  Texture.all.push({...tex,uuid:'b'});
  assert.equal(runtime.repackAtlas('a',both,true,host),undefined);
  Texture.all.pop(); Project.format.id='bedrock';
  assert.equal(runtime.repackAtlas('a',both,true,host),undefined);
});
