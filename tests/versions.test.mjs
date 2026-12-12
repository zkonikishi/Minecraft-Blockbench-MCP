import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdtemp,writeFile,readFile} from 'node:fs/promises';
import {bakePhysics,drivePhysics,inputAt,validateInputs} from '../src/converters/ysm/physics.mjs';
import {replay} from '../src/converters/ysm/replay.mjs';
import {scalar} from '../src/converters/ysm/expressions.mjs';
import {sceneFor,framePalette,actorFunctions} from '../src/converters/ysm/scene.mjs';
import {exportYsm,verifyExport} from '../src/converters/ysm/export.mjs';
import {createYsmFixture} from '../scripts/ysm-fixture.mjs';

const bone=(name,x)=>({name,type:'bone',keyframes:[{channel:'rotation',time:0,data_points:[{x,y:0,z:0}]}]});
const filter=x=>"ysm.first_order('a',"+x+",0)";
const clip=animators=>({name:'move',uuid:'uuid',length:1,animators});

test('1.51 recorded signals interpolate, clamp and do not silently mix ramps',()=>{
 const p={name:'ctrl.test',points:[[0,0],[.25,4],[.5,1]]};
 validateInputs([p]);assert.equal(inputAt(p,.125,1),2);assert.equal(inputAt(p,1,1),1);
 for(const invalid of [{...p,value:3},{...p,points:[[0,1],[0,1]]},{...p,points:[]},{...p,name:'q.anim_time'},{...p,points:[[1,Infinity]]}])
  assert.throws(()=>validateInputs([invalid]));
 const clips=[clip({a:bone('x',filter('ctrl.test')+';')})],src=bakePhysics(clips);
 assert.equal(src.failures[0].ref,'ctrl.test');
 const drive=drivePhysics(clips,src,[p]);
 assert.equal(drive.document.animations['animation.ysm_drive.0'].bones.x.rotation[.25][0],4);
 assert.equal(src.stats.baked,0);
});
test('1.51 dependencies use source rotation, interpolate dynamic parents and reject ambiguous or cyclic names',()=>{
 const link=name=>filter("ysm.bone_rot('"+name+"').x+1");
 const c=clip({end:bone('end',link('mid')),mid:bone('mid',link('start')),start:bone('start',filter('q.anim_time*10'))});
 const roots=[{name:'start',rotation:[-5,0,0],children:[]}];
 const a=bakePhysics([c],{roots});
 assert.equal(a.stats.baked,3);assert.equal(a.stats.keys,63);
 assert.equal(a.document.animations['animation.ysm_preview.0'].bones.end.rotation[.5][0],12);
 const cyc=clip({a:bone('x',link('y')),b:bone('y',link('x'))});
 const r=bakePhysics([cyc]);assert.equal(r.stats.baked,0);assert.equal(r.failures[0].reason,'rotation_cycle');
 const b=bakePhysics([clip({a:bone('x',link('nonexistent'))})]);
 assert.equal(b.failures[0].reason,'missing_bone');
 assert.equal(bakePhysics([c],{roots:roots.concat(structuredClone(roots))}).stats.baked,0);
});
test('1.51 lazy scalar branches reject statements, invalid logs and unsupported calls',()=>{
 const vars=new Map([['ctrl.ready',1]]);
 assert.equal(scalar('ctrl.ready?math.ln(1):v.unset;',vars),0);
 assert.equal(scalar('0?v.unset;',vars),0);
 assert.equal(scalar('math.lerp(5,10,.5)',vars),7.5);
 assert.equal(scalar('1||q.unknown',vars),1);
 for(const e of ['math.ln(0)','1;v.a=2','1?3:unknown()','ctrl.missing?1:0','v.a=2'])assert.equal(scalar(e,vars),null);
});
test('1.51 recorded action replay uses outgoing blends, state clocks, priority and deterministic scrubbing',()=>{
 const s=(uuid,to,condition)=>({name:uuid,uuid,animations:[{key:uuid,animation:uuid}],transitions:to?[{target:to,condition}]:[],blend_transition:.5});
 const a=s('idle','walk','ctrl.speed>0'),b=s('walk','run','ctrl.speed>3'),c=s('run','stop','!ctrl.speed'),d=s('stop');
 const states=[a,b,c,d];b.on_entry='v.speed=1';
 const clips=states.map(s=>({uuid:s.uuid,length:.75,loop:'loop'}));
 const opt={seconds:2,hz:10,variables:[{name:'ctrl.speed',points:[[0,0],[.2,0],[.3,2],[1,2],[1.1,5],[1.6,5],[1.7,0]]}]};
 const run=()=>replay({states},a,clips,opt);
 const r=run();assert.deepEqual(r.changes.map(x=>x.to),['walk','run','stop']);assert.equal(r.frames[5].layers.length,2);
 assert(Math.abs(r.frames[5].incoming-.4)<1e-9);assert.equal(r.scriptsSkipped,true);
 assert.deepEqual(run(),r);assert.equal(r.runtimeVerified,false);
 a.transitions.unshift({target:'stop',condition:'q.unknown'});
 assert.equal(run().blocked.reason,'unknown_condition');assert.equal(run().frames.length,0);
});
test('1.51 scene carries only bound numeric channels and transforms child pivots',()=>{
 const m={elements:[],outliner:[{uuid:'a',name:'a',origin:[0,0,0],children:[{uuid:'b',origin:[2,0,0]}]}],
 animations:[clip({a:bone('a',0),b:bone('b','q.missing')})],textures:[{source:'file:///private'}]};
 m.animations[0].animators.a.keyframes[0].data_points[0].z=90;
 const scene=sceneFor(m);assert.equal(scene.texture,null);assert.equal(scene.clips[0].omitted,1);
 const p=framePalette(scene.groups,scene.clips[0],.2);
 assert(Math.abs(2*p[16]+p[28])<1e-5);assert(Math.abs(2*p[17]+p[29]-2)<1e-5);
 assert(!JSON.stringify(scene).includes('q.missing'));assert(actorFunctions().includes('actorRenderer'));
});
test('1.51 export read-back rejects changed bytes and duplicate manifest paths',async()=>{
 const dir=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'verify-')),file=join(dir,'demo.ysm');
 await writeFile(file,createYsmFixture());
 const r=await exportYsm(file,dir);const ok=await verifyExport(r.output);
 assert.equal(ok.sourceSHA256,r.sourceSHA256);assert(ok.files>=5);
 const rp=join(r.output,'recovery-report.json'),raw=await readFile(rp,'utf8');
 const obj=JSON.parse(raw);obj.manifest.push(obj.manifest[0]);await writeFile(rp,JSON.stringify(obj));
 await assert.rejects(()=>verifyExport(r.output),/manifest/i);
 await writeFile(rp,raw);await writeFile(join(r.output,'events.json'),'bad');
 await assert.rejects(()=>verifyExport(r.output),/events.json/);
});

