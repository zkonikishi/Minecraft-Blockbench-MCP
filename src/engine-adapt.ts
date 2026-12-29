import {z} from './schema.js';
import {staticSkill} from './converters/skill-id.mjs';
import type {EngineTarget} from './engine-audit.js';

export const adaptSchema=z.object({
  model_id:z.string().regex(/^[a-z][a-z0-9_]{0,47}$/).optional(),
  align_ticks:z.boolean().optional(),
  default_override:z.boolean().optional(),
  linearize_bezier:z.boolean().optional(),
  callbacks:z.array(z.object({
    clip:z.string().min(1).max(128),tick:z.number().int().min(0).max(72000),
    skill:z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,47}$/)
  }).strict()).max(128).optional()
}).strict();
type Obj=Record<string,any>;

// Never round two distinct transform keys onto each other. Effect keys are
// ordered events, not transforms; their array order must survive rounding.
function align(clip:Obj){
  const length=Math.round(clip.length*20);
  if(!Number.isFinite(clip.length)||length<=0)throw Error('BM_DURATION_COLLAPSE: '+clip.name);
  let frames=0;
  for(const [id,t] of Object.entries<Obj>(clip.animators??{})){
    const used=new Set<string>();
    for(const k of t.keyframes??[]){
      if(!Number.isFinite(k.time)||k.time<0||k.time>clip.length)throw Error('KEYFRAME_TIME: '+clip.name);
      const tick=Math.round(k.time*20),key=k.channel+':'+tick;
      if(id!=='effects'&&t.type!=='effect'&&used.has(key))
        throw Error('BM_TICK_CONFLICT: '+clip.name+'.'+(t.name??id)+'.'+key);
      used.add(key);
      if(k.time!==tick/20){frames++;k.time=tick/20;}
    }
  }
  clip.length=length/20;
  return frames;
}

// Edits only the detached, per-engine copy. No scripts, snapshots or
// nondeterministic UUIDs in reports: repeated handoffs pin the same bytes.
export function adaptCopy(model:Obj,target:EngineTarget,policy:z.infer<typeof adaptSchema>,legacy:boolean){
  if(target==='both')throw Error('Use export_engine_variants for per-engine adaptation');
  if(policy.model_id)model.model_identifier=model.name=policy.model_id;
  const stats={alignedFrames:0,alignedClips:0,overrides:0,linearized:0,callbacks:0,alreadyBound:0};
  const clips:Obj[]=model.animations??[];
  if(target==='bettermodel'){
    if(policy.align_ticks&&legacy)throw Error('Tick alignment requires the BetterModel 3.8 profile');
    if(policy.align_ticks)for(const clip of clips){
      const length=clip.length;
      stats.alignedFrames+=align(clip);
      if(length!==clip.length)stats.alignedClips++;
    }
    return stats;
  }
  for(const clip of clips){
    if(clip.override==null&&policy.default_override!==undefined){
      clip.override=policy.default_override;stats.overrides++;
    }
    if(policy.linearize_bezier)for(const [id,track] of Object.entries<Obj>(clip.animators??{})){
      if(id==='effects'||track.type==='effect')continue;
      for(const key of track.keyframes??[])if(key.interpolation==='bezier'){
        key.interpolation='linear';stats.linearized++;
        for(const name of Object.keys(key))if(name.startsWith('bezier_'))delete key[name];
      }
    }
  }
  if(!policy.callbacks?.length)return stats;
  const ids=new Set<string>();
  JSON.stringify(model,(k,v)=>{if(k==='uuid')ids.add(v);return v;});
  let seq=0;
  const next=()=>{
    let id;
    do{id='e0525e31-60e2-4a9b-bada-'+(++seq).toString(16).padStart(12,'0');}while(ids.has(id));
    ids.add(id);return id;
  };
  for(const cue of policy.callbacks){
    const matches=clips.filter(c=>c.name===cue.clip),clip=matches[0],time=cue.tick/20;
    if(matches.length!==1||!Number.isFinite(clip.length)||time>clip.length)
      throw Error('ME_CALLBACK_RANGE: '+cue.clip+'@'+cue.tick);
    const effects=(clip.animators??={}).effects??={type:'effect',name:'Effects',keyframes:[]};
    const keys:Obj[]=effects.keyframes??=[];
    const same=keys.filter(k=>k.channel==='timeline'&&Math.abs(k.time-time)<1e-7);
    if(same.some(k=>k.data_points?.some((p:Obj)=>typeof p.script==='string'&&
      p.script.split(/\r\n?|\n/).some((l:string)=>staticSkill(l)?.toLowerCase()===cue.skill.toLowerCase())))){
      stats.alreadyBound++;continue;
    }
    const line='mm:'+cue.skill;
    if(same.length){
      const point=same.at(-1)?.data_points?.at(-1);
      if(typeof point?.script!=='string')throw Error('Malformed timeline data at '+cue.clip);
      point.script+=point.script?'\n'+line:line;
    }else keys.push({uuid:next(),channel:'timeline',time,interpolation:'linear',data_points:[{script:line}]});
    stats.callbacks++;
  }
  return stats;
}
