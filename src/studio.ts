import {listSlots,readSlot,writeSlot,transfer,graft} from './studio-library.js';
import {label} from './studio-shape.js';
import {referenceTool} from './studio-reference.js';
import {z} from './schema.js';
import {zodTool,type ToolDefinition} from './registry.js';
import {fingerprint} from './revisions.js';
import {performanceClips,drapeMotion,stanceReport,figureReport,type Look} from './studio-figure.js';
import {recipe} from './make-creature.js';
import {design,type Scaffold} from './design.js';
import {rigCopy} from './auto-rig.js';
import {loadModel} from './import-tools.js';
import {engineVariants} from './brief-review.js';
import {qualityPass} from './quality-pass.js';
import {customScaffold,proportions,secondary,reach,style,type Style} from './studio-shape.js';
import {produce} from './studio-production.js';
import {production,packTool,editTool} from './studio-pack.js';
import {reviewViews,reviewWalk} from './studio-review.js';
import {frameSchema} from './visual-detail.js';

type Obj=Record<string,any>;
const id=z.string().regex(/^[a-f0-9]{24}$/);
const schema=z.object({
  action:z.enum(['preview','open','export','diff','batch','restore','recipe','review','review_current','save','resume','slots','remove','graft','history','refine','deliver','produce']).default('preview'),
  production:production.optional(),slot:label.optional(),transfer:transfer.optional(),
  review_frame:frameSchema.optional(),revision:id.optional(),since:id.optional(),design:style.optional(),
  variants:z.array(style).min(1).max(4).optional(),
  target:z.enum(['bettermodel','modelengine','both']).default('both')
}).strict();

function cues(prompt:string){
  const map={crown:/王冠|皇冠|\bcrown\b/i,pack:/背包|\bbackpack\b/i,
    wings:/翅膀|双翼|\bwings\b/i,tail:/尾巴|\btail\b/i,
    middle_legs:/六足|\bsix.legged\b/i,pincers:/钳子|双钳|\bpincers\b/i};
  return (Object.keys(map) as (keyof typeof map)[]).filter(k=>map[k].test(prompt));
}

