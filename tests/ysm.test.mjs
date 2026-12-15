import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {identifyYsm,recoverYsm,extractYsm,repackYsm} from '../src/converters/ysm/index.mjs';
import {convertAssets} from '../src/converters/ysm/model.mjs';
import {callYsm} from '../relay/ysm-tools.mjs';
import {createYsmFixture} from '../scripts/ysm-fixture.mjs';
const json=(path,value)=>({path,data:Buffer.from(JSON.stringify(value)).toString('base64')});
function assets(){
 const cube={origin:[1,2,3],size:[2,3,4],uv:{north:{uv:[1,2],uv_size:[3,4]},up:{uv:[2,3],uv_size:[4,5]}}};
 const bone={name:'body',pivot:[2,3,4],rotation:[10,20,30],cubes:[cube]};
 const geometry={description:{identifier:'geometry.test',texture_width:16,texture_height:16},bones:[bone]};
 const tracks={rotation:{'0':[10,20,30],'1':{pre:[0,0,0],post:[1,2,3],lerp_mode:'catmullrom'}},scale:[1,2,3]};
 return [json('main.json',{'minecraft:geometry':[geometry]}),json('main.animation.json',{animations:{idle:{animation_length:1,loop:true,bones:{body:tracks}}}}),{path:'normal.png',data:'iVBORw0KGgo='}];
}
test('YSM geometry restores reflected X, face UV and disabled faces without mutating source',()=>{
 const input=assets(),before=JSON.stringify(input);const r=convertAssets(input);const m=r.models[0].model;
 assert.deepEqual(m.outliner[0].origin,[-2,3,4]);assert.deepEqual(m.outliner[0].rotation,[-10,-20,30]);assert.deepEqual(m.elements[0].from,[-3,2,3]);
 assert.deepEqual(m.elements[0].faces.north.uv,[1,2,4,6]);assert.deepEqual(m.elements[0].faces.up.uv,[6,8,2,3]);assert.equal(m.elements[0].faces.south.texture,null);assert.equal(JSON.stringify(input),before);
});
test('YSM animation retains pre/post, interpolation and independent scale',()=>{
 const m=convertAssets(assets()).models[0].model;const a=m.animations[0];const k=Object.values(a.animators)[0].keyframes;
 assert.equal(a.loop,'loop');assert.deepEqual(k[0].data_points,[{x:10,y:20,z:30}]);assert.equal(k[1].data_points.length,2);assert.equal(k[1].interpolation,'catmullrom');assert.deepEqual(k[2].data_points,[{x:1,y:2,z:3}]);
});
test('YSM malformed hierarchy and ambiguous texture selection fail explicitly',()=>{
 const files=assets();const j=JSON.parse(Buffer.from(files[0].data,'base64'));j['minecraft:geometry'][0].bones[0].parent='body';files[0]=json('main.json',j);assert.throws(()=>convertAssets(files),/Cyclic/);assert.throws(()=>convertAssets(assets(),{texture:'absent.png'}),/not found/);
});
test('YSM malformed inputs terminate and tool errors are valid without an editor',async()=>{
 assert.equal(identifyYsm(Buffer.from('efbbbf595347500d','hex')).format,'BOM-v3');
 await assert.rejects(recoverYsm(Buffer.from('not a YSM file')),/read output: Parser failed/);
 assert.equal((await callYsm('mc_ysm_recover',{data:'@@'})).isError,true);
 const result=await callYsm('mc_ysm_inspect',{data:Buffer.from('5953475000000002','hex').toString('base64')});assert(!result.isError);assert.equal(JSON.parse(result.content[0].text).containerVersion,2);
});

test('a valid original fixture traverses WASM, extraction and model conversion',async()=>{
 const bytes=createYsmFixture(),r=await recoverYsm(bytes),model=r.models[0].model;
 assert.equal(r.assets.length,3);assert.equal(r.models.length,1);
 assert.equal(model.elements.length,1);assert.equal(model.textures.length,1);
 assert.equal(model.animations.length,1);assert.equal(model.animations[0].name,'idle');
 assert.equal(Object.values(model.animations[0].animators)[0].keyframes.length,2);
 assert.equal(Object.values(model.animations[0].animators)[0].keyframes[1].data_points[0].y,15);
 assert.equal(r.report.input.containerVersion,1);
 const manifest=JSON.parse(readFileSync(new URL('../vendor/ysmparser/provenance.json',import.meta.url),'utf8'));
 assert.equal(r.report.parser,`OpenYSM/YSMParser ${manifest.version}`);
 assert.equal(r.report.clientVerified,false);assert.equal(r.report.lossless,false);
 const tool=await callYsm('mc_ysm_recover',{data:bytes.toString('base64')});
 assert(!tool.isError,tool.content[0].text);assert.equal(JSON.parse(tool.content[0].text).models.length,1);
});

