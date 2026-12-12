import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runtime,modelFixture} from './helpers.mjs';
const {shiftTime,squareBounds,validateScript,collectionModel,auditModel,createRuntime}=runtime;
test('CEM import strips nested textures, rejects external geometry before mutation and retains old project on failure',async()=>{
 const keys=['Project','Formats','Format','Codecs','Outliner','Group','Texture'];const saved=Object.fromEntries(keys.map(k=>[k,globalThis[k]]));
 const old={uuid:'old',select(){globalThis.Project=this;}};let calls=0,received;
 const model={texture:'https://external/skin.png',textureSize:[64,64],models:[{part:'head',texture:'D:/secret.png',translate:[0,-24,0],boxes:[{coordinates:[-4,24,-4,8,8,8],textureOffset:[0,0]}],submodels:[{id:'child',texture:'file:///secret',boxes:[]}]}]};
 try{
  Object.assign(globalThis,{Project:old,Formats:{optifine_entity:{}},Format:{id:'optifine_entity'},Codecs:{optifine_entity:{load(m,f){calls++;received=m;assert.deepEqual(f,{path:'',no_file:true});globalThis.Project={uuid:'new'};}}}});
  const r=createRuntime();
  for(const bad of [{models:[]},{models:[{part:'head',model:'outside.jpm'}]},{models:[{part:'head',submodel:{}}]},{models:[{part:'head',boxes:[{coordinates:[0,0,0,-1,1,1]}]}]},{models:[{part:'head',mirrorTexture:3}]}]){assert((await r.call('mc_import_cem',{model:bad})).isError);assert.equal(calls,0);assert.equal(globalThis.Project,old);}
  const before=structuredClone(model),res=await r.call('mc_import_cem',{model,name:'zombie'});assert(!res.isError,JSON.stringify(res));assert.equal(calls,1);assert.deepEqual(model,before);assert.equal(received.texture,undefined);assert.equal(received.models[0].texture,undefined);assert.equal(received.models[0].submodels[0].texture,undefined);assert.deepEqual(received.models[0].boxes,model.models[0].boxes);assert.equal(JSON.parse(res.content[0].text).removedTextures,3);
  globalThis.Project=old;globalThis.Codecs.optifine_entity.load=()=>{globalThis.Project={uuid:'partial'};throw Error('parse failed');};assert((await r.call('mc_import_cem',{model})).isError);assert.equal(globalThis.Project,old);
 }finally{for(const k of keys){if(saved[k]===undefined)delete globalThis[k];else globalThis[k]=saved[k];}}
});
test('loop phases preserve explicit endpoint with no shift and wrap offsets',()=>{
 assert.equal(shiftTime(1,1,0),1);assert.equal(shiftTime(.75,1,.5),.25);assert.equal(shiftTime(.5,1,.5),0);assert.throws(()=>shiftTime(0,0,.5));
});
test('ModelEngine square hitbox expansion encloses offset rectangle without changing height',()=>{
 const r=squareBounds([3,2,-8],[9,20,8]);assert.deepEqual(r,{from:[-2,2,-8],to:[14,20,8]});
});
test('instruction writer accepts documented commands but rejects JS, empty and malformed lines',()=>{
 assert.equal(validateScript(' mm:attack{power=2}\r\npartvis{part=head;visible=false} '),'mm:attack{power=2}\npartvis{part=head;visible=false}');
 for(const text of ['', 'alert(1)', 'mm:foo\nfetch(secret)', 'partvis{', 'unknown{x=1}'])assert.throws(()=>validateScript(text));
});
test('collection export preserves ancestor transforms, filters unrelated geometry and tracks, and does not mutate source',()=>{
 const m=modelFixture();m.outliner[0].rotation=[0,30,0];m.outliner[0].children.push({uuid:'child',name:'head',children:['head-cube']});m.elements.push({...structuredClone(m.elements[0]),uuid:'head-cube'});
 m.animations[0].animators.child={type:'bone',keyframes:[]};m.animations[0].animators.effects={type:'effect',keyframes:[{time:0}]};
 const before=structuredClone(m),part=collectionModel(m,['child']);assert.deepEqual(m,before);assert.deepEqual(part.outliner[0].rotation,[0,30,0]);assert.equal(part.elements.length,1);assert.equal(part.elements[0].uuid,'head-cube');assert(!part.animations[0].animators.effects);assert(part.animations[0].animators['bone-id']);assert.throws(()=>collectionModel(m,['missing']));
});
test('IK references, unsupported elements, effect timing and texture wrap have separate diagnostics',()=>{
 const m=modelFixture();m.elements.push({uuid:'control',type:'null_object',ik_source:'bone-id',ik_target:'missing'});m.outliner.push('control');
 m.animations[0].animators.control={type:'null_object',keyframes:[{time:0,channel:'position'}]};m.animations[0].animators.effects={type:'effect',keyframes:[{time:2}]};m.textures[0].wrap_mode='repeat';
 const r=auditModel(m,'bettermodel'),codes=r.findings.map(f=>f.code);assert(codes.includes('IK_REFERENCE'));assert(codes.includes('KEYFRAME_TIME'));assert(codes.includes('TEXTURE_WRAP'));assert(!codes.includes('ANIMATOR_BONE'));assert(!codes.includes('ELEMENT_PORTABILITY'));
});
test('JSON import validates before creating a project and passes UUIDs and keys unchanged to native codec',async()=>{
 const keys=['Project','Formats','Format','Codecs','Outliner','Texture','Animation'];const saved=Object.fromEntries(keys.map(k=>[k,globalThis[k]]));let calls=0,received;
 const old={uuid:'old',select(){globalThis.Project=this;}};
 const model={meta:{model_format:'free'},elements:[{uuid:'cube'}],outliner:['cube'],textures:[{uuid:'texture',source:'data:image/png;base64,aGVsbG8=',path:'D:/should-not-read.png'}],animations:[{uuid:'anim',animators:{bone:{keyframes:[{uuid:'key',time:.25,data_points:[{x:1}]}]}}}]};
 try{
  Object.assign(globalThis,{Project:old,Formats:{free:{}},Format:{id:'free'},Codecs:{project:{load(m,f){calls++;received=m;assert.equal(f.no_file,true);globalThis.Project={uuid:'new',name:'test'};}}}});
  const runtime=createRuntime();
  assert((await runtime.call('mc_import_bbmodel',{model:{...model,textures:[{source:'https://external/image.png'}]}})).isError);assert.equal(calls,0);assert.equal(globalThis.Project,old);
  const result=await runtime.call('mc_import_bbmodel',{model,name:'test'});assert(!result.isError,JSON.stringify(result));assert.equal(calls,1);assert.deepEqual(received.animations,model.animations);assert.equal(received.elements[0].uuid,'cube');assert.equal(received.textures[0].path,undefined);assert(model.textures[0].path);
  globalThis.Project=old;globalThis.Codecs.project.load=()=>{globalThis.Project={uuid:'partial'};throw Error('parse failed');};assert((await runtime.call('mc_import_bbmodel',{model})).isError);assert.equal(globalThis.Project,old);
 }finally{for(const k of keys){if(saved[k]===undefined)delete globalThis[k];else globalThis[k]=saved[k];}}
});
test('explicit disabled faces survive adapter, native-style serialization, both variants and JSON import',async()=>{
 const {applyFaces}=await import(new URL('faces.mjs',new URL(`file:///${process.env.BLOCKBENCH_TEST_DIR.replaceAll('\\','/')}/`)));
 const names=['Project','Texture','Codecs','Formats','Format','Outliner','Animation'];const saved=Object.fromEntries(names.map(k=>[k,globalThis[k]]));
 try{
  globalThis.Texture={all:[{uuid:'skin-uuid',name:'skin'}]};globalThis.Project={uuid:'old'};
  const cube={faces:{north:{texture:false},south:{texture:false},east:{texture:false},west:{texture:'skin-uuid'}}};
  applyFaces(cube,{north:{texture:null},south:{texture:false},east:{texture:'skin'},west:{uv:[0,0,1,1]}});
  assert.equal(cube.faces.north.texture,null);assert.equal(cube.faces.south.texture,false);assert.equal(cube.faces.east.texture,'skin-uuid');assert.equal(cube.faces.west.texture,'skin-uuid');
  // Native Face.getSaveCopy preserves null, omits false, indexes actual textures.
  const faces=Object.fromEntries(Object.entries(cube.faces).map(([k,f])=>[k,{uv:[0,0,1,1],texture:f.texture===null?null:f.texture===false?undefined:0}]));
  const model={meta:{model_format:'free'},name:'face_test',elements:[{uuid:'cube',from:[0,0,0],to:[1,1,1],faces}],outliner:['cube'],textures:[],animations:[]};
  globalThis.Codecs={project:{compile:()=>JSON.parse(JSON.stringify(model)),load(m){globalThis.Project={uuid:'imported',name:'face_test'};assert.equal(m.elements[0].faces.north.texture,null);assert(!Object.hasOwn(m.elements[0].faces.south,'texture'));assert.equal(m.elements[0].faces.east.texture,0);}}};
  globalThis.Formats={free:{}};globalThis.Format={id:'free'};globalThis.Outliner={elements:[]};globalThis.Animation={all:[]};
  const runtime=createRuntime();const result=await runtime.call('mc_export_engine_variants',{});assert(!result.isError,JSON.stringify(result));
  for(const variant of JSON.parse(result.content[0].text).variants){assert.equal(variant.model.elements[0].faces.north.texture,null);assert(!Object.hasOwn(variant.model.elements[0].faces.south,'texture'));assert(!(await runtime.call('mc_import_bbmodel',{model:variant.model})).isError);}
 }finally{for(const k of names){if(saved[k]===undefined)delete globalThis[k];else globalThis[k]=saved[k];}}
});
test('capture fits posed world vertices and excludes hidden hitbox and hidden scene parents',async()=>{
 const {framingPreset}=await import(new URL('framing.mjs',new URL(`file:///${process.env.BLOCKBENCH_TEST_DIR.replaceAll('\\','/')}/`)));
 const saved=globalThis.Cube;let updates=0;
 const make=(offset,visible=true)=>({visibility:visible,parent:'root',mesh:{visible:true,parent:null,geometry:{attributes:{position:{count:2,getX:i=>i?1:-1,getY:i=>i?2:-2,getZ:i=>i?1:-1}}},matrixWorld:{elements:[0,2,0,0,-3,0,0,0,0,0,4,0,offset,20,30,1]},updateWorldMatrix(){updates++;}}});
 try{
  const body=make(200),hitbox=make(10000,false),hidden=make(-10000);hidden.mesh.parent={visible:false};
  const collapsed=make(30000);collapsed.mesh.matrixWorld.elements=[1e-5,0,0,0,0,1e-5,0,0,0,0,1e-5,0,0,308.4,16.704,1];
  globalThis.Cube={all:[body,hitbox,hidden,collapsed]};const frame=framingPreset('iso');assert.deepEqual(frame.preset.target,[200,20,30]);assert(frame.span<30);assert.equal(updates,2);
  body.mesh.matrixWorld.elements[12]=500;assert.deepEqual(framingPreset('iso').preset.target,[500,20,30]);
 }finally{if(saved===undefined)delete globalThis.Cube;else globalThis.Cube=saved;}
});
test('workflow schemas reject incomplete types and excessive batches before touching editor',async()=>{
 const r=createRuntime();for(const [name,args] of [['mc_transform_keyframes',{animation:'walk',node:'head',keys:[{time:-1,channel:'rotation',value:[0,0,0]}]}],['mc_texture_workflow',{texture:'skin',fps:0}],['mc_bounding_box',{name:'bad',from:[0,0,0],to:[1,1,'x']}],['mc_control_node',{name:'node',kind:'script',position:[0,0,0]}]])assert((await r.call(name,args)).isError,name);
});
test('keyframe conflict, invalid duration and IK mismatch do not start Undo',async()=>{
 const saved={Project:globalThis.Project,Group:globalThis.Group,Outliner:globalThis.Outliner,Animation:globalThis.Animation,Undo:globalThis.Undo};let edits=0;
 globalThis.Project={};globalThis.Group={all:[{name:'head',uuid:'bone'}]};globalThis.Outliner={elements:[]};globalThis.Undo={initEdit(){edits++;}};
 globalThis.Animation={all:[{name:'walk',uuid:'clip',length:1,animators:{bone:{keyframes:[{time:0,channel:'rotation'}]}}}]};
 try{const r=createRuntime();for(const time of [0,2])assert((await r.call('mc_transform_keyframes',{animation:'walk',node:'head',keys:[{time,channel:'rotation',value:[1,0,0]}]})).isError);assert.equal(edits,0);}finally{Object.assign(globalThis,saved);}
});

