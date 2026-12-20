import {inventory} from './task-inventory.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runtime,content} from './helpers.mjs';

const run=async(r,args={},name='mc_studio')=>{
  const response=await r.call(name,args);
  if(response.isError)throw Error(response.content[0].text);
  return content(response);
};
const sample={prompt:'冰霜六足，皇冠，翅膀，双钳',name:'frost_bug',stretch:[1.2,1,1],
  parts:[{parent:'head',name:'antler',from:[2,25,-15],to:[3,26,-14],mirror:true,
    curve:{via:[0,4,1],end:[2,4,2],steps:5}}]};
test('Studio: six legs, segmented custom parts, texture sharing and cyclic tracks',async()=>{
  const r=runtime.createRuntime();
  const info=await run(r,{design:sample});
  assert(info.ok,JSON.stringify(info));assert(info.atlas.shared>0);
  assert(info.atlas.coverage>0&&info.atlas.coverage<1);
  assert(!JSON.stringify(info).includes('base64'));
  const {revision}=info;
  const {variants}=await run(r,{revision,action:'export'});
  assert.equal(variants.length,2);
  const model=variants[0].model;
  assert.equal(model.elements.filter(e=>e.name.startsWith('antler')).length,10);
  const ids=new Set();
  for(const clip of model.animations){
    for(const track of Object.values(clip.animators))for(const k of track.keyframes){
      assert(!ids.has(k.uuid));ids.add(k.uuid);
    }
  }
  const tracks=n=>Object.values(model.animations.find(a=>a.name===n).animators);
  assert.equal(tracks('walk').filter(t=>t.name.endsWith('_leg')).length,6);
  for(const n of ['left_wing','tail_2','jaw','right_pincer']){
    const keys=tracks('idle').find(t=>t.name===n).keyframes;
    assert.deepEqual(keys[0].data_points,keys.at(-1).data_points);
  }
  const fresh=await run(r,{revision,design:{share:false}});
  assert.equal(fresh.atlas.shared,0);
});
test('Studio: compact revisions, fork, recipe, batch, isolation, eviction',async()=>{
  const r=runtime.createRuntime(),{revision}=await run(r,{design:sample});
  assert.deepEqual(await run(r,{revision,since:revision}),{revision,unchanged:true});
  const diff=await run(r,{revision,action:'diff',design:{palette:'moss'}});
  assert(diff.texture);assert(!diff.boundsChanged);assert(!diff.animations);
  assert.deepEqual((await run(r,{revision,action:'recipe'})).design,sample);
  await assert.rejects(run(runtime.createRuntime(),{revision}),/expired/);
  const out=await run(r,{action:'batch',revision,variants:[{name:'one'},{name:'two'}]});
  assert.equal(out.variants.length,2);
  assert.equal(out.variants[0].name,'one');
  await run(r,{action:'batch',variants:['a','b','c','d'].map(name=>({name}))});
  await assert.rejects(run(r,{revision}),/expired/);
});
test('Studio: bounded orthographic references, custom colors, strict validation',async()=>{
  const r=runtime.createRuntime();
  const ref={front:['.0.','101','2.2','2.2'],side:['.0.','.1.','.2.','.3.']};
  const a=await run(r,{design:{reference:ref,colors:['#102030','#406080','#ffffff','#040404']}});
  assert.deepEqual(a.stretch,[1.5,1,1]);assert.equal(a.atlas.colors[0],0x102030);
  for(const design of [{stretch:[0,1,1]},{reference:{front:['.']}},{reference:{front:['1','22']}},
    {parts:[{parent:'nothing',name:'aa',from:[0,0,0],to:[2,2,2]}]},
    {parts:[{parent:'head',name:'skull',from:[0,0,0],to:[2,2,2]}]}])
    await assert.rejects(run(r,{design}));
  await assert.rejects(run(r,{action:'restore'}));
});
test('Studio: pack separates variants, hashes decoded assets and blocks partial conflict writes',async()=>{
  const r=runtime.createRuntime(),{revision}=await run(r,{design:sample});
  const pack=opts=>run(r,{revision,targets:['craftengine','modelengine','geckolib'],track_head:true,
    mount:[0,19,3],include_files:true,...opts},'mc_studio_pack');
  const result=await pack({});
  assert(result.ok,JSON.stringify(result.reports));
  assert.equal(result.files.length,7);
  for(const f of result.files)assert.equal(createHash('sha256').update(Buffer.from(f.content,f.encoding)).digest('hex'),f.sha256);
  const bb=target=>JSON.parse(result.files.find(f=>f.path.startsWith(target+'/')).content);
  assert(bb('modelengine').groups.some(g=>g.name==='mount'));
  assert(bb('modelengine').groups.some(g=>g.name==='h_head'));
  assert(!bb('bettermodel').groups.some(g=>g.name==='mount'||g.name==='h_head'));
  const {path,sha256}=result.files[0];
  const skipped=await pack({existing:[{path,sha256}]});
  assert.equal(skipped.files[0].status,'identical');assert(!skipped.files[0].content);
  const blocked=await pack({existing:[{path:path.toUpperCase(),sha256:'0'.repeat(64)}]});
  assert(!blocked.ok);assert(!blocked.files.some(f=>f.content));
});
test('Studio: immutable existing model edits and scoped inventory',async()=>{
  const r=runtime.createRuntime(),tools=inventory(r.list());
  assert(tools.some(t=>t.id==='mc_studio_pack'));
  const {variants}=await run(r,{action:'export',target:'bettermodel'});
  const model=variants[0].model,first=model.elements[0];
  const change={uuid:first.uuid,from:[-4,12,-3],to:[4,24,3]};
  const updated=await run(r,{model,edits:[change],include_model:true,
    display:[{slot:'gui',rotation:[30,40,0],translation:[1,1,0],scale:[1,1,1]}]},'mc_studio_edit');
  assert.deepEqual(updated.model.elements[0].from,change.from);
  assert.notDeepEqual(first.from,change.from);assert.equal(updated.model.display.gui.rotation[0],30);
  await assert.rejects(run(r,{model,edits:[change,change]},'mc_studio_edit'));
});

