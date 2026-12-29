import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crc32,deflateRawSync} from 'node:zlib';
import {modelFixture,runtime} from './helpers.mjs';
import {combatPlan} from '../relay/combat-link.mjs';
import {validateHandoff} from '../relay/server-tools.mjs';
import {validatePack} from '../relay/resource-audit.mjs';
import {zipEntries} from '../scripts/read-pack.mjs';
import {staticSkill} from '../src/converters/skill-id.mjs';

const params={model_id:'hound',align_ticks:true,default_override:true,linearize_bezier:true,
  callbacks:[{clip:'attack',tick:4,skill:'Bark'}]};
const recipe={id:'intro',model:'hound',skills:['Bark','Bite'],animations:{attack:{clip:'attack',skill:'Bite',delayTicks:6}}};
const keys=m=>m.animations[0].animators['bone-id'].keyframes;
function fixture(){
  const m=modelFixture();
  Object.assign(m.animations[0],{name:'attack',length:1.011,loop:'once'});
  delete m.animations[0].override;
  Object.assign(keys(m)[0],{time:0.517,interpolation:'bezier',bezier_left_time:[1,0,0]});
  return m;
}
const prepare=(m,target,adapt=params)=>runtime.prepareEngineExport(m,target,true,{adapt});
function pair(){
  const models={},manifest={schema:1,source:'existing-export',models:{}};
  for(const engine of ['bettermodel','modelengine']){
    const {model}=prepare(fixture(),engine);
    models[engine]=model;
    manifest.models[engine]=createHash('sha256').update(JSON.stringify(model,null,2)).digest('hex');
  }
  return {models,manifest};
}

test('per-engine adaptations are deterministic, non-mutating and preserve explicit false',()=>{
  const src=fixture(),copy=structuredClone(src);
  const {model:b}=prepare(src,'bettermodel'),{model:m}=prepare(src,'modelengine');
  assert.deepEqual(src,copy);
  assert.equal(b.animations[0].length,1);assert.equal(keys(b)[0].time,0.5);
  assert.equal(keys(b)[0].interpolation,'bezier');assert.equal(b.animations[0].animators.effects,undefined);
  assert.equal(keys(m)[0].time,0.517);assert.equal(keys(m)[0].interpolation,'linear');
  assert(!('bezier_left_time' in keys(m)[0]));
  assert.deepEqual(m.animations.map(x=>x.override),[true,false]);
  assert.deepEqual(prepare(src,'modelengine').model,m);
  const again=prepare(m,'modelengine');
  assert.deepEqual(again.model,m);assert.equal(again.report.adaptation.alreadyBound,1);
});

test('BM never silently merges transforms or collapses duration; legacy opt out',()=>{
  const m=fixture();
  keys(m).push({...keys(m)[0],time:0.51});
  assert.throws(()=>prepare(m,'bettermodel'),/BM_TICK_CONFLICT/);
  assert.throws(()=>prepare(m,'both'),/export_engine_variants/);
  assert.throws(()=>runtime.prepareEngineExport(m,'bettermodel',true,{adapt:params,bettermodel:'legacy'}),/3.8/);
  m.animations[0].length=.01;
  assert.throws(()=>prepare(m,'bettermodel'),/BM_DURATION_COLLAPSE/);
  assert.throws(()=>prepare(m,'modelengine'),/ME_CALLBACK_RANGE/);
});

test('timeline preserves event order and parameters, recognizes literal callbacks only',()=>{
  const m=fixture(),frames=['mm:Bark{power=2}','meg:other'].map((script,i)=>({
    channel:'timeline',time:.2+i*.01,data_points:[{script}]}));
  m.animations[0].animators.effects={type:'effect',keyframes:frames};
  assert.equal(staticSkill('mm:<skill.name>'),undefined);
  assert.equal(prepare(m,'modelengine').report.adaptation.alreadyBound,1);
  const out=prepare(m,'bettermodel').model.animations[0].animators.effects.keyframes;
  assert.deepEqual(out.map(k=>k.time),[.2,.2]);
  assert.deepEqual(out.map(k=>k.data_points),frames.map(k=>k.data_points));
});