test('writer reopens V2 and V1 containers and verifies every extracted byte',async()=>{
 const bytes=createYsmFixture();
 const v2=await repackYsm(bytes,'v2');
 assert.equal(identifyYsm(v2).containerVersion,2);
 const v1=await repackYsm(v2,'v1');
 assert.equal(identifyYsm(v1).containerVersion,1);
 const assets=async input=>Object.fromEntries((await extractYsm(input)).map(f=>[f.path,f.data]));
 assert.deepEqual(await assets(v2),await assets(bytes));
 assert.deepEqual(await assets(v1),await assets(bytes));
 await assert.rejects(repackYsm(bytes,'blockbench'),/Expected v1/);
});

test('V3 writer rejects missing geometry or changed paths but verifies a canonical V3',async()=>{
 const project=createYsmFixture({arm:true});
 await assert.rejects(repackYsm(createYsmFixture(),'v3'),/Writer did not produce/);
 await assert.rejects(repackYsm(project,'v3'),/paths or contents changed/);
 // Construct a synthetic V3 entirely in memory, without shipping a model.
 const {parse}=await import('../src/converters/ysm/parse.mjs');
 const v3=await parse(project,'v3');
 const output=await repackYsm(v3,'v3');
 assert.equal(identifyYsm(output).format,'BOM-v3');
 assert.deepEqual(await extractYsm(output),await extractYsm(v3));
});