test('Studio: baked IK hits the requested XZ point and rejects unreachable targets',async()=>{
  const r=runtime.createRuntime();
  const out=await run(r,{design:{prompt:'dragon',tail_target:[8,8]},action:'export',target:'bettermodel'});
  const clip=out.variants[0].model.animations.find(c=>c.name==='tail_reach');
  const [a,b]=Object.values(clip.animators).map(t=>Number(t.keyframes[2].data_points[0].y)*Math.PI/180);
  assert(Math.abs(8*Math.sin(a)+8*Math.sin(a+b)-8)<1e-5);
  assert(Math.abs(8*Math.cos(a)+8*Math.cos(a+b)-8)<1e-5);
  await assert.rejects(run(r,{design:{prompt:'dragon',tail_target:[20,20]}}),/Unreachable/);
  await assert.rejects(run(r,{design:{prompt:'robot',tail_target:[1,1]}}),/two-link/);
  await assert.rejects(run(r,{size:32,front:'not a PNG'},'mc_studio_reference'),/PNG/);
});

test('Studio: stop before rendering if the newly opened tab changes',async()=>{
  const saved=Object.getOwnPropertyDescriptors(globalThis);
  let seen=0;
  try{
    const r=runtime.createRuntime();
    Object.assign(globalThis,{Project:null,Formats:{free:{}},Codecs:{project:{load(){
      globalThis.Project={name:'walker',uuid:'new'};
      setTimeout(()=>{globalThis.Project={name:'elsewhere'};},5);
    }}}});
    r.definitions.get('mc_visual_capture').execute=()=>{seen++;throw Error('Wrong project');};
    const v=await run(r,{action:'review'});
    assert.match(v.check.error,/Project changed/);
    assert.equal(seen,0);
  }finally{
    for(const k of ['Project','Formats','Codecs'])if(saved[k])Object.defineProperty(globalThis,k,saved[k]);else delete globalThis[k];
  }
});

