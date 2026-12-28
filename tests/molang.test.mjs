import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime as r,modelFixture} from './helpers.mjs';
const p=r.parseMotion;
const near=(v,x)=>assert(Math.abs(v-x)<1e-5,v+' != '+x);
const create=(tracks,opts={})=>r.planMotion({mode:'generate',name:'wave',tracks,...opts}).clip;
const sample=(clip,opts={})=>r.planMotion({mode:'bake',name:'copy',animation:'wave',...opts},clip).clip;
const track=(preset,opts={})=>({bone:'head',preset,...opts});
const point=(c,i)=>c.animators.head.keyframes[i].data_points[0];

test('MoLang degree functions, custom variables, strict ternary and query aliases',()=>{
  near(p('t.x=math.sin(q.anim_time*360); t.x * 20 + math.abs(temp.x)*5;').sample(.25),25);
  near(p('math.atan2(1,0)+math.acos(0)').sample(0),180);
  near(p('query.life_time + query.delta_time').sample(1),1.05);
  const c=p('v.x=(variable.x ?? 0)+1;v.x'),m=new Map();
  assert.equal(c.sample(1,{},m),1);assert.equal(c.sample(2,{},m),2);
  assert(!c.bakeable);
  assert.equal(p('2 ? 0 : 4').sample(0),4);
  assert.equal(p("mythic.var.name == 'ok' && q.health > 0 ? 3 : 0").sample(0,{'mythic.var.name':'ok','q.health':2}),3);
  assert.equal(p('mythic.var.absent ?? 12').sample(0),0);
});
test('unknown and unbounded input never executes',()=>{
  for(const x of ['globalThis.process.exit()','constructor.constructor()','v.x=;','q.x[0]','math.sin(1,2)','('.repeat(60)+'1'+')'.repeat(60),'1+'.repeat(500)+'1','math.pow(10,1000)','1/0']){
    assert.throws(()=>p(x).sample(0));
  }
  assert.throws(()=>p('q.health').sample(0));
  assert(!p('math.random(0,1)').bakeable);
});
test('engine-specific query coverage and indexed BetterModel arguments',()=>{
  assert(p('q.anim_time').issues.has('BM_TIME_COMPILED'));
  assert(p('q.modified_move_speed').issues.has('BM_QUERY_UNKNOWN'));
  assert(p('q.hurt_time').issues.has('ME_QUERY_UNKNOWN'));
  assert(p('query.position').issues.has('BM_QUERY_ARITY'));
  assert(!p('q.position(0)').issues.has('BM_QUERY_ARITY'));
  assert.equal(p('q.position(1)').sample(0,{'q.position.1':3}),3);
});
test('live profiles flag bad variable declarations, stats and versions both directions',()=>{
  const m=modelFixture();
  m.animations[0].animators['bone-id'].keyframes[0].data_points=[{x:'mythic.var.Level + mythic.stat.HP',y:'mythic.var.f',z:'q.not_real'}];
  const cfg={java:17,entity:'player',mythic_version:'5.9',variables:[{name:'Level',scope:'world'},{name:'f',scope:'target',initial:.5},{name:'level',scope:'caster'}],stats:[]};
  const audit=engine=>Object.fromEntries(r.auditModel(m,engine,64,{molang_extension:'present',molang:cfg}).findings.map(f=>[f.code,true]));
  const me=audit('modelengine');
  for(const code of ['MM_VARIABLE_SCOPE','MM_VARIABLE_PRECISION','MM_VARIABLE_UNUSED','MM_STAT_MISSING','ME_MYTHIC_JAVA','MM_PLAYER_VERSION','ME_QUERY_UNKNOWN'])assert(me[code],code);
  const b=audit('bettermodel');assert(b.BM_MYTHIC_UNVERIFIED&&b.BM_QUERY_UNKNOWN&&!b.MM_VARIABLE_SCOPE);
});
test('pure time bake is 20 Hz, nonmutating, mixes axes and keys correctly',()=>{
  const c=create([track('breath'),track('breath',{axis:'z',phase:90})]),before=structuredClone(c),b=sample(c);
  assert.deepEqual(structuredClone(c),before);assert.equal(b.animators.head.keyframes.length,21);
  near(point(b,5).x,2);near(point(b,0).z,2);near(point(b,20).x,0);
  const k=c.animators.head.keyframes[0];
  c.animators.head.keyframes.push({...k,time:1,data_points:[{x:6,y:0,z:0}]});
  near(point(sample(c),10).x,3);
});
test('dynamic expressions are never silently baked; runtime frames and counters are explicit',()=>{
  const c=create([track('hit'),track('mythic',{axis:'y',variable:'gain'})]);
  assert.throws(()=>sample(c));
  const b=sample(c,{mode:'preview',frames:[{tick:0,values:{'query.invulnerable_ticks':5,'mythic.var.gain':.5}},{tick:10,values:{'mythic.var.gain':-1}}]});
  near(point(b,0).x,6);near(point(b,0).y,10);near(point(b,11).y,-20);
  for(const x of ['math.random_integer(0,1)','v.x ?? 2','q.health','t.a=math.random(0,1);t.a']){point(c,0).x=x;point(c,0).y=0;assert.throws(()=>sample(c));}
});
test('BetterModel generates a time grid instead of freezing a single key',()=>{
  const engine='bettermodel';
  const c=create([track('walk')],{engine});
  assert.equal(c.animators.head.keyframes.length,21);
  const b=sample(c,{engine,mode:'preview',frames:[{tick:0,values:{'q.ground_speed':4.3}}]});
  near(point(b,0).x,32);near(point(b,10).x,-32);
  assert.throws(()=>create([track('mythic',{variable:'var'})],{engine}));
});
test('reject duplicate slots, off-grid timing and unsupported curves',()=>{
  assert.throws(()=>create([track('hit'),track('breath')]));
  assert.throws(()=>create([track('walk')],{seconds:.401}));
  const c=create([track('breath')]);c.animators.head.keyframes[0].interpolation='bezier';
  assert.throws(()=>sample(c));
});
test('review and write reject effects and clip-level logic before native edits',()=>{
 const c=create([track('breath')]);
 c.animators.effects={type:'effect',keyframes:[{channel:'timeline',data_points:[{script:'mm:OnlyOnce'}]}]};
 assert.throws(()=>sample(c),/event tracks/);
 assert.throws(()=>sample(c,{mode:'preview'}),/event tracks/);
 delete c.animators.effects;
 c.anim_time_update='query.health';
 assert.throws(()=>sample(c),/clip-level/);
 assert.throws(()=>create([track('walk',{channel:'scale',amplitude:30})]),/scale amplitude/);
 assert.equal(point(create([track('mythic',{variable:'CaseSensitive'})]),0).x,'(20) * (mythic.var.CaseSensitive)');
});
