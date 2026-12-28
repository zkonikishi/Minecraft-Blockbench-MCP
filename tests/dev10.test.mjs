import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime as r} from './helpers.mjs';
import {compareViews} from '../relay/sync.mjs';
import {bake,fxSchema} from '../relay/skill-effects.mjs';

const fx=fxSchema.parse({id:'Visual',model:'fixture',clip:'salute',tick:6,layers:[
 {id:'silk',shape:'ribbon',easing:'smooth',spread:.45,start:0,end:12,count:6,every:3,particle:'end_rod'},
 {id:'burst',shape:'burst',easing:'out',spread:.21,start:6,end:14,count:8,every:2,particle:'soul_fire_flame'}
]});
test('Ribbon sweep and expanding shell use the same bounded clock',()=>{
 const f=bake(fx,40);
 assert.equal(f.points,70);assert.equal(f.peak,14);
 for(const row of f.timeline){
   assert.equal(new Set(row.points.map(p=>[p.x,p.y,p.z].join())).size,row.points.length);
 }
 assert.equal(f.yaml.match(/particles\{/g).length,70);
});
test('World-space release and smoothing: anchored tail and exact closed seam',()=>{
 const spec=r.fabric.parse({animation:'salute',chain:['A'],wind:12,smoothing:.9,settle_ticks:3,release_angle:.24});
 const input=Array.from({length:41},(_,i)=>Math.sin(i*Math.PI/20)*40);
 const frames=r.simulateFabric(spec,input,4,false);
 assert(frames.slice(-4).flat().every(v=>v===0));
 assert(frames.at(-5).some(x=>x!==0));
 assert.throws(()=>r.simulateFabric(spec,input,4,true),/one-shot/);
 const loop=r.simulateFabric({...spec,settle_ticks:0,release_angle:0},input,4,true);
 assert.deepEqual(loop[0],loop.at(-1));
 assert.throws(()=>r.simulateFabric({...spec,settle_ticks:0},input,4,false),/requires/);
});
function sample(){
 const timeline=bake(fx,40).timeline;
 const views=['A','B'].map((slot,i)=>{
   const ts=1000+13*i,id=10+i;
   const events=[{ts,kind:'sound',name:'chime',offset:[0,-1,0]},
     ...timeline.flatMap(row=>row.points.map(p=>({ts:ts+50*(row.tick-6),kind:'particle',name:p.particle,offset:[p.x,p.y-1,p.z]}))),
     {ts,kind:'move',bone:'cape',id,changes:[13],values:{13:[0,0,0,1]}}];
   return {slot,parts:[{bone:'cape',id,offset:[0,0,0]}],events};
 });
 return {views,timeline,dynamic:['cape'],triggerTick:6,windowStart:900,windowEnd:3000};
}
test('Per-viewer identity mapped locally; no cross-client ID assumption',()=>{
 const result=compareViews(sample());
 assert.equal(result.skew.p95Ms,13);assert.equal(result.particles,70);assert.equal(result.runtimeVerified,false);
});
test('Reject missing, echoed, drifted, remapped and malformed evidence',()=>{
 for(const change of [
  b=>b.slot='A',b=>b.events.splice(1,1),b=>b.events[1].offset[0]+=.001,
  b=>b.events.push(b.events[0]),b=>b.events.at(-1).values[13][0]=.4,b=>b.events.at(-1).id=10,
  b=>b.events.at(-1).ts+=270,b=>b.events.forEach(e=>e.ts+=101),b=>b.events[1].ts+=210,
  b=>b.parts[0].offset[1]+=.05,b=>b.events.push({kind:'removed',ts:1400}),
  b=>b.events.at(-1).values[13]=[1],b=>b.parts.push(b.parts[0])
 ]){
   const q=sample();change(q.views[1]);assert.throws(()=>compareViews(q),/SYNC/);
 }
});