function reviewFixture(t,first,second){
  const r=runtime.createRuntime(),calls=[];
  const globals=['Project','Outliner','Image','document'];
  const saved=Object.getOwnPropertyDescriptors(globalThis);
  t.after(()=>{
    for(const k of globals)if(saved[k])Object.defineProperty(globalThis,k,saved[k]);else delete globalThis[k];
  });
  globalThis.Project={name:'existing'};
  const position={count:2,getX:i=>2*i,getY:i=>4*i,getZ:i=>6*i};
  globalThis.Outliner={elements:[{mesh:{geometry:{attributes:{position}},updateWorldMatrix(){},
    matrixWorld:{elements:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}}}]};
  globalThis.Image=class{naturalWidth=192;naturalHeight=192;async decode(){}};
  globalThis.document={createElement(){return {getContext(){
    const data=new Uint8ClampedArray(192*192*4);
    return {drawImage(img){
      if(img.src.endsWith('edge'))data[3]=255;
      if(!img.src.endsWith('empty'))data[(96*192+96)*4+3]=255;
    },getImageData(){return {data};}};
  }}}};
  r.definitions.get('mc_visual_capture').execute=opts=>{
    calls.push(opts);
    if(calls.length===2&&second instanceof Error)throw second;
    const source=calls.length===1?first:second;
    return {content:opts.views.map(view=>({type:'image',mimeType:'image/png',data:source[view]??'clear'}))};
  };
  return {r,calls};
}
test('Studio: only clipped and blank views are recaptured; active tab is preserved',async t=>{
  const {r,calls}=reviewFixture(t,{north:'edge',iso:'empty'},{});
  const active=globalThis.Project;
  const review_frame={center:[90,10,0],span:2};
  const {check}=await run(r,{action:'review_current',review_frame});
  assert.equal(globalThis.Project,active);
  assert.deepEqual(calls.map(c=>c.views),[['north','east','south','iso'],['north','iso']]);
  assert.deepEqual(check.frame,review_frame);
  assert.deepEqual(check.refit.frame.center,[1,2,3]);
  assert.equal(check.refit.attempts[0].before.edge,1);
  assert(check.refit.attempts.every(a=>a.accepted));
  assert(check.metrics.every(m=>m.state==='clear'));
  assert(!check.needsReview);assert(!check.visualVerified);
  assert(!JSON.stringify(check).includes('base64'));
});
test('Studio: a blank retry cannot hide a clipped view or cause unbounded retries',async t=>{
  const {r,calls}=reviewFixture(t,{east:'edge'},{east:'empty'});
  const {check}=await run(r,{action:'review_current'});
  assert.equal(calls.length,2);
  assert.equal(check.refit.attempts[0].accepted,false);
  assert.equal(check.metrics[1].state,'edge');assert(check.needsReview);
});
test('Studio: retry timeout preserves first measurements and clean views cost a single pass',async t=>{
  const first={north:'edge'};
  const {r,calls}=reviewFixture(t,first,Error('Detail screenshot timeout'));
  const {check}=await run(r,{action:'review_current'});
  assert.match(check.error,/timeout/);assert.equal(check.metrics.length,4);assert(check.needsReview);
  assert.equal(calls.length,2);
  delete first.north;calls.length=0;
  const out=await run(r,{action:'review_current'});
  assert.equal(calls.length,1);assert(!out.check.needsReview);
  await assert.rejects(run(r,{action:'review_current',design:{prompt:'dragon'}}),/only/);
  await assert.rejects(run(r,{review_frame:{center:[1,1,1],span:1}}),/only/);
});

const linkage={geometry:'free',name:'articulated',
  joints:[{name:'pivot',parent:'body',origin:[0,8,0]},{name:'hinge',parent:'pivot',origin:[4,8,0]},
    {name:'end',parent:'hinge',origin:[8,8,0]}],
  parts:[{name:'stem',parent:'body',from:[-1,0,-1],to:[1,8,1]},
    ...['pivot','hinge','end'].map((parent,i)=>({name:'segment_'+i,parent,from:[4*i,7,-1],to:[4*i+4,9,1]}))],
  ik:{plane:'xy',bones:['pivot','hinge','end'],end:[12,8],target:[6,14]},
  blend:{first:'ik_reach',second:'idle',weight:.25}};