import {runtime,content} from './helpers.mjs';
async function onHost(t,host){
 const saved=Object.getOwnPropertyDescriptors(globalThis);
 for(const [k,v] of Object.entries(host)){
  t.after(()=>{if(saved[k])Object.defineProperty(globalThis,k,saved[k]);else delete globalThis[k]});
  globalThis[k]=v;
 }
 const r=runtime.createRuntime();
 return (args,name='mc_blockbench_52')=>r.call(name,args);
}
test('1.52 editor coverage distinguishes unsupported, blocked and interactive on web-like hosts',async t=>{
 const call=await onHost(t,{isApp:false,Project:{},Blockbench:{version:'5.2'},BarItems:{loop_cut:{condition:true},fill_mode:{condition:false}},Condition:Boolean});
 const all=content(await call({op:'coverage'}));assert.equal(all.platform,'web');
 assert(all.controls.some(c=>c.id==='loop_cut'&&c.status==='interactive'));
 assert(all.controls.some(c=>c.id==='fill_mode'&&c.status==='blocked'));
 assert(all.controls.some(c=>c.status==='unsupported'));
 assert(content(await call({op:'coverage',include:'ready'})).controls.every(c=>c.ready));
 assert((await call({op:'mesh_edit',mesh:'m',edit:{kind:'cut',cuts:99}})).isError);
});
test('1.52 animation transactions reject collisions and missing members before creating undo entries',async t=>{
 const keys=[0,1].map(time=>({channel:'position',time})),a={uuid:'a',length:2,group_name:'',animators:{id:{keyframes:keys}}};
 let edits=0;
 const call=await onHost(t,{Project:{},Undo:{initEdit(){edits++},finishEdit(){}},Animation:{all:[a],properties:{group_name:{}}}});
 const shift={op:'retime',animation:'a',from:0,to:0,shift:.5};
 assert.equal(content(await call(shift)).count,1);assert.equal(keys[0].time,0);
 assert((await call({...shift,shift:1,apply:true})).isError);
 const group={op:'group',name:'Moves',animations:['a','b'],apply:true};
 assert((await call(group)).isError);assert.equal(edits,0);assert.equal(a.group_name,'');
 assert(content(await call({...group,animations:['a']})).applied);assert.equal(a.group_name,'Moves');
 assert(content(await call({...shift,apply:true})).applied);assert.equal(keys[0].time,.5);assert.equal(edits,2);
});
test('1.52 native form mismatch rolls back just its own edit',async t=>{
 const mesh={uuid:'m',getSelectedFaces:()=>['f'],faces:{f:{vertices:['a','b','c'],uv:{a:[],b:[],c:[]}}},vertices:{a:[],b:[],c:[]}};
 let rollbacks=0;
 const Undo={index:1,history:[{}],closeAmendEditMenu(){},undo(){rollbacks++;this.index--}};
 const item={trigger(){Undo.history.push({});Undo.index++;return true}};
 const call=await onHost(t,{Project:{},Undo,Mesh:{selected:[mesh]},BarItems:{selection_mode:{value:'face'},extrude_mesh_selection:item}});
 const args={op:'mesh_edit',mesh:'m',edit:{kind:'extrude',extend:1}};
 assert((await call(args)).isError);assert.equal(rollbacks,1);
 item.trigger=()=>false;
 assert((await call(args)).isError);assert.equal(rollbacks,1);
});

