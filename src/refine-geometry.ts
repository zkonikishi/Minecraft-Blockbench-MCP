import {z} from './schema.js';

type Obj=Record<string,any>;
export const rounding=z.object({
  cube:z.string().min(1).max(128),axis:z.enum(['x','y','z']).default('z'),
  radius:z.number().positive().max(64),steps:z.number().int().min(1).max(8).default(3),
}).strict();
const faces=['west','east','down','up','north','south'];
// Signed 1-based axes at the UV origin, before Blockbench quarter turns.
const directions:Record<string,number[]>={
  north:[-1,-2],south:[1,-2],west:[3,-2],east:[-3,-2],up:[1,3],down:[1,-3]
};
export function crop(face:Obj,side:string,low:number[],high:number[]){
  if(face.texture===null)return;
  const angle=face.rotation??0;
  if(!directions[side]||!Number.isInteger(angle)||angle%90||!Array.isArray(face.uv)||
      face.uv.length!==4||!face.uv.every(Number.isFinite))throw Error('Expected per-face UV and quarter turns');
  let [u,v]=directions[side];
  for(let i=0;i<((angle/90)%4+4)%4;i++)[u,v]=[v,-u];
  const src=face.uv;
  face.uv=src.map((_:number,i:number)=>{
    const d=i%2?v:u,axis=Math.abs(d)-1;
    const t=d>0?(i<2?low:high)[axis]:1-(i<2?high:low)[axis];
    return src[i%2]+t*(src[2+i%2]-src[i%2]);
  });
}

// Extrude a rounded rectangle as parallel, non-overlapping solid strips.
// Keep the original UUID on the center; a narrow strip has no inward face.
export function roundCubes(model:Obj,requests:z.infer<typeof rounding>[],uid:()=>string,protectedIds:Set<string>){
  const replacements=new Map<string,Obj[]>();
  let added=0;
  for(const r of requests){
    const hit=model.elements.filter((e:Obj)=>e.uuid===r.cube||e.name===r.cube);
    if(hit.length!==1)throw Error('Missing or ambiguous cube: '+r.cube);
    const c=hit[0];
    if(!c.uuid||replacements.has(c.uuid)||protectedIds.has(c.uuid)||c.locked||c.visibility===false||c.export===false||
      (c.type??'cube')!=='cube'||c.inflate||c.stretch?.some((v:number)=>v!==1)||(c.box_uv??model.meta?.box_uv)||
      !c.faces||model.animations?.some((a:Obj)=>a.animators?.[c.uuid]))
      throw Error('Rounding requires a unique, editable solid per-face cube with no direct track');
    const fixed='xyz'.indexOf(r.axis),x=(fixed+1)%3,y=(fixed+2)%3;
    const size=[0,1,2].map(i=>c.to[i]-c.from[i]);
    if(size.some(n=>!Number.isFinite(n)||n<=0)||2*r.radius>=Math.min(size[x],size[y]))
      throw Error('Radius must be smaller than half the cross-section');
    const parts:Obj[]=[];
    for(let j=-r.steps;j<=r.steps;j++){
      const start=r.radius*(Math.abs(j)-1)/r.steps,end=r.radius*Math.abs(j)/r.steps;
      const inset=j?r.radius-Math.sqrt(r.radius**2-((start+end)/2)**2):0;
      const low=[0,0,0],high=[1,1,1];
      low[x]=(j<0?r.radius-end:j>0?size[x]-r.radius+start:r.radius)/size[x];
      high[x]=(j<0?r.radius-start:j>0?size[x]-r.radius+end:size[x]-r.radius)/size[x];
      low[y]=inset/size[y];high[y]=1-low[y];
      const part=structuredClone(c);
      part.from=size.map((s,i)=>c.from[i]+low[i]*s);
      part.to=size.map((s,i)=>c.from[i]+high[i]*s);
      part.origin=c.origin??[0,0,0];part.autouv=0;
      if(j){part.uuid=uid();part.name=c.name+'_rim_'+(j<0?'l':'r')+Math.abs(j);added++;}
      for(const [side,face] of Object.entries<Obj>(part.faces)){
        if(j&&side===faces[x*2+(j<0?1:0)])face.texture=null;
        else crop(face,side,low,high);
      }
      parts.push(part);
    }
    replacements.set(c.uuid,parts);
  }
  if(added>256)throw Error('Detail budget exceeded (256 extra cubes)');
  const seen=new Set<string>();
  const expand=(item:any)=>typeof item==='string'&&replacements.has(item)?replacements.get(item)!.map(c=>c.uuid):[item];
  function update(list:any[],depth=0):any[]{
    if(depth>128)throw Error('Invalid outliner depth');
    return list.flatMap(item=>{
      if(typeof item==='string')seen.add(item);
      else if(Array.isArray(item?.children))item.children=update(item.children,depth+1);
      return expand(item);
    });
  }
  if(added){
    model.outliner=update(model.outliner);
    for(const id of replacements.keys())if(!seen.has(id))throw Error('Missing cube in outliner');
    for(const collection of model.collections??[])if(Array.isArray(collection.children))
      collection.children=collection.children.flatMap(expand);
    model.elements=model.elements.flatMap((c:Obj)=>replacements.get(c.uuid)??[c]);
  }
  return {rounded:replacements.size,added};
}