test('1.21/22/26/27: free skeleton and FK replay of baked three-joint IK and blend',async()=>{
  const r=runtime.createRuntime();
  const out=await run(r,{action:'export',design:linkage,target:'modelengine'});
  assert(out.ikResidual<.001);
  const m=out.variants[0].model,clips=new Map(m.animations.map(c=>[c.name,c]));
  const values=name=>Object.values(clips.get(name).animators)
    .filter(t=>linkage.ik.bones.includes(t.name)).map(t=>+t.keyframes.find(k=>k.time===clips.get(name).length/2).data_points[0].z);
  const before=values('ik_reach'),mixed=values('blended');
  let x=0,y=8,angle=0;
  for(const [i,n] of before.entries()){
    angle+=n*Math.PI/180;x+=4*Math.cos(angle);y+=4*Math.sin(angle);
    assert(Math.abs(mixed[i]-n*.75)<.0001);
  }
  assert(Math.hypot(x-6,y-14)<.001);
  await assert.rejects(run(r,{design:{...linkage,ik:{...linkage.ik,target:[90,90]}}}),/Unreachable/);
  await assert.rejects(run(r,{design:{...linkage,ik:{...linkage.ik,bones:['pivot','end']}}}),/adjacent/);
});
test('1.23/24/25: intersect three projections, merge runs, retain colors and report losses',async()=>{
  const r=runtime.createRuntime(),design={geometry:'hull',reference:{front:['0011','0011','2..2'],
    side:['00','00','.1'],back:['0000','0000','...2']}};
  const out=await run(r,{design,action:'export',target:'bettermodel'});
  assert.equal(out.hull.voxels,17);assert.equal(out.hull.merged,3);
  assert.equal(out.hull.missingFront,1);
  const visible=out.variants[0].model.elements.filter(e=>e.name!=='hitbox_shape');
  assert.equal(visible.length,3);
  assert.notDeepEqual(visible[0].faces.north.uv,visible[1].faces.north.uv);
  assert.equal(visible[2].from[1],0);
  await assert.rejects(run(r,{design:{geometry:'hull',reference:{front:['00'],side:['1','2']}}}),/Align/);
  await assert.rejects(run(r,{design:{geometry:'hull',reference:{front:['0.'],back:['0.']}}}),/Empty/);
});
test('1.31–34/39/40: independent tags, sockets, block, duplicate PNG and Gecko controller',async()=>{
  const r=runtime.createRuntime(),{revision}=await run(r,{design:{prompt:'dragon'}});
  const files=await run(r,{revision,targets:['craftengine','modelengine','geckolib'],controller:true,block:true,
    include_files:true,better_head:'inherited_head',track_head:true,
    sockets:[{name:'spark',type:'ghost',parent:'head',origin:[0,19,-18]}]},'mc_studio_pack');
  assert(files.ok);assert(files.reports.geckolib.validation.keys>100);
  const find=match=>files.files.find(f=>f.path.includes(match));
  const bm=JSON.parse(find('bettermodel/').content),me=JSON.parse(find('modelengine/').content);
  assert(bm.groups.some(b=>b.name==='hi_head'));assert(!bm.groups.some(b=>b.name==='g_spark'));
  assert(me.groups.some(b=>b.name==='h_head'));assert(me.groups.some(b=>b.name==='g_spark'));
  assert(find('registerControllers').content.includes('triggerableAnim("attack"'));
  const png=Buffer.from(find('textures/block/').content,'base64');
  assert.equal(png.readUInt32BE(16),16);
  assert.notEqual(find('textures/entity/').sha256,find('textures/block/').sha256);
  const existing=[{path:'shared/tile.png',sha256:find('textures/block/').sha256}];
  const compact=await run(r,{revision,targets:['craftengine'],block:true,existing,include_files:true,deduplicate:true},'mc_studio_pack');
  const tile=compact.files.find(f=>f.path.includes('textures/block/'));
  assert.equal(tile.copyFrom,existing[0].path);assert(!tile.content);
  assert(JSON.parse(find('_block.yml').content).blocks['studio:walker_block']);
});
test('1.37: player bones have no direct cubes and retain animator bindings',async()=>{
  const r=runtime.createRuntime(),{revision}=await run(r,{design:{prompt:'robot crown backpack'}});
  const out=await run(r,{revision,targets:['modelengine'],player:true,include_files:true},'mc_studio_pack');
  assert(out.ok,JSON.stringify(out.reports));
  const m=JSON.parse(out.files[0].content),head=m.groups.find(b=>b.name==='phead_head');
  assert(head);assert(m.groups.find(b=>b.name==='head_visual'));
  assert.equal(m.animations.find(a=>a.name==='idle').animators[head.uuid].name,'phead_head');
});
test('1.43–47: named recipe restore in a fresh runtime, graft, guarded update and deletion',async t=>{
  const d=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),map=new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    get length(){return map.size;},key:i=>[...map.keys()][i],getItem:k=>map.get(k)??null,
    setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}});
  t.after(()=>{if(d)Object.defineProperty(globalThis,'localStorage',d);else delete globalThis.localStorage;});
  const r=runtime.createRuntime(),slot='hat';
  const {revision}=await run(r,{design:{prompt:'robot crown'}});
  await run(r,{action:'save',slot,revision});
  const fresh=runtime.createRuntime();
  assert.equal((await run(fresh,{action:'resume',slot})).revision,revision);
  await assert.rejects(run(fresh,{action:'save',revision,slot}),/exists/);
  assert.deepEqual((await run(fresh,{action:'slots'})).slots,['hat']);
  const dst=await run(fresh,{design:{prompt:'dragon'}});
  const result=await run(fresh,{action:'graft',revision:dst.revision,transfer:{slot,parts:['crown_band'],parent:'head'}});
  assert.equal(result.cubes,dst.cubes+1);
  await run(fresh,{action:'save',revision:result.revision,since:revision,slot});
  await assert.rejects(run(fresh,{action:'remove',slot,since:revision}),/changed/);
  await run(fresh,{action:'remove',slot,since:result.revision});
  assert.equal(map.size,0);
  assert((await run(fresh,{action:'history'})).events.some(e=>e.step==='failed'));
});