import {modelFixture} from './helpers.mjs';
const quality=(model,character)=>runtime.createRuntime().call('mc_quality_pass',{model,character,include_model:true,deduplicate:false});
test('1.53 UV accounting separates exact mirrored reuse from partial overlaps and preserves sign on fit',async()=>{
 const m=modelFixture(),f=m.elements[0].faces;
 f.east={texture:0,uv:[2,0,0,2]};f.south={texture:0,uv:[1,1,3,3]};f.west={texture:0,uv:[18,8,16,9]};
 const chosen={fit_uv:[{cube:m.elements[0].uuid,face:'west'}]};
 const r=await quality(m,chosen);assert(!r.isError,r.content[0].text);
 const {model,character:{uv}}=content(r);
 assert.equal(uv.reused,1);assert.equal(uv.mirrored,1);assert.equal(uv.partial,1);
 assert.equal(uv.outsideBefore,1);assert.equal(uv.outsideAfter,0);
 assert.deepEqual(model.elements[0].faces.west.uv,[16,8,14,9]);
 assert.deepEqual(f.west.uv,[18,8,16,9]);
 f.up={texture:0,uv:[14,8,16,9]};assert((await quality(m,chosen)).isError);
});
function contactModel(){
 const m=modelFixture();
 m.outliner=[{uuid:'r',name:'Rig',rotation:[0,90,0],origin:[0,0,0],children:m.outliner}];
 const a=m.animations[1];a.uuid='w';
 a.animators.r={type:'bone',name:'Rig',keyframes:[0,1].map(time=>({
   time,channel:'position',interpolation:'linear',data_points:[{x:-time,y:time,z:0}]}))};
 return m;
}
test('1.53 sampled foot correction inverts a rotated parent and leaves source and rotation intact',async()=>{
 const m=contactModel(),before=JSON.stringify(m),contact={animation:'walk',feet:[{bone:'body',start:0,end:.5,point:[0,0,0]}],plant:true};
 const r=await quality(m,{contact});assert(!r.isError,r.content[0].text);
 const {character,model}=content(r),foot=character.contact.feet[0];
 assert.equal(foot.before.slip,.5);assert.equal(foot.after.slip,0);assert.equal(foot.after.heightDrift,0);
 assert.equal(JSON.stringify(m),before);assert(model.animations[1].animators['bone-id'].keyframes.some(k=>k.channel==='rotation'));
 assert((await quality(m,{contact:{...contact,max_shift:.1}})).isError);
 m.animations[1].animators.r.keyframes[1].data_points[0].x='v.unset';
 assert((await quality(m,{contact})).isError);
});
test('1.53 read-only contacts handle 5.x records, explicit travel and backward knee warnings',async()=>{
 const m=modelFixture();m.meta.format_version='5.0';
 m.groups=[{uuid:'h',name:'Hip',origin:[0,10,0]},{uuid:'k',name:'Knee',origin:[0,6,1]},{uuid:'bone-id',name:'Foot',origin:[0,0,0]}];
 m.outliner=[{uuid:'h',children:[{uuid:'k',children:[{uuid:'bone-id',children:['cube-id']}]}]}];
 const contact={animation:'walk',velocity:[0,0,2],feet:[{bone:'Foot',hip:'Hip',knee:'Knee',start:0,end:.5}]};
 const r=await quality(m,{contact});assert(!r.isError,r.content[0].text);
 const foot=content(r).character.contact.feet[0];
 assert.equal(foot.before.slip,1);assert.equal(foot.before.backwardKneeSamples,11);
 assert.deepEqual(foot.after,foot.before);
});

