import {inventory} from './task-inventory.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,content} from './helpers.mjs';
import {installBuildHost,example,bitmapHost} from './build-host.mjs';

function setup(t){
  const host=installBuildHost(globalThis),r=runtime.createRuntime();
  t.after(()=>host.restore());
  async function run(args){
    const res=await r.call('mc_build_batch',args);
    if(res.isError)throw Error(res.content[0].text);
    return content(res);
  }
  return {...host,r,run};
}
test('preview writes nothing; a one-shot ticket creates and edits under one Undo',async t=>{
  const {run,calls,model,Cube,Group,part}=setup(t);
  const original=model(),preview=await run({ops:example});
  assert(!preview.committed);assert.equal(calls.start,0);assert.deepEqual(model(),original);
  const confirm={ticket:preview.ticket,commit:true};
  const out=await run(confirm);
  assert(out.committed&&out.engine.ok);
  assert.equal(calls.start,1);assert.equal(calls.finish,1);assert.equal(calls.cancel,0);
  assert.equal(calls.updates,1);assert.equal(calls.groups.length,1);assert.equal(calls.elements.length,2);
  assert.deepEqual(out.ids,[Group.all[1].uuid,Cube.all[1].uuid,part.uuid]);
  assert.equal(Cube.all[1].parent,Group.all[1]);assert.equal(Cube.all[1].faces.north.texture,'tex');
  assert.deepEqual(part.from,[0,-1,0]);assert.deepEqual(part.to,[3,1,3]);assert.deepEqual(part.origin,[1,0,1]);
  await assert.rejects(run(confirm),/expired/);
});
test('direct batch reads pre/post geometry and preserves existing UV, pivots and textures',async t=>{
  const {part,run,calls}=setup(t),faces=structuredClone(part.faces);
  const out=await run({commit:true,ops:[{kind:'edit',name:part.uuid,to:[4,3,2],rotation:[0,45,0]}]});
  assert.equal(calls.compile,2);assert.equal(out.counts.edits,1);
  assert.deepEqual(part.to,[4,3,2]);assert.deepEqual(part.rotation,[0,45,0]);
  assert.deepEqual(part.origin,[1,1,1]);assert.deepEqual(part.faces,faces);
});
test('invalid plans, duplicate edits and locks fail before native changes',async t=>{
  const {run,calls,body,part}=setup(t);
  for(const ops of [
    [],Array(97).fill(example[2]),[example[1],example[0]],
    [example[0],example[0]],[example[2],{...example[2],name:part.uuid}],
    [{...example[2],origin:[0,0,0]}],[{kind:'edit',name:'rim',from:[4,0,0]}],
    [{...example[1],parent:'body',texture:'missing'}],[{kind:'edit',name:'rim'}],
    [{kind:'delete',name:'rim'}],[{kind:'group',name:'bad',parent:'bad'}]
  ])await assert.rejects(run({ops,commit:true}));
  body.locked=true;
  await assert.rejects(run({ops:[example[2]],commit:true}),/Locked/);
  assert.equal(calls.start,0);
});
test('stale tickets, foreign runtimes and active user edits never begin an edit',async t=>{
  const {run,part,undo,calls}=setup(t);
  const {ticket}=await run({ops:example});
  const confirm={ticket,commit:true};
  assert((await runtime.createRuntime().call('mc_build_batch',confirm)).isError);
  part.to[0]++;
  await assert.rejects(run(confirm),/changed/);
  const active=undo.current_save={user:true};
  await assert.rejects(run({ops:example,commit:true}),/current Blockbench edit/);
  assert.equal(undo.current_save,active);assert.equal(calls.start,0);assert.equal(calls.cancel,0);
});
test('editor failures after partial writes revert only this batch, including a partly initialized cube',async t=>{
  const {run,Cube,calls,model}=setup(t);
  const original=model();
  Cube.prototype.mapAutoUV=()=>{throw Error('mapping failed');};
  await assert.rejects(run({ops:[example[2],example[0],example[1]],commit:true}),/geometry restored.*mapping failed/);
  assert.equal(calls.cancel,1);assert.equal(calls.finish,0);assert.equal(calls.remove,2);
  assert.deepEqual(model(),original);
});
test('new engine error cancels a batch; pre-existing errors remain visible without blocking unrelated work',async t=>{
  const {run,calls,model,Group,Cube}=setup(t);
  const bone=new Group({name:'hitbox'}).init();
  const hit=new Cube({name:'bounds',from:[0,0,0],to:[1,1,1]}).init().addTo(bone);
  const before=model();
  await assert.rejects(run({ops:[...example,{kind:'edit',name:hit.uuid,to:[2000,1,1]}],commit:true}),/geometry restored.*HITBOX_SIZE/);
  assert.equal(calls.finish,0);assert.equal(calls.cancel,1);assert.deepEqual(model(),before);
  hit.to[0]=2000;
  const out=await run({ops:example,commit:true});
  assert(out.committed&&!out.engine.ok);assert.equal(out.engine.errors.HITBOX_SIZE,1);
});
test('failed cancellation or a different edit owner is never reported as a successful rollback',async t=>{
  const {run,Cube,undo,calls}=setup(t);
  Cube.prototype.mapAutoUV=()=>{throw Error('test');};
  undo.cancelEdit=()=>{throw Error('cannot restore');};
  await assert.rejects(run({commit:true,ops:example}),/Rollback unverified/);
  undo.current_save=null;
  const foreign={};Cube.prototype.mapAutoUV=()=>{undo.current_save=foreign;throw Error('changed');};
  await assert.rejects(run({commit:true,ops:[{...example[1],name:'panel2',parent:'body'}]}),/ownership lost/);
  assert.equal(undo.current_save,foreign);assert.equal(calls.finish,0);
});
test('building is available on write profiles only and annotations remain explicit',t=>{
  const {r}=setup(t),tools=[...r.list()];
  const operation=inventory(tools,'批量建模').find(t=>t.id==='mc_build_batch');
  assert.equal(operation.tool.annotations.readOnlyHint,false);
  assert.equal(tools.find(t=>t.name===operation.id).annotations.idempotentHint,false);
  assert(!inventory(tools,'',['read']).some(t=>t.id===operation.id));
});