test('1.41/42/49: overlapping cubes flagged; only byte-equivalent siblings removed on copy',async()=>{
  const r=runtime.createRuntime(),out=await run(r,{action:'export',target:'bettermodel'});
  const model=out.variants[0].model,base=model.elements[0];
  const add={...structuredClone(base),uuid:'00000000-0000-4000-8000-000000000000'};
  model.elements.push(add);
  function insert(list){
    if(list.includes(base.uuid)){list.push(add.uuid);return true;}
    return list.some(x=>typeof x==='object'&&insert(x.children));
  }
  assert(insert(model.outliner));
  const inspect=await run(r,{model,overlaps:true},'mc_studio_edit');
  const repaired=await run(r,{model,overlaps:true,repair:true,include_model:true},'mc_studio_edit');
  assert(inspect.overlaps.count>repaired.overlaps.count);
  assert.equal(repaired.model.elements.length+1,model.elements.length);
  assert(model.elements.some(c=>c.uuid===add.uuid));
  assert.equal(repaired.repairs.geometry.removed,1);
});
test('1.28/50: one measured ratio correction is retained only if it improves the fit',async t=>{
  const {r}=reviewFixture(t,{},{});
  const saved=Object.getOwnPropertyDescriptors(globalThis);
  t.after(()=>{for(const k of ['Formats','Codecs'])if(saved[k])Object.defineProperty(globalThis,k,saved[k]);else delete globalThis[k];});
  let tabs=0;
  globalThis.Formats={free:{}};
  globalThis.Codecs={project:{load(){
    tabs++;
    globalThis.Project={name:'qa',uuid:String(tabs),select(){globalThis.Project=this;}};
  }}};
  globalThis.document={createElement(){return {getContext(){
    const data=new Uint8ClampedArray(192*192*4);
    for(let x=0;x<(tabs===2?20:10);x++)for(let y=0;y<10;y++)data[((y+5)*192+x+5)*4+3]=255;
    return {drawImage(){},getImageData(){return {data};}};
  }}}};
  const design={stretch:[1,1,1],reference:{front:['00'],side:['00']}};
  const improved=await run(r,{design,action:'refine'});
  assert(improved.refinement.accepted);assert.equal(improved.refinement.after,0);
  assert.equal(improved.opened.project.uuid,'2');
  const flat=await run(r,{design,action:'refine'});
  assert.equal(flat.refinement.accepted,false);assert.equal(globalThis.Project.uuid,'3');
});

test('3D IK: replay local ZYX keys through the hierarchy, including a folded chain',async()=>{
  const {Euler,Quaternion,Vector3}=await import('three');
  const r=runtime.createRuntime();
  for(const target of [[6,14,4],[0,8,0],[-12,8,0],[0,8,12]]){
    const ik={plane:'xyz',bones:linkage.ik.bones,end:[12,8,0],target,pole:[0,0,9]};
    const design={...linkage,ik,blend:{first:'idle',second:'ik_reach',weight:1,transition:'smooth'}};
    const out=await run(r,{action:'export',design,target:'modelengine'});
    const clips=out.variants[0].model.animations;
    const q=new Quaternion(),tip=new Vector3(0,8,0);
    for(const bone of ik.bones){
      const keys=name=>Object.values(clips.find(c=>c.name===name).animators)
        .find(t=>t.name===bone).keyframes.filter(k=>k.channel==='rotation');
      const baked=keys('ik_reach'),mixed=keys('blended');
      assert.equal(baked.length,25);
      const angles=['x','y','z'].map(axis=>{
        const a=+baked[12].data_points[0][axis];
        for(const i of [0,6,12,18,24]){
          const t=i/24,v=+baked[i].data_points[0][axis];
          assert(Math.abs(+mixed[i].data_points[0][axis]-v*t*t*(3-2*t))<.00001);
        }
        return a*Math.PI/180;
      });
      q.multiply(new Quaternion().setFromEuler(new Euler(...angles,'ZYX')));
      tip.add(new Vector3(4,0,0).applyQuaternion(q));
    }
    assert(tip.distanceTo(new Vector3(...target))<.001,JSON.stringify({tip,target}));
    await assert.rejects(run(r,{design:{...design,ik:{...ik,target:[13,8,0]}}}),/Unreachable/);
  }
});
test('separate only the requested cube, avoiding adjacent obstacles and respecting locked groups',async()=>{
  const r=runtime.createRuntime(),out=await run(r,{action:'export',target:'bettermodel'});
  const model=out.variants[0].model;
  const [a,b,c]=model.elements;
  model.elements=[a,b,c];
  model.groups=[model.groups[0]];
  const group=model.groups[0];
  model.outliner=[{uuid:group.uuid,children:[a.uuid,b.uuid,c.uuid]}];
  for(const [i,cube] of model.elements.entries()){
    const x=[0,1.75,4][i];
    Object.assign(cube,{from:[x,0,0],to:[x+2,5,5],origin:[x,0,0],inflate:0,rotation:[0,0,0]});
  }
  const separate={uuid:b.uuid},go=()=>run(r,{model,separate,overlaps:true,include_model:true},'mc_studio_edit');
  const result=await go();
  assert.deepEqual(result.move,{axis:'x',shift:.25});
  assert.deepEqual(result.model.elements[1].to,[4,5,5]);
  assert.deepEqual(result.model.elements[1].faces,b.faces);
  assert.deepEqual(b.from,[1.75,0,0]);
  assert.equal(result.overlaps.count,0);
  c.from[0]=3.9;
  await assert.rejects(go(),/max_shift/);
  group.locked=true;
  await assert.rejects(go(),/movable/);
  group.locked=false;b.rotation=[0,45,0];
  await assert.rejects(go(),/movable/);
});
test('public discovery does not mutate the complete studio schema',async()=>{
  const r=runtime.createRuntime(),list=r.list();
  const schema=list.find(t=>t.name==='mc_studio').inputSchema;
  const before=JSON.stringify(schema);
  const row=inventory(list).find(t=>t.id==='mc_studio');
  assert(schema.properties.design.properties.ik);
  assert(schema.properties.action.enum.includes('graft'));
  assert.equal(JSON.stringify(schema),before);
  assert(JSON.stringify(row.tool.inputSchema).length<before.length/2);
  assert((await run(r,{design:{prompt:'森林龙'}})).ok);
});