test('1.53 stance suggestions require two unambiguous moving feet',async()=>{
 const m=modelFixture();m.outliner=[{uuid:'f1',name:'LeftFoot',origin:[1,0,0],children:['cube-id']},{uuid:'f2',name:'RightFoot',origin:[-1,0,0],children:[]}];
 m.animations=[{name:'walk',uuid:'w',length:1,animators:Object.fromEntries(['f1','f2'].map((id,i)=>[id,{type:'bone',keyframes:[0,.3,.6,1].map((time,j)=>({channel:'position',time,interpolation:'linear',data_points:[{x:0,y:(j>1)===(i===0)?1:0,z:0}]}))}]))}];
 const r=await quality(m,{});assert(!r.isError,r.content[0].text);assert.equal(content(r).character.stance.feet.length,2);
 m.outliner[1].name='LeftFoot';
 assert.equal(content(await quality(m,{})).character.stance.reason,'no_unique_foot_pair');
});

import {exportBatch} from '../src/converters/ysm/batch.mjs';
import {projectChunks} from '../src/converters/ysm/export.mjs';
import {callYsm} from '../relay/ysm-tools.mjs';
test('1.54 streaming keeps the byte order and exact JSON of authoring projects',()=>{
 const m=modelFixture();m.elements=Array.from({length:600},(_,i)=>({uuid:'测试'+i,zero:-0,omit:undefined}));
 m.animations.push({a:[1,2,3]});m.example=null;m.removed=undefined;
 assert.equal([...projectChunks(m)].join(''),JSON.stringify(m));
});
test('1.54 compact reply, paged details and traversal rejection do not create another export',async()=>{
 const dir=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'token-'));
 await writeFile(join(dir,'fixture.ysm'),createYsmFixture());
 const call=args=>callYsm('mc_ysm_export',args,dir);
 const r=content(await call({})),detail=content(await call({detail:'full'}));
 assert(r.verifiedSource&&!r.lossless);assert(Buffer.byteLength(JSON.stringify(r))<Buffer.byteLength(JSON.stringify(detail)));
 const page={section:'entries',output:r.output,limit:1};
 assert.equal(content(await call({page})).rows[0].path,'OPEN.bbmodel');
 assert((await call({page:{...page,output:'../'+r.output}})).isError);
 assert((await call({page:{...page,limit:500}})).isError);
 assert((await call({page,batch:true})).isError);
});
test('1.54 two workers preserve partial success and verify cached copies before resume',async()=>{
 const dir=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'batch-'));
 await writeFile(join(dir,'a.ysm'),createYsmFixture());await writeFile(join(dir,'b.ysm'),'not a model');
 const a=await exportBatch(dir,dir,{workers:2});assert.equal(a.converted,1);assert.equal(a.failed,1);
 const b=await exportBatch(dir,dir);assert.equal(b.cached,1);
 const edited=join(a.items[0].output,'events.json');await writeFile(edited,'changed by user');
 const c=await exportBatch(dir,dir);assert.equal(c.cached,0);assert.equal(c.converted,1);
 assert.notEqual(c.items[0].output,a.items[0].output);assert.equal(await readFile(edited,'utf8'),'changed by user');
 const stop=new AbortController();stop.abort();assert.equal((await exportBatch(dir,dir,{signal:stop.signal})).pending,2);
 await assert.rejects(exportBatch(dir,dir,{workers:3}));
 const m=content(await callYsm('mc_ysm_export',{batch:true},dir));assert.equal(m.cached,1);assert.equal(m.failed,1);
});

