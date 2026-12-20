import {solveSpatial} from './studio-spatial.js';
import type {Style} from './studio-shape.js';
type Obj=Record<string,any>;
type V=[number,number];
const length=(p:V,q:V)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
const angle=(p:V,q:V)=>Math.atan2(q[1]-p[1],q[0]-p[0]);
function at(p:V,q:V,d:number):V{
  const t=angle(p,q);
  return [p[0]+d*Math.cos(t),p[1]+d*Math.sin(t)];
}

// FABRIK in an ordered coordinate plane. Only bake local angles into the
// new clip; neither the input pivots nor the original tracks are changed.
function solve(rest:V[],goal:V){
  const distances=rest.slice(1).map((p,i)=>length(rest[i],p));
  const total=distances.reduce((x,y)=>x+y,0),r=length(rest[0],goal);
  if(distances.some(d=>d<1e-5))throw Error('Zero length IK segment');
  if(r>total+1e-6||r<2*Math.max(...distances)-total-1e-6)throw Error('Unreachable IK target');
  const p=rest.slice(),n=p.length-1;
  if(Math.abs(total-r)<1e-5){
    for(let i=1;i<=n;i++)p[i]=at(p[i-1],goal,distances[i-1]);
  }else{
    // Break the collinear straight-chain singularity without random offsets.
    const normal=angle(p[0],goal)+Math.PI/2;
    p[1]=[p[1][0]+Math.cos(normal)*total*.05,p[1][1]+Math.sin(normal)*total*.05];
    for(let k=0;k<256;k++){
      p[n]=goal;
      for(let i=n-1;i>=0;i--)p[i]=at(p[i+1],p[i],distances[i]);
      p[0]=rest[0];
      for(let i=1;i<=n;i++)p[i]=at(p[i-1],p[i],distances[i-1]);
      if(length(p[n],goal)<1e-4)break;
    }
  }
  if(length(p[n],goal)>.001)throw Error('IK did not converge; change target or bend the rest pose');
  let parent=0;
  const angles=distances.map((_,i)=>{
    const turn=angle(p[i],p[i+1])-angle(rest[i],rest[i+1]);
    const local=turn-parent;parent=turn;
    return Math.atan2(Math.sin(local),Math.cos(local))*180/Math.PI;
  });
  return {angles,residual:length(p[n],goal)};
}

function sample(keys:Obj[],time:number){
  if(!keys.length)return [0,0,0];
  const end=keys.findIndex(k=>k.time>=time);
  const b=keys[end<0?keys.length-1:end],a=end<=0?b:keys[end-1];
  const t=a===b?0:(time-a.time)/(b.time-a.time);
  return ['x','y','z'].map(axis=>{
    const x=+a.data_points[0][axis],y=+b.data_points[0][axis];
    return x+(y-x)*t;
  });
}

