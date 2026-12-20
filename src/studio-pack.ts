import {cues,timeline} from './studio-cues.js';
import {blockTile} from './design-atlas.js';
import {intersections,repairCopy,separateCube} from './studio-repair.js';
import {z} from './schema.js';
import {zodTool,type ToolDefinition} from './registry.js';
import {fingerprint} from './revisions.js';
import {auditBrief} from './brief-review.js';
import {auditModel,prepareEngineExport} from './engine-audit.js';
import {behaviorName} from './modelengine.js';
import {label,vec} from './studio-shape.js';

type Obj=Record<string,any>;
const slot=z.enum(['gui','ground','head','fixed','thirdperson_righthand','thirdperson_lefthand','firstperson_righthand','firstperson_lefthand']);
const edit=z.object({
  model:z.record(z.unknown()).optional(),include_model:z.boolean().default(false),
  repair:z.boolean().default(false),overlaps:z.boolean().default(false),
  separate:z.object({uuid:z.string().min(1),max_shift:z.number().positive().max(32).default(2)}).strict().optional(),
  edits:z.array(z.object({uuid:z.string().min(1),from:vec,to:vec}).strict()).max(128).default([]),
  display:z.array(z.object({slot,rotation:z.tuple([z.number(),z.number(),z.number()]),
    translation:vec,scale:vec}).strict()).max(8).default([])
}).strict();
export function editTool(){
  return zodTool('mc_studio_edit','Inspect a supplied or current project and patch cube bounds by UUID or display slots on a copy. Set include_model to return the copy. Does not write to editor.',edit,raw=>{
    const {model,include_model,edits,display,repair,overlaps,separate}=raw as z.infer<typeof edit>;
    const g=globalThis as any;
    const source:Obj=model??g.Codecs?.project?.compile?.({raw:true,bitmaps:include_model});
    if(!source||!Array.isArray(source.elements)||!Array.isArray(source.outliner))throw Error('Supply a model or open a project');
    const items=new Map<string,Obj>();
    for(const c of source.elements){
      if(!c.uuid||items.has(c.uuid))throw Error('Missing or duplicate UUID');
      items.set(c.uuid,c);
    }
    const touched=new Set<string>();
    for(const {uuid,from,to} of edits){
      const cube=items.get(uuid);
      if(!cube||(cube.type??'cube')!=='cube'||touched.has(uuid))throw Error('Invalid or repeated cube: '+uuid);
      if(to.some((n,i)=>n<=from[i]))throw Error('Non-positive dimension');
      items.set(uuid,{...cube,from,to});touched.add(uuid);
    }
    const settings={...source.display};
    const used=new Set<string>();
    for(const {slot,rotation,translation,scale} of display){
      if(used.has(slot)||scale.some(n=>n<=0||n>4)||translation.some(n=>Math.abs(n)>80)
        ||rotation.some(n=>Math.abs(n)>180))throw Error('Duplicate or invalid display transform');
      settings[slot]={rotation,translation,scale};used.add(slot);
    }
    const edited={...source,elements:Array.from(items.values()),...(display.length?{display:settings}:{})};
    const move=separate?separateCube(edited,separate.uuid,separate.max_shift):undefined;
    if(move?.shift)touched.add(separate!.uuid);
    const fixed=repair?repairCopy(edited):undefined;
    const result=fixed?.model??edited;
    return {sourceUnchanged:true,move,repairs:fixed?.report,...(overlaps?{overlaps:intersections(result)}:{}),changed:[...touched],display:[...used],audit:auditBrief(auditModel(result,'both')),
      ...(include_model?{model:result}:{})};
  },{annotations:{readOnlyHint:true}});
}

