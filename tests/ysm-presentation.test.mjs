import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {modelBinding} from '../src/converters/ysm/bindings.mjs';
import {sceneFor,framePalette} from '../src/converters/ysm/scene.mjs';
import {actorBoxes,actorBounds,cubePoints,textureCoverage,frameChoice} from '../src/converters/ysm/framing.mjs';
import {previewModel,reviewKeys} from '../src/converters/ysm/preview-model.mjs';
import {playbackFor,planPlayback} from '../src/converters/ysm/playback.mjs';
import {interpolate} from '../src/converters/ysm/curve.mjs';
import {fxPage} from '../src/converters/ysm/viewer.mjs';

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const asset=c=>({path:'ysm.json',data:Buffer.from(JSON.stringify(c)).toString('base64')});
const identity=[0,0,0];
const scale=(v,time=0)=>({time,channel:'scale',data_points:[{x:v,y:v,z:v}]});
const anim=(name,...keys)=>({name,uuid:name,length:1,loop:'loop',animators:keys.length?{panel:{name:'panel',keyframes:keys}}:{}});
function fixture(){
 const props={preview_animation:'show',extra_animation:{extra1:'wave'}};
 const player={model:{main:'body.json',arm:'hand.json'},texture:[{uv:'textures/base.png'},{uv:'textures/second.png'}]};
 const config={properties:props,files:{player}};
 const m={ysm_recovery:{source:'body.json'},textures:[],elements:[],
  outliner:[{uuid:'panel',origin:identity,children:[{uuid:'child',origin:[1,2,3]}]}],
  animations:[anim('walk'),anim('pre_parallel0',scale(0)),anim('extra1'),anim('show',scale(1))]};
 const build=()=>sceneFor(m,null,null,[asset(config),{path:'textures/second.png',data:png}]);
 return {props,player,config,m,build};
}