import {compareRecording} from '../src/converters/ysm/compare.mjs';
import {createHash} from 'node:crypto';
const sampleHash='a'.repeat(64);
const probe55={source:'fixture',schema:1,modelSHA256:sampleHash,version:'1',coordinates:'editor-model-units',clip:'walk'};
test('1.55 pose and texture evidence is bound to a specific file; unknown observations are not passes',()=>{
 const m=modelFixture(),digest=createHash('sha256').update('hello').digest('hex');
 m.textures[0].name='skin.png';
 const ref={...probe55,frames:[{time:0,bones:[{bone:'body',position:[0,0,0]}]}],textures:[{name:'skin.png',sha256:digest}]};
 const r=compareRecording(m,ref,sampleHash);
 assert(r.matched&&!r.runtimeVerified);assert.equal(r.pose.max,0);assert.equal(r.textures.matched,1);
 assert.throws(()=>compareRecording(m,ref,'b'.repeat(64)));
 assert.throws(()=>compareRecording(m,{...ref,source:'game'},sampleHash));
 ref.frames[0].bones.push({bone:'missing',position:[0,0,0]});
 ref.frames[0].bones[0].position[0]=3;
 const bad=compareRecording(m,ref,sampleHash,{limit:1});
 assert(!bad.matched);assert.equal(bad.counts.pose_unresolved,1);assert.equal(bad.pose.max,3);assert.equal(bad.examples.length,1);
});
test('1.55 event matching is one-to-one and honors time, space and emitter error',()=>{
 const m=modelFixture(),a=m.animations[1];
 a.animators.effects={keyframes:[{channel:'timeline',time:.4,data_points:[{script:"ysm.particle('spark',1,2,3);"}]}]};
 const e={channel:'particle',effect:'spark',time:.41,position:[-1,2,3]};
 const run=events=>compareRecording(m,{...probe55,events},sampleHash);
 assert(run([e]).matched);assert.equal(run([e,e]).counts.event_missing,1);assert.equal(run([]).counts.event_extra,1);
 assert.equal(run([{...e,position:[1,2,3]}]).counts.emitter_delta,1);
 assert.equal(run([{...e,space:'absolute'}]).events.matched,0);
 assert.equal(run([{...e,time:.5}]).counts.event_extra,1);
});
test('1.55 MCP comparison accepts only an inbox recording and no export arguments',async()=>{
 const dir=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'comparison-'));
 await writeFile(join(dir,'fixture.ysm'),createYsmFixture());
 const run=args=>callYsm('mc_ysm_export',args,dir),out=content(await run({}));
 const data=await readFile(join(dir,out.output,out.open)),m=JSON.parse(data.toString('utf8'));
 const ref={...probe55,clip:m.animations[0].name,modelSHA256:createHash('sha256').update(data).digest('hex'),events:[]};
 await writeFile(join(dir,'a.reference.json'),JSON.stringify(ref));
 const compare={output:out.output,reference:'a.reference.json'};
 const r=await run({compare});assert(!r.isError,r.content[0].text);assert.equal(content(r).modelSHA256,ref.modelSHA256);
 assert((await run({compare:{...compare,reference:'../a.reference.json'}})).isError);
 assert((await run({file:'fixture.ysm',compare})).isError);
});