test('repack CLI never overwrites an existing file or emits a rejected container',async t=>{
 const {mkdtempSync,rmSync,writeFileSync,existsSync}=await import('node:fs');
 const {join}=await import('node:path');
 const {tmpdir}=await import('node:os');
 const {spawnSync}=await import('node:child_process');
 const {fileURLToPath}=await import('node:url');
 const dir=mkdtempSync(join(tmpdir(),'ysm-writer-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const input=join(dir,'input.ysm'),out=join(dir,'test.ysm'),bytes=createYsmFixture();
 writeFileSync(input,bytes);
 const run=fmt=>spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/ysm-export.mjs',import.meta.url)),'--repack',fmt,input,out],{encoding:'utf8'});
 assert.equal(run('v3').status,1);assert(!existsSync(out));
 const r=run('v2');assert.equal(r.status,0,r.stderr);
 assert.equal(JSON.parse(r.stdout).assetsVerified,true);
 const result=readFileSync(out);assert.equal(identifyYsm(result).containerVersion,2);
 assert.equal(run('v1').status,1);
 assert.deepEqual(readFileSync(out),result);assert.deepEqual(readFileSync(input),bytes);
});

test('YSM parser artifacts match the pinned build manifest',()=>{
 const base=new URL('../vendor/ysmparser/',import.meta.url);const manifest=JSON.parse(readFileSync(new URL('provenance.json',base),'utf8'));
 for(const [name,hash] of Object.entries(manifest.files))assert.equal(createHash('sha256').update(readFileSync(new URL(name,base))).digest('hex'),hash);
});


test('spec-2 bindings isolate projectile animation and texture from player',()=>{
 const files=assets();const geometry=JSON.parse(Buffer.from(files[0].data,'base64'));files.push(json('arrow.json',geometry));
 files.push(json('ysm.json',{files:{player:{model:{main:'main.json'},animation:{main:'main.animation.json'},texture:[{uv:'normal.png'}]},projectiles:{arrow:{model:'arrow.json',animation:'arrow.animation.json',texture:'arrow.png'}}}}));
 files.push(json('arrow.animation.json',{animations:{spin:{bones:{body:{rotation:[0,1,0]}}}}}));files.push({path:'arrow.png',data:'iVBORw0KGgo='});
 const r=convertAssets(files);const arrow=r.models.find(m=>m.filename==='arrow_0.bbmodel').model;
 assert.deepEqual(arrow.animations.map(a=>a.name),['spin']);assert.equal(arrow.textures[0].name,'arrow.png');assert.equal(r.report.bindings.find(b=>b.model==='arrow.json').role,'arrow');
});

test('direct files.arrow bindings keep foreign player animations out of the projectile',()=>{
 const files=assets(),geometry=JSON.parse(Buffer.from(files[0].data,'base64'));
 files.push(json('arrow.json',geometry),{path:'arrow.png',data:'iVBORw0KGgo='});
 files.push(json('ysm.json',{spec:2,files:{player:{model:{main:'main.json'},animation:{main:'main.animation.json'},texture:[{uv:'normal.png'}]},
  arrow:{model:'arrow.json',animation:'arrow.animation.json',texture:{uv:'arrow.png'}}}}));
 files.push(json('arrow.animation.json',{animations:{arrow_idle:{animation_length:1,bones:{body:{rotation:[0,1,0]}}}}}));
 const result=convertAssets(files),arrow=result.models.find(m=>m.filename==='arrow_0.bbmodel').model;
 assert.deepEqual(arrow.animations.map(a=>a.name),['arrow_idle']);
 assert.equal(arrow.textures[0].name,'arrow.png');
 assert.equal(result.report.bindings.find(b=>b.model==='arrow.json').source,'ysm.json/files/arrow');
 assert.deepEqual(result.models.find(m=>m.filename==='main_0.bbmodel').model.animations.map(a=>a.name),['idle']);
});

test('negative sizes retain directed bounds rather than aborting or silently taking absolute size',()=>{
 const files=assets();const j=JSON.parse(Buffer.from(files[0].data,'base64'));j['minecraft:geometry'][0].bones[0].cubes[0].size=[2,-3,4];files[0]=json('main.json',j);
 const r=convertAssets(files);const cube=r.models[0].model.elements[0];assert.equal(cube.to[1]-cube.from[1],-3);assert(r.report.issues.some(i=>i.includes('negative cube size')));
});

test('sound particle and timeline events survive recovery without claiming playback',()=>{
 const files=assets();files[1]=json('main.animation.json',{animations:{events:{sound_effects:{'0.2':{effect:'bell'}},particle_effects:{'0.3':{effect:'spark',locator:'hand',pre_effect_script:'v.a=1;'}},timeline:{'0.4':['v.b=1;','v.c=2;']}}}});
 const r=convertAssets(files);const keyframes=r.models[0].model.animations[0].animators.effects.keyframes;
 assert.deepEqual(keyframes.map(k=>k.channel),['sound','particle','timeline']);assert.equal(keyframes[1].data_points[0].script,'v.a=1;');assert.equal(keyframes[2].data_points[0].script,'v.b=1;\nv.c=2;');assert.equal(r.report.molangEvaluated,false);
});


test('texture pixel dimensions remain separate from geometry UV dimensions',()=>{
 const files=assets();const header=Buffer.alloc(24);Buffer.from('89504e470d0a1a0a','hex').copy(header);header.write('IHDR',12);header.writeUInt32BE(128,16);header.writeUInt32BE(64,20);files[2].data=header.toString('base64');
 const m=convertAssets(files).models[0].model;assert.equal(m.textures[0].width,128);assert.equal(m.textures[0].height,64);assert.equal(m.textures[0].uv_width,16);assert.equal(m.resolution.width,16);
});

test('offline YSM summary and indexed handoff avoid returning unrelated asset data',async()=>{
 const data=createYsmFixture().toString('base64');
 const call=async args=>callYsm('mc_ysm_recover',{data,...args});
 const summary=JSON.parse((await call({output:'summary'})).content[0].text);
 assert(!summary.assets&&!summary.models);assert.equal(summary.report.assetsOmitted,3);
 assert.equal(summary.report.lossless,false);
 for(const args of [{output:'model',model_index:30},{model_index:0},{output:'other'}])assert((await call(args)).isError);
 const {model}=JSON.parse((await call({output:'model',model_index:0})).content[0].text);
 assert.equal(model.meta.model_format,'bedrock');assert.equal(model.textures[0].namespace,'');
 const {runtime,content}=await import('./helpers.mjs');
 const r=runtime.createRuntime(),run=args=>r.call('mc_prepare_variants',{model,...args});
 assert((await run({})).isError);
 const preview=content(await run({name:'sample'}));
 assert.equal(preview.variants.length,2);assert(preview.variants.every(v=>!v.model));
 for(const target of ['bettermodel','modelengine']){
   const result=content(await run({name:'sample',target,brief:false}));
   assert.equal(result.handoff.controllersConverted,false);assert.equal(result.runtimeVerified,false);
   assert.equal(result.variants.length,1);const v=result.variants[0];
   assert.equal(v.model.meta.model_format,'free');assert.equal(v.target,target);
   assert.deepEqual(v.model.animations,model.animations);assert.deepEqual(v.model.outliner,model.outliner);
 }
 assert.equal(model.meta.model_format,'bedrock');
});

test('1.35: offline folder recovery with SHA-256 asset manifest',async t=>{
  const fs=await import('node:fs/promises');
  const {join}=await import('node:path');
  const {tmpdir}=await import('node:os');
  const {fromFolder}=await import('../src/converters/ysm/folder.mjs');
  const dir=await fs.mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR??tmpdir(),'assets-'));
  const original=assets();
  for(const f of original){
    const path=join(dir,f.path);
    await fs.mkdir(join(path,'..'),{recursive:true});
    await fs.writeFile(path,Buffer.from(f.data,'base64'),{flag:'wx'});
  }
  const result=await fromFolder(dir);
  assert.equal(result.models.length,convertAssets(original).models.length);
  assert.deepEqual(result.models,convertAssets(original).models);
  assert.equal(result.report.input.manifest.length,original.length);
  assert(result.report.input.manifest.every(f=>/^[a-f0-9]{64}$/.test(f.sha256)));
  assert(!result.report.lossless);
});

test('4.10 Bedrock migration happens once: knees, travel, expressions and pre/post retain source signs',()=>{
 const files=assets();
 const tracks={
   position:[4,-8,12],
   rotation:{'0':[10,-22,33],'0.25':{pre:['q.foo','-q.bar',-2],post:[33.23,4,0]}},
   scale:1.1
 };
 files[1]=json('main.animation.json',{animations:{walk:{bones:{body:tracks}}}});
 const m=convertAssets(files).models[0].model;
 assert.equal(m.meta.format_version,'4.10');
 assert.deepEqual(m.outliner[0].rotation,[-10,-20,30]);
 const keys=Object.values(m.animations[0].animators)[0].keyframes;
 assert.deepEqual(keys.map(k=>k.data_points),[
  [{x:4,y:-8,z:12}],[{x:10,y:-22,z:33}],
  [{x:'q.foo',y:'-q.bar',z:-2},{x:33.23,y:4,z:0}],
  [{x:1.1,y:1.1,z:1.1}]
 ]);
});

