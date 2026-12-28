import {z} from './schema.js';
import {ready,newError} from './build-batch.js';
import {compileProject} from './creature-tools.js';
import {auditModel} from './engine-audit.js';
import {fingerprint} from './revisions.js';
import {loadModel} from './import-tools.js';
import type {Sampler} from './visual-motion.js';
import {rounding,roundCubes} from './refine-geometry.js';
import {refineAtlas} from './refine-atlas.js';
import {articulation,fabric,articulate,animateFabric} from './secondary-rig.js';
import {motionSchema,refineMotions} from './refine-motion.js';

export const refinement=z.object({
  round:z.array(rounding).max(32).default([]),
  auto_uv:z.boolean().default(false),
  padding:z.number().int().min(0).max(4).default(1),
  dedup_textures:z.boolean().default(false),
  rig:z.array(articulation).max(12).default([]),
  cloth:z.array(fabric).max(24).default([]),
  motion:motionSchema.optional(),repairs:z.array(motionSchema).min(1).max(8).optional(),
}).strict();
type Options=z.infer<typeof refinement>;
type Obj=Record<string,any>;
export type Review={spec:Options;digest:string;result:string;seed:string};
function protectedCubes(g:Obj){
  const ids=new Set<string>();
  for(const c of g.Cube.all){
    for(let n=c;n&&typeof n==='object';n=n.parent)
      if(n.locked||n.visibility===false||n.export===false||/^(hitbox$|shadow$|b_|ob_)/i.test(n.name??'')){
        ids.add(c.uuid);break;
      }
  }
  return ids;
}
function signature(model:Obj){
  // Selecting an animation changes transient selection, not authoring data.
  return JSON.stringify(model,(k,v)=>k==='selected'||k==='primary_selected'||k==='isOpen'?undefined:v);
}
export async function refineProject(spec:Options,sample:Sampler,current?:Review){
  const g=globalThis as any,project=g.Project;
  ready(g,project);
  if(!spec.round.length&&!spec.auto_uv&&!spec.dedup_textures&&!spec.motion&&!spec.rig.length&&!spec.cloth.length&&!spec.repairs)
    throw Error('Choose round, rig, cloth, auto_uv, dedup_textures, motion or repairs');
  if(spec.motion&&spec.repairs)throw Error('Choose motion or repairs, not both');
  const pairs=spec.repairs??(spec.motion?[spec.motion]:[]);
  if(pairs.length&&(spec.rig.length||spec.cloth.length))throw Error('Commit the rig/cloth tab first, then sample repairs on the actual rig');
  const edits=new Set<string>();
  for(const p of pairs){
    const key=JSON.stringify([p.animation,p.moving]);
    if(edits.has(key))throw Error('Combine obstacles for the same moving bone');
    edits.add(key);
  }
  const original=compileProject(true),text=signature(original),protectedIds=protectedCubes(g);
  if(text.length>48*1024*1024)throw Error('Refinement copy exceeds 48 MiB');
  const digest=await fingerprint(text);
  ready(g,project);
  if(current&&digest!==current.digest)throw Error('Project changed since preview');
  const model=structuredClone(original);
  const before=auditModel(model,'both');
  const seed=current?.seed??crypto.randomUUID().slice(0,24);
  let serial=0;
  const uid=()=>seed+(++serial).toString(16).padStart(12,'0');
  const atlas=await refineAtlas(model,g.Texture?.all??[],protectedIds,spec.dedup_textures,spec.auto_uv,spec.padding);
  const chains=articulate(model,spec.rig,protectedIds,uid);
  const cloth=animateFabric(model,spec.cloth,chains,uid);
  const geometry=roundCubes(model,spec.round,uid,protectedIds);
  ready(g,project);
  const {reports:repairs,stats:sampling}=await refineMotions(model,pairs,sample,uid);
  const blocked=repairs.some(r=>r.blocked);
  ready(g,project);
  const after=auditModel(model,'both'),regression=newError(before,after);
  if(regression)throw Error('Refinement introduced '+regression.code+' at '+regression.path);
  const output=signature(model),result=await fingerprint(output);
  const summary={geometry,atlas,chains,cloth,sampling:pairs.length?sampling:undefined,motion:spec.motion?repairs[0]:undefined,repairs:spec.repairs?repairs:undefined,sourceUnchanged:true,staticPassed:after.ok,runtimeVerified:false,
    destination:'new-tab',changed:result!==digest};
  ready(g,project);
  if(signature(compileProject(true))!==text||JSON.stringify([...protectedCubes(g)])!==JSON.stringify([...protectedIds]))
    throw Error('Project changed during preview; preview again');
  if(!current){
    const review=summary.changed&&!blocked?{spec,digest,result,seed}:undefined;
    return {summary,review};
  }
  if(current.result!==result||!summary.changed||blocked)throw Error('Refinement changed since preview');
  const opened=loadModel({model,name:'refined_model'});
  const active=g.Project;
  try{
    const actual=compileProject(false);
    if(actual.elements.length!==model.elements.length||actual.textures.length!==model.textures.length||
       newError(after,auditModel(actual,'both')))throw Error('Native project readback differs from preview');
    for(const c of chains)for(const [i,name] of c.bones.entries()){
      const b=actual.groups?.find((v:Obj)=>v.name===name);
      if(!b||c.pivots[i].some((v:number,k:number)=>Math.abs(v-b.origin[k])>.0001))throw Error('Native pivot mismatch: '+name);
    }
    for(const row of cloth){
      const clip=actual.animations.find((a:Obj)=>a.name===row.animation);
      for(const name of row.bones){
        const bone=actual.groups.find((b:Obj)=>b.name===name);
        const keys=clip?.animators?.[bone?.uuid]?.keyframes?.filter((k:Obj)=>k.channel==='rotation');
        if(keys?.length!==row.keys/row.bones.length)throw Error('Cloth key loss: '+name);
      }
    }
    const {reports:checks,stats}=await refineMotions(actual,pairs,sample,uid,true);
    if(g.Project!==active)throw Error('Project changed during native resampling');
    for(const check of checks){
      if(check.collidingSamples)throw Error('Refined motion failed native resampling: '+JSON.stringify(check));
    }
    return {summary:{...summary,opened,verification:pairs.length?stats:undefined,verified:spec.motion?checks[0]:undefined,verifiedRepairs:spec.repairs?checks:undefined,editorVerified:true}};
  }catch(err){
    if(g.Project===active)project.select();
    throw err;
  }
}
