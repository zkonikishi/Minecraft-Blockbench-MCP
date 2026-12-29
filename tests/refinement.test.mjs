import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {runtime as r,modelFixture,content} from './helpers.mjs';
import {installBuildHost} from './build-host.mjs';

const directions=['north','south','up','down','west','east'];
function rounded(){
 const m=modelFixture(),c=m.elements[0];
 c.from=[-3,0,-2];c.to=[3,6,2];c.origin=[1,1,1];
 c.faces=Object.fromEntries(directions.map(side=>[side,{texture:0,uv:[12,0,0,12]}]));
 m.collections=[{name:'set',children:[c.uuid]}];
 return m;
}
const spec={cube:'cube-id',axis:'z',radius:1.5,steps:3};
function round(m,options=spec,locks=[]){
 let i=0;
 return r.roundCubes(m,[options],()=>String(++i),new Set(locks));
}
test('rounded cross-section preserves pivot, geometry bounds, mirrored UV, membership and primary ID',()=>{
 for(const axis of 'xyz'){
  const m=rounded();
  const original=structuredClone(m.elements[0]);
  assert.deepEqual(round(m,{...spec,axis}),{rounded:1,added:6});
  const parts=m.elements;assert.equal(parts.length,7);
  assert.equal(parts[3].uuid,original.uuid);
  const ids=parts.map(c=>c.uuid);assert.equal(new Set(ids).size,7);
  assert.deepEqual(m.outliner[0].children,ids);assert.deepEqual(m.collections[0].children,ids);
  const x=('xyz'.indexOf(axis)+1)%3;
  parts.forEach((c,i)=>{
   assert.deepEqual(c.origin,original.origin);
   assert(c.faces.north.uv[0]>c.faces.north.uv[2]);
   if(i)assert(Math.abs(c.from[x]-parts[i-1].to[x])<1e-6);
   assert(c.from.every((n,k)=>n>=original.from[k]&&n<c.to[k]&&c.to[k]<=original.to[k]));
  });
  assert.equal(parts[0].from[x],original.from[x]);assert.equal(parts.at(-1).to[x],original.to[x]);
  assert(r.auditModel(m).ok);
 }
});
test('rounding rejects excessive radii, locks, animation references, box UV and invalid turns',()=>{
 assert.throws(()=>round(rounded(),spec,['cube-id']),/editable/);
 assert.throws(()=>round(rounded(),{...spec,radius:3}),/Radius/);
 for(const change of [m=>m.elements[0].box_uv=true,m=>m.animations[0].animators['cube-id']={},
  m=>m.elements[0].faces.east.rotation=7]){
  const m=rounded();change(m);assert.throws(()=>round(m));
 }
});
function textures(){
 const m=modelFixture(),c=m.elements[0];m.resolution={width:32,height:32};
 m.textures=Array.from({length:3},(_,i)=>({...m.textures[0],uuid:'sheet-'+i,id:String(i),name:'cloth'+i,
  source:'data:image/png;base64,'+(i===2?'YmJi':'YWFh'),width:32,height:32}));
 const faces=c.faces={north:{texture:0,uv:[8,4,4,8],rotation:90},south:{texture:'sheet-1',uv:[4,4,8,8]},
  east:{texture:2,uv:[0,0,3,3]},west:{texture:null,uv:[0,0,0,0]}};
 const data=new Uint8ClampedArray(32*32*4);
 for(let i=0;i<1024;i++)data.set([i%32,i>>5,80,255],4*i);
 const sheets=m.textures.map(t=>({uuid:t.uuid,canvas:{width:32,height:32},width:32,height:32,ctx:{getImageData:()=>({data})}}));
 return {m,faces,sheets};
}
test('texture merge resolves UUIDs and shifted slots, atlas copies source pixels and edge padding without losing mirror/rotation',async()=>{
 const {m,faces,sheets}=textures();
 const stats=await r.refineAtlas(m,sheets,new Set(),true,true,1);
 assert.equal(stats.removedTextures,1);assert.equal(stats.redirectedFaces,1);
 assert.equal(stats.packedTextures,2);assert.equal(stats.islands,2);
 assert.equal(faces.north.texture,0);assert.equal(faces.south.texture,0);
 assert.equal(faces.east.texture,1);assert.equal(faces.west.texture,null);
 assert.equal(faces.north.rotation,90);assert.deepEqual(faces.north.uv,[20,4,4,20]);
 const img=Buffer.from(m.textures[0].source.split(',')[1],'base64');
 assert.equal(img.readUInt32BE(16),8);
 const raw=inflateSync(img.subarray(41,41+img.readUInt32BE(33)));
 for(let y=0;y<6;y++)for(let x=0;x<6;x++){
  const pos=y*33+1+x*4;
  assert.deepEqual([...raw.subarray(pos,pos+4)],[Math.max(4,Math.min(7,3+x)),Math.max(4,Math.min(7,3+y)),80,255]);
 }
});
test('identical image is not sufficient to merge masks, animation, materials, protected or unreferenced textures',async()=>{
 for(const change of [({m})=>m.textures[1].render_mode='emissive',({m})=>m.textures[1].name='skin_e.png',
  ({m})=>m.textures[1].render_sides='double',({sheets})=>sheets[1].frameCount=2,
  ({m})=>m.meta.extra='sheet-1',({m})=>m.elements[0].locked=true,({m})=>m.elements[0].box_uv=true,
  ({faces})=>faces.south.texture=null,({m})=>m.textures[0].path='/private/linked.png']){
  const f=textures();change(f);const before=structuredClone(f.m);
  assert.equal((await r.refineAtlas(f.m,f.sheets,new Set(),true,false,1)).removedTextures,0);
  assert.deepEqual(f.m,before);
 }
});
test('UV islands fail closed for fractional pixels and no fitting space; never move half a sheet',async()=>{
 for(const uv of [[0,0,1.2,4],[0,0,32,32],[1,-2,8,8]]){
  const {m,faces,sheets}=textures();faces.north.uv=uv;
  const before=structuredClone(m.textures[0]);
  await r.refineAtlas(m,sheets,new Set(),false,true,1);
  assert.deepEqual(m.textures[0],before);assert.deepEqual(faces.north.uv,uv);
 }
});
const basis=[[1,0,0],[0,1,0],[0,0,1]];
test('SAT distinguishes face contact, containment, almost parallel rotations, and rotated AABB false positives',()=>{
 const box=(x,y,edges=basis)=>({center:[x,y,0],edges});
 assert.equal(r.separationRanges(box(0,0),box(2,0),basis,0).depth,0);
 const a=r.separationRanges(box(0,0),box(.8,0),basis,.1);
 assert.equal(a.depth,1.2);assert(Math.abs(a.ranges[0][1]-2.9)<1e-9);
 assert.equal(a.ranges[1][1],2.1);
 const thin=[[2,2,0],[-.1,.1,0],[0,0,.1]];
 assert.equal(r.separationRanges(box(0,0,thin),box(-.3,.3,thin),basis,0).depth,0);
 assert(r.separationRanges(box(0,0,thin),box(-.05,.05,thin),basis,0).depth>0);
});
test('refinement ticket rejects stale geometry and cannot switch the source project',async t=>{
 const host=installBuildHost(globalThis);t.after(()=>host.restore());
 const m=rounded();globalThis.Codecs.project.compile=()=>structuredClone(m);
 const rt=r.createRuntime(),run=a=>rt.call('mc2_model_repair',a);
 const before=structuredClone(m);
 const result=await run({refine:{round:[spec]}});
 assert(!result.isError,JSON.stringify(result));const ticket=content(result).ticket;
 assert(ticket);assert.deepEqual(m,before);
 m.elements[0].from[0]-=.5;
 const rejected=await run({ticket,commit:true});
 assert(rejected.isError);assert.match(rejected.content[0].text,/changed/);
 assert((await run({ticket,commit:true})).isError);
 assert((await run({uv:true,refine:{round:[spec]}})).isError);
});

