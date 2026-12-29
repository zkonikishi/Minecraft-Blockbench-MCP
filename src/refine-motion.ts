import {z} from './schema.js';
import {keyValues} from './animation-quality.js';
import {sampleLinear,simplifiedIndices} from './animation-optimize.js';
import type {Sampler} from './visual-motion.js';

type Obj=Record<string,any>;
type V=number[];
type Solid={center:V;edges:V[]};
type Interval=[number,number];
const id=z.string().min(1).max(128);
export const motionSchema=z.object({
  animation:id,moving:id,against:z.array(id).min(1).max(16),
  axis:z.enum(['auto','x','y','z']).default('auto'),
  max_shift:z.number().positive().max(8).default(2),
  gap:z.number().min(0).max(1).default(.04),
  fps:z.number().int().min(10).max(60).default(40),
}).strict();
type Motion=z.infer<typeof motionSchema>;
const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:V,b:V)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const normals=(e:V[])=>e.map((v,i)=>cross(v,e[(i+1)%3]));
const EPS=1e-6;

// Parallelepiped with three world-space half edges. Nested nonuniform scale
// may shear a cube, so normals need not be parallel to its edges.
function solid(cube:Obj):Solid{
  const mesh=cube.mesh,p=mesh?.geometry?.attributes?.position;
  if(!p||!p.count||p.count>256)throw Error('Unsupported rendered cube');
  mesh.updateWorldMatrix(true,false);
  const m=mesh.matrixWorld.elements;
  const center=m.slice(12,15),edges:V[]=[];
  for(let k=0;k<3;k++){
    let lo=Infinity,hi=-Infinity;
    for(let i=0;i<p.count;i++){
      const x=k===0?p.getX(i):k===1?p.getY(i):p.getZ(i);
      lo=Math.min(lo,x);hi=Math.max(hi,x);
    }
    const edge=[0,1,2].map(j=>{
      const d=m[4*k+j];center[j]+=d*(lo+hi)/2;return d*(hi-lo)/2;
    });
    if(!edge.every(Number.isFinite)||Math.hypot(...edge)<1e-5)throw Error('Flat or hidden cube in motion pair');
    edges.push(edge);
  }
  if(!center.every(Number.isFinite)||Math.abs(dot(edges[0],cross(edges[1],edges[2])))<1e-10)
    throw Error('Degenerate motion sample');
  return {center,edges};
}

// Intersection of all forbidden scalar translation intervals for a single
// pair (six face normals + nine cross products). Touching is not penetration.
export function separationRanges(a:Solid,b:Solid,directions:V[],gap:number){
  const diff=a.center.map((x,i)=>x-b.center[i]);
  const ranges:Interval[]=directions.map(()=>[-Infinity,Infinity]);
  let depth=Infinity;
  const axes=[...normals(a.edges),...normals(b.edges),...a.edges.flatMap(e=>b.edges.map(f=>cross(e,f)))];
  for(const axis of axes){
    const length=Math.hypot(...axis);if(length<1e-10)continue;
    const n=axis.map(x=>x/length),d=dot(n,diff);
    let radius=0;
    for(const edges of [a.edges,b.edges])for(const edge of edges)radius+=Math.abs(dot(n,edge));
    depth=Math.min(depth,radius-Math.abs(d));
    for(let k=0;k<directions.length;k++){
      const v=dot(n,directions[k]),r=ranges[k],bound=radius+gap;
      if(Math.abs(v)<1e-9){if(Math.abs(d)>=bound){r[0]=1;r[1]=0;}continue;}
      const x=(-bound-d)/v,y=(bound-d)/v;
      r[0]=Math.max(r[0],Math.min(x,y));r[1]=Math.min(r[1],Math.max(x,y));
    }
  }
  return {depth:Math.max(0,depth),ranges};
}