test('Controller states resolve forward transitions, animation IDs and effects without evaluating scripts',()=>{
 const files=assets();
 const state={animations:[{idle:'v.blend'}],transitions:[{next:'q.test'}],
   sound_effects:[{effect:'step'}],particle_effects:[{effect:'smoke',locator:'hand',bind_to_actor:false}],
   on_entry:['v.a=1;','v.b=2;']};
 files.push(json('controller.json',{animation_controllers:{demo:{states:{default:state,next:{animations:['missing']}}}}}));
 const {models,report}=convertAssets(files),m=models[0].model,c=m.animation_controllers[0],s=c.states[0];
 assert.equal(s.animations[0].animation,m.animations[0].uuid);
 assert.equal(c.initial_state,s.uuid);assert.equal(s.transitions[0].target,c.states[1].uuid);
 assert.equal(s.sounds[0].effect,'step');assert.equal(s.particles[0].bind_to_actor,false);
 assert.equal(s.on_entry,'v.a=1;\nv.b=2;');
 assert.equal(report.controllerRuntimeVerified,false);
 assert(report.issues.some(t=>t.includes('ambiguous animation missing')));
 assert.deepEqual(convertAssets(files).models,models);
});

test('one-click export: offline inbox, original restoration, independent checksum and write protection',async()=>{
 const fs=await import('node:fs/promises'),{join}=await import('node:path');
 const {restoreOriginal}=await import('../src/converters/ysm/export.mjs');
 const folder=await fs.mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'inbox-'));
 const bytes=createYsmFixture();
 await fs.writeFile(join(folder,'demo.ysm'),bytes);
 assert((await callYsm('mc_ysm_export',{})).isError);
 assert((await callYsm('mc_ysm_export',{file:'../demo.ysm'},folder)).isError);
 const call=async()=>JSON.parse((await callYsm('mc_ysm_export',{},folder)).content[0].text);
 const a=await call(),b=await call();
 assert.notEqual(a.output,b.output);assert(a.verifiedSource);assert(!a.lossless);
 const dir=join(folder,a.output),model=join(dir,a.open),copy=join(dir,'restored.ysm');
 await restoreOriginal(model,copy);assert.deepEqual(await fs.readFile(copy),bytes);
 await assert.rejects(restoreOriginal(model,copy),/EEXIST/);
 const report=JSON.parse(await fs.readFile(join(dir,'recovery-report.json')));
 for(const {path,sha256} of report.manifest)
   assert.equal(createHash('sha256').update(await fs.readFile(join(dir,path))).digest('hex'),sha256);
 const broken=JSON.parse(await fs.readFile(model));broken.ysm_archive.data='AAAA';
 const bad=join(dir,'bad.bbmodel');await fs.writeFile(bad,JSON.stringify(broken));
 await assert.rejects(restoreOriginal(bad,join(dir,'bad.ysm')),/checksum/);
});

test('count unique particle types independent of duplicate references, controllers and timeline lines',async()=>{
 const {inventory,byEffects}=await import('../src/converters/ysm/metrics.mjs');
 const result=inventory([json('fx.json',{animations:{test:{particle_effects:{0:[{effect:'a'},{effect:'b'}],2:'a'},timeline:{0:['q.x','q.y']}}},
   animation_controllers:{demo:{states:{start:{particle_effects:[{effect:'c'}]}}}}})]);
 assert.equal(result.particles,4);assert.equal(result.particleTypes,3);assert.equal(result.timeline,2);
 assert(byEffects(result,{...result,particleTypes:2,particles:5})<0);
});

test('YSM JSON with comments and trailing commas preserves strings; timeline counts ignore quoted calls',async()=>{
 const {assetJson}=await import('../src/converters/ysm/json.mjs');
 const {particleCalls}=await import('../src/converters/ysm/particles.mjs');
 const {inventory}=await import('../src/converters/ysm/metrics.mjs');
 assert.equal(assetJson(Buffer.from('{"tips":"one\ntwo","x":1}').toString('base64')).tips,'one\ntwo');
 const text='{"url":"https://a.example/x,}",/* text */"a":[1,2,],// comment\n}';
 assert.deepEqual(assetJson(Buffer.from(text).toString('base64')),{url:'https://a.example/x,}',a:[1,2]});
 const script="v.name='ysm.particle(1)'; // ysm.particle('test')\nysm.particle('firework', -1e-1,0,3, 0,0,0);ysm.particle('mist',v.y,1,2);";
 const points=particleCalls(script);
 assert.equal(points.length,2);assert.deepEqual(points[0].position,[-.1,0,3]);assert.equal(points[1].position,null);
 const r=inventory([json('fx.json',{animations:{walk:{timeline:{0:script}}}})]);
 assert.equal(r.totalParticles,2);assert.equal(r.particleTypes,2);assert.equal(r.literalPositions,1);
});

