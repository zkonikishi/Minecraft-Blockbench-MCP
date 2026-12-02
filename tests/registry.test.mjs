import {catalog,catalogTool} from '../relay/tool-catalog.mjs';
import {ysmTools} from '../relay/ysm-tools.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runtime,content} from './helpers.mjs';
import Ajv from 'ajv';
const {ToolRegistry,createRuntime}=runtime;
const tool=(name,execute)=>({name,description:name,inputSchema:{type:'object'},execute});

test('Zod 4 integration retains record schemas, defaults and runtime rejection',async()=>{
 const {z,zodTool}=runtime;
 const schema=z.object({data:z.record(z.unknown()),counts:z.record(z.string(),z.number()),enabled:z.boolean().default(true)}).strict();
 assert(schema._zod,'The integrated validators must use Zod 4');
 const r=new ToolRegistry(()=>null);r.add(zodTool('compat','compat',schema,args=>args));
 const result=await r.call('compat',{data:{name:'body'},counts:{body:1}});
 assert(!result.isError);assert.equal(content(result).enabled,true);
 assert.equal(content(result).data.name,'body');
 assert((await r.call('compat',{data:{},counts:{body:'wrong'}})).isError);
 assert((await r.call('compat',{data:{},counts:{},unexpected:true})).isError);
});

test('every integrated tool publishes a valid JSON Schema after Zod migration',()=>{
 const ajv=new Ajv({strict:false,validateFormats:false});
 const tools=createRuntime({desktop:true,advanced:true}).list();
 for(const tool of tools){assert.equal(tool.inputSchema.type,'object',tool.name);assert.doesNotThrow(()=>ajv.compile(tool.inputSchema),tool.name);}
 const create=tools.find(t=>t.name==='craft_create_project').inputSchema;assert.ok(create.properties.format);
});