test('export rescales each used texture independently, keeping native slot order, rotation and flipped coordinates',()=>{
 const m=modelFixture(),faces=m.elements[0].faces;
 m.resolution={width:128,height:64};
 Object.assign(m.textures[0],{id:'1',width:512,height:256,uv_width:256,uv_height:16});
 m.textures.push({uuid:'second',id:'0',uv_width:32,uv_height:64},{id:'unused',uv_width:512});
 faces.north={texture:0,rotation:90,uv:[158,12,138,2]};
 faces.east={texture:'texture-id',uv:[-2,0,260,16]};
 faces.west={texture:1,uv:[1,2,3,4]};
 faces.up={texture:'second',uv:[0,10,6,0]};
 faces.down={texture:null,uv:[5,6,7,8]};
 faces.south={texture:false,uv:[5,6,7,8]};
 const before=structuredClone(m);
 const {model,report}=runtime.prepareEngineExport(m,'bettermodel');
 const out=model.elements[0].faces;
 assert.deepEqual(report.uvRemaps,[{texture:0,from:[256,16],to:[128,64],faces:2},{texture:1,from:[32,64],to:[128,64],faces:2}]);
 assert.deepEqual(out.north,{texture:0,rotation:90,uv:[79,48,69,8]});
 assert.deepEqual(out.east.uv,[-1,0,130,64]);
 assert.deepEqual(out.west.uv,[4,2,12,4]);
 assert.deepEqual(out.up.uv,[0,10,24,0]);
 assert.deepEqual(out.down,faces.down);assert.deepEqual(out.south,faces.south);
 assert.deepEqual(model.textures[0],{...m.textures[0],uv_width:128,uv_height:64});
 assert.deepEqual(model.textures[2],m.textures[2]);
 assert(report.findings.some(f=>f.code==='UV_BOUNDS'));
 assert(report.ok);assert.deepEqual(m,before);
 const again=runtime.prepareEngineExport(model,'both');
 assert.deepEqual(again.model,model);assert.deepEqual(again.report.uvRemaps,[]);
});

