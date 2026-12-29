import {z} from './schema.js';
import {keyValues} from './animation-quality.js';
import {sampleLinear} from './animation-optimize.js';
import {crop} from './refine-geometry.js';

type Obj=Record<string,any>;
const id=z.string().min(1).max(128);
const axis=z.enum(['x','y','z']);
export const articulation=z.object({
  cube:id, prefix:z.string().regex(/^[a-z][a-z0-9_]{0,29}$/),
  type:z.enum(['auto','cape','hair','sleeve','skirt','joint']).default('auto'),
  segments:z.number().int().min(2).max(12).optional(),
  axis:axis.optional(),pin:z.enum(['min','max']).optional(),
  taper:z.number().min(0).max(.8).default(0),
  bend:z.number().min(-4).max(4).default(0),bend_axis:axis.optional()
}).strict();
export const fabric=z.object({
  animation:id,chain:z.array(id).min(1).max(12).optional(),prefix:id.optional(),
  settle_ticks:z.number().int().min(0).max(20).default(0),
  smoothing:z.number().min(0).max(1).default(0),
  release_angle:z.number().min(0).max(1).default(0),
  driver:id.optional(),axis:axis.default('x'),input_axis:axis.optional(),
  stiffness:z.number().min(4).max(32).default(14),damping:z.number().min(.35).max(2).default(.8),
  wind:z.number().min(-30).max(30).default(6),cycles:z.number().int().min(1).max(8).default(1),
  inertia:z.number().min(0).max(2).default(.7),limit:z.number().min(1).max(60).default(22)
}).strict();
type Fabric=z.infer<typeof fabric>;
function single(list:Obj[],key:string){
  const a=list.filter(v=>v.name===key||v.uuid===key);
  if(a.length!==1)throw Error('Missing or ambiguous part: '+key);
  return a[0];
}
const unsafe=(v:Obj)=>v.locked||v.export===false||v.visibility===false||/^(hitbox$|shadow$|b_|ob_)/i.test(v.name);
function index(m:Obj){
  const parents=new Map<string,Obj>(),lists=new Map<string,any[]>();
  function walk(nodes:any[],parent:Obj,depth:number){
    if(depth>100)throw Error('Rig depth');
    for(const n of nodes){
      const uuid=typeof n==='string'?n:n.uuid;
      if(!uuid||parents.has(uuid))throw Error('Rig tree is ambiguous');
      parents.set(uuid,parent);lists.set(uuid,nodes);
      if(typeof n!=='string')walk(n.children,single(m.groups,uuid),depth+1);
    }
  }
  walk(m.outliner,{},0);
  return {parents,lists};
}
export function articulate(m:Obj,items:z.infer<typeof articulation>[],protectedIds:Set<string>,uid:()=>string){
  if(!items.length)return [];
  if(!Array.isArray(m.groups))throw Error('Need Blockbench 5 group table');
  const {parents,lists}=index(m),used=new Set<string>();
  const names=new Set(m.groups.map((b:Obj)=>b.name.toLowerCase()));
  return items.map(r=>{
    const c=single(m.elements,r.cube),parent=parents.get(c.uuid);
    if(!parent||used.has(c.uuid)||unsafe(c)||protectedIds.has(c.uuid)||c.inflate||
      c.stretch?.some((n:number)=>n!==1)||c.rotation?.some(Boolean)||(c.box_uv??m.meta?.box_uv)||
      (c.type??'cube')!=='cube'||!c.faces||m.animations?.some((a:Obj)=>a.animators?.[c.uuid]))
      throw Error('Need an editable, unrotated per-face cube without a direct track');
    used.add(c.uuid);
    for(let p:Obj|undefined=parent;p?.uuid;p=parents.get(p.uuid))if(unsafe(p))throw Error('Protected rig parent');
    const type=r.type!=='auto'?r.type:/hair|发丝|头发/i.test(c.name)?'hair':/sleeve|袖/i.test(c.name)?'sleeve':
      /skirt|裙/i.test(c.name)?'skirt':/cape|cloak|披风|scarf/i.test(c.name)?'cape':'joint';
    const size=[0,1,2].map(i=>c.to[i]-c.from[i]);
    if(!size.every(v=>Number.isFinite(v)&&v>0))throw Error('Empty segment');
    const axis=r.axis?'xyz'.indexOf(r.axis):type==='cape'||type==='skirt'?1:size.indexOf(Math.max(...size));
    const bend=r.bend_axis?'xyz'.indexOf(r.bend_axis):axis===2?1:2;
    if(axis===bend&&r.bend)throw Error('Bend must be transverse');
    const count=r.segments??(type==='joint'?2:Math.max(2,Math.min(6,Math.round(size[axis]/3))));
    const pivot=parent.origin?.[axis];
    const high=r.pin?r.pin==='max':axis===1||pivot==null||Math.abs(c.to[axis]-pivot)<=Math.abs(c.from[axis]-pivot);
    const parts:Obj[]=[],bones:Obj[]=[],nodes:any[]=[];
    let tail=nodes;
    for(let i=0;i<count;i++){
      const name=r.prefix+'_'+(i+1);
      if(names.has(name)||unsafe({name}))throw Error('Reserved or duplicate rig bone: '+name);
      names.add(name);
      const u=i/count,v=(i+1)/count,inset=r.taper*i/(count-1)/2;
      const lo=size.map((_,j)=>j===axis?(high?1-v:u):inset);
      const hi=size.map((_,j)=>j===axis?(high?1-u:v):1-inset);
      const shift=size.map((_,j)=>j===bend?r.bend*u*u:0);
      if(i&&Math.abs(r.bend*(2*i-1)/count**2)>=size[bend]*(1-2*inset))throw Error('Bend would disconnect segments');
      const part=structuredClone(c);
      part.uuid=i?uid():c.uuid;part.name=i?c.name+'_part_'+(i+1):c.name;
      part.autouv=0;
      part.from=size.map((n,j)=>c.from[j]+n*lo[j]+shift[j]);
      part.to=size.map((n,j)=>c.from[j]+n*hi[j]+shift[j]);
      part.origin=size.map((_,j)=>j===axis?(high?part.to[j]:part.from[j]):(part.from[j]+part.to[j])/2);
      for(const [side,f] of Object.entries<Obj>(part.faces))crop(f,side,lo,hi);
      const bone={name,uuid:uid(),origin:[...part.origin],rotation:[0,0,0],export:true,visibility:true};
      const node={uuid:bone.uuid,isOpen:false,children:[part.uuid]};
      tail.push(node);tail=node.children;parts.push(part);bones.push(bone);
    }
    const list=lists.get(c.uuid)!;
    list.splice(list.indexOf(c.uuid),1,nodes[0]);
    m.elements.splice(m.elements.indexOf(c),1,...parts);m.groups.push(...bones);
    for(const col of m.collections??[])if(Array.isArray(col.children))
      col.children=col.children.flatMap((x:string)=>x===c.uuid?parts.map(p=>p.uuid):[x]);
    return {prefix:r.prefix,type,axis:'xyz'[axis],pin:high?'max':'min',parent:parent.name??null,
      bones:bones.map(b=>b.name),pivots:bones.map(b=>b.origin)};
  });
}

