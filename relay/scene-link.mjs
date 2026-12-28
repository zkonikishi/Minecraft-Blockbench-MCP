// Single-viewer, multi-actor offline scene compiler. No console execution or access to a server.
import {z} from 'zod/v4';
import {createHash} from 'node:crypto';
import {staticSkill} from '../src/converters/skill-id.mjs';
import {castFor,blocking,nativePages} from './scene-director.mjs';
const slug=z.string().regex(/^[a-z][a-z0-9_]{0,47}$/);
const name=z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,47}$/);
const twId=z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/);
const line=z.string().trim().min(1).max(192).regex(/^[\p{L}\p{N}\p{Zs}，。！？、：·…“”‘’（）—,.!?' -]+$/u);
const tick=z.number().int().min(0).max(6000);
const pos=z.tuple([z.number().min(-29999984).max(29999984),z.number().min(-2048).max(2048),z.number().min(-29999984).max(29999984)]);
const ease=z.enum(['LINEAR','STEP','SMOOTHSTEP','SMOOTHERSTEP','CATMULL_ROM',
  ...['QUAD','CUBIC','SINE'].flatMap(s=>['EASE_IN_','EASE_OUT_','EASE_IN_OUT_'].map(p=>p+s))]);
const role=slug.max(20);
const actor=z.object({id:role,model:slug.refine(v=>!/^(con|nul|prn|aux|com\d|lpt\d)$/.test(v)),
  position:pos.refine(v=>v.every(x=>Math.abs(x)<=64)),eye:z.number().min(0).max(20).default(1.6)}).strict();
const orbit=z.object({focus:role,start:z.number().min(-360).max(360).default(0),sweep:z.number().min(-720).max(720),
  radius:z.number().min(.1).max(128),height:z.number().min(-64).max(64).default(0),
  duration:tick,steps:z.number().int().min(2).max(95).default(16)}).strict();
const point=z.object({tick,position:pos,focus:role.optional(),lookAt:pos.optional(),
  yaw:z.number().min(-180).max(180).optional(),pitch:z.number().min(-90).max(90).optional(),easing:ease.optional()}).strict();
const cue=z.discriminatedUnion('kind',[
  z.object({tick,kind:z.literal('clip'),clip:slug,actor:role.optional()}).strict(),
  z.object({tick,kind:z.literal('skill'),skill:name,actor:role.optional()}).strict(),
  z.object({tick,kind:z.literal('dialogue'),text:line,title:line.optional(),end:tick.optional()}).strict(),
  z.object({tick,kind:z.literal('sound'),end:tick.optional(),volume:z.number().min(0).max(4).optional(),pitch:z.number().min(.01).max(2).optional(),sound:z.string().max(96).regex(/^[a-z][a-z0-9_]*:[a-z0-9_]+(?:\.[a-z0-9_]+)*$/)}).strict()
]);
const node=z.object({entry:twId,text:line,quest:twId.optional(),
  choices:z.array(z.object({label:line,to:twId}).strict()).max(8).default([])}).strict();
const story=z.object({start:twId,entries:z.array(twId).min(1).max(128),nodes:z.array(node).min(1).max(64)}).strict();
export const sceneSchema=z.object({
  id:slug.max(24).refine(v=>!/^(?:con|prn|aux|nul|com\d|lpt\d)$/.test(v)),model:slug,owner:z.enum(['mythicmobs','typewriter']).default('mythicmobs'),
  world:z.string().regex(/^(?:~|[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63})$/).default('~'),
  easing:ease.default('EASE_IN_OUT_CUBIC'),freeze:z.boolean().default(true),
  actors:z.array(actor).min(1).max(8).optional(),origin:pos.optional(),orbit:orbit.optional(),
  typewriter:z.object({speaker:line.optional()}).strict().optional(),
  points:z.array(point).min(2).max(96).optional(),cues:z.array(cue).max(128).default([]),
  skills:z.array(name).max(1024).default([]),story:story.optional(),page:twId.optional()
}).strict();

const rounded=x=>Math.round(x*1e5)/1e5;
function pathPoints({points}){
  if(points[0].tick!==0)throw Error('SCENE_FIRST_TICK');
  return points.map(({tick,position,yaw,pitch,lookAt,easing},i)=>{
    if(!pos.safeParse(position).success)throw Error('SCENE_CAMERA_BOUNDS');
    const next=points[i+1],hold=next?next.tick-tick:0;
    if(next&&hold<=0)throw Error('SCENE_ORDER: '+i);
    if(easing==='CATMULL_ROM'||(!next&&easing))throw Error('SCENE_LEG_EASING: '+i);
    if(lookAt){
      if(yaw!==undefined||pitch!==undefined)throw Error('SCENE_MIXED_ROTATION: '+i);
      const [x,y,z]=lookAt.map((v,axis)=>v-position[axis]);
      if(Math.hypot(x,y,z)<1e-5)throw Error('SCENE_EMPTY_LOOK: '+i);
      yaw=Math.atan2(-x,z)*180/Math.PI;
      pitch=-Math.atan2(y,Math.hypot(x,z))*180/Math.PI;
    }
    if(yaw===undefined||pitch===undefined)throw Error('SCENE_MISSING_ROTATION: '+i);
    return {tick,position:position.map(rounded),yaw:rounded(yaw),pitch:rounded(pitch),hold,...(easing?{easing}:{})};
  });
}

function storyPlan(s){
  if(!s)return;
  const index=new Map(s.nodes.map(n=>[n.entry,n]));
  if(index.size!==s.nodes.length||new Set(s.entries).size!==s.entries.length)throw Error('STORY_AMBIGUOUS');
  const seen=new Set(),active=new Set();
  function visit(id){
    if(active.has(id))throw Error('STORY_CYCLE');
    if(seen.has(id))return;
    const n=index.get(id);
    if(!n||!s.entries.includes(id))throw Error('STORY_MISSING_ENTRY');
    if(new Set(n.choices.map(c=>c.label)).size!==n.choices.length)throw Error('STORY_DUPLICATE_CHOICE');
    seen.add(id);active.add(id);
    for(const c of n.choices)visit(c.to);
    active.delete(id);
  }
  visit(s.start);
  if(seen.size!==index.size)throw Error('STORY_UNREACHABLE');
  return {start:s.start,nodes:s.nodes.map(n=>({...n,trigger:'/tw trigger '+n.entry+' <player>'}))};
}

function validateTracks(s,{cast,models},duration){
  const skills=new Map(s.skills.map(k=>[k.toLowerCase(),k]));
  if(skills.size!==s.skills.length)throw Error('SCENE_SKILL_CASE');
  const reserved=('BBS_'+s.id+'_').toLowerCase();
  if([...skills.keys()].some(k=>k.startsWith(reserved)))throw Error('SCENE_SKILL_COLLISION');
  const timed=new Set(),tracks=[],callbacks=[],sounds=new Set();
  const ends=new Map();
  function bind(t,skill,role){
    const key=skill.toLowerCase();
    if(!skills.has(key))throw Error('SCENE_UNKNOWN_SKILL @'+t);
    const at=role+':'+t+':'+key;
    if(timed.has(at))throw Error('SCENE_DUPLICATE_SKILL @'+t);
    timed.add(at);
    return skills.get(key);
  }
  for(const c of [...s.cues].sort((a,b)=>a.tick-b.tick)){
    if(c.tick>=duration)throw Error('SCENE_CUE_RANGE @'+c.tick);
    const role=c.actor??cast.keys().next().value;
    if(!cast.has(role))throw Error('SCENE_UNKNOWN_ROLE: '+role);
    if(s.actors&&['clip','skill'].includes(c.kind))c.actor=role;
    if(!s.typewriter&&(c.title!==undefined||c.end!==undefined||c.volume!==undefined||c.pitch!==undefined))throw Error('TW_TRACK_REQUIRED');
    if(c.kind==='clip'){
      const {model}=models.get(cast.get(role).model);
      const matches=model.animations?.filter?.(a=>a?.name?.toLowerCase?.()===c.clip)??[];
      const a=matches[0],len=a?.length;
      if(matches.length!==1||a.name!==c.clip||!Number.isFinite(len)||len<=0)throw Error('SCENE_CLIP_MISSING: '+c.clip);
      if(c.tick<(ends.get(role)??0))throw Error('SCENE_CLIP_OVERLAP @'+c.tick);
      const clipEnd=c.tick+Math.ceil(len*20-1e-7);
      ends.set(role,clipEnd);
      if(clipEnd>duration||a.loop!=='once')throw Error('SCENE_CLIP_DURATION: '+c.clip);
      let animated=false;
      for(const [id,b] of Object.entries(a.animators??{})){
        for(const k of b.keyframes??[]){
          if(!Number.isFinite(k.time)||k.time<0||k.time>len+1e-6)throw Error('SCENE_KEY_RANGE: '+c.clip);
          if(id!=='effects'&&b.type!=='effect'&&['position','rotation','scale'].includes(k.channel)&&k.data_points?.length)animated=true;
          if(k.channel!=='timeline')continue;
          for(const p of k.data_points??[])for(const text of String(p.script??'').split(/\r\n?|\n/)){
            if(!text.trim())continue;
            const skill=staticSkill(text);
            if(!skill)throw Error('SCENE_UNREVIEWED_SCRIPT: '+c.clip);
            const t=c.tick+Math.round(k.time*20);
            if(t>=duration||Math.abs(k.time*20-Math.round(k.time*20))>1e-5)throw Error('SCENE_CALLBACK_TICK: '+c.clip);
            callbacks.push({tick:t,clip:c.clip,skill:bind(t,skill,role),...(s.actors?{actor:role}:{})});
          }
        }
      }
      if(!animated)throw Error('SCENE_EMPTY_CLIP: '+c.clip);
      tracks.push({...c,end:clipEnd});
    }else if(c.kind==='skill')tracks.push({...c,skill:bind(c.tick,c.skill,role)});
    else {
      if(c.kind==='sound')sounds.add(c.sound);
      if(c.kind==='dialogue'&&tracks.some(t=>t.kind==='dialogue'&&t.tick===c.tick))throw Error('SCENE_DIALOGUE_OVERLAP');
      tracks.push(c);
    }
  }
  return {tracks,callbacks,sounds:[...sounds]};
}

// The path and skills belong to one player/one dedicated actor per instance.
// onEnd is cleanup only: it is not a successful quest-completion signal.
function yaml(s,points,tracks,duration,cast){
  const base='BBS_'+s.id+'_',path='bb_'+s.id,key='caster.'+path;
  const camera=[path+':','  duration: '+duration,'  loop: false','  easing: '+s.easing,'  points:'];
  for(const p of points){
    const row=[s.world,...p.position,p.yaw,p.pitch];
    if(p.hold)row.push(p.hold);
    if(p.easing)row.push(p.easing);
    camera.push('    - '+JSON.stringify(row.join(',')));
  }
  const lines=[];
  function skill(id,body,{cooldown,trigger,active=false}={}){
    lines.push(base+id+':');
    if(cooldown)lines.push('  Cooldown: '+cooldown);
    if(active)lines.push('  Conditions:','    - variableEquals{variable='+key+';value=1} true');
    if(trigger!==undefined)lines.push('  TriggerConditions:','    - isInCinematic '+trigger);
    lines.push('  Skills:',...body.map(x=>'    - '+JSON.stringify(x)),'');
  }
  const owns=s.owner==='mythicmobs';
  if(owns)skill('Play',['cinematicCamera{path='+path+';mode=DISPLAY;freezePlayer='+s.freeze+';onStart='+base+'Begin;onEnd='+base+'Clean} @trigger'],
    {cooldown:Math.ceil(duration/20)+1,trigger:false});
  if(owns)skill('Cancel',['cinematicCancel @trigger'],{active:true,trigger:true});
  const clock=['setvariable{var='+key+';type=INTEGER;value=1;duration='+(duration+20)+'} @self'];
  const clips=new Set(),groups=new Map();
  const [lead,...children]=cast.values(),mobs=[],cleanup=[];
  // The operator supplies a dedicated, non-shared lead. Children are spawned
  // at fixed world-axis offsets. A tick-zero action runs on spawn, not via a
  // signal which could precede the child's registration.
  for(const a of children){
    const id=base+'Role_'+a.id,[x,y,z]=a.position;
    clock.push('summon{type='+id+';amount=1;radius=0;summonerIsParent=true} @SelfLocation{xoffset='+x+';yoffset='+y+';zoffset='+z+'}');
    mobs.push(id+':','  Type: ARMOR_STAND','  Options:','    Invisible: true','    NoGravity: true',
      '    Invincible: true','    Silent: true','  Skills:',
      '    - model{mid='+a.model+'} @self ~onSpawn',
      '    - remove{delay='+(duration+20)+'} @self ~onSpawn',
      '    - remove @self ~onSignal:'+id+'_End');
    cleanup.push('signal{s='+id+'_End} @Children');
    for(const c of tracks.filter(c=>c.actor===a.id)){
      const action=c.kind==='clip'?'state{mid='+a.model+';s='+c.clip+'}':'skill{s='+c.skill+'}';
      const signal=id+'_'+c.tick;
      mobs.push('    - '+action+' @self '+(c.tick?'~onSignal:'+signal:'~onSpawn'));
      if(c.tick&&!groups.has(c.tick))groups.set(c.tick,new Set());
      if(c.tick)groups.get(c.tick).add('signal{s='+signal+'} @Children');
    }
  }
  for(const c of tracks){
    if(c.actor&&c.actor!==lead.id)continue;
    if(s.typewriter&&['dialogue','sound'].includes(c.kind))continue;
    if(!groups.has(c.tick))groups.set(c.tick,new Set());
    let action;
    if(c.kind==='clip'){
      action='state{mid='+s.model+';s='+c.clip+'} @self';clips.add(c.clip);
    }else if(c.kind==='skill')action='skill{s='+c.skill+'} @self';
    else if(c.kind==='sound')action='sound{s='+c.sound+'} @trigger';
    else action='message{m="'+c.text+'"} @trigger';
    groups.get(c.tick).add(action);
  }
  let prev=0;
  for(const [tick,actions] of [...groups].sort((a,b)=>a[0]-b[0])){
    if(tick>prev)clock.push('delay '+(tick-prev));
    if(tick===0)clock.push(...actions);
    else{
      clock.push('skill{s='+base+'At'+tick+'} @trigger');
      skill('At'+tick,[...actions],{active:true,trigger:owns?true:undefined});
    }
    prev=tick;
  }
  if(!owns)clock.push('delay '+(duration-prev),'skill{s='+base+'Clean} @self');
  skill('Begin',clock,owns?{}:{cooldown:Math.ceil(duration/20)+1});
  skill('Clean',['setvariable{var='+key+';type=INTEGER;value=0;duration=1} @self',
    ...cleanup,...[...clips].map(id=>'state{mid='+s.model+';s='+id+';remove=true} @self')]);
  return {path,mobs:mobs.join('\n'),begin:base+'Begin',end:base+'Clean',play:base+'Play',cancel:base+'Cancel',camera:camera.join('\n')+'\n',skills:lines.join('\n')};
}

const json=v=>JSON.stringify(v,null,2)+'\n';
const digest=x=>createHash('sha256').update(x).digest('hex');
export function compileScene(input,model,manifest,extras=new Map()){
  const parsed=sceneSchema.safeParse(input);
  if(!parsed.success)throw Error('SCENE_INPUT: '+parsed.error.issues[0].path.join('.'));
  const s=parsed.data;
  if((model?.model_identifier||model?.name)!==s.model)throw Error('SCENE_MODEL_MISMATCH');
  if(manifest?.schema!==1||!/^[a-f0-9]{64}$/i.test(manifest.models?.modelengine??''))throw Error('SCENE_MANIFEST');
  if(s.typewriter?s.page!==undefined:(s.owner==='typewriter')!==!!s.page)throw Error('SCENE_CAMERA_OWNER');
  if(s.owner==='typewriter'&&!s.typewriter&&s.actors)throw Error('TW_NATIVE_REQUIRED');
  const bindings=castFor(s,model,manifest,extras);
  const {cast}=bindings;
  const points=pathPoints({points:blocking(s,cast)}),duration=points.at(-1).tick;
  const {tracks,callbacks,sounds}=validateTracks(s,bindings,duration);
  const story=storyPlan(s.story);
  const files={},base='MythicMobs/packs/bb_'+s.id+'/';
  const warnings=['One private cast per viewer; no concurrent camera controllers. Test cancellation and disconnect before deployment.'];
  let control;
  const native=s.typewriter?nativePages(s,{duration,points,tracks,world:s.world,easing:s.easing},story,files):undefined;
  if(s.owner==='mythicmobs'||(native&&(cast.size>1||tracks.some(c=>c.kind==='clip'||c.kind==='skill')))){
    const output=yaml(s,points,tracks,duration,cast);
    if(output.mobs)files[base+'mobs/'+s.id+'.yml']=output.mobs+'\n';
    if(s.owner==='mythicmobs')files[base+'cutscenes/'+s.id+'.yml']=output.camera;
    files[base+'skills/'+s.id+'.yml']=output.skills;
    if(s.owner==='mythicmobs'){
      control={play:output.play,cancel:output.cancel,path:output.path,mode:'DISPLAY'};
      warnings.push('Check Paper DISPLAY support. TELEPORT fallback moves the player.');
    }else control={actorStart:output.begin,actorStop:output.end};
  }else if(!native){
    control={play:'/tw cinematic start '+s.page+' <player>',cancel:'/tw cinematic stop '+s.page+' <player>'};
    warnings.push('Existing Typewriter page required; timeline is an authoring plan, not a native page.');
  }
  if(native){
    control={...control,typewriter:native.controls};
    if(s.owner==='typewriter')Object.assign(control,{play:native.controls.start,cancel:native.controls.stop});
    const paired=s.owner==='mythicmobs'||!!control.actorStart;
    files['review/typewriter.plan.json']=json({schema:2,...native,owner:s.owner,story,paired,
      advance:'explicit-success-only',abort:['skip','disconnect','death','cancel']});
    if(paired)warnings.push('Host must start both tracks on the same tick and cancel both on skip, death or disconnect; never pair two cameras.');
    warnings.push('New Typewriter pages only. Check IDs against the existing library before import. Story advancement is explicit.');
  }else if(story||s.page){
    files['review/typewriter.plan.json']=json({schema:1,version:'0.8.0',nativeImport:false,owner:s.owner,
      ...(s.page?{page:s.page,control}:{}),...(story?{story,advance:'explicit-success-only'}:{})});
    warnings.push('Bind existing Typewriter entries manually. No automatic trigger, quest progress or rewards.');
  }
  if(callbacks.length||tracks.some(t=>t.kind==='skill'))warnings.push('Skill names checked against the supplied index only. Supply their definitions separately.');
  if(sounds.length)warnings.push('Sound identifiers require the matching resource pack; no audio embedded.');
  const timeline={schema:1,id:s.id,owner:s.owner,model:s.model,modelSha256:manifest.models.modelengine,
    ...(s.actors?{actors:[...cast.values()],origin:s.origin??[0,0,0]}:{}),
    tickRate:20,duration,world:s.world,easing:s.easing,points,tracks,callbacks,sounds,control};
  files['review/timeline.json']=json(timeline);
  const hashes=Object.fromEntries(Object.entries(files).map(([key,value])=>[key,digest(value)]));
  return {id:s.id,owner:s.owner,duration,control,model:s.model,modelSha256:timeline.modelSha256,
    ...(s.actors?{actors:cast.size,models:bindings.models.size}:{}),...(native?{nativePages:native.pages.length}:{}),
    points:points.length,cues:tracks.length,callbacks:callbacks.length,sounds,warnings,hashes,files,
    serverVerified:false,runtimeVerified:false};
}
export function sceneSummary({files,...summary}){return summary;}