// Limited projection of Studio's own unrotated cubes and numeric linear keys.
// Never coerce arbitrary user expressions, meshes, constraints or effects.
function gecko(model:Obj){
  const groups=new Map<string,Obj>(model.groups.map((b:Obj)=>[b.uuid,b]));
  const cubes=new Map<string,Obj>(model.elements.map((c:Obj)=>[c.uuid,c]));
  const bones:Obj[]=[];
  const pivot=([x,y,z]:number[])=>[-x,y,z];
  function emit(node:Obj,parent?:string){
    const group=groups.get(node.uuid)!;
    if(group.name==='hitbox')return;
    const parts:Obj[]=[];
    bones.push({name:group.name,parent,pivot:pivot(group.origin),cubes:parts});
    for(const child of node.children){
      if(typeof child!=='string'){emit(child,group.name);continue;}
      const cube=cubes.get(child)!;
      const uv=Object.fromEntries(Object.entries(cube.faces).map(([side,face])=>{
        const [u,v,r,b]=(face as Obj).uv;
        const bottom=side==='up'||side==='down';
        return [side,{uv:bottom?[r,b]:[u,v],uv_size:bottom?[u-r,v-b]:[r-u,b-v]}];
      }));
      parts.push({origin:[-cube.to[0],cube.from[1],cube.from[2]],size:cube.to.map((n:number,i:number)=>n-cube.from[i]),uv});
    }
  }
  model.outliner.forEach((n:Obj)=>emit(n));
  const animations:Obj={};
  for(const clip of model.animations){
    const tracks:Obj={};
    for(const [id,track] of Object.entries(clip.animators) as [string,Obj][]){
      const channels:Obj={};
      for(const k of track.keyframes){
        const {x,y,z}=k.data_points[0],v=[Number(x),Number(y),Number(z)];
        if(!v.every(Number.isFinite)||k.interpolation!=='linear')throw Error('Unsupported key');
        const channel=channels[k.channel]??={};
        channel[String(k.time)]=k.channel==='rotation'?[-v[0],-v[1],v[2]]:pivot(v);
      }
      tracks[groups.get(id)!.name]=channels;
    }
    animations['animation.'+model.name+'.'+clip.name]={loop:clip.loop==='hold'?'hold_on_last_frame':clip.loop==='loop',
      animation_length:clip.length,bones:tracks};
  }
  const description={identifier:'geometry.'+model.name,texture_width:model.resolution.width,texture_height:model.resolution.height};
  return {geometry:{format_version:'1.12.0','minecraft:geometry':[{description,bones}]},
    animation:{format_version:'1.8.0',animations}};
}


// Generate a Java method, not a pretend Bedrock controller JSON. Clip names
// come only from Studio's fixed clip vocabulary.
function controller(model:Obj){
  const key=(n:string)=>'"animation.'+model.name+'.'+n+'"';
  return [
    '// GeckoLib 4: paste inside the animatable entity class.',
    '// Import software.bernie.geckolib.core.animation.*;',
    '@Override public void registerControllers(AnimatableManager.ControllerRegistrar registry) {',
    '    final RawAnimation walk = RawAnimation.begin().thenLoop('+key('walk')+');',
    '    final RawAnimation idle = RawAnimation.begin().thenLoop('+key('idle')+');',
    '    registry.add(new AnimationController<>(this, "studio", 3,',
    '        state -> state.setAndContinue(state.isMoving() ? walk : idle))',
    ...model.animations.filter((a:Obj)=>!['walk','idle'].includes(a.name)).map((a:Obj)=>
      '        .triggerableAnim("'+a.name+'", RawAnimation.begin().'+
      (a.loop==='hold'?'thenPlayAndHold':'thenPlay')+'('+key(a.name)+'))'),
    '    );','}',''
  ].join('\n');
}

function validateGeometry(source:Obj,geometry:Obj,animation:Obj){
  const bones:Obj[]=geometry['minecraft:geometry'][0].bones;
  const names=new Set(bones.map(b=>b.name));
  if(bones.length!==names.size||bones.length!==source.groups.length-1)throw Error('Gecko bone count mismatch');
  let cubes=0,keys=0;
  for(const bone of bones){
    if(bone.parent&&!names.has(bone.parent))throw Error('Missing Gecko parent');
    for(const cube of bone.cubes){
      if(!cube.size.every((v:number)=>v>0&&Number.isFinite(v))||Object.keys(cube.uv).length!==6)
        throw Error('Invalid Gecko cube');
      for(const face of Object.values(cube.uv) as Obj[])for(const i of [0,1]){
        const limit=i?source.resolution.height:source.resolution.width;
        for(const n of [face.uv[i],face.uv[i]+face.uv_size[i]])
          if(!Number.isFinite(n)||n<0||n>limit)throw Error('Gecko UV exceeds atlas');
      }
      cubes++;
    }
  }
  if(cubes!==source.elements.length-1)throw Error('Lost Gecko geometry');
  for(const clip of source.animations){
    const out=animation.animations['animation.'+source.name+'.'+clip.name];
    if(!out||out.animation_length!==clip.length)throw Error('Missing Gecko animation');
    let count=0;
    for(const [bone,channels] of Object.entries(out.bones) as [string,Obj][]){
      if(!names.has(bone))throw Error('Unknown animation bone');
      for(const values of Object.values(channels))for(const [time,xyz] of Object.entries(values) as [string,number[]][]){
        if(!Number.isFinite(+time)||+time<0||+time>clip.length||!xyz.every(Number.isFinite))
          throw Error('Invalid Gecko key');
        count++;
      }
    }
    if(count!==(Object.values(clip.animators) as Obj[]).reduce((n,t)=>n+t.keyframes.length,0))
      throw Error('Lost Gecko keyframes');
    keys+=count;
  }
  return {cubes,keys,bones:bones.length};
}