test('silent geometry clamping and redraw exceptions cannot commit partial results',async t=>{
  const {run,part,calls,model}=setup(t);
  const before=model();
  const original=part.constructor.prototype.extend;
  part.constructor.prototype.extend=function(data){original.call(this,data);this.rotation=[0,0,0];};
  await assert.rejects(run({commit:true,ops:[{kind:'edit',name:'rim',rotation:[0,30,0]}]}),/geometry restored.*unexpectedly/);
  assert.deepEqual(model(),before);
  let once=true;
  globalThis.Canvas.updateAll=()=>{if(once){once=false;throw Error('view refresh failed');}};
  await assert.rejects(run({commit:true,ops:example}),/geometry restored.*view refresh failed/);
  assert.deepEqual(model(),before);assert.equal(calls.cancel,2);assert.equal(calls.finish,0);
});
test('preflight is replaced on new plans and does not authorize a different project',async t=>{
  const {run,calls}=setup(t);
  const a=await run({ops:example}),b=await run({ops:[example[2]]});
  await assert.rejects(run({commit:true,ticket:a.ticket}),/expired/);
  globalThis.Project={uuid:'project'};
  await assert.rejects(run({commit:true,ticket:b.ticket}),/expired/);
  assert.equal(calls.start,0);
});

const tile=name=>({kind:'cube',parent:'body',name,from:[0,0,0],to:[2,3,1]});
const atlas={texture:'skin'};
const remap={kind:'edit',name:'rim',map:true};
function checkTiles(cubes,gutter=0){
  const used=new Set();
  for(const cube of cubes)for(const face of Object.values(cube.faces)){
    if(face.texture===null)continue;
    assert.equal(face.texture,'tex');
    const [a,b,c,d]=face.uv;
    assert([a,b,c,d].every(Number.isInteger));
    assert(a!==c&&b!==d);
    for(let x=Math.min(a,c)-gutter;x<Math.max(a,c)+gutter;x++)
      for(let y=Math.min(b,d)-gutter;y<Math.max(b,d)+gutter;y++){
        assert(x>=0&&y>=0&&x<16&&y<16);
        assert(!used.has(x+','+y),'overlapping tiles');used.add(x+','+y);
      }
  }
  return used;
}

