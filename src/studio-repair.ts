import {qualityPass} from './quality-pass.js';
import {qualityBrief} from './brief-review.js';
type Obj=Record<string,any>;
const vec=(v:any)=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const rotated=(node:Obj)=>node.rotation!=null&&(!vec(node.rotation)||node.rotation.some((v:number)=>v!==0));

// Broad-phase sweep over unrotated rest-pose cubes. A positive intersection
// can be intentional; never shrink pieces just because this heuristic fires.
function measurable(model:Obj){
  const groups=new Map<string,Obj>((model.groups??[]).map((g:Obj)=>[g.uuid,g]));
  const cubes=new Map<string,Obj>(model.elements.map((c:Obj)=>[c.uuid,c]));
  const items:Obj[]=[],seen=new Set<string>();
  const visit=(nodes:any[],parent?:string,depth=0,locked=false)=>{
    if(depth>128||!Array.isArray(nodes))throw Error('Invalid outliner');
    for(const n of nodes){
      const id=typeof n==='string'?n:n?.uuid;
      if(!id||seen.has(id))throw Error('Missing or repeated node');
      seen.add(id);
      const c=typeof n==='string'?cubes.get(id):groups.get(id)??n;
      if(!c||c.export===false||c.visibility===false||rotated(c))continue;
      if(typeof n!=='string'){
        if(!/^(hitbox$|shadow$|b_|ob_)/.test(c.name))visit(n.children??[],id,depth+1,locked||!!c.locked||!!n.locked);
      }else if((c.type??'cube')==='cube'&&vec(c.from)&&vec(c.to)&&!c.inflate&&c.to.every((n:number,k:number)=>n>c.from[k]))
        items.push({locked:locked||!!c.locked,id,parent,lo:c.from,hi:c.to});
    }
  };
  visit(model.outliner);
  return items;
}

// Only move the requested rest-pose cube. On each axis the union of open
// forbidden intervals containing zero determines the closest safe exits.
// Exact face contact is allowed. Locked cubes still act as obstacles.
export function separateCube(model:Obj,uuid:string,maxShift:number){
  const items=measurable(model);
  const box=items.find(c=>c.id===uuid);
  if(!box||box.locked)throw Error('Not a movable unrotated cube: '+uuid);
  const axes=[0,1,2];
  let best=Infinity,axis=-1;
  for(const k of axes){
    const ranges=items.filter(c=>c!==box&&axes.every(j=>j===k||
      Math.min(c.hi[j],box.hi[j])-Math.max(c.lo[j],box.lo[j])>1e-6))
      .map(c=>[c.lo[k]-box.hi[k],c.hi[k]-box.lo[k]]).sort((a,b)=>a[0]-b[0]);
    let lo=0,hi=0;
    for(const [start,end] of ranges){
      if(start>=hi)break;
      if(end>1e-6)hi=Math.max(hi,end);
    }
    if(!hi||!ranges.some(([a,b])=>a< -1e-6&&b>1e-6))return {axis:null,shift:0};
    // Scan backwards in order of end, including obstacles behind the origin.
    ranges.sort((a,b)=>b[1]-a[1]);
    for(const [start,end] of ranges){
      if(end<=lo)break;
      lo=Math.min(lo,start);
    }
    for(const d of [lo,hi]){
      if(k===1&&box.lo[1]>=0&&box.lo[1]+d<0)continue;
      if(Math.abs(d)<Math.abs(best)){axis=k;best=d;}
    }
  }
  if(Math.abs(best)>maxShift)throw Error('No separation within max_shift');
  const offset=(v:number[])=>v.map((n,j)=>j===axis?n+best:n);
  model.elements=model.elements.map((c:Obj)=>c.uuid===uuid?
    {...c,from:offset(c.from),to:offset(c.to),...(vec(c.origin)?{origin:offset(c.origin)}:{})}:c);
  return {axis:'xyz'[axis],shift:best};
}

export function intersections(model:Obj){
  const items=measurable(model);
  items.sort((a,b)=>a.lo[0]-b.lo[0]);
  let count=0,checked=0,truncated=false;
  const examples:Obj[]=[];
  outer:for(let i=0;i<items.length;i++){
    const a=items[i];
    for(let j=i+1;j<items.length&&items[j].lo[0]<a.hi[0];j++){
      if(checked>=200000){truncated=true;break outer;}
      checked++;
      const b=items[j],depth=[0,1,2].map(k=>Math.min(a.hi[k],b.hi[k])-Math.max(a.lo[k],b.lo[k]));
      if(depth.every(n=>n>1e-6)){
        count++;
        if(examples.length<6)examples.push({pair:[a.id,b.id],depth,sameBone:a.parent===b.parent});
      }
    }
  }
  return {measured:items.length,excluded:model.elements.length-items.length,count,checked,truncated,examples};
}

export function repairCopy(model:Obj){
  const pass=qualityPass(model,{target:'both',remap_uv:true,limit:3,mirror_x:0,tolerance:.25,
    include_model:true,close_small_loops:true,optimize_geometry:true,deduplicate:true});
  return {model:pass.model!,report:qualityBrief(pass)};
}