function rename(model:Obj,bone:Obj,name:string){
  if(model.groups.some((b:Obj)=>b.name===name))throw Error('Duplicate exported name: '+name);
  bone.name=name;
  for(const clip of model.animations)if(clip.animators[bone.uuid])clip.animators[bone.uuid].name=name;
}

function extensions(model:Obj,a:z.infer<typeof input>){
  const original=new Map<string,Obj>(model.groups.map((g:Obj)=>[g.name,g]));
  let index=0;
  const nodes=new Map<string,Obj>();
  function walk(entries:Obj[]){
    for(const entry of entries)if(typeof entry==='object'){
      nodes.set(entry.uuid,entry);walk(entry.children);
    }
  }
  walk(model.outliner);
  function attach(parent:Obj,name:string,origin:number[],children:any[]=[]){
    const uuid=parent.uuid.slice(0,14)+'a'+parent.uuid.slice(15,24)+(++index).toString(16).padStart(12,'0');
    if(model.groups.some((b:Obj)=>b.name===name))throw Error('Duplicate socket '+name);
    model.groups.push({uuid,name,origin,rotation:[0,0,0],children:[],export:true});
    const node={uuid,children};nodes.set(uuid,node);nodes.get(parent.uuid)!.children.push(node);
  }
  if(a.player){
    if(a.track_head)throw Error('Choose player or track_head');
    for(const part of ['head','body','left_arm','right_arm','left_leg','right_leg'] as const){
      const bone=model.groups.find((b:Obj)=>b.name===part);
      if(!bone)throw Error('Player export requires a biped: missing '+part);
      const node=nodes.get(bone.uuid)!;
      const shapes=node.children.filter((c:any)=>typeof c==='string');
      node.children=node.children.filter((c:any)=>typeof c!=='string');
      if(shapes.length)attach(bone,part+'_visual',bone.origin,shapes);
      rename(model,bone,behaviorName('modelengine',part,('player_'+part) as Parameters<typeof behaviorName>[2]));
    }
  }
  for(const socket of a.sockets??[]){
    const parent=original.get(socket.parent);
    if(!parent||parent.name==='hitbox')throw Error('Unknown socket parent: '+socket.parent);
    attach(parent,behaviorName('modelengine',socket.name,socket.type),socket.origin);
  }
}