// Driven, damped angular chain. Four fixed substeps per game tick. The
// preceding link is the rest target; only relative joint angles are baked.
export function simulateFabric(spec:Fabric,input:number[],count:number,loop:boolean){
  const ticks=input.length-1;
  if(ticks<1||!input.every(Number.isFinite))throw Error('Invalid cloth input');
  if(loop&&Math.abs(input[0]-input[ticks])>.001)throw Error('Open driver seam');
  const q=Array(count).fill(0),v=Array(count).fill(0);
  const rows:number[][]=[];
  const step=1/80;
  function advance(i:number){
    const t=i%ticks,delta=input[t+1]-input[t];
    for(let sub=0;sub<4;sub++){
      for(let j=count-1;j>=0;j--){
        const w=spec.stiffness/(1+.08*j);
        const target=(j?q[j-1]:0)+spec.wind*Math.sin(2*Math.PI*spec.cycles*(t+sub/4)/ticks-.38*j)/count;
        const force=w*w*(target-q[j])-2*spec.damping*w*v[j]-spec.inertia*delta*20*w/(count+j);
        v[j]+=force*step;q[j]+=v[j]*step;
        if(Math.abs(q[j])>spec.limit){q[j]=Math.sign(q[j])*spec.limit;v[j]=0;}
      }
    }
  }
  if(loop)for(let i=0;i<Math.ceil(240/ticks)*ticks;i++)advance(i);
  for(let i=0;i<=ticks;i++){
    const envelope=loop?1:Math.min(1,i/2,(ticks-i)/Math.max(2,Math.min(8,ticks*.2)));
    rows.push(q.map((angle,j)=>Math.round(Math.max(-spec.limit,Math.min(spec.limit,angle-(j?q[j-1]:0)))*envelope*10000)/10000));
    if(i<ticks)advance(i);
  }
  // Smooth on a closed ring for loops; anchored endpoints for one-shots.
  if(spec.smoothing){
    const original=rows.slice();
    for(let i=loop?0:1;i<ticks;i++){
      const a=original[(i+ticks-1)%ticks],b=original[i],c=original[i+1===ticks&&loop?0:i+1];
      rows[i]=b.map((n,j)=>+(n+spec.smoothing*(a[j]-2*n+c[j])/4).toFixed(4));
    }
  }
  const rest=spec.settle_ticks??0;
  if(spec.release_angle&&!rest)throw Error('Release angle requires settle_ticks');
  if(rest){
    if(loop||rest+3>ticks)throw Error('Require a one-shot clip with room to settle');
    const stop=ticks-rest,span=Math.min(8,stop-1),begin=stop-span;
    // Fade world angles, then difference them back into joint space. A small
    // explicit final step can survive display-entity update coalescing.
    const global=rows[begin].slice();
    for(let j=1;j<count;j++)global[j]+=global[j-1];
    const target=global.map(x=>Math.sign(x)*Math.min(Math.abs(x),spec.release_angle||0));
    for(let i=begin+1;i<=ticks;i++){
      const u=Math.min(1,(i-begin)/(span-1)),mix=u*u*(3-2*u);
      const pose=global.map((x,j)=>i>=stop?0:x+(target[j]-x)*mix);
      rows[i]=pose.map((x,j)=>+Math.max(-spec.limit,Math.min(spec.limit,x-(j?pose[j-1]:0))).toFixed(4));
    }
  }
  if(loop)rows[ticks]=[...rows[0]];
  return rows;
}

