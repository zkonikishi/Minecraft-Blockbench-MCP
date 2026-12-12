import {pivotSampler} from './converters/ysm/pose.mjs';
import {particleAt} from './converters/ysm/motion.mjs';
import {z} from './schema.js';
import {zodTool} from './registry.js';
import {resolveParticles} from './converters/ysm/expressions.mjs';
import {visualDetailTool} from './visual-detail.js';
type Obj=Record<string,any>;

const schema=z.object({clip:z.string().min(1),time:z.number().nonnegative(),
  variables:z.array(z.object({name:z.string().regex(/^[vq]\.[a-z_][\w.]{0,95}$/i),value:z.number().min(-1e9).max(1e9)}).strict()).max(64).default([]),
  motion:z.boolean().default(false),space:z.enum(['relative','absolute']).default('relative'),
  eventTime:z.boolean().default(false),pivots:z.enum(['off','rest','current','event']).default('off'),
  trail:z.number().min(0).max(5).default(.5),max_points:z.number().int().min(1).max(4096).default(512),
  units:z.number().positive().max(256).default(16),
  view:z.enum(['north','east','iso','south','west','up','down']).default('iso'),
  size:z.number().int().min(128).max(1024).default(512),capture:z.boolean().default(true),plotOnly:z.boolean().default(false)
}).strict();