test('unsafe UV conversions leave the entire shared texture untouched and still fail audit',()=>{
 for(const kind of ['mesh','box','invalid','zero','overflow']){
  const m=modelFixture(),cube=m.elements[0];
  m.textures[0].uv_width=32;
  if(kind==='mesh')m.elements.push({uuid:'mesh',type:'mesh',faces:{one:{texture:0,uv:{a:[0,1]}}}});
  if(kind==='box')cube.box_uv=true;
  if(kind==='invalid')cube.faces.south={texture:0,uv:[1,2]};
  if(kind==='zero')m.textures[0].uv_width=0;
  if(kind==='overflow')m.textures[0].uv_width=Number.MIN_VALUE;
  const before=structuredClone(m);
  const {model,report}=runtime.prepareEngineExport(m,'bettermodel');
  assert.deepEqual(model,before,kind);assert.deepEqual(report.uvRemaps,[],kind);
  assert(!report.ok,kind);assert(report.findings.some(f=>f.code==='BETTERMODEL_UV_SPACE'),kind);
 }
});

test('single, collection and dual MCP exports share UV handling; raw audit and ModelEngine keep original coordinates',async()=>{
 const m=modelFixture();m.textures[0].uv_width=32;
 const before=structuredClone(m);
 const keys=['Project','Codecs','Collection'],saved=keys.map(k=>globalThis[k]);
 try{
  globalThis.Project={uuid:'open'};
  globalThis.Codecs={project:{compile:()=>m}};
  globalThis.Collection={all:[{uuid:'part',name:'head',getChildren:()=>[{uuid:'bone-id'}]}]};
  const editor=createRuntime();
  const call=async(name,args={})=>{
   const result=await editor.call(name,args);
   assert(!result.isError,JSON.stringify(result));return JSON.parse(result.content[0].text);
  };
  assert(!(await call('mc_audit_model')).ok);
  const {variants:[bm,me]}=await call('mc_export_engine_variants');
  assert(bm.report.ok);assert(me.report.ok);
  assert.deepEqual(bm.model.elements[0].faces.north.uv,[0,0,1,2]);
  assert.deepEqual(me.model.elements,m.elements);assert.deepEqual(me.model.textures,m.textures);
  assert.deepEqual(me.report.uvRemaps,[]);
  for(const result of [await call('mc_export_bbmodel'),await call('mc_export_bbmodel',{target:'bettermodel'}),await call('mc_export_collection',{collection:'part'})]){
   assert.deepEqual(result.model.elements,bm.model.elements);
   assert.deepEqual(result.report.uvRemaps,bm.report.uvRemaps);
  }
  assert.deepEqual((await call('mc_export_bbmodel',{target:'modelengine'})).model,m);
  assert((await editor.call('mc_export_bbmodel',{remap_uv:false})).isError);
  const raw=await call('mc_export_engine_variants',{remap_uv:false});
  assert(!raw.variants[0].report.ok);assert.deepEqual(raw.variants[0].model.textures,m.textures);
  assert.deepEqual(m,before);
 }finally{keys.forEach((k,i)=>{if(saved[i]===undefined)delete globalThis[k];else globalThis[k]=saved[i];});}
});