export function animateFabric(m:Obj,items:Fabric[],chains:{prefix:string;bones:string[]}[],uid:()=>string){
  if(!items.length)return [];
  const {parents}=index(m);
  let total=0;
  return items.map(s=>{
    if(!!s.prefix===!!s.chain)throw Error('Choose a rig prefix or an existing chain');
    const ids=s.chain??chains.find(c=>c.prefix===s.prefix)?.bones;
    if(!ids)throw Error('Unknown chain prefix');
    const bones=ids.map(k=>single(m.groups,k)),a=single(m.animations??[],s.animation);
    const ticks=Math.round(a.length*20);
    if(!Number.isFinite(ticks)||ticks<4||ticks>600||Math.abs(ticks/20-a.length)>1e-6||
      a.locked||a.anim_time_update||a.start_delay||a.loop_delay||a.blend_weight)throw Error('Need an editable 4..600 tick clip');
    total+=bones.length*(ticks+1);
    if(total>10000)throw Error('Cloth budget exceeded');
    for(const [i,b] of bones.entries()){
      const parent=parents.get(b.uuid);
      if(!parent||i&&parent.uuid!==bones[i-1].uuid)throw Error('Cloth links must form a parent chain');
      for(let p:Obj|undefined=b;p?.uuid;p=parents.get(p.uuid))if(unsafe(p))throw Error('Protected cloth bone');
      const existing=a.animators?.[b.uuid];
      if(existing?.locked||existing?.keyframes?.some((k:Obj)=>k.channel==='rotation'))
        throw Error('Would replace existing cloth keys: '+b.name);
    }
    const driver=s.driver?single(m.groups,s.driver):null;
    const keys:Obj[]=driver?(a.animators?.[driver.uuid]?.keyframes??[]).filter((k:Obj)=>k.channel==='rotation').sort((x:Obj,y:Obj)=>x.time-y.time):[];
    if(driver&&(!keys.length||bones.includes(driver)||keys.some((k,i)=>!keyValues(k)||!Number.isFinite(k.time)||
      k.time<0||k.time>a.length||(i&&k.time<=keys[i-1].time)||(k.interpolation??'linear')!=='linear')))
      throw Error('Expected a separate numeric linear rotation driver');
    const d='xyz'.indexOf(s.input_axis??s.axis);
    const input=Array.from({length:ticks+1},(_,i)=>driver?sampleLinear(keys,i/20)[d]:0);
    const rows=simulateFabric(s,input,bones.length,a.loop==='loop');
    const peak=Math.max(...rows.flat().map(Math.abs));
    if(!peak)throw Error('Cloth did not move');
    a.animators??={};
    bones.forEach((bone,j)=>{
      const track=a.animators[bone.uuid]??={name:bone.name,type:'bone',keyframes:[]};
      rows.forEach((r,i)=>track.keyframes.push({uuid:uid(),channel:'rotation',time:i/20,interpolation:'linear',
        data_points:[{x:'0',y:'0',z:'0',[s.axis]:String(r[j])}]}));
      track.keyframes.sort((x:Obj,y:Obj)=>x.time-y.time);
    });
    return {animation:a.name,bones:bones.map(b=>b.name),axis:s.axis,keys:rows.length*bones.length,peak,loop:a.loop==='loop',restTicks:s.settle_ticks,tailPeak:Math.max(...rows.at(-1)!.map(Math.abs)),maxStep:Math.max(...rows.slice(1).flatMap((r,i)=>r.map((x,j)=>Math.abs(x-rows[i][j]))))};
  });
}