test('offline FX viewer does not splice animation names into executable markup',async()=>{
 const {fxPage}=await import('../src/converters/ysm/viewer.mjs');
 const html=fxPage([{channel:'timeline',uuid:'a',clip:'</script><img>',model:'main',time:1,
    points:[{script:"ysm.particle('water',0,1,2);"}]}]);
 assert.equal(html.match(/<\/script>/g).length,1);
 assert(html.includes('[1,0,1,2,"water"]'));
 assert(!html.includes('<img>'));
});

test('YSM coordinates: local arithmetic has precedence, missing values never become zero',async()=>{
 const {resolveParticles}=await import('../src/converters/ysm/expressions.mjs');
 const ctx={variables:new Map([['v.a',6],['q.n',3]])};
 const rows=resolveParticles("v.a=(1+2)*-3;v.b=variable.a / 2;ysm.particle('one',v.b,query.n+1,2*3+4);v.a=q.missing;ysm.particle('two',v.a,0,0);",ctx);
 assert.deepEqual(rows[0].position,[-4.5,4,10]);assert.equal(rows[0].kind,'context');
 assert.equal(rows[1].position,null);
 assert.deepEqual(resolveParticles("v.a=.25;ysm.particle('ok',-v.a,+2,2e-2);")[0].position,[-.25,2,.02]);
 assert.equal(ctx.variables.get('v.a'),6);
});
test('YSM pivot preview flags conditional spawns, reversed X and ambiguous references',async()=>{
 const {resolveParticles,restPivots}=await import('../src/converters/ysm/expressions.mjs');
 const pivots=restPivots([{name:'a',origin:[-4,2,1],children:[{name:'b',origin:[1,2,3]}]},{name:'b',origin:[2,3,4]}]);
 const s="v.ps=.5;q.g?ysm.particle('flame',ysm.bone_pivot_abs('a').x*v.ps,ysm.bone_pivot_abs('a').y,-2);";
 const [r]=resolveParticles(s,{pivots});
 assert.deepEqual(r.position,[2,2,-2]);assert.equal(r.kind,'pivot');assert(r.conditional);
 assert.equal(resolveParticles(s.replaceAll("'a'","'b'"),{pivots})[0].position,null);
});
test('YSM expressions reject side effects, overflows, invalid arithmetic, and stale variables',async()=>{
 const {resolveParticles,previewDefaults}=await import('../src/converters/ysm/expressions.mjs');
 for(const expr of ['1/0','1e999','Math.random(0,1)','globalThis.__ysm_bad=1','2**3','('.repeat(150)+'0'+')'.repeat(150)]){
  assert.equal(resolveParticles("ysm.particle('x',"+expr+",0,1);")[0].position,null);
 }
 assert.equal(globalThis.__ysm_bad,undefined);
 const vars=previewDefaults(["v.a=1;v.b=2;v.c=3;v.d='v.a=11;';","variable.a=1;v.b=3;v.c=q.speed;"]);
 assert.deepEqual([...vars],[['v.a',1]]);
 const [r]=resolveParticles("v.x=2;v.s=';v.x=5;';ysm.particle('a',v.x,0,0);");
 assert.equal(r.position[0],2);
});
test('offline viewer separates model defaults, computed values and estimates',async()=>{
 const {fxPage}=await import('../src/converters/ysm/viewer.mjs');
 const e=(model,script)=>({channel:'timeline',uuid:'same',clip:'walk',model,time:0,points:[{script}]});
 const counts={};
 const html=fxPage([e('main','v.a=2;'),e('main',"ysm.particle('a',v.a,2,3);"),e('other',"ysm.particle('a',v.a,2,3);"),e('other',"v.b=1;ysm.particle('b',0,v.b,4);")],new Map(),counts);
 assert.deepEqual(counts,{literal:0,computed:1,context:1,pivot:0,conditional:0,unknown:1,capped:0});
 assert(html.includes('id="estimate"'));
});