test('verified bytes are the only inputs used to generate the combat plan',()=>{
  const {models,manifest}=pair();
  const filesBase64=Object.fromEntries(Object.entries(models).map(([k,v])=>[k,Buffer.from(JSON.stringify(v,null,2)).toString('base64')]));
  const result=validateHandoff({manifest,filesBase64,models:{},combat:recipe});
  assert.equal(result.ok,true);assert.equal(result.combat.callbacks,1);
  assert.equal(result.combat.events[0].trigger,'onAttack');
  assert.deepEqual(result.combat.plan.blockbench,[{model:'hound',manifest}]);
  models.bettermodel.name='changed';
  const r=validateHandoff({manifest,models,combat:recipe});
  assert.equal(r.ok,false);assert(!r.combat);
  assert.throws(()=>combatPlan(recipe,models,{...manifest,extra:true}),/MANIFEST/);
});

test('combat rejects missing, managed, ambiguous or empty clips in either model',()=>{
  for(const engine of ['bettermodel','modelengine'])for(const change of [
    m=>m.animations.shift(),m=>m.animations[0].loop='loop',m=>keys(m).pop(),
    m=>m.animations.push({...m.animations[0],name:'ATTACK'})]){
    const {models,manifest}=pair();change(models[engine]);
    assert.throws(()=>combatPlan(recipe,models,manifest),/UNAVAILABLE/);
  }
  const {models,manifest}=pair();
  for(const m of Object.values(models))m.animations[0].name='spawn';
  assert.throws(()=>combatPlan({...recipe,animations:{attack:{clip:'spawn'}}},models,manifest),/UNAVAILABLE/);
});

test('combat prevents double firing, recursion and false skill matches',()=>{
  const {models,manifest}=pair(),run=x=>combatPlan({...recipe,...x},models,manifest);
  assert.throws(()=>run({skills:['bark']}),/SKILL_MISSING/);
  assert.throws(()=>run({skills:['Bite']}),/SKILL_MISSING/);
  assert.throws(()=>run({skills:['Bite','BITE']}),/AMBIGUOUS/);
  assert.throws(()=>run({animations:{attack:{clip:'attack',skill:'Bark'}}}),/DUPLICATE/);
  assert.throws(()=>run({animations:{attack:{clip:'attack',delayTicks:1}}}),/DELAY_WITHOUT/);
  const p=models.modelengine.animations[0].animators.effects.keyframes[0].data_points[0];
  p.script='mm:MCP_intro_R1_W1_onAttack';
  assert.throws(()=>run({}),/RECURSIVE/);
  p.script='mm:<skill.name>';
  assert.throws(()=>run({}),/DYNAMIC/);
});

