import {parseMotion} from './molang.js';
import {adaptSchema} from './engine-adapt.js';
import {staticSkill} from './converters/skill-id.mjs';
import {z} from './schema.js';
import type {EngineTarget,Finding} from './engine-audit.js';

export const profileSchema=z.object({
  adapt:adaptSchema.optional(),
  usage:z.enum(['generic','mob','projectile','vfx','prop']).optional(),
  molang_extension:z.enum(['unknown','present','absent']).optional(),
  molang:z.object({
    java:z.number().int().positive().optional(), entity:z.enum(['mob','player','other']).optional(),
    mythic_version:z.string().regex(/^\d+\.\d+(?:\.\d+)?$/).optional(),
    variables:z.array(z.object({name:z.string().regex(/^\w{1,64}$/),scope:z.enum(['caster','target','skill','world','global']),
      type:z.enum(['FLOAT','INTEGER','STRING','BOOLEAN','VECTOR','LOCATION']).optional(),initial:z.number().finite().optional()}).strict()).max(512).optional(),
    stats:z.array(z.string().regex(/^\w{1,64}$/)).max(512).optional()
  }).strict().optional(),
  bettermodel:z.enum(['3.8','legacy']).optional(),
  skills:z.array(z.string().trim().min(1).max(192)).max(4096).optional(),
}).strict();
export type EngineProfile=z.infer<typeof profileSchema>;
type Obj=Record<string,any>;
type Add=(severity:Finding['severity'],code:string,path:string,message:string)=>void;