test('oversized invalid arrays do not accumulate an issue for every element',()=>{
 const {z}=runtime;
 const result=z.array(z.string()).max(4).safeParse(Array(10000).fill(null));
 assert.equal(result.success,false);assert(result.error.issues.length<100,'Validation must bound issue accumulation');
});
test('three real provider inventories merge without collisions; default workflows and web restrictions',()=>{
  const r=createRuntime({desktop:false});const names=r.list().map(t=>t.name);
  for(const name of ['craft_apply_geometry_batch','craft_paint_face_grid','studio_place_cube','anim_create_animation','mc_audit_model','mc_export_bbmodel'])assert(names.includes(name),name);
  assert.equal(new Set(names).size,names.length);
  assert(names.length>100);
  assert(!names.includes('anim_execute_script'));assert(!names.includes('craft_save_project'));
  assert(!names.includes('anim_load_project'));
  const full=createRuntime({desktop:true,advanced:true});assert(full.list().length>names.length);assert(full.definitions.has('anim_execute_script'));
});
test('actual provider read handlers execute, and invalid schemas fail before editor access',async()=>{
  globalThis.Project=null;globalThis.Formats={free:{id:'free',name:'Generic Model'}};
  const r=createRuntime({desktop:false});
  const bad=await r.call('anim_add_cube',{name:'bad',from:'invalid',to:[1,1,1]});assert.equal(bad.isError,true);assert.match(bad.content[0].text,/array/);
  const invalidCraft=await r.call('craft_apply_geometry_batch',{unexpected:true});assert.equal(invalidCraft.isError,true);
  const craft=await r.call('craft_get_guide',{});assert(!craft.isError);
  const anim=await r.call('anim_get_guide',{});assert(!anim.isError);
  const studio=await r.call('studio_get_project_info',{});assert(studio.content.length>0);
});
test('one lane serializes async calls from different families',async()=>{
  const r=new ToolRegistry(()=>null);let release;const gate=new Promise(ok=>release=ok);const events=[];
  r.add(tool('studio_slow',async()=>{events.push('start');await gate;events.push('end');return 'done';}));
  r.add(tool('craft_fast',()=>{events.push('fast');return 'done';}));
  const a=r.call('studio_slow');const b=r.call('craft_fast');await Promise.resolve();assert.deepEqual(events,['start']);release();await Promise.all([a,b]);assert.deepEqual(events,['start','end','fast']);
});
test('queued call rejects project change and stop cancels queue without pretending to cancel active edits',async()=>{
  let project={};const r=new ToolRegistry(()=>project);let release;const gate=new Promise(ok=>release=ok);let writes=0;
  r.add(tool('slow',async()=>{await gate;return 'done';}));r.add(tool('write',()=>{writes++;}));
  const a=r.call('slow');const b=r.call('write');await Promise.resolve();project={};release();await a;assert.equal((await b).isError,true);assert.equal(writes,0);
  const q=new ToolRegistry(()=>null);let unblock;const g=new Promise(ok=>unblock=ok);q.add(tool('a',()=>g));q.add(tool('b',()=>writes++));
  const first=q.call('a');const next=q.call('b');await Promise.resolve();q.stop();unblock();await first;await q.drain();assert.equal((await next).isError,true);assert.equal(writes,0);
});
test('a throwing handler does not poison the lane; unknown tool and invalid args fail',async()=>{
  const r=new ToolRegistry(()=>null);r.add(tool('bad',()=>{throw new Error('expected');}));r.add(tool('good',()=>({ok:true})));
  assert((await r.call('bad')).isError);assert.equal(content(await r.call('good')).ok,true);assert((await r.call('missing')).isError);assert((await r.call('good',[])).isError);
});
test('Wiki bone tags preserve UUID, are idempotent, and reject collisions before Undo',async()=>{
  const saved={Project:globalThis.Project,Group:globalThis.Group,Undo:globalThis.Undo};let edits=0;
  const child={uuid:'child',name:'shape',children:[]};const bone={uuid:'bone',name:'tail_base',children:[child]};
  globalThis.Project={};globalThis.Group={all:[bone,child]};globalThis.Undo={initEdit(){edits++;},finishEdit(){}};
  try{
    const r=createRuntime();const args={target:'modelengine',bone:'bone',behavior:'segment_front'};
    const first=content(await r.call('mc_set_bone_behavior',args));assert.equal(first.name,'segf_tail_base');assert.equal(first.uuid,'bone');
    assert.equal(content(await r.call('mc_set_bone_behavior',args)).changed,false);assert.equal(edits,1);
    assert.equal((await r.call('mc_set_bone_behavior',{...args,target:'bettermodel'})).isError,true);
    child.name='tail_base';assert.equal((await r.call('mc_set_bone_behavior',{...args,behavior:'tail'})).isError,true);assert.equal(edits,1);
    child.name='shape';bone.children=[{type:'cube'}];assert.equal((await r.call('mc_set_bone_behavior',args)).isError,true);assert.equal(edits,1);
    bone.children=[];
    assert.equal((await r.call('mc_set_bone_behavior',{...args,behavior:'player_limb'})).isError,true);
    assert.equal(content(await r.call('mc_set_bone_behavior',{...args,behavior:'player_limb',limb_type:'right_forearm'})).name,'limb[type=right_forearm]_tail_base');
    assert.equal(content(await r.call('mc_modelengine_features')).devBuild,null);
  }finally{Object.assign(globalThis,saved);}
});


test('upstream refresh exposes display and wing tools but keeps file exports desktop-only',()=>{
 const web=createRuntime(); const desktop=createRuntime({desktop:true});
 for(const name of ['studio_get_display_transform','studio_set_display_transform','studio_enter_display_mode','anim_add_wing']) assert(web.definitions.has(name),name);
 assert(!web.definitions.has('anim_export_model')); assert(desktop.definitions.has('anim_export_model'));
});

test('script guard uses local advanced setting and undefined results remain valid MCP content',async()=>{
 const saved={settings:globalThis.settings,Blockbench:globalThis.Blockbench};
 try {
  globalThis.Blockbench={};globalThis.settings={minecraft_blockbench_mcp_advanced:{value:false}};
  const r=createRuntime({advanced:true});
  assert.equal((await r.call('anim_execute_script',{code:'return 1;'})).isError,true);
  globalThis.settings.minecraft_blockbench_mcp_advanced.value=true;
  const result=await r.call('anim_execute_script',{code:'void 0;'});
  assert(!result.isError,JSON.stringify(result));assert.equal(typeof result.content[0].text,'string');
 } finally {Object.assign(globalThis,saved);}
});


test('async export resolves codec content instead of serializing a Promise',async()=>{
 const saved={Project:globalThis.Project,Format:globalThis.Format,Codecs:globalThis.Codecs};
 // Upstream resolves the resource name from the project, so a project must carry a
 // name or uuid (`vendor/jason/lib/projectResources.ts`); real projects always do.
 try {globalThis.Project={name:'test_creature',uuid:'project-uuid'};globalThis.Format={id:'free',codec:{id:'gltf'}};
 globalThis.Codecs={gltf:{id:'gltf',name:'glTF',extension:'gltf',compile:async()=>({asset:{version:'2.0'}})}};
 const r=createRuntime({desktop:true});const res=await r.call('studio_export_model',{codec_id:'gltf',max_content_length:10000});
 assert(!res.isError,JSON.stringify(res));assert.match(res.content[0].text,/2.0/);
 } finally {Object.assign(globalThis,saved);}
});