test('batch review compiles once without bitmaps and never includes raw model data',async t=>{
 const m=modelFixture(),options=[];
 m.textures[0].source='data:image/png;base64,'+'A'.repeat(262144);
 m.textures[0].uv_width=32;m.textures[0].uv_height=32;
 const before=structuredClone(m);
 const old={Project:globalThis.Project,Codecs:globalThis.Codecs};
 t.after(()=>Object.assign(globalThis,old));
 globalThis.Project={name:'sample'};globalThis.Codecs={project:{compile(o){options.push(o);return m;}}};
 const r=createRuntime();
 const call=async(name,args={})=>{const res=await r.call(name,args);assert(!res.isError,res.content[0].text.slice(0,120));return JSON.parse(res.content[0].text);};
 const batch=await call('mc_review_batch');
 assert.equal(options.length,1);assert.equal(options[0].bitmaps,false);
 assert(!JSON.stringify(batch).includes('data:image'));assert(batch.exports.previewOnly);
 assert.equal(batch.quality.before.errors.BETTERMODEL_UV_SPACE,1);
 assert.deepEqual(batch.exports.variants.map(v=>v.report.remappedFaces),[1,0]);
 assert.deepEqual(await call('mc_quality_pass',{brief:true}),batch.quality);
 assert.deepEqual(await call('mc_export_engine_variants',{brief:true}),batch.exports);
 assert(!(await call('mc_export_bbmodel',{brief:true})).model);
 assert((await call('mc_export_bbmodel')).model.textures[0].source===m.textures[0].source);
 assert.equal(options.at(-1).bitmaps,true);
 assert((await r.call('mc_export_bbmodel',{brief:true,download:true})).isError);
 assert((await r.call('mc_quality_pass',{brief:true,include_model:true})).isError);
 assert.deepEqual(m,before);
});
test('brief audit keeps all counts and bounds examples, prioritizing errors',async()=>{
 const model=modelFixture();model.name='Upper Case';
 for(let i=0;i<10;i++)model.elements.push({...model.elements[0],uuid:'unbound-'+i});
 const r=createRuntime();
 const read=async args=>JSON.parse((await r.call('mc_audit_model',{model,...args})).content[0].text);
 const full=await read({}),short=await read({brief:true});
 assert(!short.ok&&short.errors.UNGROUPED_CUBE===10);
 assert.equal(short.warnings.MODEL_ID,1);
 assert.equal(short.examples.length,3);assert.equal(short.examples[0].code,'UNGROUPED_CUBE');
 assert.equal(short.omitted,full.findings.length-3);
 assert(!short.sources&&!short.findings);
});
test('status summaries count exclusions and omit the full list',async()=>{
 const r=createRuntime();
 const read=async args=>JSON.parse((await r.call('mc_status',args)).content[0].text);
 const full=await read({}),short=await read({brief:true});
 assert.equal(short.unavailableCount,full.unavailable.length);
 assert(!short.unavailable);assert.equal(short.toolCount,full.toolCount);
});
