import {z} from './schema.js';
import type {Scaffold} from './design.js';

type Obj=Record<string,any>;
const coordinate=z.number().min(-96).max(96);
export const vec=z.tuple([coordinate,coordinate,coordinate]);
export const label=z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const pixelGrid=z.array(z.string().regex(/^[.0-3]{1,96}$/)).min(1).max(96);
const reference=z.object({front:pixelGrid,side:pixelGrid.optional(),back:pixelGrid.optional()}).strict();
const color=z.string().regex(/^#[a-fA-F0-9]{6}$/);
const piece=z.object({
  name:label,parent:label,from:vec,to:vec,mirror:z.boolean().optional(),
  // Vector to the end of a quadratic path, with the control point relative to the first cube.
  curve:z.object({via:vec,end:vec,steps:z.number().int().min(2).max(24)}).strict().optional()
}).strict();
export const style=z.object({
  prompt:z.string().trim().min(1).max(512),name:label,
  finish:z.enum(['vanilla','embroidered']),props:z.array(z.enum(['fan','bell','blade','cape'])).max(4),
  clearance:z.boolean(),performance:z.boolean(),glow:z.boolean(),
  figure:z.enum(['classic','hero','chibi']),
  drapes:z.array(z.enum(['hair','sleeves','skirt'])).max(3),
  stretch:z.tuple([z.number(),z.number(),z.number()]),
  colors:z.tuple([color,color,color,color]),reference,
  combo:z.object({
    steps:z.array(z.enum(['attack','hurt','turn','ik_reach'])).min(2).max(6),
    blend:z.number().min(.05).max(.6).default(.15),follow:z.number().min(0).max(1).default(.6)
  }).strict(),
  materials:z.object({strength:z.number().min(0).max(4).default(1),
    cloth:z.number().min(0).max(1).default(.82),metal:z.number().min(0).max(1).default(.24)}).strict(),
  hullBudget:z.number().int().min(8).max(256),relief:z.number().int().min(1).max(16),
  face:z.enum(['square','tapered']),
  geometry:z.enum(['preset','free','hull']),
  joints:z.array(z.object({name:label,parent:label,origin:vec}).strict()).max(40),
  ik:z.union([
    z.object({plane:z.enum(['xy','yz','zx']),bones:z.array(label).min(2).max(16),
      end:z.tuple([coordinate,coordinate]),target:z.tuple([coordinate,coordinate])}).strict(),
    z.object({plane:z.literal('xyz'),bones:z.array(label).min(2).max(16),end:vec,target:vec,pole:vec.optional()}).strict()
  ]),
  blend:z.object({first:label,second:label,transition:z.enum(['constant','smooth']).optional(),weight:z.number().min(0).max(1)}).strict(),
  parts:z.array(piece).max(24),accessories:z.array(z.enum(['crown','pack','wings','tail','pincers','middle_legs'])).max(6),
  tail_target:z.tuple([coordinate,coordinate]),gradient:z.boolean(),share:z.boolean(),motion:z.number().min(0).max(1),
  palette:z.enum(['moss','frost','copper'])
}).partial().strict();
export type Style=z.infer<typeof style>;

function measure(rows:string[]){
  const widths:number[]=[],hist=[0,0,0,0];
  let minX=Infinity,maxX=-1;
  for(const row of rows){
    if(row.length!==rows[0].length)throw Error('Reference rows must have equal width');
    let start=Infinity,end=-1;
    for(let x=0;x<row.length;x++)if(row[x]!=='.'){
      start=Math.min(x,start);end=x;hist[+row[x]]++;
    }
    minX=Math.min(start,minX);maxX=Math.max(end,maxX);
    widths.push(Math.max(0,end-start+1));
  }
  if(maxX<0)throw Error('Empty reference');
  const first=widths.findIndex(Boolean),last=widths.length-1-[...widths].reverse().findIndex(Boolean);
  return {width:maxX-minX+1,height:last-first+1,hist,profile:widths.slice(first,last+1)};
}
export function proportions(a:Style,upright:boolean,dragon:boolean){
  const stretch=a.stretch??[1,1,1];
  if(stretch.some(n=>n<.5||n>2))throw Error('stretch must be between 0.5 and 2');
  const r=a.reference;
  if(!r)return {stretch};
  const front=measure(r.front),side=r.side&&measure(r.side),back=r.back&&measure(r.back);
  const fit=(n:number)=>+Math.min(2,Math.max(.5,n)).toFixed(4);
  const height=upright?32:23;
  const x=(front.width/front.height+(back?back.width/back.height:front.width/front.height))/2;
  return {reference:{front,back,side},stretch:a.stretch??[fit(x*height/(upright?16:dragon?60:12)),1,
    side?fit((side.width/side.height)*height/(upright?8:42)):1]};
}

export function customScaffold(base:Scaffold,a:Style):Scaffold{
  return (shape,scale,hitbox)=>{
    const result=base(shape,scale,hitbox),{create_groups:bones,create_cubes:cubes}=result;
    const upright=shape==='biped',top=upright?32:23;
    const names=new Set(bones.map(b=>b.name)),parts=new Set(cubes.map(c=>c.name));
    function bone(name:string,parent:string,origin:number[]){
      if(names.has(name)||!names.has(parent))throw Error('Duplicate bone or missing parent: '+name);
      names.add(name);bones.push({name,parent,origin});
    }
    function box(name:string,parent:string,from:number[],to:number[]){
      if(!names.has(parent)||parent.endsWith('_leg')&&!name.endsWith('_shape'))throw Error('Invalid attachment: '+parent);
      if(parts.has(name)||cubes.length>=256)throw Error('Duplicate part or too many cubes: '+name);
      if(from[1]<0||from.some((n,i)=>to[i]-n<.01||to[i]-n>96))throw Error('Invalid bounds: '+name);
      parts.add(name);cubes.push({name,parent,from,to});
    }
    const additions=new Set(a.accessories??[]);
    if(additions.has('middle_legs')&&upright)throw Error('middle_legs requires quadruped or dragon');
    if(additions.has('crown')){
      const z=upright?0:-13;
      bone('crown','head',[0,top,z]);
      box('crown_band','crown',[-4,top,z-4],[4,top+1,z+4]);
      for(let x=-3;x<=3;x+=2)box('crown_gem_'+(x+3),'crown',[x-.5,top+1,z-4],[x+.5,top+3,z-3]);
    }
    if(additions.has('pack')){
      if(!upright)throw Error('Backpack requires biped');
      bone('pack','body',[0,21,2]);
      box('pack','pack',[-3,14,2],[3,22,5]);box('pack_cuff','pack',[-3,19,5],[3,21,6]);
    }
    if(additions.has('tail')&&upright)for(let i=0;i<4;i++){
      const name='tail_'+(i+1),z=2+i*3;
      bone(name,i?'tail_'+i:'body',[0,13,z]);
      box(name+'_tip',name,[-1,12,z],[1,14,z+3]);
    }
    for(const [side,s] of [['left',1],['right',-1]] as const){
      const span=(name:string,parent:string,x:number,y:number,z:number,w:number,h:number,d:number)=>
        box(side+'_'+name,parent,[s*x-w/2,y,z],[s*x+w/2,y+h,z+d]);
      if(additions.has('wings')&&shape!=='dragon'){
        const n=side+'_wing',y=upright?22:16,z=upright?3:0;
        bone(n,'body',[s*3,y,z]);bone(n+'_tip',n,[s*12,y,z]);
        span('wing_inner',n,7.5,y-4,z,9,5,1);
        span('wing_outer',n+'_tip',16,y-2,z,8,3,1);
      }
      if(additions.has('middle_legs')){
        const n=side+'_middle_leg';
        bone(n,'body_root',[s*4,11,0]);span('middle_leg_shape',n,4,0,-2,4,11,4);
      }
      if(additions.has('pincers')){
        const n=side+'_pincer',z=upright?-2:-17,x=upright?6:3;
        bone(n,upright?side+'_arm':'jaw',[s*x,14,z]);
        span('pincer',n,x,13,z-4,2,2,4);
        span('pincer_gem',n,x-.5,13,z-6,1,2,2);
      }
    }
    for(const p of a.parts??[]){
      const count=p.curve?.steps??1;
      for(let i=0;i<count;i++){
        const t=i/Math.max(1,count-1),c=p.curve;
        const shift=(v:number[])=>v.map((n,k)=>n+(c?2*t*(1-t)*c.via[k]+t*t*c.end[k]:0));
        const lo=shift(p.from),hi=shift(p.to),name=p.name+(c?'_'+i:'');
        box(name,p.parent,lo,hi);
        if(p.mirror)box(name+'_mirror',p.parent,[-hi[0],lo[1],lo[2]],[-lo[0],hi[1],hi[2]]);
      }
    }
    // Apply stretch in design(), after that function has attached its own detail cubes.
    return result;
  };
}

export function secondary(model:Obj,weight:number){
  let index=0;
  for(const clip of model.animations){
    if(!['idle','walk','attack'].includes(clip.name))continue;
    for(const bone of model.groups){
      const n=bone.name,sign=n.startsWith('right')?-1:1;
      const tail=/^tail_(\d+)$/.exec(n);
      const wing=n.endsWith('_wing')||n.endsWith('_wing_tip');
      const jaw=n==='jaw',pincer=n.endsWith('_pincer'),middle=n.endsWith('_middle_leg');
      if(!tail&&!wing&&!jaw&&!pincer&&!middle)continue;
      const uid=()=>bone.uuid.slice(0,14)+'6'+bone.uuid.slice(15,24)+(++index).toString(16).padStart(12,'0');
      if(middle){
        if(clip.name==='walk'){
          const source=model.groups.find((g:Obj)=>g.name===n.replace('_middle_','_back_'));
          const track=structuredClone(clip.animators[source.uuid]);
          for(const key of track.keyframes)key.uuid=uid();
          clip.animators[bone.uuid]={...track,name:n};
        }
        continue;
      }
      if(!weight)continue;
      const axis=wing?'z':jaw?'x':'y';
      const amplitude=weight*(wing?sign*20:tail?12:jaw?12:sign*15);
      const lag=tail?Number(tail[1])*.55:n.endsWith('_wing_tip')?.7:0;
      const keyframes=Array.from({length:9},(_,i)=>{
        const t=i/8;
        const wave=clip.name==='attack'?Math.sin(Math.PI*t)**2:
          jaw?(1-Math.cos(2*Math.PI*t))*.25:Math.sin(2*Math.PI*t-lag);
        const value=+(amplitude*wave).toFixed(4);
        const point={x:'0',y:'0',z:'0',[axis]:String(value)};
        return {uuid:uid(),
          time:t*clip.length,channel:'rotation',interpolation:'linear',data_points:[point]};
      });
      clip.animators[bone.uuid]={name:n,type:'bone',rotation_global:false,keyframes};
    }
  }
}

// Solve a planar two-link tail in local XZ coordinates. Positive X is the
// mathematical positive yaw direction. No runtime constraints are required.
export function reach(model:Obj,target:[number,number]){
  const pair=['tail_1','tail_2'].map(n=>model.groups.find((b:Obj)=>b.name===n));
  if(pair.some(b=>!b)||model.groups.some((b:Obj)=>b.name==='tail_3'))
    throw Error('tail_target requires the two-link quadruped or dragon tail');
  const [x,z]=target;
  const a=pair[1].origin[2]-pair[0].origin[2];
  const b=model.elements.find((e:Obj)=>e.name==='tail_tip').to[2]-pair[1].origin[2];
  const radius=Math.hypot(x,z);
  if(radius<1e-5||radius>a+b+1e-6||radius<Math.abs(a-b)-1e-6)throw Error('Unreachable tail target');
  const bend=Math.acos(Math.max(-1,Math.min(1,(radius*radius-a*a-b*b)/(2*a*b))));
  const yaw=Math.atan2(x,z)-Math.atan2(b*Math.sin(bend),a+b*Math.cos(bend));
  const animators:Obj={};
  let serial=0;
  const uid=()=>pair[0].uuid.slice(0,14)+'5'+pair[0].uuid.slice(15,24)+(++serial).toString(16).padStart(12,'0');
  for(const [index,bone] of pair.entries()){
    const radians=index?bend:Math.atan2(Math.sin(yaw),Math.cos(yaw));
    const keyframes=[0,.25,.5,.75,1].map(time=>({
      uuid:uid(),time,channel:'rotation',interpolation:'linear',
      data_points:[{x:'0',y:String(+(radians*180/Math.PI*Math.sin(Math.PI*time)**2).toFixed(6)),z:'0'}]
    }));
    animators[bone.uuid]={name:bone.name,type:'bone',rotation_global:false,keyframes};
  }
  model.animations.push({name:'tail_reach',uuid:uid(),loop:'once',length:1,snapping:24,override:false,animators});
}