test('keyframe writes preserve independent scale axes and accept zero on edit',async()=>{
 const saved=Object.fromEntries(['Project','Group','Animation','Undo','Animator'].map(k=>[k,globalThis[k]]));
 try {
 // Models Blockbench's real animator API, which upstream 1.9.3 uses: `addKeyframe`
 // returns the new keyframe, `animation.getBoneAnimator()` resolves the animator,
 // `setLength()`/`Undo.cancelEdit()` exist, and scale keyframes default to uniform.
 const frames=[];const bone={uuid:'body-id',name:'body'};
 const animator={scale:frames,addKeyframe(data){const frame={time:data.time,channel:data.channel,uniform:true,axes:{},set(k,v){if(this.uniform)this.axes={x:v,y:v,z:v};else this.axes[k]=v;}};frames.push(frame);return frame;}};
 const animation={uuid:'animation-id',name:'idle',animators:{'body-id':animator},
  getBoneAnimator(node){return this.animators[node.uuid]??null;},setLength(){},select(){}};
 globalThis.Project={name:'test_creature',uuid:'project-uuid'};globalThis.Group={all:[bone]};
 globalThis.Animation={selected:animation,all:[animation]};
 globalThis.Undo={initEdit(){},finishEdit(){},cancelEdit(){}};globalThis.Animator={preview(){}};
 const r=createRuntime();const args={bone_name:'body',channel:'scale',action:'create',keyframes:[{time:0,values:[1,2,3]}]};
 const result=await r.call('studio_manage_keyframes',args);assert(!result.isError,JSON.stringify(result));assert.deepEqual(frames[0].axes,{x:1,y:2,z:3});
 const edited=await r.call('studio_manage_keyframes',{...args,action:'edit',keyframes:[{time:0,values:0}]});assert(!edited.isError,JSON.stringify(edited));assert.deepEqual(frames[0].axes,{x:0,y:0,z:0});
 }finally{Object.assign(globalThis,saved);}
});

test('editor exposes batch tools but does not advertise Node-only image search',()=>{
 const r=createRuntime();
 for(const name of ['anim_add_meshes','anim_create_textures','anim_inspect_model','anim_set_camera_angle'])assert(r.definitions.has(name),name);
 assert(!r.definitions.has('anim_find_references'));
 const props=r.definitions.get('anim_load_reference').inputSchema.properties;
 assert(props.data_url && props.path && !props.url && !props.result);
});

test('review CLI transport rejects non-loopback URLs before using a token',async()=>{
 const {editorTransport}=await import('../scripts/editor-transport.mjs');
 assert.throws(()=>editorTransport({MINECRAFT_BLOCKBENCH_URL:'https://example.com/mcp',MINECRAFT_BLOCKBENCH_TOKEN:'unused'}),/loopback/);
 assert.throws(()=>editorTransport({}),/TOKEN/);
 assert.ok(editorTransport({MINECRAFT_BLOCKBENCH_TOKEN:'test-only'}));
});

test('task catalog covers every supported editor tool across modes without advertising gated tools',()=>{
  for(const options of [{},{desktop:true},{advanced:true},{desktop:true,advanced:true}]){
    const tools=[catalogTool,...ysmTools,...runtime.createRuntime(options).list()];
    const summary=catalog({},tools);
    assert.equal(summary.categories.length,6);assert.equal(summary.total,tools.length);
    const found=[];
    for(const cat of summary.categories){
      const page=catalog({category:cat.id,limit:100},tools);assert.equal(page.total,cat.count);
      assert(!page.nextOffset);found.push(...page.tools.map(t=>t.name));
      for(const name of cat.recommended)assert(page.tools.some(t=>t.name===name));
    }
    assert.deepEqual(found.sort(),tools.map(t=>t.name).sort());
    const args={category:'model',query:'网格'};
    const all=catalog({...args,limit:100},tools);
    assert(all.tools.some(t=>t.name==='anim_add_meshes')&&all.tools.some(t=>t.name==='studio_extrude_mesh'));
    const first=catalog({...args,limit:1},tools);
    assert.deepEqual(catalog({...args,offset:first.nextOffset,limit:1},tools).tools,[all.tools[1]]);
  }
});