const target=z.enum(['bettermodel','modelengine','craftengine','geckolib']);
const count=z.number().int().min(0).max(10000000);
const playback=z.object({
  inventory:z.object({elements:count,bones:count,cubes:count,textures:count,clips:count,limited:z.boolean()}).strict(),
  exclusions:z.record(z.string().regex(/^(empty|events|runtime|unsupported|drive|geometry|scene-limit|channel-limit|clip-limit|oversize|budget)$/),count)
}).strict();
const input=z.object({
  handoff:z.boolean().default(false),playback:playback.optional(),
  cues:cues.optional(),revision:z.string().regex(/^[a-f0-9]{24}$/),namespace:label.default('studio'),
  targets:z.array(target).min(1).max(4).default(['bettermodel','modelengine']),
  better_head:z.enum(['head','inherited_head']).optional(),
  player:z.boolean().optional(),controller:z.boolean().optional(),block:z.boolean().optional(),
  sockets:z.array(z.object({type:z.enum(['item_head','item_right','item_left','ghost','nametag','leash','seat']),
    name:label,parent:label,origin:vec}).strict()).max(24).optional(),
  mount:vec.optional(),track_head:z.boolean().default(false),
  existing:z.array(z.object({path:z.string().min(1).max(260),sha256:z.string().regex(/^[a-f0-9]{64}$/)}).strict()).max(2048).default([]),
  deduplicate:z.boolean().default(false),include_files:z.boolean().default(false)
}).strict();
export const production=input.omit({revision:true}).extend({check:z.boolean().default(true)}).strict();
export function packTool(fetch:(key:string)=>Obj,tools:Map<string,ToolDefinition>){
  return zodTool('mc_studio_pack','handoff:true emits a dual-engine server manifest. Optional playback:{inventory,exclusions} from a converted play-index. Optional cues: clip, at (seconds), bone, sound / particle / camera. Plan per-target files and compare existing SHA-256 paths. CraftEngine furniture references BetterModel; GeckoLib is experimental. include_files returns a conflict-free payload.',input,async raw=>{
    const a=raw as z.infer<typeof input>,snap=fetch(a.revision),model=snap.model,name=model.name;
    const paths=new Map<string,string>(),reports:Obj={},files:Obj[]=[];
    const targets=new Set(a.targets);
    if(targets.has('craftengine'))targets.add('bettermodel');
    if(a.handoff&&(!targets.has('bettermodel')||!targets.has('modelengine')))throw Error('Handoff needs both engines');
    if(a.playback){
      if(!a.handoff)throw Error('Playback inventory requires handoff');
      const {inventory,exclusions}=a.playback;
      if(inventory.cubes>inventory.elements||Object.values(exclusions).reduce((s,n)=>s+n,0)>inventory.clips)
        throw Error('Inconsistent playback totals');
    }
    if(a.better_head&&!targets.has('bettermodel'))throw Error('better_head requires BetterModel');
    if(a.controller&&!targets.has('geckolib'))throw Error('controller requires GeckoLib');
    if(a.block&&!targets.has('craftengine'))throw Error('block requires CraftEngine');
    if(!targets.has('modelengine')&&(a.mount||a.track_head||a.player||a.sockets?.length))throw Error('Mount and head tracking require ModelEngine');
    function normalize(path:string){
      const clean=path.replaceAll('\\','/').toLowerCase();
      if(clean.split('/').some(p=>!p||p==='.'||p==='..'||p.includes(':')))throw Error('Invalid pack path');
      return clean;
    }
    for(const item of a.existing){
      const key=normalize(item.path);
      if(paths.has(key))throw Error('Ambiguous existing path: '+key);
      paths.set(key,item.sha256);
    }
    async function file(path:string,body:unknown,binary=false){
      const key=normalize(path),content=typeof body==='string'?body:JSON.stringify(body,null,2);
      const bytes=binary?Uint8Array.from(atob(content),c=>c.charCodeAt(0)):new TextEncoder().encode(content);
      const sha256=binary?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
        n=>n.toString(16).padStart(2,'0')).join(''):await fingerprint(content);
      const status=!paths.has(key)?'new':paths.get(key)===sha256?'identical':'conflict';
      paths.set(key,sha256);
      files.push({path,sha256,status,bytes:bytes.length,encoding:binary?'base64':'utf8',
        ...(a.include_files&&status==='new'?{content}:{})});
    }
    for(const engine of ['bettermodel','modelengine'] as const)if(targets.has(engine)){
      const copy=structuredClone(model);
      if(engine==='bettermodel'&&a.better_head){
        const bone=copy.groups.find((b:Obj)=>b.name==='head');
        if(!bone)throw Error('Missing head bone');
        rename(copy,bone,(a.better_head==='head'?'h_':'hi_')+'head');
      }
      if(engine==='modelengine'){
        extensions(copy,a);
        if(a.track_head){
          const head=copy.groups.find((g:Obj)=>g.name==='head');
          if(!head)throw Error('Missing head bone');
          head.name=behaviorName(engine,head.name,'head');
          for(const clip of copy.animations)if(clip.animators[head.uuid])clip.animators[head.uuid].name=head.name;
        }
        if(a.mount){
          const root=copy.outliner[0],uuid=root.uuid.slice(0,14)+'7'+root.uuid.slice(15);
          copy.groups.push({uuid,name:'mount',origin:a.mount,rotation:[0,0,0],children:[],export:true});
          root.children.push({uuid,children:[]});
        }
      }
      const variant=prepareEngineExport(copy,engine,true);
      reports[engine]=auditBrief(variant.report);
      if(variant.report.ok)await file(engine+'/'+name+'.bbmodel',variant.model);
    }
    if(targets.has('craftengine')){
      const tool=tools.get('mc_craftengine_export')!;
      const result=await tool.execute(tool.validate!({pack:a.namespace,namespace:a.namespace,id:name,
        renderer:'bettermodel',engine_model:name,furniture:true})) as Obj;
      reports.craftengine={ok:reports.bettermodel.ok,dependencies:result.dependencies};
      for(const f of result.files)await file(result.installRelativePath+'/'+f.path,f.content);
      if(a.block){
        const id=a.namespace+':'+name+'_block',texture=a.namespace+':block/'+name;
        const config={blocks:{[id]:{settings:{item:id},state:{auto_state:'note_block',model:{texture}}}},
          items:{[id]:{material:'paper',behavior:{type:'block_item',block:id}}}};
        await file(result.installRelativePath+'/configuration/'+name+'_block.yml',config);
        await file(result.installRelativePath+'/resourcepack/assets/'+a.namespace+'/textures/block/'+name+'.png',
          await blockTile(snap.summary.atlas.colors),true);
        reports.craftengine.block={id,experimental:true,source:'palette'};
      }
    }
    if(targets.has('geckolib')){
      const {geometry,animation}=gecko(model),root='assets/'+a.namespace+'/';
      await file(root+'geo/'+name+'.geo.json',geometry);
      await file(root+'animations/'+name+'.animation.json',animation);
      await file(root+'textures/entity/'+name+'.png',model.textures[0].source.split(',')[1],true);
      if(a.controller)await file('integration/'+name+'/registerControllers.java.txt',controller(model));
      reports.geckolib={ok:true,experimental:true,validation:validateGeometry(model,geometry,animation)};
    }
    if(a.cues){
      const sheet=timeline(model,a.cues);
      await file('performance/'+name+'/timeline.json',sheet);
      reports.performance={ok:true,events:sheet.events.length,
        particles:sheet.events.reduce((n,row)=>n+(row.offsets?.length??0),0),
        sounds:sheet.events.filter(row=>row.sound).length,cameras:sheet.events.filter(row=>row.camera).length};
    }
    if(snap.maps||snap.glow){
      const dir='materials/'+name+'/';
      const maps:Obj={base:model.textures[0].source,...snap.maps,...(snap.glow?{emissive:snap.glow}:{})};
      for(const [key,source] of Object.entries(maps)){
        if(!/^data:image\/png;base64,iVBORw0KGgo/.test(source))throw Error('Invalid material PNG');
        await file(dir+key+'.png',source.split(',')[1],true);
      }
      await file(dir+'material.json',{name,size:snap.summary.atlas.size,
        maps:Object.keys(maps).map(k=>k+'.png'),...(snap.maps?{normal:'tangent +Y',orm:['constant 1','roughness','metalness']}:{})});
    }
    let manifest:Obj|undefined;
    if(a.handoff&&Object.values(reports).every(r=>r.ok)){
      const models:Record<string,string>={};
      for(const target of ['bettermodel','modelengine']){
        const asset=files.find(f=>f.path===target+'/'+name+'.bbmodel');
        if(!asset)throw Error('Handoff asset missing: '+target);
        models[target]=asset.sha256;
      }
      const inventory=files.map(({path,sha256,bytes})=>({path,sha256,bytes}));
      manifest={schema:1,source:'studio-pack',models,inventory,
        generated:{elements:model.elements.length,bones:model.groups.length,clips:model.animations.length},
        ...(a.playback?{sourcePreview:a.playback}:{}),serverVerified:false,runtimeVerified:false};
      await file('handoff/'+name+'/manifest.json',manifest);
    }
    const byHash=new Map<string,string>();
    for(const item of [...a.existing,...files]){
      const prior=byHash.get(item.sha256);
      if(prior&&prior!==item.path&&'status' in item){
        item.duplicateOf=prior;
        if(a.deduplicate&&item.status==='new'&&item.content!==undefined){
          item.copyFrom=prior;
          delete item.content;
        }
      }
      else if(!prior)byHash.set(item.sha256,item.path);
    }
    const ok=Object.values(reports).every(r=>r.ok)&&!files.some(f=>f.status==='conflict');
    if(!ok)for(const f of files){delete f.content;delete f.copyFrom;}
    return {ok,reports,files,...(ok&&manifest?{manifest}:{}),runtimeVerified:false};
  },{annotations:{readOnlyHint:true}});
}