// A bounded emitter plot, aligned to the live orthographic view. The pose is
// not changed. This is not a game interpreter or a particle physics engine.
export function fxTool(){
 return zodTool('mc_ysm_fx','Plot ysm.particle coordinates, space:absolute for ysm.abs_particle (plot only), motion:true for sampled trajectories (local arithmetic, optional variables and rest/current/event pivots) from a clip on the current pose. Call mc_preview_animation first to match time. Approximate emitter markers, not game simulation. capture:false returns counts only. plotOnly:true or >5000 elements skips scene rendering.',schema,async raw=>{
  const h=globalThis as any;
  const {clip,time,trail,max_points,units,view,size,capture,plotOnly}=raw as z.infer<typeof schema>;
  const matches=(h.Animation?.all??[]).filter((a:Obj)=>a.name===clip||a.uuid===clip);
  if(matches.length!==1||!h.Project)throw Error('Open a project and specify a unique clip name or UUID');
  const a=matches[0];
  if(time>a.length)throw Error('Time outside clip');
  const options=raw as z.infer<typeof schema>;
  const variables=new Map(options.variables.map(p=>[p.name.toLowerCase(),p.value] as const));
  const pivots=new Map<string,number[]|null>();
  const sample=options.pivots==='event'?pivotSampler((h.Group?.all??[]).filter((g:Obj)=>!g.parent||g.parent==='root'),[a],false):null;
  if(!sample&&options.pivots!=='off'){
    for(const g of h.Group?.all??[]){
      let xyz=g.origin;
      if(options.pivots==='current'){
        const world=g.mesh?.getWorldPosition?.(new h.THREE.Vector3());
        xyz=world?h.Project.model_3d?.worldToLocal(world)?.toArray():null;
      }
      pivots.set(g.name,xyz&&!pivots.has(g.name)?[-xyz[0],xyz[1],xyz[2]]:null);
    }
  }
  const sources={literal:0,computed:0,context:0,pivot:0};
  let conditional=0,expired=0,motionParsed=0,processed=0,otherSpace=0;
  const points:{xyz:number[];t:number;name:string}[]=[];
  let unresolved=0,truncated=false,bytes=0;
  const keys:Obj[]=a.animators?.effects?.keyframes??[];
  if(options.eventTime&&variables.has('q.anim_time'))throw Error('Choose eventTime or explicit q.anim_time');
  outer:for(const key of keys.filter(k=>k.time>=time-trail&&k.time<=time).sort((x,y)=>y.time-x.time)){
    if(options.eventTime)variables.set('q.anim_time',key.time);
    const eventPivots=sample?.(a.uuid,key.time,new Map(variables).set('q.anim_time',key.time));
    for(const p of key.data_points){
      if(key.channel==='particle'){unresolved++;continue;}
      const text=p.script;
      if(key.channel!=='timeline'||typeof text!=='string')continue;
      if((bytes+=text.length)>2000000){truncated=true;break outer;}
      for(const call of resolveParticles(text,{variables,pivots:eventPivots??pivots},8193)){
        if(++processed>8192){truncated=true;break outer;}
        if(call.absolute!==(options.space==='absolute')){otherSpace++;continue;}
        if(points.length+unresolved>=max_points){truncated=true;break outer;}
        if(call.conditional)conditional++;
        if(!call.position||!call.effect){unresolved++;continue;}
        if(call.kind)sources[call.kind]++;
        if(call.motion)motionParsed++;
        const motion=options.motion?call.motion:undefined;
        const copies=motion?Math.min(8,motion[4]||1):1;
        for(let i=0;i<copies;i++){
          const p=motion?particleAt(call.position,motion,time-key.time,call.offset+Math.round(key.time*1000),i):call.position;
          if(!p){expired++;break;}
          if(points.length+unresolved>=max_points){truncated=true;break outer;}
          points.push({xyz:p.map(n=>n*units),t:key.time,name:call.effect});
        }
      }
    }
  }
  const info={name:a.name,time,trail,units,markers:points.length,sources,conditional,expired,motionParsed,otherSpace,motion:options.motion,space:options.space,eventTime:options.eventTime,pivots:options.pivots,unresolved,truncated,
    types:[...new Set(points.map(p=>p.name))].slice(0,32),approximate:true,runtimeVerified:false};
  if(!capture||!points.length)return info;
  if(options.space==='absolute'||plotOnly||(h.Outliner?.elements?.length??0)>5000){
    // Do not allocate a full editor render for large scenes.
    const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
    const ctx=canvas.getContext('2d')!;
    ctx.fillStyle='#14202e';ctx.fillRect(0,0,size,size);
    ctx.fillStyle='#2d4257';
    for(let x=0;x<size;x+=24)for(let y=0;y<size;y+=24)ctx.fillRect(x,y,2,2);
    const xy=points.map(({xyz:[x,y,z]})=>({iso:[.866*(x-z),-.4*(x+z)-y],north:[x,-y],south:[-x,-y],
      east:[z,-y],west:[-z,-y],up:[x,z],down:[x,-z]})[view]);
    const span=Math.max(.01,...xy.flat().map(Math.abs));
    for(const [i,[u,v]] of xy.entries()){
      ctx.globalAlpha=trail?Math.max(.15,1-(time-points[i].t)/trail):1;
      ctx.fillStyle='#80e5c6';ctx.beginPath();ctx.arc(size*(.5+.41*u/span),size*(.5+.41*v/span),4,0,Math.PI*2);ctx.fill();
    }
    ctx.globalAlpha=1;ctx.font='12px sans-serif';ctx.fillStyle='#fff';ctx.fillText('Emitter plot / '+view+' / '+time+' s',10,18);
    return {content:[{type:'text',text:JSON.stringify({...info,plotOnly:true})},{type:'image',mimeType:'image/png',data:canvas.toDataURL().split(',')[1]}]};
  }
  const shot=await visualDetailTool().execute({focus:[],views:[view],max_edge:size,bones:false}) as Obj;
  const image=shot.content.find((v:Obj)=>v.type==='image');
  const camera=h.Screencam.NoAAPreview.camOrtho.clone();
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d')!,img=new Image();
  img.src='data:image/png;base64,'+image.data;await img.decode();ctx.drawImage(img,0,0,size,size);
  let outside=0;
  for(const {xyz,t,name} of points.reverse()){
    const p=new h.THREE.Vector3(...xyz).project(camera);
    if(!Number.isFinite(p.x+p.y)||Math.abs(p.x)>1||Math.abs(p.y)>1){outside++;continue;}
    ctx.globalAlpha=.25+.75*(trail?(t-time+trail)/trail:1);
    ctx.fillStyle=/smoke|cloud/.test(name)?'#8798ae':/water|bubble/.test(name)?'#00aeff':/cherry/.test(name)?'#fd68a8':'#ff9637';
    ctx.strokeStyle='#202034';ctx.beginPath();ctx.arc((p.x+1)*size/2,(1-p.y)*size/2,3,0,Math.PI*2);ctx.fill();ctx.stroke();
  }
  return {content:[{type:'text',text:JSON.stringify({...info,outside})},{type:'image',mimeType:'image/png',data:canvas.toDataURL().split(',')[1]}]};
 },{annotations:{readOnlyHint:true}});
}
