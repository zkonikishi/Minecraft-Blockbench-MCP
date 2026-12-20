// Offline QA for Blockbench 4.x free models (linear cube rigs).
// node scripts/foot-contact.mjs hero.bbmodel walk shoe_l shoe_r 0.75
// Assumes constant forward travel along -Z. Units: model pixels, time: seconds.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const zero = [0,0,0], one = [1,1,1];
const vec = a => new Vector3(...a);
const check = (v,msg) => { if (!v) throw new Error(msg); };
function transform(origin, degrees, scale = one, offset = zero) {
  const q = new Quaternion().setFromEuler(new Euler(...degrees.map(x => x*Math.PI/180),'ZYX'));
  return new Matrix4().compose(vec(origin).add(vec(offset)),q,vec(scale))
    .multiply(new Matrix4().makeTranslation(...origin.map(v => -v)));
}
function track(anim,channel) {
  const ks = (anim?.keyframes ?? []).filter(k => k.channel === channel).sort((a,b)=>a.time-b.time);
  const values = ks.map((k,i)=>{
    check(k.interpolation === 'linear' && k.data_points?.length === 1 &&
      Number.isFinite(k.time) && (!i || k.time > ks[i-1].time), 'Expected distinct linear numeric keys');
    const v = ['x','y','z'].map(axis => Number(k.data_points[0][axis]));
    check(v.every(Number.isFinite), 'Expressions are not supported');
    return v;
  });
  return t=>{
    if (!ks.length) return channel==='scale'?one:zero;
    const i=ks.findIndex(k=>k.time>=t);
    if (i<0) return values.at(-1);
    if (!i) return values[0];
    const f=(t-ks[i-1].time)/(ks[i].time-ks[i-1].time);
    return values[i-1].map((x,j)=>x+(values[i][j]-x)*f);
  };
}
export function cubeRig(model, clip='walk') {
  const animation=model.animations.find(a=>a.name===clip);
  check(animation?.length>0 && animation.length<=120,'Missing or invalid animation');
  const elems = new Map(model.elements.map(e=>[e.uuid,e]));
  const bones=[], cubes=[];
  function visit(g,parent) {
    if(g.export===false) return;
    check(g.name && Array.isArray(g.children) && g.origin?.length===3,'Expected embedded outliner groups');
    const anim=animation.animators[g.uuid];
    check(!anim?.rotation_global && !g.mirror_modeling_copy,'Unsupported group transform');
    const rot=track(anim,'rotation'),pos=track(anim,'position'),scale=track(anim,'scale');
    const bone={g,parent,world:new Matrix4(),sample(t){
      const [x,y,z]=pos(t), [rx,ry,rz]=rot(t);
      const d=(g.rotation??zero).map((v,i)=>v+[-rx,-ry,rz][i]);
      const local=transform(g.origin,d,scale(t),[-x,y,z]);
      return parent?this.world.multiplyMatrices(parent.world,local):this.world.copy(local);
    }};
    bones.push(bone);
    for(const id of g.children) {
      if(typeof id!=='string'){visit(id,bone);continue;}
      const e=elems.get(id);
      if(e?.export===false) continue;
      check(e && (!e.type || e.type==='cube') && !e.rescale,'Expected cube without rescale');
      const m=transform(e.origin??zero,e.rotation??zero);
      const corners=Array.from({length:8},(_,n)=>vec(zero.map((_,i)=>
        (n&(1<<i))?e.to[i]+(e.inflate||0):e.from[i]-(e.inflate||0))).applyMatrix4(m));
      cubes.push({e,bone,corners});
    }
  }
  for(const g of model.outliner) visit(g,null);
  return {length:animation.length,bones,cubes,sample(t){for(const b of bones)b.sample(t);}};
}

export function measure(model,{clip='walk',feet,speed=0,hz=100,epsilon=.08,units=16}={}) {
  check(Array.isArray(feet)&&feet.length>0&&new Set(feet).size===feet.length,'Specify distinct foot bones');
  check(Number.isFinite(speed)&&Number.isFinite(epsilon)&&epsilon>=0&&Number.isFinite(units)&&units>0&&
    Number.isInteger(hz)&&hz>0&&hz<=500,'Invalid measurement settings');
  const rig=cubeRig(model,clip), count=Math.round(rig.length*hz);
  check(count>0,'Too few samples');
  const parts=feet.map(name=>{
    const matched=rig.bones.filter(b=>b.g.name===name || b.g.uuid===name);
    check(matched.length===1,'Missing or ambiguous bone '+name);
    const cubes=rig.cubes.filter(c=>{
      for(let b=c.bone;b;b=b.parent)if(b===matched[0])return true;
      return false;
    });
    check(cubes.length,'Empty foot '+name);
    return {bone:matched[0],cubes};
  });
  const frames=[];
  const p=new Vector3();
  for(let i=0;i<=count;i++){
    const t=i*rig.length/count;
    rig.sample(t);
    frames.push({t,feet:parts.map(({bone,cubes})=>{
      let y=Infinity;
      for(const c of cubes) for(const q of c.corners)y=Math.min(y,p.copy(q).applyMatrix4(c.bone.world).y);
      const ankle=vec(bone.g.origin).applyMatrix4(bone.world);
      check(Number.isFinite(y+ankle.x+ankle.z),'Invalid sampled geometry');
      return {y,x:ankle.x,z:ankle.z-speed*units*t,contact:Math.abs(y)<=epsilon};
    })});
  }
  const summary=feet.map((name,j)=>{
    const a=frames.map(f=>f.feet[j]);
    let drift=0,steps=0;
    for(let i=1;i<a.length;i++)if(a[i-1].contact&&a[i].contact){
      steps++;
      drift+=Math.hypot(a[i].x-a[i-1].x,a[i].z-a[i-1].z);
    }
    return {name,minY:Math.min(...a.map(k=>k.y)),maxY:Math.max(...a.map(k=>k.y)),
      supportSeconds:steps*rig.length/count,contactTravel:steps?drift:null};
  });
  return {clip,speed,units,epsilon,hz,summary,frames};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [file,clip,left,right,speed]=process.argv.slice(2);
  check(file&&clip&&left&&right&&speed!=null,'Usage: model.bbmodel clip left right blocksPerSecond');
  const {frames,...stats}=measure(JSON.parse(readFileSync(file,'utf8')),{clip,feet:[left,right],speed:Number(speed)});
  console.log(JSON.stringify(stats,null,2));
}