function splitFixture(){
 const files=assets();
 files.push(json('hand.json',{'minecraft:geometry':[{bones:[{name:'finger'}]}]}),
  json('arm.animation.json',{animations:{
    shared:{bones:{body:{rotation:[0,1,2]},finger:{position:[1,0,0]},unknown:{rotation:[1,2,3]}},timeline:{0:'v.fx=1;'}},
    idle:{bones:{body:{scale:0}}},onlyMain:{bones:{body:{scale:0}},blend_weight:0.2},
    wrongCase:{bones:{Body:{position:[0,1,2]}}}
  }}),
  json('ysm.json',{files:{player:{model:{main:'main.json',arm:'hand.json'},animation:{main:'main.animation.json',arm:'arm.animation.json'}}}}),
  json('c.json',{animation_controllers:{demo:{states:{default:{animations:['shared','onlyMain','idle','wait','ghost']}}}}}));
 return files;
}
test('split player uses exclusive exact matches, keeps cues once and never overrides the main rig',()=>{
 const files=splitFixture(),r=convertAssets(files);
 const [body,hand]=r.models.map(m=>m.model);
 assert.equal(r.report.repair.movedTracks,2);assert.equal(r.report.repair.movedKeys,2);
 assert.equal(body.animations.filter(a=>a.name==='idle').length,1);
 const extra=body.animations.find(a=>a.name==='shared');
 assert.deepEqual(Object.keys(extra.animators),[body.outliner[0].uuid]);
 assert.equal(hand.animations[0].animators.effects.keyframes.length,1);
 assert.equal(hand.animations[0].animators[hand.outliner[0].uuid].name,'finger');
 assert.equal(body.animations.find(a=>a.name==='onlyMain').blend_weight,'0.2');
 assert.equal(body.animation_controllers[0].states[0].animations[0].animation,extra.uuid);
 assert(!body.animations.some(a=>a.name==='wrongCase'));
 assert.equal(r.report.repair.remainingByFile[0].references,3);
 assert.deepEqual(convertAssets([...files].reverse()).models.find(m=>m.filename==='main_0.bbmodel').model,body);
});
test('unconfigured or ambiguous geometry is not a destination for arm tracks',()=>{
 const files=splitFixture();
 const m=JSON.parse(Buffer.from(files[0].data,'base64'));
 m['minecraft:geometry'].push(m['minecraft:geometry'][0]);
 files[0]=json('main.json',m);
 assert.equal(convertAssets(files).report.repair.movedTracks,0);
 assert.equal(convertAssets(files.filter(f=>f.path!=='ysm.json')).report.repair.movedTracks,0);
});
test('only explicit no-op controller targets survive empty animations; missing targets stay unbound',()=>{
 const files=splitFixture();
 files[1]=json('main.animation.json',{animations:{idle:{loop:true},wait:{loop:true},unused:{},ghost:{bones:{missing:{scale:1}}}}});
 const r=convertAssets(files),body=r.models[0].model;
 assert.deepEqual(r.report.repair.emptyClips.map(c=>c.name),['idle','wait']);
 assert(!body.animations.some(a=>a.name==='unused'));
 assert.equal(body.animation_controllers[0].states[0].animations.at(-1).animation,'');
});
test('controller curves normalize seconds to editor time; unknown conditions stop priority evaluation',async()=>{
 const {sampleController,blendAt}=await import('../src/converters/ysm/blend.mjs');
 const files=assets();files.push(json('c.json',{animation_controllers:{demo:{states:{
  default:{animations:[{idle:'v.weight'}],blend_transition:{0:1,'0.2':.25,'0.4':0},transitions:[{next:'v.x==1 && !q.done'},{next:'1'}]},
  next:{animations:['idle'],on_entry:['v.x=0;']}
 }}}}));
 const model=convertAssets(files).models[0].model,c=model.animation_controllers[0],s=c.states[0];
 assert.equal(s.blend_transition,.4);assert.equal(s.blend_transition_curve[.5],.25);
 assert.equal(blendAt(s,.1),.375);
 const run=(variables)=>sampleController(c,s,model.animations,{elapsed:.2,variables});
 const blocked=run([]);assert.equal(blocked.target,null);assert.equal(blocked.blocked.index,0);assert.equal(blocked.rows[0].weight,null);
 const r=run([{name:'v.x',value:1},{name:'q.done',value:0},{name:'v.weight',value:.5}]);
 assert.equal(r.target,'next');assert.equal(r.fraction,.75);assert.deepEqual(r.rows.map(r=>r.weight),[.125,.75]);assert(r.scriptsSkipped);
});
test('scalar evaluation is bounded and does not run scripts; trigonometry uses degrees',async()=>{
 const {scalar,resolveParticles}=await import('../src/converters/ysm/expressions.mjs');
 const vars=new Map([['q.anim_time',.5]]);
 assert.equal(scalar('math.abs(-2) * math.sin(query.anim_time*180)',vars),2);
 assert.equal(scalar('math.mod(5,2)==1 && 1+2*3>=7',vars),1);
 assert.equal(scalar('1;v.x=0',vars),null);assert.equal(scalar('q.unknown',vars),null);
 assert.equal(scalar('0/0',vars),null);assert.equal(scalar('math.random(1,2)',vars),null);
 assert.deepEqual(resolveParticles("ysm.particle('spark',math.sin(180*q.anim_time),0,0);",{variables:vars})[0].position,[1,0,0]);
});

