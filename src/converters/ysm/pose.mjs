import {ordered,interpolate,editorTime} from './curve.mjs';
import {scalar} from './expressions.mjs';

// Column vectors in Blockbench model space. Static origins already include
// the X reflection. Only legacy animation values still need migration.
const identity=[[1,0,0],[0,1,0],[0,0,1]];
export const transform=(columns,p)=>[0,1,2].map(j=>columns[0][j]*p[0]+columns[1][j]*p[1]+columns[2][j]*p[2]);
export function rotation([rx,ry,rz],scale){
 const [x,y,z]=[rx,ry,rz].map(n=>n*Math.PI/180);
 const a=Math.cos(x),b=Math.sin(x),c=Math.cos(y),d=Math.sin(y),e=Math.cos(z),f=Math.sin(z);
 return [[c*e,c*f,-d],[e*d*b-f*a,f*d*b+e*a,c*b],[e*d*a+f*b,f*d*a-e*b,c*a]]
  .map((v,i)=>v.map(x=>x*scale[i]));
}

export function pivotSampler(roots,animations,legacy=true){
 const clips=new Map(animations.map(a=>[a.uuid,a])),byName=new Map(),prepared=new WeakMap();
 const pending=roots.map(node=>({node,parent:null})),visited=new Set();
 while(pending.length){
  const item=pending.pop(),n=item.node;
  if(!n||typeof n!=='object'||!n.origin||!Array.isArray(n.children)||visited.has(n))continue;
  visited.add(n);
  byName.set(n.name,byName.has(n.name)?null:item);
  for(const child of n.children)if(typeof child==='object')pending.push({node:child,parent:item});
 }
 function channels(track){
  if(!track)return {};
  if(prepared.has(track))return prepared.get(track);
  const data={};
  for(const name of ['position','rotation','scale']){
   const keys=track.keyframes.filter(k=>k.channel===name);
   if(keys.length)data[name]=ordered(keys);
  }
  prepared.set(track,data);
  return data;
 }
 return function frame(uuid,time,variables){
  const clip=clips.get(uuid),cache=new Map();
  function pose(item,depth){
   if(depth>256||!clip)throw Error();
   if(cache.has(item))return cache.get(item);
   const {node:n,parent}=item;
   const base=parent?pose(parent,depth+1):{xyz:[0,0,0],matrix:identity,animated:false};
   const track=clip.animators[n.uuid];
   if(track?.rotation_global)throw Error();
   const keys=channels(track);
   function vector(name,def){
    if(keys[name]===undefined)return [def,def,def];
    if(!keys[name])throw Error();
    return interpolate(keys[name],editorTime(keys[name],time),p=>[p.x,p.y,p.z].map(v=>{
     const value=scalar(v,variables);if(value===null)throw Error();return value;
    }),true,clip.loop==='loop');
   }
   const position=vector('position',0),angles=vector('rotation',0),scale=vector('scale',1);
   if(legacy){position[0]*=-1;angles[0]*=-1;angles[1]*=-1;}
   const local=n.origin.map((x,i)=>x-(parent?.node.origin[i]??0)+position[i]);
   const xyz=transform(base.matrix,local).map((x,i)=>x+base.xyz[i]);
   const matrix=rotation(angles.map((x,i)=>x+(n.rotation?.[i]??0)),scale).map(v=>transform(base.matrix,v));
   if(![...xyz,...matrix.flat()].every(Number.isFinite)||scale.some(x=>x===0))throw Error();
   const out={xyz,matrix,parentMatrix:base.matrix,position,animated:base.animated||!!keys.position||!!keys.scale||!!keys.rotation};
   cache.set(item,out);return out;
  }
  return {probe(name,point){
   const item=byName.get(name);
   if(!item)return null;
   try{
    const {xyz,matrix,parentMatrix,position}=pose(item,0);
    const shift=point?transform(matrix,point.map((n,i)=>n-item.node.origin[i])):[0,0,0];
    const world=xyz.map((n,i)=>n+shift[i]);
    if(!world.every(Number.isFinite))return null;
    return {world,parentMatrix,position:position.slice()};
   }catch{return null;}
  },get(name){
   const item=byName.get(name);
   if(!item)return null;
   try{
    const {xyz:[x,y,z]}=pose(item,0);
    return [-x,y,z];
   }catch{return null;}
  }};
 };
}