test('rectangular atlas uses a common scale; the source and paired masks stay together',async()=>{
 const f=textures();
 f.m.resolution.height=16;
 f.m.textures[0].name='cloth.png';
 f.m.textures[1].name='cloth_e.png';
 const raw=structuredClone(f.m.textures.slice(0,2));
 for(const sheet of f.sheets)sheet.canvas.height=sheet.height=16;
 const stats=await r.refineAtlas(f.m,f.sheets,new Set(),true,true,1);
 assert.equal(stats.packedTextures,1);assert.equal(stats.removedTextures,0);
 assert.deepEqual(f.m.textures.slice(0,2),raw);
 const t=f.m.textures[2],image=Buffer.from(t.source.split(',')[1],'base64');
 assert.equal(image.readUInt32BE(16),16);assert.equal(image.readUInt32BE(20),8);
 assert.deepEqual([t.width,t.height],[16,8]);
});
test('safe UV-space correction preserves coverage even when fractional cuts cannot be repacked',async()=>{
 const f=textures();
 const t=f.m.textures[0];t.uv_width=t.uv_height=64;
 f.faces.north.uv=[9,3,4,8];
 const stats=await r.refineAtlas(f.m,f.sheets,new Set(['other']),false,true,1);
 assert.equal(stats.remappedFaces,1);assert.deepEqual(f.faces.north.uv,[4.5,1.5,2,4]);
 assert.equal(t.uv_width,32);
});
test('up and down cuts follow Blockbench native UV orientation, including quarter turns',()=>{
 const m=rounded();const faces=m.elements[0].faces;
 faces.up.uv=faces.down.uv=[0,0,12,12];
 faces.east.rotation=90;faces.east.uv=[0,0,12,12];
 round(m);
 const l=m.elements[0];
 assert.deepEqual(l.faces.up.uv,[0,0,1,12]);assert.deepEqual(l.faces.down.uv,[0,0,1,12]);
 const off=m.elements.at(-1).faces.east.uv;
 assert(off[0]>0&&off[2]<12&&off[1]===0&&off[3]===12);
});
test('native motion has no side effects on non-numeric, locked or oversized inputs',async t=>{
 const saved=['Group','Outliner'].map(k=>globalThis[k]);
 t.after(()=>['Group','Outliner'].forEach((k,i)=>{if(saved[i]===undefined)delete globalThis[k];else globalThis[k]=saved[i];}));
 const group={name:'body',uuid:'bone-id'};
 const moving={name:'sleeve',type:'cube',parent:group},other={name:'torso',type:'cube'};
 globalThis.Group={all:[group]};globalThis.Outliner={elements:[moving,other]};
 const cfg={moving:'body',against:['torso'],animation:'idle',axis:'auto',fps:40,gap:.01,max_shift:2};
 for(const mode of ['locked','expr','bezier','long','joint']){
  const m=modelFixture(),clip=m.animations[0],k=clip.animators['bone-id'].keyframes[0];
  k.channel='position';moving.locked=mode==='joint';
  if(mode==='locked')k.locked=true;
  if(mode==='expr')k.data_points[0].y='query.health';
  if(mode==='bezier')k.interpolation='bezier';
  if(mode==='long')clip.length=500;
  const before=structuredClone(m);
  await assert.rejects(r.refineMotion(m,cfg,()=>{throw Error('unexpected preview')},()=>''),/linear position|Protected|budget/);
  assert.deepEqual(m,before);
 }
});
