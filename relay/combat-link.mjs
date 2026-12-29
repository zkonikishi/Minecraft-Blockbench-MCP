import {z} from 'zod/v4';
import {staticSkill} from '../src/converters/skill-id.mjs';

const skill=z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,47}$/);
const cue=z.object({clip:z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),skill:skill.optional(),
  delayTicks:z.number().int().min(0).max(200).optional()}).strict();
const slug=z.string().regex(/^(?!(?:con|prn|aux|nul|com\d|lpt\d)$)[a-z][a-z0-9_]*$/);
const combat=z.object({id:slug.max(20),model:slug.max(48),
  animations:z.object({attack:cue.optional(),damaged:cue.optional()}).strict(),
  skills:z.array(z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/)).max(4096).default([]),
  plugins:z.array(z.string().min(1).max(96)).max(1024).default([])
}).strict();
const digest=z.string().regex(/^[a-f0-9]{64}$/i);
const handoff=z.object({schema:z.literal(1),source:z.enum(['existing-export','live-blockbench-mcp']),
  models:z.object({bettermodel:digest,modelengine:digest}).strict()}).strict();
const managed=new Set(['idle','walk','jump_start','jump','jump_end','spawn','death']);
export function combatPlan(input,models,manifest){
  if(!handoff.safeParse(manifest).success)throw Error('INVALID_COMBAT_MANIFEST');
  const parsed=combat.safeParse(input);
  if(!parsed.success)throw Error('COMBAT_INPUT: '+parsed.error.issues[0].path.join('.'));
  const {id,model,animations,skills,plugins}=parsed.data;
  if(!Object.keys(animations).length)throw Error('COMBAT_EVENT_REQUIRED');
  const catalog=new Map(skills.map(name=>[name.toLowerCase(),name]));
  if(catalog.size!==skills.length)throw Error('AMBIGUOUS_SKILL_INDEX');
  const reserved=['onAttack','onDamaged'].map(event=>('MCP_'+id+'_R1_W1_'+event).toLowerCase());
  if(reserved.some(name=>catalog.has(name)))throw Error('GENERATED_SKILL_CONFLICT');
  const events=[],timeline=new Map();
  let dynamic=0,callbacks=0;
  for(const engine of ['bettermodel','modelengine']){
    const item=models[engine];
    if((item.model_identifier||item.name)!==model)throw Error('MODEL_ID_MISMATCH: '+engine);
    if(!Array.isArray(item.animations)||item.animations.length>1024)throw Error('MISSING_ANIMATIONS: '+engine);
    for(const binding of Object.values(animations)){
      const hits=item.animations.filter(a=>typeof a?.name==='string'&&a.name.toLowerCase()===binding.clip);
      const a=hits[0];
      if(hits.length!==1||a.name!==binding.clip||a.loop!=='once'||managed.has(a.name)||
         !Number.isFinite(a.length)||a.length<=0||!Object.entries(a.animators??{}).some(([key,t])=>
           key!=='effects'&&t.type!=='effect'&&t.keyframes?.some(k=>['rotation','position','scale'].includes(k.channel))))
        throw Error('UNAVAILABLE_ONE_SHOT: '+engine+'.'+binding.clip);
    }
  }
  // Detect timeline callbacks once on the exact ME export, not the BM variant.
  for(const a of models.modelengine.animations){
    for(const [key,t] of Object.entries(a.animators??{})){
      if(key!=='effects'&&t.type!=='effect')continue;
      for(const k of t.keyframes??[])if(k.channel==='timeline')for(const p of k.data_points??[]){
        if(typeof p.script!=='string')continue;
        for(const line of p.script.split(/\r\n?|\n/)){
          if(!/^\s*mm:/i.test(line))continue;
          const name=staticSkill(line)?.toLowerCase();
          if(!name){dynamic++;continue;}
          if(reserved.includes(name))throw Error('RECURSIVE_GENERATED_SKILL: '+a.name);
          if(!catalog.has(name))throw Error('MM_SKILL_MISSING: '+a.name+'@'+k.time);
          if(!Number.isFinite(k.time)||k.time<0||k.time>a.length)throw Error('CALLBACK_RANGE: '+a.name);
          if(!timeline.has(a.name))timeline.set(a.name,new Set());
          timeline.get(a.name).add(name);callbacks++;
        }
      }
    }
  }
  if(dynamic)throw Error('DYNAMIC_MM_CALLBACK: supply a static skill name for combat handoff');
  for(const [event,binding] of Object.entries(animations)){
    if(binding.delayTicks!==undefined&&!binding.skill)throw Error('DELAY_WITHOUT_SKILL: '+event);
    if(binding.skill){
      const name=binding.skill.toLowerCase();
      if(!catalog.has(name))throw Error('MM_SKILL_MISSING: '+event);
      if(reserved.includes(name)||timeline.get(binding.clip)?.has(name))throw Error('DUPLICATE_SKILL_TRIGGER: '+event);
      binding.skill=catalog.get(name);
      if(!skill.safeParse(binding.skill).success)throw Error('INVALID_SKILL: '+event);
    }
    events.push({trigger:event==='attack'?'onAttack':'onDamaged',...binding});
  }
  const plan={id,rooms:[{waves:[{model,amount:1,animations}]}],blockbench:[{model,manifest}]};
  return {plan,events,callbacks,catalog:{skills,plugins,models:[model]},serverVerified:false,runtimeVerified:false};
}
export function combatPreview(input,models,manifest){
  const {catalog,...preview}=combatPlan(input,models,manifest);
  return preview;
}