test('Studio: proportional bipeds, independent looped drapes and sampled foot contacts',async()=>{
  const r=runtime.createRuntime();
  const hero=await run(r,{design:{prompt:'修长红嫁衣',name:'lantern_keeper'}});
  assert(hero.ok);assert.equal(hero.figurePlan.hip,15);assert.equal(hero.figurePlan.neck,26);
  assert.equal(hero.figurePlan.joints.length,10);
  assert.equal(hero.gait.feet,2);assert(hero.gait.stable);
  const {variants}=await run(r,{revision:hero.revision,action:'export'});
  const m=variants[0].model,ids=new Set();
  for(const a of m.animations){
    const tracks=Object.values(a.animators);
    if(['idle','walk','attack'].includes(a.name)){
      for(const name of hero.figurePlan.joints){
        const keys=tracks.find(t=>t.name===name).keyframes;
        assert.deepEqual(keys.at(-1).data_points,keys[0].data_points);
        assert.notDeepEqual(keys[3].data_points,keys[6].data_points);
      }
    }
    for(const t of tracks)for(const k of t.keyframes){
      assert(!ids.has(k.uuid));ids.add(k.uuid);
    }
  }
  const short=await run(r,{design:{prompt:'chibi',motion:0,drapes:['hair']}});
  assert.equal(short.figurePlan.hip,9);assert.equal(short.figurePlan.neck,21);
  const off=await run(r,{revision:short.revision,action:'export'});
  for(const a of off.variants[0].model.animations)
    assert(!Object.values(a.animators).some(t=>t.name?.includes('locks')));
  for(const [prompt,n] of [['四足',4],['六足',6]]){
    const {gait}=await run(r,{design:{prompt}});
    assert.equal(gait.feet,n);assert(gait.stable);
    await assert.rejects(run(r,{design:{prompt,drapes:['hair']}}),/biped/);
  }
});