import {verifyTree,manage,checkDeps,packOffline} from '../scripts/manage.mjs';
import {mkdir,readdir} from 'node:fs/promises';
test('1.56 invalid install never changes a previous selection or a user configuration',async()=>{
 const tmp=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'deploy-'));
 const source=join(tmp,'bad-source'),home=join(tmp,'user');await mkdir(source);await mkdir(home);
 await writeFile(join(home,'.env'),'sample=private-home-only');
 await writeFile(join(source,'manifest.json'),'{"version":"1.56.0","files":[]}');
 await assert.rejects(manage('install',home,{source,offline:true}),/Incomplete/);
 assert.equal(await readFile(join(home,'.env'),'utf8'),'sample=private-home-only');
 assert(!(await readdir(home)).includes('active.json'));assert(!(await readdir(home)).includes('.install-lock'));
 await assert.rejects(manage('rollback',home),/previous/);
 await assert.rejects(manage('install',join(source,'child'),{source}),/beside/);
});
test('1.56 release verifier refuses dot components, environment files and case collisions before copying',async()=>{
 const temp=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'manifest-'));
 const base=['package.json','package-lock.json','scripts/doctor.mjs','relay/cli.mjs','dist/minecraft_blockbench_mcp.js','dist/SHA256SUMS'];
 for(const entry of ['../escape','dist/.env','dist\\a','.npmrc','PACKAGE.JSON','/escape']){
  const files=[...base,entry].map(path=>({path}));
  await writeFile(join(temp,'manifest.json'),JSON.stringify({version:'1.56.0',files}));
  await assert.rejects(verifyTree(temp),/release path|Ambiguous/);
 }
});

test('1.56 a dependency cannot silently acquire the product version when the release changes',async()=>{
 const lock=JSON.parse(await readFile('package-lock.json','utf8'));
 const pkg=JSON.parse(await readFile('package.json','utf8'));
 assert.equal(lock.packages[''].version,pkg.version);
 assert.equal(lock.version,pkg.version);
 assert.deepEqual(lock.packages[''].dependencies,pkg.dependencies);
 assert((await checkDeps(process.cwd(),lock))>=Object.keys(pkg.dependencies).length);
 const [key]=Object.entries(lock.packages).find(([k,v])=>k.startsWith('node_modules/')&&!v.dev&&!v.optional);
 const item=lock.packages[key];
 await assert.rejects(checkDeps(process.cwd(),{packages:{[key]:{...item,version:'0.0.0-wrong'}}}),/Dependency mismatch/);
 await assert.rejects(checkDeps(process.cwd(),{packages:{[key]:{...item,name:'another-name'}}}),/Dependency mismatch/);
 await assert.rejects(checkDeps(process.cwd(),{packages:{'':{dependencies:{missing:'1'}}}}),/Missing direct dependency/);
});
test('1.56 offline package copies only production files, verifies content and detects a changed file',async()=>{
 const tmp=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'portable-'));
 const root=join(tmp,'release'),dest=join(tmp,'portable');
 const version='1.56.0',name='minecraft-blockbench-mcp',dep={name:'sample',version:'1.0.0'};
 const lock={version,packages:{'':{name,version,dependencies:{sample:dep.version}},'node_modules/sample':dep,'node_modules/dev':{dev:true}}};
 const sha=str=>createHash('sha256').update(str).digest('hex');
 for(const d of ['scripts','dist','relay','node_modules/sample','node_modules/dev'])await mkdir(join(root,d),{recursive:true});
 const contents={'scripts/doctor.mjs':'','relay/cli.mjs':'','package.json':JSON.stringify({name,version}),'package-lock.json':JSON.stringify(lock),
 'dist/minecraft_blockbench_mcp.js':'demo','dist/SHA256SUMS':sha('demo')+'  minecraft_blockbench_mcp.js'};
 const files=[];
 for(const [path,data] of Object.entries(contents)){
  await writeFile(join(root,path),data);
  files.push({path,bytes:Buffer.byteLength(data),sha256:sha(data)});
 }
 await writeFile(join(root,'manifest.json'),JSON.stringify({version,files}));
 await writeFile(join(root,'node_modules/sample/package.json'),JSON.stringify(dep));
 await writeFile(join(root,'node_modules/sample/LICENSE'),'test');
 await writeFile(join(root,'node_modules/dev/not-in-package'),'test');
 const result=await packOffline(root,dest);
 assert.equal(result.runtimeFiles,2);
 assert((await verifyTree(dest)).portable);
 assert.deepEqual(await readdir(join(dest,'node_modules')),['sample']);
 await assert.rejects(packOffline(dest,join(tmp,'two')),/Already portable/);
 await writeFile(join(dest,'node_modules/sample/LICENSE'),'?');
 await assert.rejects(verifyTree(dest),/checksum mismatch/);
});