function exit(ranges:Interval[],sign:number,start=0){
  let d=start;
  const sorted=ranges.map(([x,y])=>sign>0?[x,y]:[-y,-x]).sort((a,b)=>a[0]-b[0]);
  for(const [lo,hi] of sorted){
    if(lo>=d)break;
    if(hi>d)d=hi+1e-5;
  }
  return d;
}
function unique(list:Obj[],name:string){
  const hit=list.filter(c=>c.uuid===name||c.name===name);
  if(hit.length!==1)throw Error('Missing or ambiguous motion node: '+name);
  return hit[0];
}
function descendants(elements:Obj[],node:Obj){
  return elements.filter(c=>{
    for(let o=c;o&&typeof o==='object';o=o.parent)if(o===node)return true;
    return false;
  });
}
function schedule(duration:number,fps:number,keys:Obj[],verify:boolean){
  if(!Number.isFinite(duration)||duration<=0||duration*fps>240||keys.length>256)throw Error('Motion sample budget exceeded');
  if(verify)fps*=2;
  const times=new Set<number>([duration,...keys.map(k=>k.time)]);
  for(let i=0;i<duration*fps;i++)times.add(i/fps);
  const list=[...times].sort((a,b)=>a-b);
  if(list.length>(verify?512:256)||list.some(t=>!Number.isFinite(t)||t<0||t>duration))throw Error('Invalid or excessive sample times');
  return list;
}
type Frame={time:number;depth:number;ranges:Interval[][]};
function solve(frames:Frame[],spec:Motion,loop:boolean){
  let best:{axis:number;d:number[];score:number}|undefined;
  for(const axis of [0,1,2]){
    if(spec.axis!=='auto'&&spec.axis!=='xyz'[axis])continue;
    for(const sign of [1,-1]){
      const values=frames.map(f=>f.depth>EPS?exit(f.ranges[axis],sign):0);
      // Two-frame taper without reducing required clearance. Retest every
      // increased offset against all obstacles, including initially clear ones.
      const d=frames.map((f,i)=>{
        const need=Math.max(values[i],(values[i-1]??0)*.55,(values[i+1]??0)*.55);
        return need?exit(f.ranges[axis],sign,need):0;
      });
      if(loop){
        const j=d.length-1,amount=Math.max(d[0],d[j]);
        if(amount)d[0]=d[j]=exit([...frames[0].ranges[axis],...frames[j].ranges[axis]],sign,amount);
      }
      if(d.some(x=>!Number.isFinite(x)||x>spec.max_shift))continue;
      const score=d.reduce((s,x,i)=>s+x*x+2*(x-(d[i-1]??x))**2,0);
      if(!best||score<best.score)best={axis,d:d.map(x=>sign*x),score};
    }
  }
  return best;
}

// A face normal is one of the SAT axes, including under non-uniform scale
// and shear. Cull only if even the largest permitted translation on any
// allowed local axis cannot reach the padded interval. An ordinary AABB
// test would incorrectly drop clear obstacles reached by the taper.
type Face={n:V;r:number};
function faces(a:Solid):Face[]{
  const out:Face[]=[];
  for(const axis of normals(a.edges)){
    const length=Math.hypot(...axis);
    if(length<1e-10)continue;
    const n=axis.map(x=>x/length);
    out.push({n,r:a.edges.reduce((s,e)=>s+Math.abs(dot(e,n)),0)});
  }
  return out;
}
function outside(a:Solid,planes:Face[],b:Solid,vectors:V[],gap:number,shift:number){
  for(const {n,r} of planes){
    const d=Math.abs((a.center[0]-b.center[0])*n[0]+(a.center[1]-b.center[1])*n[1]+(a.center[2]-b.center[2])*n[2]);
    let radius=r;
    for(const e of b.edges)radius+=Math.abs(dot(n,e));
    if(d<=radius+gap)continue;
    let reach=0;
    for(const v of vectors)reach=Math.max(reach,Math.abs(dot(n,v)));
    const upper=radius+gap+shift*reach;
    if(d>upper+EPS*Math.max(1,upper))return true;
  }
  return false;
}

