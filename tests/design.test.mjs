import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,content} from './helpers.mjs';
const run=async(args={},r=runtime.createRuntime())=>{
  const response=await r.call('mc_design_creature',args);
  if(response.isError)throw Error(response.content[0].text);
  return content(response);
};
test('design builds consistent mirrored pairs and complete skeletons for each shape',async()=>{
  for(const archetype of ['biped','quadruped','dragon']){
    const args={archetype,build:'stocky',scale:1.5};
    const {model,summary}=await run({...args,brief:false});
    assert.deepEqual((await run(args)).summary,summary);
    const ids=new Set();
    function visit(n){const id=n.uuid??n;assert(!ids.has(id));ids.add(id);n.children?.forEach(visit);}
    model.outliner.forEach(visit);
    assert.equal(ids.size,model.groups.length+model.elements.length);
    for(const p of model.elements){
      assert(ids.has(p.uuid));assert(p.to.every((v,i)=>v>p.from[i]));
      if(p.name.startsWith('left_')){
        const other=model.elements.find(c=>c.name===p.name.replace('left_','right_'));
        assert(other&&p.from[0]===-other.to[0]&&p.to[0]===-other.from[0]);
      }
    }
    assert(model.groups.some(g=>g.name==='left_wing')===(archetype==='dragon'));
    assert.equal(summary.cubes,(await run({...args,detail:false})).summary.cubes+7);
  }
});
test('design validates ranges and is independent of the active editor',async()=>{
  const args={name:'pine',brief:false};
  assert.deepEqual(await run(args),await run(args));
  for(const bad of [{scale:0},{build:'wide'},{name:'../bad'},{unknown:true}])await assert.rejects(run(bad));
});

test('generated atlas is decodable, padded without overlaps and consistent with its preview',async()=>{
  const {inflateSync}=await import('node:zlib');
  for(const [archetype,palette,scale] of [['biped','copper',.5],['quadruped','moss',1],['dragon','frost',3]]){
    const args={archetype,palette,scale};
    const {model,summary}=await run({...args,brief:false});
    assert.deepEqual((await run(args)).summary,summary);
    const {size,faces}=summary.atlas;
    assert.equal(faces,model.elements.length*6);
    assert.equal(model.textures[0].namespace,'');assert.equal(model.textures[0].folder,'');
    const file=Buffer.from(model.textures[0].source.split(',')[1],'base64');
    assert.equal(file.readUInt32BE(16),size);
    const data=inflateSync(file.subarray(41,41+file.readUInt32BE(33)));
    const pixel=(x,y)=>data.readUInt32BE(y*(size*4+1)+1+x*4);
    const used=new Set();
    for(const cube of model.elements)for(const face of Object.values(cube.faces)){
      const [u,v,r,b]=face.uv;
      assert(u>=1&&v>=1&&r<size&&b<size&&r>u&&b>v);assert.equal(face.texture,0);
      assert.equal(pixel(u-1,v-1),pixel(u,v));assert.equal(pixel(r,b),pixel(r-1,b-1));
      for(let x=u-1;x<=r;x++)for(let y=v-1;y<=b;y++){
        const key=y*size+x;assert(!used.has(key));used.add(key);assert.equal(pixel(x,y)&255,255);
      }
    }
  }
});
test('palette changes only the bitmap, not topology or packing',async()=>{
  const a=(await run({brief:false,palette:'copper'})).model;
  const b=(await run({brief:false,palette:'moss'})).model;
  assert.deepEqual(a.elements,b.elements);assert.notEqual(a.textures[0].source,b.textures[0].source);
});

test('design cache is bounded, revision-aware and isolates output mode',async()=>{
  const r=runtime.createRuntime(),args={brief:false,palette:'moss'};
  const full=await run(args,r);
  assert.deepEqual(await run({...args,since:full.revision},r),{unchanged:true,revision:full.revision});
  assert((await run({...args,scale:2,since:full.revision},r)).model);
  assert(!(await run({...args,brief:true,since:full.revision},r)).unchanged);
  full.model.elements.length=0;
  assert((await run(args,r)).model.elements.length>0);
  for(const name of ['one','two','three','four'])await run({name},r);
  assert.equal((await run(args,r)).revision,full.revision);
});
test('compact design profile exposes a bounded subset of the editor inventory',async()=>{
  const {profileForPath,buildProfile}=await import('../relay/tool-catalog.mjs');
  const all=runtime.createRuntime().list();
  const p=buildProfile(all,profileForPath('/mcp/compact/design'));
  assert(p.names.has('mc_design_creature'));assert(!p.names.has('mc_build_batch'));
  assert(JSON.stringify(p.tools).length<JSON.stringify(all).length/20);
});

test('one-shot recipes generate audited, textured, animated copies with explicit engine selection',async()=>{
  const r=runtime.createRuntime();
  for(const [prompt,shape,palette] of [['小型冰霜机器人 快步','biped','frost'],['stocky moss quadruped','quadruped','moss'],['大型铜龙 慢步','dragon','copper']]){
    const ask=async args=>{
      const res=await r.call('mc_make_creature',{prompt,...args});
      if(res.isError)throw Error(res.content[0].text);
      return content(res);
    };
    const preview=await ask({});
    assert.equal(preview.recipe.archetype,shape);
    assert.equal(preview.recipe.atlas.palette,palette);
    assert.equal(preview.variants.length,2);assert(!JSON.stringify(preview).includes('base64'));
    const out=await ask({output:'export',target:'modelengine'});
    assert(out.ok);assert.equal(out.variants.length,1);assert.equal(out.variants[0].target,'modelengine');
    const model=out.variants[0].model;
    assert.equal(model.animations.length,8);assert.equal(model.animations.at(-1).name,'fall_rise');
    assert.equal(model.animations.find(a=>a.name==='walk').length,preview.recipe.walkTicks/20);
    assert(model.textures[0].source.startsWith('data:image/png;base64,'));
    assert(model.groups.some(b=>b.name==='hitbox'));
  }
});
test('one-shot tool never opens a tab implicitly or with conflicting instructions',async t=>{
  const g=globalThis,prior={Project:g.Project,Formats:g.Formats,Codecs:g.Codecs};
  t.after(()=>Object.assign(g,prior));
  let opened=0;
  g.Project={uuid:'before'};g.Formats={free:{}};
  g.Codecs={project:{load(m){opened++;g.Project={uuid:'after',name:m.name};}}};
  const r=runtime.createRuntime();
  for(const prompt of ['未知','机器人 四足','铜龙 冰霜','dragon fast slow'])
    assert((await r.call('mc_make_creature',{prompt,output:'open'})).isError);
  assert(!(await r.call('mc_make_creature',{prompt:'dragon'})).isError);
  assert.equal(opened,0);
  const out=await r.call('mc_make_creature',{prompt:'dragon',output:'open'});
  assert(!out.isError,out.content[0].text.slice(0,180));assert.equal(opened,1);
  assert.equal(content(out).opened.project.uuid,'after');
});