import {planEdit,verifyEditIndex,writeEditVolumes} from '../src/converters/ysm/edit-volumes.mjs';
import {singleEdit} from '../src/converters/ysm/export.mjs';
const bigEdit=()=>({
 ysm_archive:{version:1},animation_controllers:[{name:'all'}],
 animations:[['idle',2000],['walk',5000],['long',134307],['long',105000],['run',1500],['huge',240000]].map(([name,keys],i)=>({
  name,uuid:'u'+i,animators:{bone:{keyframes:Array(keys)}}}))
});
test('1.56 large projects keep each complete animation in exactly one indexed editing volume',async()=>{
 const model=bigEdit(),saved=new Map();
 assert.equal(planEdit({animations:[]}),null);
 assert.equal(planEdit({animations:model.animations.slice(0,2)}),null);
 const write=async(path,project)=>saved.set(path,project);
 const plan=await writeEditVolumes(model,'OPEN.bbmodel',1,50000,write,{measure:()=>100,remaining:1e7});
 assert.equal(plan.open,'EDIT.bbmodel');assert.equal(plan.deferred,0);
 assert.deepEqual(saved.get(plan.open).animations.map(a=>a.name),['idle','walk','run']);
 assert.equal(saved.get(plan.open).ysm_archive,model.ysm_archive);
 assert.equal(plan.volumes.filter(p=>p.oversize).length,1);
 assert.equal(plan.keys,487807);assert.equal(plan.controllers,1);
 assert.equal(plan.clips.length,model.animations.length);
 const paths=new Set(['OPEN.bbmodel',...saved.keys()]);
 const index={schema:1,models:[plan]};
 assert.equal(verifyEditIndex(index,paths),plan.open);
 assert.equal(plan.volumes.reduce((n,p)=>n+p.clips,0),model.animations.length);
 for(const row of plan.clips){
  const project=saved.get(row.file);
  assert.equal(project.animation_controllers,undefined);
  assert.equal(project.animations.find(a=>a.uuid===row.uuid),model.animations[row.index]);
  if(row.file!==plan.open)assert.equal(project.ysm_archive,undefined);
 }
 assert.equal(model.animation_controllers.length,1);
 paths.delete(plan.volumes[1].file);assert.throws(()=>verifyEditIndex(index,paths),/volume/);
 paths.add(plan.volumes[1].file);plan.clips[3].keys++;assert.throws(()=>verifyEditIndex(index,paths),/counts/);
});
test('1.56 automatic edit copies have a disk budget and explicitly defer remaining clips',async()=>{
 const saved=[];
 const plan=await writeEditVolumes(bigEdit(),'models/arms.bbmodel',2,2000,async path=>saved.push(path),{measure:()=>100,remaining:11000});
 assert.deepEqual(saved,['edits/model-2/part-01.bbmodel']);
 assert.equal(plan.deferred,3);assert.equal(plan.clips.filter(c=>!c.file).length,3);
 assert.equal(verifyEditIndex({schema:1,models:[plan]},new Set([plan.full,...saved])),'OPEN.bbmodel');
});
test('1.56 select a clip by unique UUID without touching the archive or overwriting prior work',async()=>{
 const root=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'one-edit-')),file=join(root,'demo.ysm');
 await writeFile(file,createYsmFixture());
 const r=await exportYsm(file,root),original=join(r.output,'OPEN.bbmodel'),copy=join(root,'one.bbmodel');
 const before=await readFile(original,'utf8'),model=JSON.parse(before);
 await singleEdit(original,model.animations[0].uuid,copy);
 const edited=JSON.parse(await readFile(copy,'utf8'));
 assert.deepEqual(edited.animations,[model.animations[0]]);
 assert.deepEqual(edited.outliner,model.outliner);
 assert.equal(edited.ysm_archive,undefined);
 assert.equal(await readFile(original,'utf8'),before);
 await assert.rejects(singleEdit(original,model.animations[0].uuid,copy),/EEXIST/);
 await assert.rejects(singleEdit(copy,model.animations[0].uuid,join(root,'second.bbmodel')),/original/);
 await assert.rejects(singleEdit(original,'absent',join(root,'second.bbmodel')),/unique/);
});
test('1.56 compact volume lookup reads a verified index and rejects an edited copy',async()=>{
 const inbox=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'clip-page-')),output='hero-export-abcdef',root=join(inbox,output);
 await mkdir(root);
 const doc=JSON.stringify({schema:1,models:[{full:'OPEN.bbmodel',clips:[{name:'walk',uuid:'id',index:0,file:'EDIT.bbmodel',keys:9}]}]});
 const entry={path:'edit-index.json',bytes:Buffer.byteLength(doc),sha256:createHash('sha256').update(doc).digest('hex')};
 await writeFile(join(root,entry.path),doc);
 await writeFile(join(root,'recovery-report.json'),JSON.stringify({manifest:[entry],sourceRoundTrip:true,archiveField:'ysm_archive',editing:{index:entry.path}}));
 const read=page=>callYsm('mc_ysm_export',{page:{output,section:'clips',...page}},inbox);
 assert.equal(content(await read({clip:'walk'})).rows[0].file,'EDIT.bbmodel');
 assert.equal(content(await read({clip:'id'})).total,1);
 assert.equal(content(await read({clip:'unknown'})).total,0);
 assert((await read({section:'physics',clip:'walk'})).isError);
 await writeFile(join(root,entry.path),doc.replace('walk','swim'));
 assert((await read({clip:'swim'})).isError);
});

