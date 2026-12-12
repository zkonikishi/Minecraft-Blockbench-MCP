import {textureLookup} from './engine-audit.js';
import {intersections} from './studio-collision.js';
import {contactPass,suggestStance} from './converters/ysm/rig-check.mjs';
import {z} from './schema.js';
type Obj=Record<string,any>;
const point=z.tuple([z.number().finite(),z.number().finite(),z.number().finite()]);
const id=z.string().min(1).max(256);
const contact=z.object({
 animation:id,velocity:point.optional(),hz:z.number().int().min(5).max(60).default(20),
 forward:z.enum(['+z','-z']).default('-z'),plant:z.boolean().default(false),
 max_shift:z.number().positive().max(16).default(2),feet:z.array(z.object({
  bone:id,point:point.optional(),hip:id.optional(),knee:id.optional(),start:z.number().nonnegative(),end:z.number().positive()
 }).strict()).min(1).max(4)
}).strict();
export const character=z.object({
 contact:contact.optional(),
 fit_uv:z.array(z.object({cube:id,face:z.enum(['north','south','east','west','up','down'])}).strict()).max(64).default([])
}).strict();
type Area={l:number;r:number;t:number;b:number;cube:string;face:string;turned:boolean;ref:Obj};
const overlaps=(a:Area,b:Area)=>a.r>b.l&&b.r>a.l&&a.b>b.t&&b.b>a.t;

// Treat exact sharing (including mirrored UVs) separately. Never repack
// islands just because an overlap was reported: reuse can be intentional.
function uvCheck(model:Obj,o:z.infer<typeof character>,limit:number){
 const lookup=textureLookup(model.textures??[]),byTexture=new Map<Obj,Area[]>();
 const requested=new Set(o.fit_uv.map(x=>JSON.stringify([x.cube,x.face])));
 if(requested.size!==o.fit_uv.length)throw Error('Duplicate UV selection');
 let measured=0,skippedBox=0,outside=0,reused=0,mirrored=0,partial=0,checks=0,capped=false;
 const examples:Obj[]=[];
 const shifts:{a:Area;dx:number;dy:number;siblings:Area[]}[]=[];
 for(const c of model.elements){
  if((c.type??'cube')!=='cube'||c.export===false)continue;
  if(c.box_uv){skippedBox++;continue;}
  for(const [face,ref] of Object.entries(c.faces??{}) as [string,Obj][]){
   const tex=lookup(ref?.texture);
   if(!tex||!Array.isArray(ref.uv)||ref.uv.length!==4||!ref.uv.every(Number.isFinite))continue;
   const [u,v,x,y]=ref.uv;
   const a:Area={cube:c.uuid,face,l:Math.min(u,x),r:Math.max(u,x),t:Math.min(v,y),b:Math.max(v,y),turned:(u>x)!==(v>y),ref};
   const w=tex.uv_width??model.resolution?.width,h=tex.uv_height??model.resolution?.height;
   if(![w,h].every(n=>Number.isFinite(n)&&n>0)||a.l===a.r||a.t===a.b)continue;
   measured++;
   const all=byTexture.get(tex)??[];all.push(a);byTexture.set(tex,all);
   if(a.l>=0&&a.t>=0&&a.r<=w&&a.b<=h)continue;
   outside++;
   if(examples.length<limit)examples.push({code:'UV_OUTSIDE',cube:a.cube,face});
   if(requested.delete(JSON.stringify([c.uuid,face]))){
    if(a.r-a.l>w||a.b-a.t>h||c.locked||tex.locked||tex.frame_count>1||tex.frameCount>1)
      throw Error('Cannot fit a locked, animated or oversized island');
    shifts.push({a,dx:a.l<0?-a.l:Math.min(0,w-a.r),dy:a.t<0?-a.t:Math.min(0,h-a.b),siblings:all});
   }
  }
 }
 if(requested.size)throw Error('Select only existing out-of-bounds per-face UVs');
 for(const {a,dx,dy,siblings} of shifts){
  const proposed={...a,l:a.l+dx,r:a.r+dx,t:a.t+dy,b:a.b+dy};
  if(siblings.some(b=>b!==a&&overlaps(proposed,b)))throw Error('UV move would overlap another face');
  a.ref.uv=a.ref.uv.map((n:number,i:number)=>n+(i%2?dy:dx));
  Object.assign(a,proposed);
 }
 for(const areas of byTexture.values()){
  const seen=new Map<string,Area>();
  for(const a of areas){
   const id=[a.l,a.t,a.r,a.b].join(',');
   const b=seen.get(id);
   if(b){reused++;if(b.turned!==a.turned)mirrored++;}
   else seen.set(id,a);
  }
  const unique=[...seen.values()].sort((a,b)=>a.l-b.l);
  if(capped)continue;
  outer:for(let i=0;i<unique.length;i++){
   const a=unique[i];
   for(let j=i+1;j<unique.length&&unique[j].l<a.r;j++){
    if(++checks>200000){capped=true;break outer;}
    const b=unique[j];if(!overlaps(a,b))continue;
    partial++;
    if(examples.length<limit)examples.push({code:'UV_PARTIAL',faces:[[a.cube,a.face],[b.cube,b.face]]});
   }
  }
 }
 return {measured,skippedBox,outsideBefore:outside,outsideAfter:outside-shifts.length,reused,mirrored,partial,capped,examples,
   moved:shifts.map(({a,dx,dy})=>({cube:a.cube,face:a.face,dx,dy}))};
}

export function reviewCharacter(model:Obj,opts:z.infer<typeof character>,limit:number){
 const uv=uvCheck(model,opts,limit);
 const contact=opts.contact?contactPass(model,opts.contact):undefined;
 return {uv,contact,stance:contact?undefined:suggestStance(model),intersections:intersections(model),views:['north','east','south','iso'],verifiedInGame:false};
}