const json=(path,body)=>({path,json:body});
function pack(){
  const png=Buffer.alloc(33);png.write('89504e470d0a1a0a0000000d49484452',0,'hex');png.writeUInt32BE(16,16);png.writeUInt32BE(32,20);
  const leaf={type:'minecraft:model',model:'demo:child'};
  return {items:['demo:wand'],sounds:['demo:cast'],files:[
    json('pack.mcmeta',{pack:{description:'test',min_format:[55,0],max_format:60}}),
    json('assets/demo/items/wand.json',{model:{type:'minecraft:range_dispatch',entries:[{model:leaf}],fallback:leaf}}),
    json('assets/demo/models/child.json',{parent:'demo:base',textures:{side:'#all'}}),
    json('assets/demo/models/base.json',{textures:{all:'demo:pixel'},elements:[{faces:{up:{texture:'#all'}}}]}),
    {path:'assets/demo/textures/pixel.png',base64:png.toString('base64')},
    json('assets/demo/textures/pixel.png.mcmeta',{animation:{frames:[0,1]}}),
    json('assets/demo/sounds.json',{cast:{sounds:[{type:'event',name:'demo:start'}]},start:{sounds:['demo:ring']}}),
    {path:'assets/demo/sounds/ring.ogg',base64:Buffer.from('OggS'+'x'.repeat(23)).toString('base64')}
  ]};
}
test('pack checks modern nested items, inherited model textures, animations and sounds in memory',()=>{
  const r=validatePack(pack());assert.equal(r.ok,true);assert.equal(r.warnings,0);
  assert.equal(r.models,2);assert.equal(r.soundEvents,2);assert.equal(r.runtimeVerified,false);
  const f=pack();f.files[2].json.parent='minecraft:item/generated';
  assert(validatePack(f).counts.VANILLA_EXTERNAL);
});
test('pack rejects missing links, cycles, broken headers, unsafe paths and malformed metadata',()=>{
  const cases=[
    ['MISSING_ITEM',f=>f.items.push('demo:missing')],
    ['MISSING_EVENT',f=>f.sounds.push('demo:missing')],
    ['PACK_METADATA',(_,a)=>a[0].json.pack.max_format=20],
    ['MISSING_PARENT',(_,a)=>a[2].json.parent='demo:lost'],
    ['MISSING_MODELS',(_,a)=>a.splice(2,1)],
    ['MODEL_CYCLE_OR_DEPTH',(_,a)=>a[3].json.parent='demo:child'],
    ['MISSING_ALIAS',(_,a)=>a[2].json.textures.side='#lost'],
    ['TEXTURE_CYCLE',(_,a)=>a[2].json.textures.all='#side'],
    ['MISSING_TEXTURES',(_,a)=>a.splice(4,1)],
    ['BAD_ANIMATION',(_,a)=>a[5].json.animation.frames.push({index:2})],
    ['SOUND_CYCLE_OR_DEPTH',(_,a)=>a[6].json.cast.sounds[0].name='demo:cast'],
    ['MISSING_SOUNDS',(_,a)=>a.pop()],
    ['PNG_HEADER',(_,a)=>a[4].base64='YWJj'],
    ['OGG_HEADER',(_,a)=>a[7].base64='YWJj'],
    ['BAD_PATH',(_,a)=>a[7].path='../ring.ogg'],
    ['DUPLICATE_PATH',(_,a)=>a.push(json('PACK.mcmeta',{}))]
  ];
  for(const [code,mutate] of cases){
    const f=pack();mutate(f,f.files);
    const r=validatePack(f);assert.equal(r.ok,false,code);assert.ok(r.counts[code],code);
  }
  assert.equal(validatePack({path:'server-private'}).ok,false);
});
function archive(path='pack.mcmeta',method=8){
  const payload=Buffer.from('{"pack":{}}'),name=Buffer.from(path);
  const data=method===8?deflateRawSync(payload):payload;
  const head=Buffer.alloc(30),dir=Buffer.alloc(46),end=Buffer.alloc(22);
  head.writeUInt32LE(0x04034b50);head.writeUInt16LE(method,8);
  head.writeUInt32LE(crc32(payload),14);head.writeUInt32LE(data.length,18);
  head.writeUInt32LE(payload.length,22);head.writeUInt16LE(name.length,26);
  dir.writeUInt32LE(0x02014b50);head.copy(dir,6,4);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
  end.writeUInt32LE(dir.length+name.length,12);end.writeUInt32LE(head.length+name.length+data.length,16);
  return Buffer.concat([head,name,data,dir,name,end]);
}
test('CLI ZIP checks central names, compression, CRC and declared sizes without extraction',()=>{
  for(const method of [0,8])assert.equal([...zipEntries(archive('a',method))][0][1].toString(),'{"pack":{}}');
  for(const path of ['../file','C:/x','/a','a\\b'])assert.throws(()=>[...zipEntries(archive(path))]);
  const bad=archive('a',0);bad[31]^=1;
  const huge=archive('a');huge.writeUInt32LE(1<<26,huge.length-22-47+24);
  for(const data of [bad,huge,archive('a',10),Buffer.alloc(1)])assert.throws(()=>[...zipEntries(data)]);
});