test('atlas ticket reserves fractional mirrored slot UVs; default tiles are distinct',async t=>{
  const {run,Cube,calls,part,model}=setup(t);
  part.faces.north={texture:0,uv:[4.25,3.75,0,0]};
  const before=model(),ops=[tile('left'),tile('right')];
  const pre=await run({atlas,ops});
  assert.deepEqual(pre.atlas,{texture:'tex',faces:12,slots:12,reused:0});
  assert.deepEqual(model(),before);assert.equal(calls.start,0);
  const out=await run({commit:true,ticket:pre.ticket});
  assert.deepEqual(pre.atlas,out.atlas);
  const used=checkTiles(Cube.all.slice(1));
  assert.equal(used.size,44);
  for(let x=0;x<5;x++)for(let y=0;y<4;y++)assert(!used.has(x+','+y));
  assert.deepEqual(part.faces,before.elements[0].faces);
  assert.equal(calls.finish,1);
});
test('padding, density and explicit directional reuse share only compatible rectangles',async t=>{
  const {run,Cube,calls}=setup(t);
  const one=tile('one'),two=tile('two'),three={...tile('three'),to:[4,3,1]};
  const out=await run({commit:true,atlas:{...atlas,reuse:true,padding:1,density:.5},ops:[one,two,three]});
  assert.deepEqual(out.atlas,{texture:'tex',faces:18,slots:10,reused:8});
  const [a,b,c]=Cube.all.slice(1);
  assert.deepEqual(a.faces,b.faces);assert.notEqual(a.faces.north.uv,b.faces.north.uv);
  assert.deepEqual(a.faces.west,c.faces.west);assert.notDeepEqual(a.faces.north,c.faces.north);
  checkTiles([a],1);assert.equal(calls.compile,2);
});
test('only opted-in edits remap, respecting rotations, disabled faces and flips',async t=>{
  const {run,part}=setup(t);
  part.faces.north={texture:false,uv:[5,4,2,6],rotation:90};
  part.faces.south={texture:null,uv:[0,0,0,0]};
  const before=structuredClone(part.faces);
  await run({commit:true,atlas,ops:[tile('panel'),example[2]]});
  assert.deepEqual(part.faces,before);
  const out=await run({commit:true,atlas,ops:[remap]});
  assert.equal(out.atlas.faces,5);assert.deepEqual(part.faces.south,before.south);
  const [a,b,c,d]=part.faces.north.uv;
  assert.equal(a-c,2);assert.equal(d-b,3);assert.equal(part.faces.north.rotation,90);
  assert.equal(part.autouv,0);checkTiles([part]);
});
test('incompatible atlases fail before Undo rather than replacing the texture',async t=>{
  const {run,calls,part}=setup(t);
  for(const args of [
    {ops:[remap]},{atlas,ops:[example[2]]},{atlas,ops:[{...tile('a'),texture:'skin'}]},
    {atlas,ops:[{...tile('flat'),to:[1,0,1]}]},{atlas:{...atlas,density:64},ops:[tile('a')]},
    {atlas:{...atlas,padding:-1},ops:[tile('a')]},{atlas:{texture:'bad'},ops:[tile('a')]}
  ])await assert.rejects(run({...args,commit:true}));
  part.box_uv=true;
  await assert.rejects(run({atlas,ops:[remap]}),/per-face/);
  part.faces.east.texture='tex';
  await assert.rejects(run({atlas,ops:[tile('a')]}),/box/);
  part.box_uv=false;
  part.faces.east.uv=[-1,0,2,3];
  await assert.rejects(run({atlas,ops:[tile('a')]}),/wrapped/);
  for(const face of Object.values(part.faces))face.texture=null;
  await assert.rejects(run({atlas,ops:[remap]}),/no enabled faces/);
  globalThis.Texture.all[0].frameCount=2;
  await assert.rejects(run({atlas,ops:[tile('a')]}),/static/);
  assert.equal(calls.start,0);
});
test('atlas refuses shared meshes or mismatched UV units; locked edits stay protected',async t=>{
  const {run,calls,model,part}=setup(t);
  part.locked=true;
  await assert.rejects(run({atlas,ops:[remap]}),/Locked/);
  const args={commit:true,atlas,ops:[tile('a')]};
  const m=model();m.textures[0].uv_width=32;
  globalThis.Codecs.project.compile=()=>m;
  await assert.rejects(run(args),/matching/);
  m.textures[0].uv_width=16;m.elements.push({type:'mesh',faces:{t:{texture:0,uv:{}}}});
  await assert.rejects(run(args),/mesh/);
  assert.equal(calls.start,0);
});
test('atlas ticket cannot change parameters or ignore a changed texture assignment',async t=>{
  const {run,part,calls}=setup(t);
  const {ticket}=await run({atlas,ops:[remap]});
  await assert.rejects(run({commit:true,ticket,atlas}),/only ticket/);
  part.faces.east.texture='tex';
  await assert.rejects(run({commit:true,ticket}),/changed since preview/);
  assert.equal(calls.start,0);
});
test('a silently dropped texture in the saved model aborts and restores the whole batch',async t=>{
  const {run,calls,model}=setup(t);
  const before=model();
  globalThis.Codecs.project.compile=()=>{
    const data=model();
    if(data.elements.length===2)data.elements[0].faces.east.texture=false;
    return data;
  };
  await assert.rejects(run({commit:true,atlas,ops:[remap,tile('a')]}),/geometry restored.*mapping not preserved/);
  assert.deepEqual(model(),before);assert.equal(calls.cancel,1);assert.equal(calls.finish,0);
});
test('96 tiny cubes fit with reuse, no face table is echoed to the client',async t=>{
  const {run,calls}=setup(t);
  const ops=Array.from({length:96},(_,i)=>tile('c'+i));
  const out=await run({commit:true,atlas:{...atlas,reuse:true},ops});
  assert.equal(out.atlas.faces,576);assert.equal(out.atlas.slots,6);
  assert.equal(out.atlas.reused,570);assert.equal(calls.finish,1);
  assert(JSON.stringify(out.atlas).length<90);
});

