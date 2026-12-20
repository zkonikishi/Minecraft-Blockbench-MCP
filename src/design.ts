import {dress,type Look} from './studio-figure.js';
import {mapDesign} from './design-atlas.js';
import {z} from './schema.js';
import {zodTool} from './registry.js';
import {fingerprint} from './revisions.js';

type Obj=Record<string,any>;
type Shape='biped'|'quadruped'|'dragon';
export type Scaffold=(shape:Shape,scale:number,hitbox:boolean)=>{create_groups:Obj[];create_cubes:Obj[]};
const options=z.object({
  name:z.string().regex(/^[a-z][a-z0-9_]{0,63}$/).default('walker'),
  archetype:z.enum(['biped','quadruped','dragon']).default('biped'),
  scale:z.number().min(.5).max(3).default(1),
  build:z.enum(['regular','stocky','slim']).default('regular'),
  palette:z.enum(['copper','moss','frost']).optional(),
  since:z.string().regex(/^[a-f0-9]{24}$/).optional(),
  detail:z.boolean().default(true),brief:z.boolean().default(true)
}).strict();
type Options=z.infer<typeof options>;

// Author a new, deterministic model, never touch the user's current project.
export async function design(a:Options,scaffold:Scaffold,paint?:Parameters<typeof mapDesign>[4],stretch:number[]=[1,1,1],look?:Look){
  const {name,archetype,scale,build,detail}=a;
  const seed=await fingerprint('design:'+name+':'+archetype);
  let index=0;
  const uid=()=>seed.slice(0,8)+'-'+seed.slice(8,12)+'-4'+seed.slice(12,15)+'-b'+seed.slice(15,18)+'-'+(++index).toString(16).padStart(12,'0');
  const {create_groups:bones,create_cubes:parts}=scaffold(archetype,1,false);
  // Keep gait bones direct children of the motion root, with unchanged world pivots.
  for(const b of bones)if(b.name.endsWith('_leg'))b.parent='body_root';
  const width=build==='stocky'?1.25:build==='slim'?.8:1;
  const vec=(v:number[])=>v.map((n,i)=>+(n*scale*stretch[i]*(i===0?width:1)).toFixed(5));
  const upright=archetype==='biped';
  if(detail){
    const front=upright?-4:-17,eye=upright?28:19,top=upright?32:23;
    for(const [side,s] of [['left',1],['right',-1]] as const){
      const pair=(label:string,x:number,y:number,z:number,w:number,h:number,d:number,parent='head')=>
        parts.push({name:side+'_'+label,parent,from:[s*x-w/2,y,z],to:[s*x+w/2,y+h,z+d]});
      pair('eye',2,eye,front-.5,2,1,.5);
      pair('brow',2,eye+1,front-1,3,1,1);
      if(upright)pair('cuff',6,13,-2.5,4.5,2,5,side+'_arm');
      else pair('ear',3,top,-13,2,archetype==='dragon'?4:2,3);
    }
    if(upright)parts.push({name:'crest',parent:'body',from:[-2,18,-3],to:[2,22,-2]});
    else parts.push({name:'snout',parent:'head',from:[-2,16,-19],to:[2,18,-17]});
  }
  if(look)dress(bones,parts,look);
  const roots:Obj[]=[],nodes=new Map<string,Obj>();
  function children(parent:string){return parent?nodes.get(parent)!.children:roots;}
  const groups=bones.map(b=>{
    const uuid=uid(),node={uuid,children:[]};
    children(b.parent).push(node);nodes.set(b.name,node);
    return {name:b.name,uuid,origin:b.name==='body_root'?[0,0,0]:vec(b.origin),rotation:[0,0,0],export:true,children:[]};
  });
  const elements=parts.map(p=>{
    const uuid=uid();children(p.parent).push(uuid);
    const faces=Object.fromEntries(['up','down','north','east','south','west'].map(dir=>[dir,{uv:[0,0,1,1],texture:false}]));
    return {type:'cube',name:p.name,uuid,from:vec(p.from),to:vec(p.to),origin:vec(bones.find(b=>b.name===p.parent)!.origin),
      faces,rotation:[0,0,0],box_uv:false,autouv:0,export:true};
  });
  const model:Obj={name,model_identifier:name,meta:{format_version:'5.0',model_format:'free',box_uv:false},
    resolution:{width:128,height:128},groups,elements,outliner:roots,textures:[],animations:[]};
  const atlas=a.palette?await mapDesign(model,uid(),a.palette,a.brief,paint):undefined;
  const summary={...(paint?.flat?{parents:bones.map(b=>[b.name,b.parent??null])}:{}),...(atlas?{atlas}:{}),name,archetype,scale,build,detail,bones:groups.length,cubes:elements.length};
  return a.brief?{summary}:{summary,model};
}
export function designTool(scaffold:Scaffold){
  // Per-runtime, pure generated data only. Never retain user projects.
  const cache=new Map<string,{revision:string;text:string}>();
  return zodTool('mc_design_creature','Design a symmetric creature; palette adds PNG. brief:false for geometry. since accepts a previous revision.',options,
    async args=>{
      const {since,...request}=args as Options;
      const key=JSON.stringify(request);
      let hit=cache.get(key);
      if(hit)cache.delete(key);
      else{
        const result=await design(request,scaffold);
        const revision=(await fingerprint(JSON.stringify(result))).slice(0,24);
        hit={revision,text:JSON.stringify({...result,revision})};
      }
      if(hit.text.length<=1024*1024){
        if(cache.size>=3)cache.delete(cache.keys().next().value!);
        cache.set(key,hit);
      }
      return since===hit.revision?{unchanged:true,revision:hit.revision}:hit.text;
    },{annotations:{readOnlyHint:true}});
}