test('1.56 the bundled capture adapter frames a dense avatar without variadic vertex arrays',async()=>{
 const {pathToFileURL}=await import('node:url');
 const {framingPreset}=await import(pathToFileURL(join(process.env.BLOCKBENCH_TEST_DIR,'framing.mjs')));
 const saved=globalThis.Cube;
 let updates=0;
 const position={count:24,getX:i=>i%2?-2:2,getY:i=>i%2?-4:4,getZ:i=>i%2?3:-3};
 const cube={parent:'root',visibility:true,mesh:{visible:true,parent:null,geometry:{attributes:{position}},
  matrixWorld:{elements:[1,0,0,0,0,1,0,0,0,0,1,0,7,8,9,1]},updateWorldMatrix(){updates++;}}};
 try{
  globalThis.Cube={all:Array(22443).fill(cube)};
  const {span,preset}=framingPreset('iso');
  assert.deepEqual(preset.target,[7,8,9]);assert.equal(updates,22443);
  assert(Math.abs(span-2.3*Math.hypot(2,4,3))<1e-8);
  globalThis.Cube={all:[]};assert.deepEqual(framingPreset('south').preset.target,[0,0,0]);
 }finally{if(saved===undefined)delete globalThis.Cube;else globalThis.Cube=saved;}
});