// Procedural textures use the same batch preflight, ticket and Undo as geometry.
const painted=(material='stone',seed=7)=>({...atlas,reuse:true,paint:{material,seed}});
test('paint ticket counts reused slots once, preserves alpha and ignores gutters',async t=>{
  const {run,calls}=setup(t),{pixels,stats}=bitmapHost(globalThis);
  pixels.set([8,12,30,128],4*17);
  const before=pixels.slice(),ops=[tile('one'),tile('two')];
  const preview=await run({ops,atlas:{...painted('wood'),padding:1}});
  assert.deepEqual(preview.paint,{material:'wood',painted:21,preserved:1});
  assert.deepEqual(pixels,before);assert.equal(calls.start,0);
  const result=await run({ticket:preview.ticket,commit:true});
  assert.deepEqual(result.paint,preview.paint);assert.equal(calls.finish,1);
  assert.deepEqual(stats,{updates:1,writes:1});assert.equal(pixels[3],0);
  assert.deepEqual(pixels.slice(68,72),before.slice(68,72));
  assert.equal(pixels.filter((v,i)=>i%4===3&&v===255).length,21);
  assert(!JSON.stringify(result).includes('data:image'));
});
test('paint rejects a stale ticket on a pixel-only edit before native undo',async t=>{
  const {run,calls}=setup(t),{pixels}=bitmapHost(globalThis);
  const {ticket}=await run({atlas:painted(),ops:[tile('one')]});
  pixels[3]=255;
  await assert.rejects(run({commit:true,ticket}),/Texture changed since preview/);
  assert.equal(calls.start,0);assert.equal(pixels[3],255);
});
test('invalid materials, occupied slots, layers, linked files and fractional scale are rejected',async t=>{
  const {run,calls}=setup(t),{sheet,pixels}=bitmapHost(globalThis);
  const call=paint=>run({atlas:{...atlas,paint},ops:[tile('one')],commit:true});
  const params={material:'metal'};
  for(const bad of [{material:'bogus'},{...params,color:'red'},{...params,seed:1.1},{...params,overwrite:true}])
    await assert.rejects(call(bad));
  for(const [field,value] of [['mode','link'],['layers_enabled',true],['internal',false],['locked',true]]){
    const old=sheet[field];sheet[field]=value;await assert.rejects(call(params),/internal bitmap/);sheet[field]=old;
  }
  sheet.canvas.width=15;await assert.rejects(call(params),/integer/);sheet.canvas.width=16;
  pixels.fill(255);await assert.rejects(call(params),/No fully transparent/);
  assert.equal(calls.start,0);
});
test('paint supports scaled bitmaps, custom color, top light and underside shadow',async t=>{
  const {run,Cube}=setup(t),{pixels}=bitmapHost(globalThis,32);
  const result=await run({commit:true,ops:[tile('one')],atlas:{...atlas,paint:{material:'cloth',color:'#802020'}}});
  assert.equal(result.paint.painted,88);
  const pixel=face=>{const [x,y]=Cube.all[1].faces[face].uv;const i=4*(y*2*32+x*2);return pixels.slice(i,i+4);};
  assert(pixel('up')[0]>pixel('down')[0]);
  assert(pixel('up')[0]>pixel('up')[1]);assert.equal(pixel('up')[3],255);
});
test('each material is reproducible; seed and material affect output',async t=>{
  const {run}=setup(t),{pixels}=bitmapHost(globalThis);
  const sample=async (name,seed)=>{
    pixels.fill(0);
    await run({commit:true,ops:[remap],atlas:painted(name,seed)});
    return pixels.join(',');
  };
  const variants=new Set();
  for(const name of ['wood','stone','metal','cloth']){
    const first=await sample(name,2);
    assert.equal(await sample(name,2),first);variants.add(first);
  }
  assert.equal(variants.size,4);
  assert.notEqual(await sample('stone',2),await sample('stone',45678));
});
test('a failure after publishing pixels cancels geometry, UV, source and canvas',async t=>{
  const {run,model,calls}=setup(t),{pixels,sheet}=bitmapHost(globalThis);
  const original=model(),before=pixels.slice(),update=sheet.updateChangesAfterEdit;
  sheet.updateChangesAfterEdit=function(){update.call(this);throw Error('bitmap fault');};
  await assert.rejects(run({commit:true,atlas:painted(),ops:[remap,tile('one')]}),/geometry restored.*bitmap fault/);
  assert.deepEqual(model(),original);assert.deepEqual(pixels,before);assert.equal(sheet.source,'before');
  assert.equal(calls.finish,0);assert.equal(calls.cancel,1);
});
test('foreign pixel changes are not silently overwritten during cancellation',async t=>{
  const {run,calls}=setup(t),{pixels,sheet}=bitmapHost(globalThis);
  sheet.updateChangesAfterEdit=()=>{pixels[0]=1;throw Error('foreign edit');};
  await assert.rejects(run({commit:true,atlas:painted(),ops:[remap]}),/Rollback unverified.*pixels/);
  assert.equal(pixels[0],1);assert.equal(calls.finish,0);
});