function prepare(model:Obj,spec:Motion,verify:boolean){
  const g=globalThis as any,groups:Obj[]=g.Group.all,elements:Obj[]=g.Outliner.elements;
  const bone=unique(groups,spec.moving),clip=unique(model.animations??[],spec.animation);
  const left=descendants(elements,bone);
  const right=[...new Set(spec.against.flatMap(s=>descendants(elements,unique([...groups,...elements],s))))];
  if(!left.length||!right.length||right.some(c=>left.includes(c)))throw Error('Choose two disjoint rendered parts');
  const moved=new Set(left);
  for(const c of [...left,...right]){
    if(c.type!=='cube')throw Error('Only solid cube motion pairs supported');
    for(let n=c;n&&typeof n==='object';n=n.parent)
      if(n.visibility===false||n.export===false||(moved.has(c)&&n.locked)||/^(hitbox$|shadow$|b_|ob_)/i.test(n.name??''))
        throw Error('Protected motion pair');
  }
  const target=clip.animators?.[bone.uuid];
  const keys:Obj[]=(target?.keyframes??[]).filter((k:Obj)=>k.channel==='position').sort((a:Obj,b:Obj)=>a.time-b.time);
  if(clip.locked||target?.locked||keys.some((k,i)=>k.locked||!keyValues(k)||(k.interpolation??'linear')!=='linear'||(i&&k.time-keys[i-1].time<1e-6))||
     clip.anim_time_update||clip.blend_weight||clip.start_delay||clip.loop_delay)
    throw Error('Need a numeric linear position track and unmodified playback clock');
  // Do not turn dynamic expressions into baked offsets.
  for(const t of Object.values<Obj>(clip.animators??{}))if(t.type!=='effect')
    for(const k of t.keyframes??[])if(['position','rotation','scale'].includes(k.channel)&&!keyValues(k))
      throw Error('Dynamic or multi-point motion cannot be safely repaired');
  // Include sub-frame peaks of the obstacle and of both parent chains.
  const ancestors=new Set<string>();
  for(const c of [...left,...right])for(let n=c;n&&typeof n==='object';n=n.parent)ancestors.add(n.uuid);
  const breaks=new Set<number>(keys.map(k=>k.time));
  for(const [id,track] of Object.entries<Obj>(clip.animators??{})){
    if(!ancestors.has(id))continue;
    for(const k of track.keyframes??[])if(['position','rotation','scale'].includes(k.channel))breaks.add(k.time);
  }
  const times=schedule(clip.length,spec.fps,[...breaks].map(time=>({time})),verify);
  if(times.length*left.length*right.length>(verify?160000:80000))throw Error('Motion pair budget exceeded; select smaller parts');
  return {spec,bone,clip,left,right,keys,times,ancestors,frames:[] as Frame[]};
}
type Job=ReturnType<typeof prepare>;
type Stats={batches:number;poses:number;requested:number;pairs:number;pruned:number};
function visit(job:Job,time:number,shape:(c:Obj)=>Solid,verify:boolean,stats:Stats){
  const {bone,spec,left,right,frames}=job;
  const parent=(bone.mesh??bone.scene_object)?.parent;
  if(!parent)throw Error('Missing rendered bone parent');
  parent.updateWorldMatrix(true,false);
  const m=parent.matrixWorld.elements;
  // Native Generic position keys use the parent's local basis, including
  // positive X (do not apply the GeckoLib exporter's handedness change).
  const vectors=[0,1,2].map(i=>[0,1,2].map(j=>m[4*i+j]));
  const ranges:Interval[][]=[[],[],[]];
  let depth=0;
  const obstacles=right.map(shape);
  const axes=spec.axis==='auto'?vectors:[vectors['xyz'.indexOf(spec.axis)]];
  for(const obj of left){
    const a=shape(obj),planes=faces(a);
    for(const b of obstacles){
      stats.pairs++;
      if(outside(a,planes,b,axes,spec.gap,verify?0:spec.max_shift)){
        stats.pruned++;continue;
      }
      const r=separationRanges(a,b,vectors,spec.gap);
      depth=Math.max(depth,r.depth);
      if(!verify)r.ranges.forEach((v,i)=>{if(v[0]<v[1])ranges[i].push(v);});
    }
  }
  frames.push({time,depth,ranges});
}

