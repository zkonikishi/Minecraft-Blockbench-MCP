import {auditModel,previewEngineExport,prepareEngineExport,type EngineTarget} from './engine-audit.js';
import type {EngineProfile} from './engine-profile.js';
import {qualityPass} from './quality-pass.js';

type Model=Record<string,any>;
type Audit=ReturnType<typeof auditModel> & {uvRemaps?:{faces:number}[]};

export function auditBrief(report:Audit,limit=3){
  const errors:Record<string,number>={},warnings:Record<string,number>={};
  const examples:{code:string;path:string}[]=[];
  // Errors first, even if many informational warnings precede them.
  for(const severity of ['error','warning']){
    const counts=severity==='error'?errors:warnings;
    for(const f of report.findings)if(f.severity===severity){
      counts[f.code]=(counts[f.code]??0)+1;
      if(examples.length<limit)examples.push({code:f.code,path:f.path.slice(0,160)});
    }
  }
  return {target:report.target,ok:report.ok,counts:report.counts,errors,warnings,
    ...(report.compatibility?{compatibility:report.compatibility}:{}),
    ...(report.uvRemaps?{remappedFaces:report.uvRemaps.reduce((n,t)=>n+t.faces,0)}:{}),
    examples,omitted:report.findings.length-examples.length,runtimeVerified:false};
}

export function qualityBrief(q:ReturnType<typeof qualityPass>){
  const summary=(s:typeof q.before)=>({errors:s.engine.errors.counts,warnings:s.engine.warnings.counts,motion:s.motion.counts});
  const before=summary(q.before),after=summary(q.after);
  return {...(q.character?{character:q.character}:{}),target:q.target,before,after:JSON.stringify(before)===JSON.stringify(after)?'unchanged':after,
    shape:q.geometry.shape.counts,uv:q.geometry.uv.counts,skippedRotated:q.geometry.skippedRotated,
    tracks:q.changes.tracks.counts,remappedFaces:q.changes.uvRemaps.reduce((n,t)=>n+t.faces,0),
    geometry:q.changes.geometry&&{removed:q.changes.geometry.removed,
      ...('skipped' in q.changes.geometry?{skipped:q.changes.geometry.skipped}:{}),
      atlas:q.geometry.atlas},
    next:q.next,sourceUnchanged:true,runtimeVerified:false,visualVerified:false};
}

// Both the full export and the preview must filter exactly the same native boxes.
export function engineVariants(base:Model,remap:boolean,brief:boolean,limit=3,modelEngineRecovery?:Model,select:EngineTarget='both',profile?:EngineProfile){
  const boxes=new Set((base.elements||[]).filter((e:any)=>e.type==='bounding_box').map((e:any)=>e.uuid));
  const prune=(list:any[]):any[]=>list.filter(n=>!boxes.has(typeof n==='string'?n:n.uuid)).map(n=>typeof n==='object'?{...n,children:prune(n.children||[])}:n);
  const shared={...base,elements:(base.elements||[]).filter((e:any)=>!boxes.has(e.uuid)),outliner:prune(base.outliner||[]),collections:(base.collections||[]).map((c:any)=>({...c,children:(c.children||[]).filter((uuid:string)=>!boxes.has(uuid))}))};
  const variants=(['bettermodel','modelengine'] as const).filter(t=>select==='both'||t===select).map(target=>{
    const model=target==='modelengine'&&modelEngineRecovery
      ?{...shared,animations:base.animations.map((a:Model)=>a.name==='recover'?modelEngineRecovery:a)}
      :shared;
    const filename=`${profile?.adapt?.model_id??base.name}_${target}.bbmodel`;
    if(!brief)return {target,filename,...prepareEngineExport(model,target,remap,profile)};
    // Preview the same per-engine copy as export without returning payloads.
    const report=previewEngineExport(model,target,remap,profile);
    return {target,filename,report:{...auditBrief(report,limit),...('adaptation' in report?{adaptation:report.adaptation}:{})}};
  });
  return {variants,removedAuthoringBoxes:boxes.size,runtimeVerified:false,...(brief?{previewOnly:true}:{})};
}

export function reviewBatch(model:Model,target:EngineTarget,remap:boolean,limit:number){
  const quality=qualityPass(model,{target,remap_uv:remap,limit,mirror_x:0,tolerance:.25,
    include_model:false,close_small_loops:false,optimize_geometry:false,deduplicate:true});
  return {quality:qualityBrief(quality),exports:engineVariants(model,remap,true,limit),
    basis:'Same source snapshot. Export previews do not apply suggested keyframe repairs.'};
}
