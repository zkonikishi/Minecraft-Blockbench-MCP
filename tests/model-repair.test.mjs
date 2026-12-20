import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,content} from './helpers.mjs';
import {installBuildHost} from './build-host.mjs';

function setup(t){
  const host=installBuildHost(globalThis);
  t.after(()=>host.restore());
  const r=runtime.createRuntime();
  const face=host.part.faces.north;
  face.texture='tex';
  face.uv=[18,3,15,-1];
  async function call(args={}){
    const result=await r.call('mc2_model_repair',args);
    if(result.isError)throw Error(result.content[0].text);
    return content(result);
  }
  return {...host,face,call};
}

test('preview is inert; commit translates flipped coordinates, single undo and no replay',async t=>{
  const {call,face,calls}=setup(t);
  const p=await call();
  assert.equal(p.translatedFaces,1);
  assert.deepEqual(face.uv,[18,3,15,-1]);
  assert.equal(calls.start,0);
  const confirm={ticket:p.ticket,commit:true};
  assert.equal((await call(confirm)).remainingUvBounds,0);
  assert.deepEqual(face.uv,[16,4,13,0]);
  assert.equal(calls.finish,1);
  await assert.rejects(call(confirm),/expired/);
  assert.equal((await call()).ticket,undefined);
});

test('rejects stale or mixed requests and never touches another tab',async t=>{
  const {call,face,calls}=setup(t);
  await assert.rejects(call({commit:true}),/ticket/);
  const {ticket}=await call();
  const apply={commit:true,ticket};
  await assert.rejects(call({...apply,deduplicate:true}),/ticket/);
  const project=globalThis.Project;
  globalThis.Project={...project};
  await assert.rejects(call(apply),/expired/);
  globalThis.Project=project;
  face.uv[0]=19;
  await assert.rejects(call(apply),/changed/);
  assert.equal(calls.start,0);
});
test('skip protected groups, box mapping, oversize rectangles and animated textures',async t=>{
  const {body,part,call,face}=setup(t);
  body.locked=true;
  assert.equal((await call()).skipped.protectedCube,1);
  body.locked=false;part.box_uv=true;
  assert.equal((await call()).skipped.boxUV,1);
  part.box_uv=false;globalThis.Texture.all[0].frameCount=2;
  assert.equal((await call()).skipped.unsupportedTexture,1);
  globalThis.Texture.all[0].frameCount=1;
  face.uv=[-4,3,16,13];
  const p=await call();
  assert.equal(p.skipped.cannotTranslate,1);
  assert.equal(p.ticket,undefined);
});
test('duplicate removal is opt-in and preserves externally referenced IDs',async t=>{
  const {call,part,body,Cube,calls,model}=setup(t);
  const copy=part.copy();delete copy.uuid;
  const extra=new Cube(copy).init().addTo(body);
  extra.extend(copy); // class field initializers reset faces after construction
  assert.equal((await call({uv:false})).ticket,undefined);
  globalThis.Codecs.project.compile=()=>({...model(),collections:[{children:[extra.uuid]}]});
  assert.equal((await call({deduplicate:true,uv:false})).ticket,undefined);
  globalThis.Codecs.project.compile=model;
  const preview=await call({deduplicate:true,uv:false});
  assert.equal(preview.removedCubes,1);
  assert.equal(Cube.all.length,2);
  await call({commit:true,ticket:preview.ticket});
  assert.deepEqual(Cube.all,[part]);
  assert.equal(calls.finish,1);
});
test('failed native readback cancels only our edit',async t=>{
  const {call,part,calls}=setup(t);
  const {ticket}=await call();
  globalThis.Canvas.updateAll=()=>{if(!calls.cancel)part.faces.north.uv=[0,0,0,0]};
  await assert.rejects(call({commit:true,ticket}),/cancelled and restored/);
  assert.deepEqual(part.faces.north.uv,[18,3,15,-1]);
  assert.equal(calls.cancel,1);assert.equal(calls.finish,0);
});

test('new previews supersede old ones; expired and newly blocked plans never edit',async t=>{
  const {call,calls}=setup(t);
  const first=await call(),second=await call();
  await assert.rejects(call({commit:true,ticket:first.ticket}),/expired/);
  globalThis.Texture.all[0].frameCount=3;
  await assert.rejects(call({commit:true,ticket:second.ticket}),/plan changed/);
  globalThis.Texture.all[0].frameCount=1;
  const {ticket}=await call(),later=Date.now()+301000;
  t.mock.method(Date,'now',()=>later);
  await assert.rejects(call({commit:true,ticket}),/expired/);
  assert.equal(calls.start,0);
});
