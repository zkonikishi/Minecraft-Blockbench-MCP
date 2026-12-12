import {replay} from './converters/ysm/replay.mjs';
import {bakePhysics} from './converters/ysm/physics.mjs';
import {sampleController} from './converters/ysm/blend.mjs';
import {zodTool} from './registry.js';
import {z} from './schema.js';

// Read the active project, not a cached conversion report. Never execute MoLang
// or resolve sound/particle paths while inspecting a model.
const inputName=z.string().regex(/^(?:v|q|ysm|ctrl)\.[a-z_][\w.]{0,95}$/i);
const inputValue=z.number().min(-1e6).max(1e6);
const signals=z.array(z.union([z.object({name:inputName,value:inputValue,end:inputValue.optional()}).strict(),
 z.object({name:inputName,points:z.array(z.tuple([z.number().min(0).max(86400),inputValue])).min(1).max(256)}).strict()])).max(32).default([]);
const physicsInput=z.object({duration:z.number().min(.05).max(10).default(6),variables:signals}).strict();
const query=z.object({observe:z.array(z.string().min(1).max(256)).min(1).max(64).optional(),replay:z.object({seconds:z.number().min(.05).max(30).default(2),hz:z.number().int().min(1).max(60).default(20),variables:signals}).strict().optional(),physics:physicsInput.optional(),sample:z.object({elapsed:z.number().nonnegative().max(86400).default(0),
 variables:z.array(z.object({name:z.string().regex(/^(?:v|q|ctrl|ysm)\.[a-z_][\w.]{0,95}$/i),value:z.number().min(-1e9).max(1e9)}).strict()).max(64).default([])
}).strict().optional(),clip:z.string().min(1).optional(),controller:z.string().min(1).optional(),
 state:z.string().min(1).optional(),from:z.number().nonnegative().default(0),
 to:z.number().nonnegative().optional(),offset:z.number().int().nonnegative().default(0),
 limit:z.number().int().min(1).max(50).default(12)}).strict();
type Obj=Record<string,any>;
export function director(){
 return zodTool('mc_ysm_director','Inspect live animation effects and controller states, select one clip or controller by name/UUID, page timeline cues by time. Optional sample {elapsed,variables} estimates one transition and clip weights; elapsed is seconds since switch. For one clip, physics:{duration,variables} returns bounded estimated first/second order response samples. Optional replay {seconds,hz,variables} for a controller; variables accept {name,points:[[seconds,value],...]}. observe:[bone UUIDs/names] reads a paused editor frame for the selected clip. No scripts.',query,raw=>{
  const h=globalThis as any;
  if(!h.Project)throw Error('Open a project');
  const {clip,controller,state,from,to,offset,limit,sample,physics,replay:rawReplay,observe}=raw as z.infer<typeof query>;
  if((observe&&(!clip||controller||physics||sample||rawReplay))||(rawReplay&&(!controller||physics||sample))||(physics&&(!clip||controller||sample))||(sample&&!controller)||(clip&&controller)||(state&&!controller)||(to!==undefined&&to<from))throw Error('Invalid selection or time range');
  const clips:Obj[]=h.Animation?.all??[],controllers:Obj[]=h.AnimationController?.all??[];
  const page=(rows:Obj[])=>({total:rows.length,rows:rows.slice(offset,offset+limit),next:offset+limit<rows.length?offset+limit:null});
  const one=(rows:Obj[],s:string)=>{const matches=rows.filter(r=>r.name===s||r.uuid===s);if(matches.length!==1)throw Error('Missing or ambiguous: '+s);return matches[0];};
  if(controller){
    const c=one(controllers,controller),states:Obj[]=c.states;
    if(rawReplay){
      const {frames,changes,...info}=replay(c,one(states,state??c.initial_state),clips,rawReplay);
      return {...info,changes:changes.length,...page(frames.filter(r=>r.time>=from&&r.time<=(to??Infinity)))};
    }
    if(sample){
      const {rows,...info}=sampleController(c,one(states,state??c.initial_state),clips,sample);
      return {...info,...page(rows)};
    }
    const selected=state?[one(states,state)]:states;
    return {controller:c.name,initial:c.initial_state,...page(selected.map(s=>({name:s.name,uuid:s.uuid,
      clips:s.animations.map((a:Obj)=>({name:a.key,uuid:a.animation,weight:a.blend_value})),
      transitions:s.transitions.map((v:Obj)=>({target:v.target,condition:v.condition})),
      particles:s.particles.map((p:Obj)=>p.effect),sounds:s.sounds.map((p:Obj)=>p.effect)})))};
  }
  const keys=(a:Obj):Obj[]=>a.animators?.effects?.keyframes??[];
  if(!clip)return {controllers:controllers.map(c=>({name:c.name,uuid:c.uuid,states:c.states.length})),
    ...page(clips.map(a=>({name:a.name,uuid:a.uuid,cues:keys(a).length})).sort((a,b)=>b.cues-a.cues))};
  const a=one(clips,clip);
  if(observe){
    if(!h.Modes?.animate||a!==h.Animation.selected||h.Timeline.playing||h.Animator?.open===false)
      throw Error('Select the requested animation and pause playback');
    if(new Set(observe).size!==observe.length)throw Error('Duplicate observed bone');
    const bones=observe.map(bone=>{
     const group=one(h.Group.all,bone),world=group.mesh.getWorldPosition(new h.THREE.Vector3());
     const position=h.Project.model_3d.worldToLocal(world).toArray();
     if(!position.every(Number.isFinite))throw Error('Non-finite pose');
     return {bone,position};
    });
    return {source:'blockbench',version:h.Blockbench.version,clip:a.name,coordinates:'editor-model-units',
     frame:{time:h.Timeline.time,bones}};
  }
  if(physics){
    if(physics.variables.some(v=>v.name.toLowerCase()==='q.anim_time'))throw Error('q.anim_time is driven by the sample clock');
    const {document,stats,failures}=bakePhysics([a],{...physics,budget:12000,roots:h.Outliner?.root??[],editorAxes:true});
    const channels=[];
    for(const [bone,tracks] of Object.entries(document.animations['animation.ysm_preview.0']?.bones??{})){
      for(const [channel,curve] of Object.entries(tracks)){
        const frames=Object.entries(curve).map(([t,xyz])=>({t:Number(t),xyz})).sort((a,b)=>a.t-b.t)
          .filter(k=>k.t>=from&&k.t<=(to??Infinity));
        if(frames.length)channels.push({bone,channel,count:frames.length,first:frames[0],middle:frames[Math.floor(frames.length/2)],last:frames.at(-1)});
      }
    }
    return {clip:a.name,stats,failures:failures.slice(0,limit),runtimeVerified:false,...page(channels)};
  }
  return {clip:a.name,uuid:a.uuid,...page(keys(a).filter(k=>k.time>=from&&k.time<=(to??Infinity))
    .sort((x,y)=>x.time-y.time).map(k=>({time:k.time,channel:k.channel,points:k.data_points.map((p:Obj)=>({
      effect:p.effect,locator:p.locator,script:p.script?.slice(0,512),truncated:p.script?.length>512||undefined}))})))};
 },{annotations:{readOnlyHint:true}});
}