test('absolute and relative YSM particles keep their spaces and motion tails separate',async()=>{
 const {resolveParticles}=await import('../src/converters/ysm/expressions.mjs');
 const {inventory}=await import('../src/converters/ysm/metrics.mjs');
 const s="v.life=10; ysm.abs_particle('smoke',1,2,3,math.clamp(9,0,2),0,0,0.1,0,v.life);ysm.particle('spark',1,2,3,0,0,0,0,5,v.unknown); // ysm.abs_particle('fake',1,2,3)";
 const rows=resolveParticles(s);
 assert.equal(rows.length,2);assert(rows[0].absolute);assert(!rows[1].absolute);
 assert.deepEqual(rows[0].motion,[2,0,0,.1,0,10]);assert(!rows[1].motion);
 assert.deepEqual(rows[1].position,[1,2,3]);
 const r=inventory([json('fx.json',{animations:{run:{timeline:{0:s}}}})]);
 assert.equal(r.totalParticles,2);assert.equal(r.absoluteParticles,1);
});
test('motion ages out, clamps sample fan-out and is reproducible across seeks',async()=>{
 const {particleAt}=await import('../src/converters/ysm/motion.mjs');
 const p=[1,2,3],m=[2,0,-1,.1,0,10];
 assert.deepEqual(particleAt(p,m,.5,1),[3,2,2]);
 assert.equal(particleAt(p,m,.51,1),null);
 const spread=[.1,.2,.3,.02,5000,1000];
 assert.equal(particleAt(p,spread,0,11,8),null);
 assert.equal(particleAt(p,spread,5.1,11,0),null);
 assert.deepEqual(particleAt(p,spread,.5,11,1),particleAt(p,spread,.5,11,1));
 assert.notDeepEqual(particleAt(p,spread,.5,11,1),particleAt(p,spread,.5,11,2));
});
test('offline viewer never merges coordinate spaces or inserts model code into HTML',async()=>{
 const {fxPage}=await import('../src/converters/ysm/viewer.mjs');
 const motion={},html=fxPage([{channel:'timeline',model:'main',uuid:'s',clip:'demo',time:1,points:[{script:
 "ysm.particle('fire',0,0,0,1,0,0,0.5,0,20);ysm.abs_particle('water',0,0,0,1,0,0,0.5,10,20);"}]}],new Map(),{},motion);
 assert.equal(motion.absolute,1);assert.equal(motion.scatter,1);assert.equal(motion.directed,1);
 assert.equal(html.match(/"name":"demo"/g).length,2);assert(!html.includes("ysm.particle("));
});
test('physical channel sampling is bounded, deterministic, rejects incomplete input and preserves all source axes',async()=>{
 const {bakePhysics}=await import('../src/converters/ysm/physics.mjs');
 const key=(x,time=0)=>({channel:'rotation',time,data_points:[{x,y:0,z:-1}]});
 const track=(name,...frames)=>({type:'bone',name,keyframes:frames});
 const clips=[{name:'test',length:1,animators:{
   a:track('one',key("math.clamp(ysm.first_order('a',q.anim_time*20,0.4),0,30)")),
   b:track('two',key("ysm.second_order('b',ysm.head_yaw,2,0.4,0)")),
   c:track('multi',key("ysm.first_order('a',0,0.5)"),key(0,1)),
   d:track('bad',key("ysm.first_order('a',unsafe(),1)"))
 }}];
 const before=JSON.stringify(clips),partial=bakePhysics(clips);
 assert.equal(partial.stats.baked,2);assert.equal(partial.stats.unresolved,2);assert.equal(partial.stats.multiKey,1);
 const opt={variables:[{name:'ysm.head_yaw',value:0,end:30}]},full=bakePhysics(clips,opt);
 assert.equal(full.stats.baked,3);assert.equal(full.stats.keys,63);
 const b=Object.values(full.document.animations)[0].bones;
 assert.deepEqual(b.one.rotation[0],[0,0,-1]);
 assert(b.one.rotation[1][0]>0&&b.one.rotation[1][0]<20);
 assert(b.two.rotation[1][0]>0);assert.equal(JSON.stringify(clips),before);
 assert.deepEqual(bakePhysics(clips,opt),full);assert.equal(bakePhysics(clips,{budget:10}).stats.capped,4);
});
test('unmatched bone diagnosis does not auto-bind a case mismatch or cross-projectile candidate',async()=>{
 const {surveyBindings}=await import('../src/converters/ysm/diagnostics.mjs');
 const group=(source,name)=>({filename:source,model:{ysm_recovery:{source},outliner:[{name}]}});
 const bones=['tail','other','absent'].map(name=>({name,count:1}));
 assert.deepEqual(surveyBindings([group('a','Tail'),group('b','other')],{remainingByFile:[{model:'a',bones}]}),
  {caseOnly:1,otherRig:1,absent:1,ambiguous:0});
 assert.equal(bones[0].candidates[0].name,'Tail');
});