function finish(job:Job,uid:()=>string,verify:boolean){
  const {bone,clip,spec,frames,times,keys}=job;
  if(frames.length!==times.length)throw Error('Incomplete motion sampling');
  const hits=frames.filter(f=>f.depth>EPS);
  const report={animation:clip.name,moving:bone.name,against:spec.against,
    peakTime:hits.length?hits.reduce((a,b)=>a.depth>=b.depth?a:b).time:null,samples:frames.length,collidingSamples:hits.length,peakDepth:Math.max(...frames.map(f=>f.depth)),
    times:hits.slice(0,6).map(f=>f.time),newKeys:0,modifiedKeys:0,blocked:false};
  if(!hits.length||verify)return report;
  const solution=solve(frames,spec,clip.loop==='loop');
  if(!solution)return {...report,blocked:true};
  const {d,axis}=solution;
  const track=clip.animators[bone.uuid]??={name:bone.name,type:'bone',keyframes:[]};
  const generated=new Set<Obj>();
  const values=frames.map(({time})=>keys.length?sampleLinear(keys,time):[0,0,0]);
  for(const [i,{time}] of frames.entries()){
    if(!d[i]&&!d[i-1]&&!d[i+1])continue;
    const n=values[i][axis]+d[i],k=keys.find(k=>k.time===time);
    if(k){
      if(d[i]){k.data_points[0]['xyz'[axis]]=String(n);report.modifiedKeys++;}
    }else{
      values[i][axis]=n;
      const [x,y,z]=values[i].map(String);
      const fresh={uuid:uid(),channel:'position',time,interpolation:'linear',data_points:[{x,y,z}]};
      track.keyframes.push(fresh);generated.add(fresh);
    }
  }
  // Treat all original position keys as hard anchors. Drop only generated
  // keys that lie on the chord, never simplify authored rotation or scale.
  const sorted=Array.from<Obj>([...keys,...generated]).sort((a,b)=>a.time-b.time);
  let first=0;
  for(let i=1;i<sorted.length;i++){
    if(generated.has(sorted[i])&&i!==sorted.length-1)continue;
    const segment=sorted.slice(first,i+1);
    const keep=new Set(simplifiedIndices(segment,1e-8));
    segment.forEach((k,j)=>{if(!keep.has(j))generated.delete(k);});
    first=i;
  }
  const existing=new Set(keys);
  track.keyframes=track.keyframes.filter((k:Obj)=>k.channel!=='position'||existing.has(k)||generated.has(k));
  track.keyframes.sort((a:Obj,b:Obj)=>a.time-b.time);
  report.newKeys=generated.size;
  return {...report,axis:'xyz'[axis],maxShift:Math.max(...d.map(Math.abs))};
}

export async function refineMotions(model:Obj,specs:Motion[],sample:Sampler,uid:()=>string,verify=false){
  const stats:Stats={batches:0,poses:0,requested:0,pairs:0,pruned:0};
  const jobs:Job[]=[],reports:ReturnType<typeof finish>[]=[];
  const seen=new Set<string>(),changed=new Set<string>();
  async function flush(){
    if(!jobs.length)return;
    const schedule=new Map<number,Job[]>();
    for(const job of jobs){
      stats.requested+=job.times.length;
      for(const t of job.times){
        let batch=schedule.get(t);
        if(!batch)schedule.set(t,batch=[]);
        batch.push(job);
      }
    }
    const times=[...schedule.keys()].sort((a,b)=>a-b);
    let index=0;
    stats.batches++;
    await sample(jobs[0].clip.uuid,times,time=>{
      if(time!==times[index++])throw Error('Incomplete motion sampling');
      stats.poses++;
      // No geometry or matrices survive a pose boundary or a project switch.
      const cache=new Map<Obj,Solid>();
      const shape=(c:Obj)=>{
        let value=cache.get(c);
        if(!value)cache.set(c,value=solid(c));
        return value;
      };
      for(const job of schedule.get(time)!)visit(job,time,shape,verify,stats);
    });
    if(index!==times.length)throw Error('Incomplete motion sampling');
    for(const job of jobs)reports.push(finish(job,uid,verify));
    jobs.length=0;changed.clear();
  }
  for(const spec of specs){
    let job=prepare(model,spec,verify);
    const key=JSON.stringify([job.clip.uuid,job.bone.uuid]);
    if(seen.has(key))throw Error('Combine obstacles for the same moving bone');
    seen.add(key);
    // A prior repair can add sub-frame knots to a later obstacle/ancestor.
    // Finish it and derive the dependent schedule again, in authoring order.
    if(jobs.length&&(job.clip.uuid!==jobs[0].clip.uuid||
        (!verify&&[...changed].some(id=>job.ancestors.has(id))))){
      await flush();
      job=prepare(model,spec,verify);
    }
    jobs.push(job);changed.add(job.bone.uuid);
  }
  await flush();
  return {reports,stats};
}

export async function refineMotion(model:Obj,spec:Motion,sample:Sampler,uid:()=>string,verify=false){
  return (await refineMotions(model,[spec],sample,uid,verify)).reports[0];
}