test('FX preview uses a unique configured player clip and plain labels, never a foreign rig',()=>{
 const {props,m,build}=fixture();
 const scene=build();assert.equal(scene.preview,'show');assert.equal(scene.clips[0].id,'show');
 assert.equal(scene.clips.find(c=>c.id==='extra1').title,'wave');
 assert.equal(scene.variants.length,1);
 m.ysm_recovery.source='hand.json';
 const other=build();assert.equal(other.preview,null);assert.deepEqual(other.hidden,[]);assert.deepEqual(other.variants,[]);
 m.ysm_recovery.source='body.json';props.preview_animation='Show';assert.equal(build().preview,null);
 props.preview_animation='show';m.animations.push({...anim('show'),uuid:'show-v2'});
 assert.equal(build().preview,null);
});
test('FX honours preview even after clip cap without passing markup, scripts or external URLs to the viewer',()=>{
 const {m,props,player,build}=fixture();
 props.extra_animation.extra1='</script><img>';
 player.texture.push({uv:'file:///private.png'},{uv:'https://example.invalid/a.png'});
 m.animations.push(...Array.from({length:1030},(_,i)=>anim('move'+i)));
 props.preview_animation='move1029';
 const scene=build();assert.equal(scene.clips.length,1024);assert.equal(scene.clips[0].id,'move1029');
 const html=fxPage([],new Map(),{},{},new Map(),{...scene,path:'OPEN.bbmodel',parts:[]});
 assert.equal(html.match(/<\/script>/g).length,1);assert(!html.includes('<img>'));assert(!html.includes('private.png'));
 assert(!html.includes('example.invalid'));assert(html.includes('id="saveModel"'));
 const markup=html.split('<script>')[0],code=html.split('<script>')[1].split('</script>')[0];
 const ids=new Set([...markup.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
 for(const [,id] of code.matchAll(/\bel\(['"]([\w-]+)['"]\)/g))assert(ids.has(id),'Missing viewer control: '+id);
 new Script(code);
});
test('FX only inherits single constant zero scale and never masks explicit or unresolved scale',()=>{
 const {build,m}=fixture();m.animations.push(anim('dynamic',scale('q.missing')));
 const scene=build();
 const at=(name,hidden=scene.hidden)=>framePalette(scene.groups,scene.clips.find(c=>c.id===name),0,false,undefined,hidden);
 assert.deepEqual(scene.hidden,[0]);assert.equal(at('extra1')[0],0);assert.equal(at('extra1')[16],0);
 assert.equal(at('extra1',[])[16],1);assert.equal(at('show')[16],1);assert.equal(at('dynamic')[16],1);
 assert(!JSON.stringify(scene).includes('q.missing'));
 for(const invalid of [anim('pre_parallel0',scale(0,.2)),anim('pre_parallel0',scale(0),scale(1,1)),
   anim('pre_parallel0',scale('0')),anim('pre_parallel0',scale(1)),{...anim('pre_parallel0',scale(0)),loop:'once'},
   {...anim('pre_parallel0',scale(0)),blend_weight:'q.dynamic'}]){
  m.animations[1]=invalid;assert.deepEqual(build().hidden,[]);
 }
 m.animations[1]=anim('pre_parallel0',scale(0));
 m.animations.push(anim('pre_parallel1',scale(1)));assert.deepEqual(build().hidden,[]);
});
test('FX texture alternatives are declared local images only; default texture accepts unique UV stems',()=>{
 const {m,player,config,props,build}=fixture();
 const binding=()=>modelBinding([{path:'ysm.json',json:config}],'body.json').texture;
 props.default_texture='second';assert.equal(binding(),'textures/second.png');
 props.default_texture='second.png';assert.equal(binding(),'textures/second.png');
 player.texture.push({uv:'other/second.png'});assert.equal(binding(),'textures/base.png');
 player.texture[1].name='pick';props.default_texture='pick';assert.equal(binding(),'textures/second.png');
 player.texture.push({uv:'textures/second.png'});assert.equal(build().variants.length,1);
 m.textures=[{name:'second.png',source:'data:image/png;base64,'+png}];assert.equal(build().variants.length,0);
 m.textures=[];
 const huge=Buffer.from(png,'base64');huge.writeUInt32BE(9999,16);
 const scene=sceneFor(m,null,null,[asset(config),{path:'textures/base.png',data:'invalid'},
  {path:'textures/second.png',data:huge.toString('base64')},{path:'unrelated.png',data:png}]);
 assert.equal(scene.variants.length,0);
});
test('FX framing measures inflated and rotated cubes, with mirrored X, motion and zero scale',()=>{
 const c=[0,[0,0,0],[2,4,3],identity,[0,0,90],1,[]];
 const points=cubePoints(c);assert.equal(points.length,8);
 const groups=[[-1,identity,identity]],boxes=actorBoxes([c]),front=([x,y])=>[x,-y];
 const clip={length:1,tracks:[[0,0,[[0,0,0,0],[.5,0,40,0],[1,0,0,0]],false]]};
 const get=hidden=>actorBounds(boxes,clip,t=>framePalette(groups,clip,t,true,undefined,hidden),front);
 const span=get([]);assert.deepEqual(span.map(Math.round),[-1,5,-43,1]);
 assert.equal(get([0]),null);
 assert.equal(actorBounds([],clip,()=>[],front),null);
});
test('FX camera ignores transparent atlas space with flipped or constant UV and doubled resolution',()=>{
 const c=uv=>[0,identity,[1,1,1],identity,identity,0,[uv,null]];
 const cubes=[c([0,0,1,1]),c([2,2,1,1]),c([1.5,1.5,1.5,1.5]),c([9,9,12,12])];
 const rgba=new Uint8Array(4*4*4);rgba[3]=25;rgba[63]=26;
 const mask=textureCoverage(cubes,[2,2],4,4,rgba);
 assert.deepEqual(mask,[false,true,true,true]);assert.equal(actorBoxes(cubes.slice(0,1),mask).length,0);
 assert.equal(textureCoverage(cubes,[2,2],4096,4096,rgba),null);
 assert.equal(textureCoverage(cubes,[2,2],2,2,rgba),null);
});
test('FX automatic framing avoids remote emitters without losing their full extent',()=>{
 const person=[-10,10,-50,0],far=[-5,120,10,20000],near=[-15,15,-25,0];
 assert.deepEqual(frameChoice(person,far,'auto'),{box:person,focused:true});
 assert.deepEqual(frameChoice(person,far,'all').box,[-10,120,-50,20000]);
 assert.deepEqual(frameChoice(person,near,'auto').box,[-15,15,-50,0]);
 assert.deepEqual(frameChoice(person,near,'actor').box,person);
 assert.deepEqual(frameChoice(null,far,'auto').box,far);
});

test('PLAY resamples split splines against the original sampler without deleting identical knots or step boundaries',()=>{
 const point=x=>[x,0,0];
 const key=(time,x,interpolation='catmullrom')=>({time,interpolation,data_points:[point(x)]});
 const keys=[key(0,0,'linear'),key(.0833,60),key(.125,73),key(.2917,-62),key(.55,5,'step'),key(1,24)];
 keys[1].data_points.push(point(60));
 const source=structuredClone(keys),stats={keys:0,baked:0};
 const baked=reviewKeys(keys,false,stats);
 assert.deepEqual(keys,source);assert.equal(stats.baked,1);assert.equal(stats.keys,baked.length);
 assert.equal(baked.find(k=>k.time===.0833).data_points.length,2);
 assert.equal(baked.find(k=>k.time===.55).interpolation,'step');
 assert(baked.every(k=>k.interpolation!=='catmullrom'));
 const at=(a,t)=>interpolate(a,t,p=>p,true);
 for(const t of [0,.05,.0833,.1,.125,.2,.25,.2917,.55,.6,.9,1])assert.deepEqual(at(baked,t),at(keys,t));
 assert.throws(()=>reviewKeys(keys,false,{keys:0,baked:0},7),RangeError);
 const single=keys.map(k=>({...k,data_points:k.data_points.slice(0,1)}));
 assert.equal(reviewKeys(single,false,{keys:0,baked:0}),single);
});
test('PLAY shares geometry, prioritises complete clips, keeps event code and archives out, and never mutates OPEN',()=>{
 const {m,build}=fixture();
 m.name='small';m.elements=[{uuid:'cube',type:'cube',name:'hat',from:[0,0,0],to:[1,2,3],origin:[0,0,0],
  rotation:identity,faces:{north:{uv:[0,0,1,1],texture:0}}}];
 m.outliner[0].children.push('cube');m.outliner.push({uuid:'body',origin:identity,name:'body',children:[]});
 const walk=anim('walk');walk.animators.body={name:'body',keyframes:[{time:0,channel:'rotation',data_points:[{x:2,y:0,z:0}]}]};
 walk.animators.effects={keyframes:[{channel:'timeline',time:0,data_points:[{script:'skip_me'}]}]};
 m.animations[0]=walk;m.ysm_archive={data:'skip_archive'};m.animation_controllers=[{name:'controller'}];
 const before=structuredClone(m),scene=build();
 const first=firstKeys=>playbackFor(m,scene,planPlayback(m,scene,{firstKeys,maxPages:1}).pages[0]);
 const p=first(2);
 assert.deepEqual(m,before);assert.equal(p.elements,m.elements);assert.equal(p.outliner,m.outliner);
 assert.equal(p.animations.length,1);assert.equal(p.animations[0].name,'walk');
 assert.equal(p.ysm_numeric_preview.keys,2);assert.equal(p.ysm_numeric_preview.skipped,3);
 assert.deepEqual(p.animations[0].animators.panel.keyframes[0].data_points,[{x:0,y:0,z:0}]);
 assert(!JSON.stringify(p).includes('skip_me'));assert(!p.ysm_archive);assert(!p.animation_controllers);
 assert.equal(playbackFor(m,scene,planPlayback(m,scene,{maxPages:0}).pages[0]),null);
 // When every clip exceeds the lighter first window, start at a normal volume.
 assert.equal(first(0).animations.length,3);
 assert.deepEqual(first(2),p);
 const clip=scene.clips.find(c=>c.id==='walk'),one=previewModel(scene,clip,{skin:1,layers:false});
 assert.equal(one.textures[0].source,'data:image/png;base64,'+png);assert.equal(one.elements[0].name,'hat');
 assert.equal(one.animations[0].animators.panel,undefined);assert.equal(one.animations[0].animators.body.keyframes.length,1);
 assert(!one.ysm_archive);assert.equal(one.ysm_numeric_preview.complete,false);
 scene.limit.cubes++;assert.equal(first(2),null);assert.throws(()=>previewModel(scene,clip),/截断/);
});
test('drag-and-drop export verifies a separate numeric PLAY and leaves the full project recoverable',async()=>{
 const {mkdtemp,readFile,writeFile}=await import('node:fs/promises');
 const {join}=await import('node:path');
 const {exportYsm,verifyExport,restoreOriginal}=await import('../src/converters/ysm/export.mjs');
 const {createYsmFixture}=await import('../scripts/ysm-fixture.mjs');
 const dir=await mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR,'play-'));
 const file=join(dir,'demo.ysm'),original=createYsmFixture();await writeFile(file,original);
 const r=await exportYsm(file,dir),p=join(r.output,'PLAY.bbmodel'),full=join(r.output,'OPEN.bbmodel');
 const check=await verifyExport(r.output);assert.equal(check.play,'PLAY.bbmodel');
 assert.equal(r.playback.file,check.play);assert.equal(check.open,'OPEN.bbmodel');
 const portable=JSON.parse(await readFile(p,'utf8')),archive=JSON.parse(await readFile(full,'utf8'));
 assert.deepEqual(portable.elements,archive.elements);assert.deepEqual(portable.textures,archive.textures);
 assert.deepEqual(portable.outliner,archive.outliner);assert(!portable.ysm_archive);assert(archive.ysm_archive);
 assert.equal(portable.animations[0].name,'idle');assert.equal(portable.ysm_numeric_preview.keys,2);
 const restored=join(dir,'restored.ysm');await restoreOriginal(full,restored);assert.deepEqual(await readFile(restored),original);
 await writeFile(p,'{}');await assert.rejects(()=>verifyExport(r.output),/PLAY\.bbmodel/);
});