test('2.3: flat plan, embroidered sidecar and synchronised performance clips',async()=>{
  const r=runtime.createRuntime();
  const v=await run(r,{design:{prompt:'原版风格 四足'}});
  assert.equal(v.plan.style,'vanilla');assert(!v.detail);assert(v.plan.parts.length>0);
  assert(v.plan.motion.includes('walk'));
  await assert.rejects(run(r,{design:{prompt:'biped',finish:'vanilla',gradient:true}}),/Vanilla/);
  await assert.rejects(run(r,{design:{prompt:'biped',props:['fan','blade']}}),/right hand/);
  const d={prompt:'修长 红嫁衣',finish:'embroidered',props:['fan','bell','cape'],performance:true,glow:true};
  const info=await run(r,{design:d});
  assert(info.glowReady&&info.gait.stable&&info.runGait.stable);
  assert(!JSON.stringify(info).includes('base64'));
  const out=await run(r,{revision:info.revision,action:'export'});
  assert.match(out.emissive.source,/^data:image\/png;base64,/);
  const m=out.variants[0].model;
  const readSize=s=>Buffer.from(s.split(',')[1],'base64').readUInt32BE(16);
  assert.equal(readSize(out.emissive.source),readSize(m.textures[0].source));
  assert.notEqual(out.emissive.source,m.textures[0].source);
  const clips=new Map(m.animations.map(c=>[c.name,c]));
  const ids=new Set();
  for(const c of m.animations){
    assert(!ids.has(c.uuid));ids.add(c.uuid);
    for(const t of Object.values(c.animators))for(const k of t.keyframes){
      assert(!ids.has(k.uuid));ids.add(k.uuid);assert(k.time<=c.length+1e-6);
    }
  }
  assert(clips.get('run').length<clips.get('walk').length);assert(clips.has('turn'));
  for(const n of ['fan','wrist_bell','cape','cape_tip'])
    for(const a of ['walk','run','attack','hurt','death'])
      assert(Object.values(clips.get(a).animators).some(t=>t.name===n),a+' '+n);
  await assert.rejects(run(r,{action:'deliver',design:d}),/Model format is missing or not installed/);
});

test('2.4: bounded hull reduces dense masks without changing the caller, preserves dimensions on even grids',async()=>{
  const r=runtime.createRuntime();
  const front=Array.from({length:32},(_,i)=>((i%2)?'01':'10').repeat(16));
  const design={geometry:'hull',reference:{front},relief:8,hullBudget:24};
  const a=await run(r,{design});
  assert(a.ok&&a.hull.approximated&&a.hull.scale>1&&a.hull.merged<=24);
  assert.equal(front.length,32);
  const m=(await run(r,{action:'export',revision:a.revision})).variants[0].model;
  const pixels=m.elements.filter(p=>p.name.startsWith('pixel'));
  assert.equal(Math.max(...pixels.map(p=>p.to[1])),32);
  assert(new Set(pixels.map(p=>p.to[2])).size>1);
  await assert.rejects(run(r,{design:{...design,reference:{front,side:front}}}),/without side/);
  await assert.rejects(run(r,{design:{face:'tapered'}}),/hair/);
  const face=await run(r,{design:{prompt:'长发',face:'tapered'},action:'export'});
  assert(face.variants[0].model.elements.find(e=>e.name==='face_chin'));
});

test('2.5: ORM channels, flat normal and content-addressed sidecars',async()=>{
  const r=runtime.createRuntime(),design={prompt:'红嫁衣',finish:'embroidered',glow:true,materials:{strength:0,cloth:1,metal:0}};
  const info=await run(r,{design});
  assert.deepEqual(info.materialMaps,['normal','orm']);assert(!JSON.stringify(info).includes('base64'));
  const {maps}=await run(r,{action:'export',revision:info.revision});
  const {inflateSync}=await import('node:zlib');
  const colors=data=>{
    const png=Buffer.from(data.split(',')[1],'base64'),size=png.readUInt32BE(16),unique=new Set();
    assert.equal(size,info.atlas.size);assert.equal(png.toString('ascii',37,41),'IDAT');
    const raw=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const k=y*(size*4+1)+1+4*x;if(raw[k+3])unique.add(raw.subarray(k,k+3).toString('hex'));
    }
    return [...unique];
  };
  assert.deepEqual(colors(maps.normal),['8080ff']);
  const orm=colors(maps.orm);assert(orm.includes('ff00ff')&&orm.includes('ffff00'));
  const pkg=await run(r,{revision:info.revision,include_files:true},'mc_studio_pack');
  assert(pkg.ok);assert.equal(pkg.files.filter(f=>f.path.startsWith('materials/')).length,5);
  assert.equal(pkg.files.find(f=>f.path.endsWith('/orm.png')).content,maps.orm.split(',')[1]);
  await assert.rejects(run(r,{design:{materials:{metal:2}}}));
});

test('2.6 combo keeps sources and endpoints; damping affects secondary channels only',async()=>{
  const r=runtime.createRuntime();
  const make=async follow=>{
    const design={prompt:'长发 人形',performance:true,props:['bell'],combo:{steps:['turn','attack','hurt'],follow,blend:.25}};
    const out=await run(r,{action:'export',design});
    return out.variants[0].model.animations;
  };
  const [raw,flex]=await Promise.all([make(0),make(1)]);
  const combo=a=>a.find(c=>c.name==='combo');
  assert.equal(combo(raw).length,2.75);
  assert.deepEqual(raw.filter(c=>c.name!=='combo'),flex.filter(c=>c.name!=='combo'));
  for(const [id,t] of Object.entries(combo(raw).animators)){
    const alt=combo(flex).animators[id];
    if(t.name==='wrist_bell')assert.notDeepEqual(t,alt);
    if(t.name==='body_root')assert.deepEqual(t,alt);
    assert.deepEqual(t.keyframes.at(-1).data_points,alt.keyframes.at(-1).data_points);
  }
  await assert.rejects(run(r,{design:{combo:{steps:['attack','turn']}}}),/Missing combo source/);
});