async function compile(a:Style,scaffold:Scaffold){
  const prompt=a.prompt??'机器人';
  if((a.hullBudget||a.relief)&&a.geometry!=='hull')throw Error('hullBudget and relief require hull geometry');
  const flat=a.finish==='vanilla'||(!a.finish&&/原版风格|バニラ|vanilla/i.test(prompt));
  const fine=a.finish==='embroidered';
  const ceremonial=!flat&&/嫁衣|花嫁|bridal/i.test(prompt);
  const props=[...new Set(a.props??[])];
  if(props.includes('fan')&&props.includes('blade'))throw Error('Only one right hand prop');
  let glow:string|undefined,maps:import('./design-atlas.js').Maps|undefined;
  const figure=a.figure??(/长腿|修长|heroic|長身/i.test(prompt)?'hero':/大头|Q版|ちび|chibi/i.test(prompt)?'chibi':'classic');
  const drapes=a.drapes??([
    ...(/长发|長髪|long hair/i.test(prompt)||ceremonial?['hair' as const]:[]),
    ...(/水袖|长袖|振袖|long sleeves/i.test(prompt)||ceremonial?['sleeves' as const]:[]),
    ...(/裙摆|长裙|スカート|skirt/i.test(prompt)||ceremonial?['skirt' as const]:[])
  ]);
  if(a.face==='tapered'&&!drapes.includes('hair'))throw Error('Tapered face requires hair');
  const look:Look|undefined=figure!=='classic'||drapes.length||props.length?{figure,drapes:[...new Set(drapes)],props,fine,tapered:a.face==='tapered',clearance:!!a.clearance}:undefined;
  const accessories=a.accessories??cues(prompt);
  const {ticks,...base}=recipe((look&&!/双足|人形|机器人|四足|龙|龍|robot|biped|humanoid|quadruped|dragon|六足|six.legged/i.test(prompt)?'biped '+prompt:prompt).replace(/六足|\bsix.legged\b/gi,' quadruped '));
  const custom=a.geometry==='hull'||a.geometry==='free';
  if(flat){
    if(look||custom||a.parts?.length||a.glow||a.gradient)throw Error('Vanilla needs a plain preset without gradients, props or drapes');
    base.detail=false;
  }
  if(custom&&a.performance)throw Error('Performance clips require a preset');
  if(look&&(custom||base.archetype!=='biped'))throw Error('Figure and drapes require a preset biped');
  if(look&&drapes.includes('sleeves'))base.detail=true;
  if(custom&&accessories.length)throw Error('Use parts for custom geometry');
  if(!custom&&a.joints?.length)throw Error('Custom joints require free or hull geometry');
  if(a.geometry==='free'&&!a.parts?.length)throw Error('Free geometry needs parts');
  if(custom)base.detail=false;
  const {stretch,reference}=proportions(custom?{...a,stretch:a.stretch??[1,1,1]}:a,base.archetype==='biped',base.archetype==='dragon');
  const builder=custom?await import('./studio-hull.js'):undefined;
  const hull=a.geometry==='hull'?builder!.reconstruct(a):undefined;
  const source=custom?builder!.freeForm(a,hull?.boxes??[]):scaffold;
  const built=await design({...base,palette:a.palette??base.palette,name:a.name??'walker',brief:false},
    customScaffold(source,{...a,accessories}),{flat,fine,materials:a.materials?{...a.materials,emit:value=>{maps=value;}}:undefined,glow:a.glow?(data:string)=>{glow=data;}:undefined,slippers:ceremonial,portrait:look?.drapes.includes('hair'),colors:a.colors?.map(c=>parseInt(c.slice(1),16))??(ceremonial?[0xb52036,0xe9973d,0xffda89,0x281633]:undefined),
      gradient:!flat&&(a.gradient??true),share:a.share??true},stretch,look);
  const names=new Set();
  for(const c of built.model!.elements){
    if(names.has(c.name)||c.name==='hitbox_shape')throw Error('Duplicate part name: '+c.name);
    names.add(c.name);
  }
  const {model}=await rigCopy(built.model!,true,true,true,!custom,0,true,ticks);
  if(!custom)secondary(model,a.motion??.7);
  const joints=look?drapeMotion(model,look,a.motion??.7):[];
  if(a.performance)performanceClips(model);
  if(a.tail_target)reach(model,a.tail_target);
  const ikResidual=a.ik||a.blend||a.combo?(await import('./studio-motion.js')).animate(model,a):undefined;
  const pass=qualityPass(model,{target:'both',remap_uv:true,limit:3,mirror_x:0,tolerance:.25,
    include_model:true,close_small_loops:true,optimize_geometry:false,deduplicate:true});
  const ready=pass.model!;
  const {engine,motion}=pass.after;
  const issues={errors:engine.errors.total,warnings:engine.warnings.total,
    motion:motion.total,shape:pass.geometry.shape.total,uv:pass.geometry.uv.total};
  const keys=ready.animations.reduce((sum:number,clip:Obj)=>sum+(Object.values(clip.animators) as Obj[])
    .reduce((n:number,t)=>n+t.keyframes.length,0),0);
  const score=Math.max(0,100-25*issues.errors-3*issues.warnings-2*issues.motion-issues.shape-issues.uv);
  const gait=custom?undefined:stanceReport(ready);
  const plan=flat?{style:'vanilla',parts:built.model!.elements.map((c:Obj)=>[c.name,...c.to.map((v:number,i:number)=>+(v-c.from[i]).toFixed(2))]),
    hierarchy:built.summary.parents,motion:ready.animations.map((a:Obj)=>a.name)}:undefined;
  const {parents,...designSummary}=built.summary;
  const summary={...designSummary,plan,...(a.combo?{combo:{...a.combo,
    seconds:ready.animations.find((c:Obj)=>c.name==='combo').length}}:{}),...(maps?{materialMaps:['normal','orm']}:{}),glowReady:!!glow,runGait:a.performance?stanceReport(ready,'run'):undefined,...(look?{figurePlan:figureReport(ready,look,joints)}:{}),gait,...(custom?{archetype:a.geometry,hull:hull?.report}:{}),ikResidual,stretch,accessories,ticks,clips:ready.animations.length,keys,
    score,issues,motionHints:motion.counts,warnings:engine.warnings.counts,ok:engine.ok,runtimeVerified:false,visualVerified:false,
    ...(reference?{reference:Object.fromEntries(Object.entries(reference).filter(([,v])=>v)
      .map(([k,v])=>[k,[v!.width,v!.height]]))}:{}),
    ...(engine.ok?{}:{examples:engine.errors.examples})};
  return {design:a,model:ready,summary,glow,maps};
}
type Snapshot=Awaited<ReturnType<typeof compile>>;