export function animate(model:Obj,a:Style){
  let serial=0;
  const root=model.groups[0].uuid;
  const uid=()=>root.slice(0,14)+'9'+root.slice(15,24)+(++serial).toString(16).padStart(12,'0');
  const groups:Obj[]=model.groups;
  const clip=(name:string,length:number,loop='once')=>{
    const animators:Obj={};
    model.animations.push({uuid:uid(),name,length,loop,override:false,snapping:24,animators});
    return (bone:Obj,channel:string,values:number[][])=>{
      const animator=animators[bone.uuid]??={type:'bone',name:bone.name,rotation_global:false,keyframes:[]};
      values.forEach((v,i)=>{
        const [x,y,z]=v.map(n=>String(+n.toFixed(6)));
        animator.keyframes.push({uuid:uid(),time:length*i/(values.length-1),channel,interpolation:'linear',data_points:[{x,y,z}]});
      });
    };
  };
  let residual:number|undefined;
  if(a.ik){
    const {plane,bones,end,target}=a.ik;
    const parents=new Map<string,string>();
    const walk=(list:any[],parent:string)=>{for(const n of list)if(typeof n!=='string'){
      parents.set(n.uuid,parent);walk(n.children,n.uuid);
    }};
    walk(model.outliner,'');
    const chain=bones.map(name=>{
      const b=groups.find(b=>b.name===name);
      if(!b||name==='hitbox')throw Error('Unknown IK bone '+name);
      return b;
    });
    for(let i=1;i<chain.length;i++)if(parents.get(chain[i].uuid)!==chain[i-1].uuid)
      throw Error('IK requires adjacent parent and child bones');
    const track=clip('ik_reach',1);
    if(plane==='xyz'){
      const solved=solveSpatial([...chain.map(b=>b.origin),end],target,a.ik.pole);
      residual=solved.residual;
      chain.forEach((b,i)=>track(b,'rotation',Array.from({length:25},(_,k)=>{
        const f=(1-Math.cos(k*Math.PI/12))/2;
        return solved.angles[i].map(n=>n*f);
      })));
    }else{
      const order={xy:[0,1,2],yz:[1,2,0],zx:[2,0,1]}[plane];
      const project=(p:number[]):V=>[p[order[0]],p[order[1]]];
      const solved=solve([...chain.map(b=>project(b.origin)),end],target);
      residual=solved.residual;
      chain.forEach((b,i)=>track(b,'rotation',[0,.5,1,.5,0].map(f=>{
        const xyz=[0,0,0];xyz[order[2]]=f*solved.angles[i];return xyz;
      })));
    }
  }
  if(a.blend){
    const {first,second,weight,transition}=a.blend;
    const clips=[first,second].map(name=>{
      const c=model.animations.find((c:Obj)=>c.name===name);
      if(!c)throw Error('Unknown blend clip: '+name);
      return c;
    });
    const track=clip('blended',Math.max(...clips.map(c=>c.length)),transition!=='smooth'&&clips.every(c=>c.loop==='loop')?'loop':'once');
    for(const bone of groups)for(const channel of ['rotation','position']){
      const sets=clips.map(c=>(c.animators[bone.uuid]?.keyframes??[]).filter((k:Obj)=>k.channel===channel)
        .sort((x:Obj,y:Obj)=>x.time-y.time));
      if(sets.every(s=>!s.length))continue;
      track(bone,channel,Array.from({length:25},(_,i)=>{
        const [left,right]=sets.map((s,j)=>sample(s,clips[j].length*i/24));
        const t=i/24,w=transition==='smooth'?weight*t*t*(3-2*t):weight;
        return left.map((n,k)=>n*(1-w)+right[k]*w);
      }));
    }
  }
  if(a.combo){
    const {steps,follow,blend}=a.combo;
    let end=0;
    const spans=steps.map((name,i)=>{
      const source=model.animations.find((c:Obj)=>c.name===name);
      if(!source)throw Error('Missing combo source: '+name);
      const start=end+(i?blend:0);
      end=start+source.length;
      return {start,end,source};
    });
    const frames=Math.ceil(end*24);
    const emit=clip('combo',end);
    // Mix in local coordinates so the same clip works on scaled rigs. A
    // missing track is the bind pose, never the preceding pose held forever.
    for(const b of groups)for(const channel of ['rotation','position']){
      const sets=spans.map(({source})=>(source.animators[b.uuid]?.keyframes??[])
        .filter((k:Obj)=>k.channel===channel).sort((x:Obj,y:Obj)=>x.time-y.time));
      if(sets.every(keys=>!keys.length))continue;
      const flex=channel==='rotation'&&/locks|sleeve|_hem$|cape|wrist_bell|tail_|_wing/.test(b.name);
      const state=sample(sets[0],0),velocity=[0,0,0];
      const values=Array.from({length:frames+1},(_,f)=>{
        const t=end*f/frames;
        let j=0;
        while(j+1<spans.length&&t>spans[j].end)j++;
        const span=spans[j];
        let pose=sample(sets[j],Math.max(0,t-span.start));
        if(t<span.start&&j){
          const prev=spans[j-1],last=sample(sets[j-1],prev.source.length);
          const u=(t-prev.end)/blend,w=u*u*(3-2*u);
          pose=pose.map((n,k)=>last[k]*(1-w)+n*w);
        }
        if(!flex||!follow)return pose;
        // Bounded discrete spring; settle into the exact last source pose.
        const mix=follow*Math.min(1,(frames-f)/4);
        return pose.map((n,k)=>{
          velocity[k]=.55*velocity[k]+.38*(n-state[k]);
          state[k]+=velocity[k];
          return n+Math.max(-18,Math.min(18,state[k]-n))*mix;
        });
      });
      emit(b,channel,values);
    }
  }
  return residual;
}