test('2.7: deterministic, bounded performance sheet with explicit resource references',async()=>{
  const r=runtime.createRuntime(),{revision}=await run(r,{design:{prompt:'人形'}});
  const event={clip:'attack',at:.35,bone:'head',particle:{id:'demo:spark',shape:'burst',count:20,radius:3}};
  const pack=cues=>run(r,{revision,cues,include_files:true},'mc_studio_pack');
  const events=[event,{clip:'attack',at:.1,bone:'body',sound:{id:'demo:bell'},camera:{view:'east'}}];
  const sheet=async()=> (await pack(events)).files.find(f=>f.path.endsWith('/timeline.json'));
  const file=await sheet();assert.equal(file.sha256,(await sheet()).sha256);
  const {events:[first,last]}=JSON.parse(file.content);
  assert.equal(first.tick,2);assert.equal(last.tick,7);assert.equal(last.offsets.length,20);
  for(const point of last.offsets)assert(Math.abs(Math.hypot(...point)-3)<.0001);
  for(const change of [{bone:'absent'},{at:10},{sound:{id:'demo:../bell'}},{clip:'missing'}])
    await assert.rejects(pack([{...event,...change}]));
  await assert.rejects(pack([event,event]),/Duplicate/);
});

test('2.8: native handoff verifier accepts studio files and detects changes, no manifest on conflict',async()=>{
 const {validateHandoff}=await import('../relay/server-tools.mjs');
 const r=runtime.createRuntime(),{revision}=await run(r,{design:{prompt:'四足',materials:{}}});
 const pack=opts=>run(r,{revision,handoff:true,include_files:true,...opts},'mc_studio_pack');
 const inventory={elements:10,cubes:10,bones:2,textures:1,clips:4,limited:false};
 const a=await pack({targets:['geckolib','bettermodel','modelengine'],playback:{inventory,exclusions:{events:2}}});
 assert.equal(a.manifest.sourcePreview.inventory.clips,4);
 assert.equal(a.manifest.inventory.length,a.files.length-1);
 const models=Object.fromEntries(['bettermodel','modelengine'].map(engine=>
   [engine,JSON.parse(a.files.find(f=>f.path.startsWith(engine+'/')).content)]));
 assert(validateHandoff({manifest:a.manifest,models}).ok);
 models.bettermodel.name='changed';
 assert(!validateHandoff({manifest:a.manifest,models}).ok);
 const conflict=await pack({existing:[{path:a.files[0].path,sha256:'0'.repeat(64)}]});
 assert(!conflict.ok&&!conflict.manifest&&!conflict.files.some(f=>f.content));
 await assert.rejects(pack({targets:['modelengine']}),/both engines/);
 await assert.rejects(pack({playback:{inventory,exclusions:{events:5}}}),/totals/);
});

test('2.9: compact production, duplicate guard and failed-item isolation',async()=>{
 const r=runtime.createRuntime(),variants=[{name:'ember'},{name:'frost',prompt:'冰霜 四足'}];
 const build=(opts={},extra={})=>run(r,{action:'produce',variants,production:{check:false,handoff:true,...opts},...extra});
 const plan=await build();
 assert.equal(plan.counts.ready,2);assert(plan.items.every(i=>!i.files&&!i.editorChecked));
 const full=await build({include_files:true});
 assert(full.items.every(i=>i.files.length===3&&i.manifest.schema===1));
 assert(JSON.stringify(plan).length<JSON.stringify(full).length/5);
 const existing=full.items[0].files.map(({path,sha256})=>({path,sha256}));
 const delta=await build({existing,include_files:true});
 assert.equal(delta.items[0].bytes,0);assert.equal(delta.items[0].files.length,0);
 existing[0].sha256='0'.repeat(64);
 const conflict=await build({existing,include_files:true});
 assert(!conflict.ok);assert.equal(conflict.counts.ready,1);
 assert(!conflict.items[0].files);assert.equal(conflict.items[1].state,'ready');
 await assert.rejects(build({},{variants:[variants[0],variants[0]]}),/unique/);
 await assert.rejects(build({},{variants:[...variants,...variants]}),/at most/);
 await assert.rejects(run(r,{action:'preview',production:{}}),/requires produce/);
});
