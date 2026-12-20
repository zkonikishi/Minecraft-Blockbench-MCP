import test from 'node:test';
import assert from 'node:assert/strict';
import { measure } from '../scripts/foot-contact.mjs';

function rig(z=4,y=0) {
  const keys=[0,1].map(time=>({channel:'position',time,interpolation:'linear',data_points:[{x:0,y,z:z*time}]}));
  return {outliner:[{name:'root',uuid:'r',origin:[0,0,0],children:[
    {name:'shoe',uuid:'s',origin:[0,1,0],children:['c']}]}],
    elements:[{uuid:'c',type:'cube',origin:[0,0,0],from:[-1,0,-1],to:[1,2,1]}],
    animations:[{name:'walk',length:1,animators:{r:{keyframes:keys}}}]};
}
const opts={feet:['shoe'],speed:.25};
test('planting uses parent translation and world velocity, not in-place distance',()=>{
  assert.equal(measure(rig(),opts).summary[0].contactTravel,0);
  assert.equal(measure(rig(0),opts).summary[0].contactTravel,4);
  assert.equal(measure(rig(-4),opts).summary[0].contactTravel,8);
});
test('airborne or buried soles must not report zero slide',()=>{
  assert.equal(measure(rig(4,1),opts).summary[0].contactTravel,null);
  assert.equal(measure(rig(4,-1),opts).summary[0].minY,-1);
});
test('cube rotation and inflation affect actual ground height',()=>{
  const m=rig();
  m.elements[0].rotation=[90,0,0]; m.elements[0].inflate=.2;
  assert.ok(Math.abs(measure(m,opts).summary[0].minY+1.2)<1e-6);
});
test('reject invalid settings and unsupported curves rather than guessing',()=>{
  assert.throws(()=>measure(rig(),{...opts,feet:['missing']}));
  assert.throws(()=>measure(rig(),{...opts,hz:0}));
  const m=rig();
  m.animations[0].animators.r.keyframes[0].interpolation='bezier';
  assert.throws(()=>measure(m,opts));
});