test('chunks: validate every group before committing up to 384 edits in a single Undo',async t=>{
  const {run,calls,model,body,Cube}=setup(t);
  const chunks=Array.from({length:4},(_,j)=>Array.from({length:96},(_,i)=>{
    const name='block'+(96*j+i);
    new Cube({name,from:[i,0,j],to:[i+1,1,j+1]}).init().addTo(body);
    return {kind:'edit',name,by:[0,1,0]};
  }));
  const before=model();
  await assert.rejects(run({chunks,ops:chunks[0]}));
  await assert.rejects(run({chunks:[...chunks,chunks[0]]}));
  await assert.rejects(run({chunks:[chunks[0],chunks[0]],commit:true}));
  await assert.rejects(run({chunks:[...chunks.slice(0,3),[{...chunks[3][0],name:'absent'}]],commit:true}));
  assert.deepEqual(model(),before);assert.equal(calls.start,0);
  const {ticket}=await run({chunks});
  assert(ticket);assert.deepEqual(model(),before);
  await assert.rejects(run({chunks,ticket,commit:true}));
  const out=await run({ticket,commit:true});
  assert.equal(out.ids.length,384);assert.equal(calls.finish,1);assert.equal(calls.start,1);
  assert(Cube.all.filter(c=>c.name.startsWith('block')).every(c=>c.from[1]===1));
  await assert.rejects(run({ticket,commit:true}));
});

test('indexed bulk selection rejects name vs UUID conflicts without an edit',async t=>{
  const {run,body,Cube,part,calls}=setup(t);
  new Cube({name:part.uuid,from:[1,1,1],to:[2,2,2]}).init().addTo(body);
  const ops=Array.from({length:16},()=>({kind:'edit',name:part.uuid,by:[1,0,0]}));
  await assert.rejects(run({ops,commit:true}),/ambiguous/);assert.equal(calls.start,0);
});
