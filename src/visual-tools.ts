import {repairTool} from './model-repair.js';
import {fingerprint,revisions} from './revisions.js';
import {motionReviewTool,type Sampler} from './visual-motion.js';
import {comparePixels,referenceImage} from './visual-pixels.js';
import {z} from './schema.js';
import {zodTool,normalizeResult,type ToolDefinition,type ToolResult} from './registry.js';
import {visualDetailTool,frameSchema} from './visual-detail.js';

const views=z.array(z.enum(['iso','north','south','east','west','up','down'])).min(1).max(7).default(['iso','north','east']);
const captureSchema=z.object({views,frame:frameSchema.optional(),max_edge:z.number().int().min(64).max(1024).default(512),render:z.enum(['current','textured','solid','wireframe']).default('current')}).strict();
const G=()=>globalThis as any;
// Invoke validated dependencies inside the registry's existing lane, never recursively queue.
export function visualTools(definitions:Map<string,ToolDefinition>) {
  const baselines=new Map<string,{project:unknown,args:any,result:ToolResult}>();
  async function invoke(name:string,args:Record<string,unknown>={}) {
    const tool=definitions.get(name);if(!tool)throw Error(`Required visual backend unavailable: ${name}`);
    const result=normalizeResult(await tool.execute(tool.validate?tool.validate(args):args));
    if(result.isError)throw Error(result.content.filter(c=>c.type==='text').map(c=>(c as any).text).join('\n'));
    return result;
  }
  async function capture(args:any) {
    const project=G().Project;if(!project)throw Error('Open a project first');
    const previous=project.view_mode;
    try {
      if(args.render!=='current'){if(!G().Canvas?.updateViewMode)throw Error('Render mode API unavailable');project.view_mode=args.render;G().Canvas.updateViewMode();}
      const result=args.frame?await invoke('mc_visual_detail',{views:args.views,frame:args.frame,max_edge:args.max_edge}):await invoke('craft_capture_views',{views:args.views,max_edge:args.max_edge,format:'png'});
      if(project!==G().Project)throw Error('Project changed during capture');
      if(result.content.filter(c=>c.type==='image').length!==args.views.length)throw Error('Incomplete visual capture');
      return result;
    } finally {if(project===G().Project&&args.render!=='current'){project.view_mode=previous;G().Canvas.updateViewMode();}}
  }
  const previews=revisions<{settings:string;hashes:string[]}>();
  async function reduced(args:any,previous:string[]=[]){
    const result=await capture(args);
    const images=result.content.filter(c=>c.type==='image');
    const hashes=await Promise.all(images.map(c=>fingerprint(c.data)));
    const sent:string[]=[];
    const changed=images.filter((_,i)=>{
      if(previous[i]===hashes[i])return false;
      sent.push(args.views[i]);return true;
    });
    return {changed,sent,hashes};
  }
  async function captureUpdates(a:any){
    if(!a.economy&&!a.since)return capture(a);
    const cache=previews(G().Project);
    const old=a.since?cache.get(a.since):undefined;
    const max_edge=Math.min(256,a.max_edge);
    const settings=JSON.stringify([a.views,a.frame,a.render,max_edge]);
    if(old&&old.settings!==settings)throw Error('Repeat the original capture settings with since');
    const {changed,sent,hashes}=await reduced({...a,max_edge},old?.hashes);
    if(a.since)cache.touch(a.since);
    const revision=changed.length?cache.put({settings,hashes}):a.since;
    return {content:[metadata({revision,sent,max_edge,visualVerified:false}),...changed]};
  }
  const sample:Sampler=async(animation,times,visit)=>{
    const g=G(),project=g.Project;if(!project)throw Error('Open a project first');
    if(g.Timeline?.playing)throw Error('Pause playback before visual sampling');
    const matches=(g.Animation?.all||[]).filter((v:any)=>v.uuid===animation||v.name===animation);
    if(matches.length!==1)throw Error('Animation missing or ambiguous');
    if(times.some(t=>t>matches[0].length))throw Error('Sample exceeds animation duration');
    const previous={mode:g.Modes?.selected?.id||g.Modes?.id,animation:g.Animation.selected,time:g.Timeline.time};
    // Desktop 5.2 creates empty bone tracks on first entering Animate. Restore
    // only newly materialised defaults, never a track with user keys or flags.
    const originals=new Map<any,Set<string>>();
    if(previous.mode==='edit')for(const clip of g.Animation.all)
      originals.set(clip,new Set(Object.keys(clip.animators??{})));
    try{
      let quantum=Date.now();
      for(const time of times){
        // Yield only between complete native poses, never mid-matrix update.
        if(Date.now()-quantum>=80){
          await new Promise<void>(resolve=>setTimeout(resolve,0));
          quantum=Date.now();
        }
        if(project!==g.Project)throw Error('Project changed during sampling');
        await invoke('mc_preview_animation',{animation:matches[0].uuid,time});
        if(project!==g.Project)throw Error('Project changed during sampling');
        await visit(time);
      }
    }finally{
      if(project===g.Project){
        if(previous.animation)previous.animation.select();
        else if(g.Animation.selected===matches[0])matches[0].unselect?.();
        g.Timeline.setTime(previous.time);
        if(previous.mode)g.Modes.options[previous.mode]?.select();
        if(previous.mode==='edit'){
          for(const [clip,ids] of originals){
            for(const [id,track] of Object.entries<any>(clip.animators??{})){
              if(!ids.has(id)&&track?.type==='bone'&&track.keyframes?.length===0&&
                 !track.rotation_global&&!track.quaternion_interpolation&&!track.locked)delete clip.animators[id];
            }
          }
          if(!previous.animation&&g.Animation.selected===matches[0]){
            matches[0].selected=false;
            if(g.Project.selected_animation===matches[0])g.Project.selected_animation=previous.animation;
          }
        }
        if(previous.mode==='animate'){g.Animator.preview();g.TextureAnimator?.playAnimationFrame(previous.time);}
      }
    }
  };
  const metadata=(value:unknown)=>({type:'text' as const,text:JSON.stringify(value)});
  return [
    repairTool(sample),visualDetailTool(),motionReviewTool(sample),
    zodTool('mc_visual_capabilities','Discover shared visual evidence tools for every model format and engine. Images are evidence, not an automatic visual or game-runtime verdict.',z.object({}).strict(),()=>({
      tools:['mc_visual_capture','mc_visual_detail','mc_visual_texture','mc_visual_animation','mc_visual_compare','mc_visual_motion_review'],engines:'format-independent',
      views:['iso','north','south','east','west','up','down'],renderModes:['current','textured','solid','wireframe'],
      limitations:['No automatic clipping or similarity verdict','No game runtime verification','Model views auto-fit cube bounds; mesh-only framing is not guaranteed','Use capture.frame to lock the camera; pixel differences do not measure artistic quality'],visualVerified:false,clientVerified:false
    })),
    zodTool('mc_visual_capture','Capture PNG views. economy caps edge at 256; repeat settings with since=revision to receive only changed views in sent order.',captureSchema.extend({economy:z.boolean().default(false),since:z.string().regex(/^[a-f0-9]{16}$/).optional()}),captureUpdates),
    zodTool('mc_visual_texture','Return a texture image or UV overlay image with labels. Works for any project with textures.',z.object({kind:z.enum(['texture','uv']),texture:z.string().min(1).max(256),max_edge:z.number().int().min(64).max(1024).default(512)}).strict(),async a=>{
      const result=await invoke(a.kind==='uv'?'craft_get_uv_map':'anim_get_texture',a.kind==='uv'?{texture:a.texture,max_edge:a.max_edge,labels:true}:{texture:a.texture});
      if(!result.content.some(c=>c.type==='image'))throw Error('Texture backend returned no image');return result;
    }),
    zodTool('mc_visual_animation','Sample exact animation times and return labelled PNG views. Restores selected animation, timeline and mode when the project is unchanged. economy caps edge at 256 and omits same-view repeats after the first frame.',z.object({economy:z.boolean().default(false),animation:z.string().min(1).max(256),times:z.array(z.number().nonnegative()).min(1).max(8),frame:frameSchema.optional(),views,max_edge:z.number().int().min(64).max(512).default(256)}).strict(),async a=>{
      const content:ToolResult['content']=[];
      let previous:string[]=[];
      await sample(a.animation as string,a.times as number[],async time=>{
        if(a.economy){
          const max_edge=Math.min(256,a.max_edge as number);
          const {sent,changed,hashes}=await reduced({...a,render:'current',max_edge},previous);
          previous=hashes;
          content.push(metadata({animation:a.animation,time,max_edge,sent,visualVerified:false,clientVerified:false}),...changed);
          return;
        }
        const result=await capture({...a,render:'current'});
        content.push(metadata({animation:a.animation,time,views:a.views,visualVerified:false,clientVerified:false}),...result.content);
      });
      return {content};
    }),
    zodTool('mc_visual_compare','Save / compare / clear project baselines by key. Supply capture.frame for locked views; compare with pixel_diff:true for pixel changes. Reference operation compares one locked view with a same-size inline PNG data URL. Not an artistic verdict.',z.object({
      operation:z.enum(['save','compare','clear','reference']),key:z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).optional(),
      capture:captureSchema.optional(),pixel_diff:z.boolean().default(false),reference_png:z.string().max(8*1024*1024).optional()
    }).strict(),async a=>{
      const key=a.key as string;
      if(a.operation==='reference'){
        const args=captureSchema.parse(a.capture||{});
        if(key||!args.frame||args.views.length!==1||!a.reference_png)throw Error('Reference needs reference_png, one view and capture.frame; omit key');
        const before=referenceImage(a.reference_png as string,args.max_edge);
        const after=await capture(args);
        const diffs=await comparePixels(before,after,args.views,args.max_edge);
        return {content:[metadata({phase:'reference',frame:args.frame,diffs,visualVerified:false,clientVerified:false}),...before.content,metadata({phase:'current'}),...after.content]};
      }
      if(!key||a.reference_png!==undefined)throw Error('Supply a baseline key and omit reference_png');
      if(a.operation!=='compare'&&a.pixel_diff)throw Error('Use pixel_diff on compare');
      if(a.operation==='clear'){
        baselines.delete(key);return {cleared:key};
      }
      if(a.operation==='save'){
        if(baselines.has(key))throw Error('Baseline already exists; clear explicitly first');
        if(baselines.size>=4)throw Error('Clear an existing baseline first');
        const args=captureSchema.parse(a.capture||{}),result=await capture(args);
        if(JSON.stringify(result).length>16*1024*1024)throw Error('Baseline exceeds 16 MiB');
        baselines.set(key,{project:G().Project,args,result});return {content:[metadata({saved:key,visualVerified:false}),...result.content]};
      }
      if(a.capture)throw Error('Compare reuses saved capture settings; omit capture');
      const before=baselines.get(key);if(!before||before.project!==G().Project)throw Error('No baseline for this project');
      if(a.pixel_diff&&!before.args.frame)throw Error('Save with capture.frame before pixel comparison');
      const after=await capture(before.args);
      const diffs=a.pixel_diff?await comparePixels(before.result,after,before.args.views,before.args.max_edge):undefined;
      const framing=before.args.frame?'locked':'auto-fit; bounds changes may alter framing';
      return {content:[metadata({phase:'before',key,visualVerified:false,clientVerified:false,framing,diffs}),...before.result.content,metadata({phase:'after',key}),...after.content]};
    }),
  ];
}