test('multi-key solver preserves sorted knots, discontinuities and external ramp isolation',async()=>{
 const {bakePhysics,drivePhysics,validateInputs}=await import('../src/converters/ysm/physics.mjs');
 const key=(time,...xs)=>({channel:'rotation',interpolation:'linear',time,data_points:xs.map(x=>({x,y:0,z:0}))});
 const clips=[{name:'walk',length:1,animators:{a:{type:'bone',name:'head',keyframes:[key(1,20),
  key(0,"ysm.first_order('pitch',ysm.head_pitch,0)"),key(.375,3,7)]}}}];
 const raw=JSON.stringify(clips),base=bakePhysics(clips);
 assert.equal(base.stats.unresolved,1);
 const drive=drivePhysics(clips,base,[{name:'ysm.head_pitch',value:10,end:20}]);
 assert.equal(drive.stats.multiBaked,1);
 const curve=drive.document.animations['animation.ysm_drive.0'].bones.head.rotation;
 assert.deepEqual(curve[0],[10,0,0]);assert.deepEqual(curve[1],[20,0,0]);
 assert.deepEqual(curve[.375],{pre:[3,0,0],post:[7,0,0]});
 assert.equal(JSON.stringify(clips),raw);
 assert.throws(()=>validateInputs([{name:'q.anim_time',value:0}]));
 assert.throws(()=>validateInputs([{name:'v.x',value:0},{name:'V.x',value:2}]));
 assert.throws(()=>validateInputs([{name:'ysm.head_pitch',value:Infinity}]));
});
test('demo does not duplicate source-only curves; mixed interpolation keeps boundaries',async()=>{
 const {bakePhysics,drivePhysics}=await import('../src/converters/ysm/physics.mjs');
 const {interpolate,ordered,editorTime}=await import('../src/converters/ysm/curve.mjs');
 const keys=[0,.24,.48,.72].map((time,i)=>({time,interpolation:'catmullrom',channel:'rotation',
  data_points:[{x:i*i,y:0,z:"ysm.first_order('time',q.anim_time,0.4)"}]}));
 assert.equal(editorTime(keys,.2408),.24);assert.equal(editorTime(keys,.241),.241);
 assert.equal(interpolate(keys,.36,p=>[p.x])[0],2.25);
 assert.equal(ordered([keys[0],keys[0]]),null);
 const clips=[{name:'leg',length:1,animators:{leg:{type:'bone',name:'leg',keyframes:keys}}}];
 const src=bakePhysics(clips);
 assert.equal(src.stats.multiBaked,1);assert.equal(drivePhysics(clips,src).stats.baked,0);
 assert.equal(src.document.animations['animation.ysm_preview.0'].bones.leg.rotation[.24][0],1);
});
test('pose sampler composes parent rotation, scale and child translation and rejects unknowns',async()=>{
 const {pivotSampler}=await import('../src/converters/ysm/pose.mjs');
 const child={name:'tip',uuid:'b',origin:[2,0,0],children:[]};
 const root={name:'root',uuid:'a',origin:[0,0,0],rotation:[0,0,90],children:[child]};
 const key=(channel,time,x,y=0,z=0)=>({channel,time,data_points:[{x,y,z}]});
 const clip={uuid:'c',animators:{a:{keyframes:[key('scale',0,2,1,1)]},
  b:{keyframes:[key('position',0,0),key('position',1,-2)]}}};
 const sample=pivotSampler([root],[clip]);
 assert(Math.abs(sample('c',.5,new Map()).get('tip')[1]-6)<1e-7);
 assert.equal(sample('bad',.5,new Map()).get('tip'),null);
 assert.equal(pivotSampler([root,{...child}],[clip])('c',0,new Map()).get('tip'),null);
 clip.animators.b.keyframes[0].data_points[0].x='q.missing';
 assert.equal(sample('c',0,new Map()).get('tip'),null);
});
test('viewer samples the emitter at event time, labels static fallbacks and leaves cues intact',async()=>{
 const {fxPage}=await import('../src/converters/ysm/viewer.mjs');
 const events=[{uuid:'a',clip:'fx',model:'main',time:.1,channel:'timeline',
 points:[{script:"ysm.particle('spark',ysm.bone_pivot_abs('Tip').x,0,0);"}]}];
 const old=JSON.stringify(events),motion={},rest=new Map([['main',new Map([['Tip',[0,0,0]]])]]);
 const html=fxPage(events,rest,{},motion,new Map([['main',(_,t)=>new Map([['Tip',[t*10,0,0]]])]]));
 assert.equal(motion.poseChanged,1);assert.equal(motion.poseResolved,1);assert(html.includes('id="follow"'));
 fxPage(events,rest,{},motion);assert.equal(motion.poseFallback,1);assert.equal(JSON.stringify(events),old);
});
test('inbox accepts bounded custom inputs and distinguishes disabled, custom and demo modes',async()=>{
 const fs=await import('node:fs/promises'),{join}=await import('node:path');
 const dir=await fs.mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'drive-'));
 await fs.writeFile(join(dir,'a.ysm'),createYsmFixture());
 const run=args=>callYsm('mc_ysm_export',args,dir);
 assert((await run({variables:[{name:'q.anim_time',value:3}]})).isError);
 assert.equal((await fs.readdir(dir)).length,1);
 for(const [args,mode] of [[{},'example'],[{variables:[]},'off'],[{variables:[{name:'v.x',value:1,end:2}]},'custom']]){
  const r=await run(args);assert(!r.isError);assert.equal(JSON.parse(r.content[0].text).driveMode,mode);
 }
});