const literal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
// These hooks reuse the export audit's texture lookup and animator walk. Never
// execute scripts, return their contents, or guess installed server features.
export function profileChecks(input:EngineProfile,target:EngineTarget,add:Add){
  const me=target!=='bettermodel';
  const bm=target!=='modelengine' && input.bettermodel!=='legacy';
  const extension=input.molang_extension??'unknown';
  const usage=input.usage??'generic';
  const skills=me && input.skills ? new Set(input.skills.map(s=>s.toLowerCase())) : undefined;
  const axes={expressions:0,timeOnlyCandidates:0,other:0};
  const cfg=input.molang;
  const bindings=new Map(cfg?.variables?.map(v=>[v.name,v]));
  const reads=new Set<string>(),stats=new Set<string>();
  const motion={parseFailures:0,random:0,shared:0,bakeable:0};
  const cache=new Map<string,ReturnType<typeof parseMotion>|null>();
  function checkMotion(s:string,path:string){
    if(!cache.has(s)){
      if(cache.size>=512)cache.clear();
      try{cache.set(s,parseMotion(s));}catch{cache.set(s,null);}
    }
    const parsed=cache.get(s);
    if(!parsed){
      motion.parseFailures++;axes.other++;
      add('warning','MOLANG_UNPARSED',path,'Outside checked syntax or limits; do not bake.');return;
    }
    if(parsed.bakeable)motion.bakeable++;
    if(parsed.bakeable&&parsed.time)axes.timeOnlyCandidates++;else axes.other++;
    if(parsed.random)motion.random++;
    if(parsed.shared)motion.shared++;
    for(const code of parsed.issues){
      if(code.startsWith('ME_')&&me)add('error',code,path,'Query unavailable or takes unexpected arguments on ModelEngine. Check for zero fallback.');
      if(code.startsWith('BM_')&&target!=='modelengine')add('warning',code,path,code==='BM_TIME_COMPILED'?
        'BetterModel resolves time at keyframe compilation. Bake deterministic time channels for continuous motion.':
        'Check BetterModel query, arguments or Mythic integration against the target release.');
    }
    if(!me||(!parsed.variables.size&&!parsed.stats.size))return;
    if(cfg?.java===undefined||cfg.java<21)add(cfg?.java===undefined?'warning':'error','ME_MYTHIC_JAVA',path,'mythic expressions require Java 21+.');
    if(cfg?.entity==='other'&&parsed.variables.size)add('error','MM_ENTITY_SCOPE',path,'Entity variables require a Mythic mob or player.');
    if(cfg?.entity==='player'&&parsed.variables.size){
      const [major,minor]=(cfg.mythic_version??'0.0').split('.').map(Number);
      if(major<5||major===5&&minor<10)add(cfg.mythic_version?'error':'warning','MM_PLAYER_VERSION',path,'Player variables require MythicMobs 5.10+.');
    }
    for(const n of parsed.variables){
      reads.add(n);const v=bindings.get(n);
      if(!v)add(cfg?.variables?'error':'warning','MM_VARIABLE_MISSING',path,'Check case and provide an entity variable binding.');
      else if(!['caster','target'].includes(v.scope))add('error','MM_VARIABLE_SCOPE',path,'Only caster/target entity variables are visible.');
      else if(v.initial!==undefined&&!Number.isInteger(v.initial)&&(!v.type||v.type==='INTEGER'))add('error','MM_VARIABLE_PRECISION',path,'Use FLOAT for fractional values.');
    }
    for(const n of parsed.stats){
      stats.add(n);
      if(cfg?.stats&&!cfg.stats.includes(n))add('error','MM_STAT_MISSING',path,'Check exact stat name against the supplied index.');
    }
  }
  const timeline={mm:0,meg:0,bare:0,matched:0,missing:0,dynamic:0,unchecked:0};
  const timing={offGridFrames:0,sameTickFrames:0,offGridDurations:0};
  const materials={emissiveFaces:0,litElements:0,unboundEmissiveSuffix:0};
  const referenced=new Set<Obj>();
  function scriptLines(script:string,path:string){
    let line=0;
    for(const raw of script.split(/\r\n?|\n/)){
      line++;
      const text=raw.trim();
      if(!text)continue;
      if(/^meg:/i.test(text)){timeline.meg++;continue;}
      if(!/^mm:/i.test(text)){timeline.bare++;continue;}
      timeline.mm++;
      const id=staticSkill(text);
      if(!id){timeline.dynamic++;continue;}
      if(!skills){timeline.unchecked++;continue;}
      if(skills.has(id.toLowerCase()))timeline.matched++;
      else{
        timeline.missing++;
        add('error','MM_SKILL_MISSING',path+'.line.'+line,'Static mm: callback is absent from the supplied skill index. Check the index or the referenced skill.');
      }
    }
  }
  function offGrid(seconds:number){
    return Number.isFinite(seconds)&&seconds>=0&&Math.abs(seconds*20-Math.round(seconds*20))>1e-6;
  }
  return {
    needsStates:usage==='generic'||usage==='mob',
    face(texture?:Obj){
      if(!texture)return;
      referenced.add(texture);
      if(texture.render_mode==='emissive'||texture.emissive===true)materials.emissiveFaces++;
    },
    element(element:Obj){
      if(Number.isFinite(element.light_emission)&&element.light_emission>0)materials.litElements++;
    },
    duration(seconds:number,path:string){
      if(bm&&offGrid(seconds)){
        timing.offGridDurations++;
        add('warning','BM_DURATION_ROUNDING',path,'BetterModel 3.8 rounds animation duration to the nearest tick.');
      }
    },
    track(path:string,effects:boolean){
      const seen=bm&&!effects?new Set<string>():undefined;
      return (k:Obj,index:number)=>{
        const at=path+'.keys.'+index+'@'+(Number.isFinite(k.time)?k.time:'?');
        if(bm&&Number.isFinite(k.time)&&k.time>=0){
          const tick=Math.round(k.time*20);
          if(offGrid(k.time)){
            timing.offGridFrames++;
            add('warning','BM_OFF_TICK',at,'BetterModel 3.8 rounds this time to tick '+tick+'.');
          }
          if(seen&&typeof k.channel==='string'){
            const key=k.channel+':'+tick;
            if(seen.has(key)){
              timing.sameTickFrames++;
              add('warning','BM_SAME_TICK',at,'Two keys in this channel share a playback tick; verify the transition. No keys removed.');
            }
            seen.add(key);
          }
        }
        if(!Array.isArray(k.data_points))return;
        for(const [i,p] of k.data_points.entries()){
          const point=at+'.points.'+i;
          if(effects){
            if(k.channel==='timeline'&&typeof p?.script==='string')scriptLines(p.script,point);
            continue;
          }
          for(const axis of ['x','y','z']){
            if(typeof p?.[axis]!=='string')continue;
            const s=p[axis].trim();
            if(!s||literal.test(s))continue;
            axes.expressions++;
            checkMotion(s,point+'.'+axis);
            if(!me||extension==='present')continue;
            if(extension==='absent')add('error','ME_MOLANG_REQUIRED',point+'.'+axis,'Expression requires MEG MoLang Extension; the documented import fallback is zero.');
            else add('warning','ME_MOLANG_UNVERIFIED',point+'.'+axis,'Verify MEG MoLang Extension before importing this expression.');
          }
        }
      };
    },
    finish(textures:Obj[],names:Set<string>){
      if(me&&usage==='mob'&&!names.has('hitbox'))add('warning','ME_HITBOX_MISSING','outliner','No primary hitbox for this mob. Check the intended collision and eye height; no geometry added.');
      for(const [i,t] of textures.entries()){
        if(!referenced.has(t)&&typeof t?.name==='string'&&/_e(?:\.png)?$/i.test(t.name)){
          materials.unboundEmissiveSuffix++;
          add('warning','EMISSIVE_SUFFIX_UNBOUND','textures.'+i,'No direct render-face reference. Check external masks and material bindings; the suffix alone does not prove emission or redundancy.');
        }
      }
      if(me&&cfg?.variables){
        const names=new Set<string>();
        cfg.variables.forEach((v,i)=>{
          if(names.has(v.name))add('error','MM_VARIABLE_DUPLICATE','profile.molang.variables.'+i,'Ambiguous variable binding.');
          names.add(v.name);
          if(!reads.has(v.name))add('warning','MM_VARIABLE_UNUSED','profile.molang.variables.'+i,'No matching animation read; check case. Other consumers may exist.');
        });
      }
      return {usage,...(axes.expressions?{molang:{...motion,variables:reads.size,stats:stats.size}}:{}),...(me?{molangExtension:extension}:{}),axes,timeline,materials,...(bm?{ticks50ms:timing}:{})};
    }
  };
}