function changes(old:Snapshot,current:Snapshot){
  const keyed=(m:Obj)=>new Map<string,string>(m.elements.map((e:Obj)=>[e.name,JSON.stringify([e.from,e.to,e.origin])]));
  const a=keyed(old.model),b=keyed(current.model);
  const changed=[...new Set([...a.keys(),...b.keys()])].filter(k=>a.get(k)!==b.get(k));
  const diff=(key:string)=>JSON.stringify(old.model[key])!==JSON.stringify(current.model[key]);
  return {boundsChanged:changed.length,parts:changed.slice(0,20),texture:diff('textures'),bones:diff('groups'),
    animations:diff('animations'),mapping:JSON.stringify(old.model.elements.map((e:Obj)=>e.faces))!==
      JSON.stringify(current.model.elements.map((e:Obj)=>e.faces))};
}

export function studioTools(scaffold:Scaffold,tools:Map<string,ToolDefinition>){
  // Only retain generated assets. A runtime never stores imported or live models here.
  const cache=new Map<string,Snapshot>();
  function lookup(key:string){
    const entry=cache.get(key);
    if(!entry)throw Error('Revision expired; resend design');
    cache.delete(key);cache.set(key,entry);
    return entry;
  }
  const log:{action:string;step:string;elapsed:number}[]=[];
  async function prepare(design:Style){
    const revision=(await fingerprint(JSON.stringify(design))).slice(0,24);
    const snap=cache.has(revision)?lookup(revision):await compile(design,scaffold);
    return {revision,snap};
  }
  function remember({revision,snap}:{revision:string;snap:Snapshot}){
    cache.set(revision,snap);
    if(cache.size>6)cache.delete(cache.keys().next().value!);
    return {revision,...snap.summary};
  }
  const studio=zodTool('mc_studio','produce: design + up to 3 named variants; production.check defaults true (NEW tabs), include_files defaults false. Generate a robot/四足/龙. geometry hull: optional hullBudget 8–256, single front relief 1–16. face tapered requires hair. finish vanilla for flat colors and plan, embroidered for brocade. props: fan or blade, bell, cape. performance adds run/turn; combo:{steps,blend,follow} assembles attack, hurt, turn, ik_reach; glow adds an emissive PNG. materials:{strength,cloth,metal} adds normal + ORM to export and studio_pack. Biped: figure classic/hero/chibi; drapes hair/sleeves/skirt. 嫁衣 or bridal enables a ceremonial palette and all drapes. design.prompt + parts, colors or attachments. Reuse revision and send only changed design fields. open/restore/review create a NEW tab; review checks four silhouettes; review_current checks the active tab without importing. review_frame optionally sets initial framing. save/resume: editor recipe slots. graft copies named parts from a slot. history shows recent steps. deliver: preset only, opens NEW tab(s), checks five views + walk; export chosen revision separately. refine: compare front/side proportions, open up to two NEW tabs.',schema,async raw=>{
    const {action,revision,since,design:patch,variants,target,review_frame}=raw as z.infer<typeof schema>;
    const settings=(raw as z.infer<typeof schema>).production;
    if(action==='produce'){
      if(revision||since||raw.slot||raw.transfer||review_frame||target!=='both')
        throw Error('Use only design, variants and production with produce');
      return produce(tools,patch??{},variants,settings??production.parse({}));
    }
    if(settings)throw Error('production requires produce');
    if(action==='history')return {events:log.slice()};
    const start=Date.now();
    const record=(step:string)=>{
      log.push({action,step,elapsed:Date.now()-start});
      if(log.length>24)log.shift();
    };
    record('start');
    try{
      if((action==='batch')!==!!variants)throw Error('Only batch accepts and requires variants');
      if((action==='recipe'||action==='restore')&&(!revision||patch))throw Error('Supply only a stored revision');
      if(action==='review_current'){
        if(revision||since||patch)throw Error('review_current takes only review_frame');
        return {check:await reviewViews(tools,review_frame)};
      }
      if(review_frame&&action!=='review')throw Error('review_frame is only allowed with review or review_current');
      const {slot,transfer:spec}=raw as z.infer<typeof schema>;
      if(['save','resume','remove'].includes(action)!==!!slot)throw Error('slot is required only for save/resume/remove');
      if((action==='graft')!==!!spec)throw Error('transfer required only for graft');
      if(action==='slots')return {slots:listSlots()};
      if(action==='save'){
        if(!revision||patch)throw Error('Save requires a revision without changes');
        return await writeSlot(slot!,{revision,design:lookup(revision).design},since);
      }
      if(action==='remove'){
        if(!since||revision||patch)throw Error('Remove requires slot and since');
        return await writeSlot(slot!,null,since);
      }
      if(action==='resume'){
        if(revision)throw Error('Resume takes slot instead of revision');
        const saved=await readSlot(slot!);
        return remember(await prepare(style.parse({...saved.design,...patch})));
      }
      if(spec){
        if(!revision||patch)throw Error('Graft needs a destination revision without changes');
        const dst=lookup(revision);
        const src=await prepare((await readSlot(spec.slot)).design);
        return remember(await prepare(graft(src.snap,dst,spec)));
      }
      const g=globalThis as any,previous=g.Project;
      const base=revision?lookup(revision):undefined;
      const design=style.parse({...base?.design,...patch});
      if(action==='recipe')return {revision,design};
      if(action==='batch'){
        const pending=[];
        for(const v of variants!)pending.push(await prepare(style.parse({...design,...v})));
        return {variants:pending.map(remember)};
      }
      const old=action==='diff'?lookup(since??revision??''):undefined;
      const entry=await prepare(design),{snap}=entry;
      const header=remember(entry);record('generated');
      const examine=async(selected:typeof entry,opened:unknown,check:Awaited<ReturnType<typeof reviewViews>>)=>{
        const {model,summary}=selected.snap;
        const walk=await reviewWalk(tools,model,'refit' in check?check.refit.frame:check.frame);
        const audit=engineVariants(model,true,true,3,undefined,target);
        const ready=!check.needsReview&&!walk.needsReview&&summary.gait?.stable&&
          (!summary.runGait||summary.runGait.stable)&&audit.variants.every(v=>v.report.ok);
        return {...remember(selected),opened,check,walk,audit,needsReview:!ready,
          ...(ready?{next:{action:'export',revision:selected.revision,target}}:{})};
      };
      const delivery=async(selected:typeof entry,opened:unknown,check:Awaited<ReturnType<typeof reviewViews>>)=>{
        const original=g.Project;
        const first=await examine(selected,opened,check);
        const hits=first.walk.contacts.filter(p=>p.flagged);
        if(selected.snap.design.clearance!==undefined||check.needsReview||
          !hits.some(p=>p.left==='fan'||p.left==='front_hem'))return first;
        const candidate=await prepare({...selected.snap.design,clearance:true});
        if(g.Project!==original)throw Error('Project changed before clearance adjustment');
        if(!candidate.snap.summary.ok)return first;
        const model=candidate.snap.model;
        const secondTab=loadModel({model,name:model.name});
        const active=g.Project;
        let accepted=false;
        try{
          const second=await examine(candidate,secondTab,await reviewViews(tools,check.frame,true,true));
          if(g.Project!==active)throw Error('Project changed during clearance adjustment');
          const after=second.walk.contacts.filter(p=>p.flagged);
          accepted=!second.needsReview&&after.length<hits.length&&second.issues.uv<=first.issues.uv&&
            second.issues.warnings<=first.issues.warnings;
          return {...(accepted?second:first),adjustment:{accepted,previous:first.revision,before:hits.length,
            after:after.length,trialContacts:after,originalFrames:first.walk.frames,trialFrames:second.walk.frames}};
        }finally{
          if(!accepted&&g.Project===active&&active!==original)original.select();
        }
      };
      if(action==='deliver'&&(!header.ok||!header.gait))throw Error('Delivery requires a valid preset');
      if(action==='refine'||(action==='deliver'&&design.reference?.side)){
        if(!header.ok||!header.reference||!design.reference?.side||design.geometry==='hull')
          throw Error('Refine needs a valid preset/free design with front and side reference masks');
        let candidateTab:any;
        const inspect=async(candidate:typeof entry,expected:any)=>{
          if(g.Project!==expected)throw Error('Project changed during refinement');
          const model=candidate.snap.model;
          const opened=loadModel({model,name:model.name});
          const active=g.Project;candidateTab=active;
          const check=await reviewViews(tools,undefined,true,action==='deliver');
          if(g.Project!==active)throw Error('Project changed during refinement');
          if(check.needsReview)throw Error('Unresolved framing; inspect the newly opened model');
          const ratios=['north','east'].map(view=>{
            const m=check.metrics.find(m=>m.view===view)!;
            return m.width/m.height;
          });
          const target=['front','side'].map(view=>{
            const [w,h]=header.reference![view]!;
            return w/h;
          });
          const adjust=ratios.map((ratio,i)=>target[i]/ratio);
          const error=adjust.reduce((sum,v)=>sum+Math.abs(Math.log(v)),0);
          return {opened,active,adjust,error,check};
        };
        const before=await inspect(entry,previous);
        const fit=(v:number)=>Math.max(.5,Math.min(2,+v.toFixed(4)));
        const [x,y,z]=header.stretch;
        const stretch=[fit(x*before.adjust[0]),y,fit(z*before.adjust[1])];
        if(before.error<.04||stretch.every((v,i)=>v===header.stretch[i]))
          return {...(action==='deliver'?await delivery(entry,before.opened,before.check):header),opened:before.opened,refinement:{before:before.error,attempted:false}};
        const next=await prepare(style.parse({...design,stretch}));
        if(!next.snap.summary.ok)throw Error('Refined candidate failed engine checks');
        let after;
        try{after=await inspect(next,before.active);}
        catch(e){
          // Never switch away from an unrelated tab chosen by the user.
          if(g.Project===candidateTab&&candidateTab!==before.active)before.active.select();
          throw e;
        }
        const accepted=after.error<before.error&&next.snap.summary.issues.errors<=header.issues.errors&&
          next.snap.summary.issues.uv<=header.issues.uv&&(!header.gait?.stable||next.snap.summary.gait?.stable);
        if(!accepted)before.active.select();
        const chosen=accepted?after:before;
        if(g.Project!==chosen.active)throw Error('Could not restore selected project');
        return {...(action==='deliver'?await delivery(accepted?next:entry,chosen.opened,chosen.check):accepted?remember(next):header),opened:chosen.opened,
          refinement:{previous:entry.revision,before:before.error,after:after.error,attempted:true,accepted}};
      }
      if(action==='preview')return since===entry.revision?{revision:since,unchanged:true}:header;
      if(action==='diff')return {revision:entry.revision,...changes(old!,snap)};
      if(action==='export'){
        const result=engineVariants(snap.model,true,false,3,undefined,target);
        if(!result.variants.every(v=>v.report.ok))throw Error('Target audit failed');
        return {...header,...result,...(snap.maps?{maps:snap.maps}:{}),...(snap.glow?{emissive:{file:snap.model.name+'_e.png',source:snap.glow}}:{})};
      }
      if(!header.ok)throw Error('Fix preview errors before opening');
      if(g.Project!==previous)throw Error('Project changed during generation');
      const opened=loadModel({model:snap.model,name:snap.model.name});
      record('opened');
      if(action==='deliver')return delivery(entry,opened,await reviewViews(tools,undefined,true,true));
      if(action!=='review')return {...header,opened};
      try{
        const check=await reviewViews(tools,review_frame,true);
        return {...header,opened,check};
      }catch(e){return {...header,opened,check:{error:String(e),needsReview:true}};}
    }catch(e){record('failed');throw e;}finally{record('end');}
  },{projectChange:true});
  return [studio,referenceTool(tools),packTool(key=>lookup(key),tools),editTool()];
}
