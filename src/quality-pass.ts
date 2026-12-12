import {reviewCharacter} from './character.js';
import {compactSiblings,atlasUsage} from './geometry-optimization.js';
import {auditModel,textureLookup,remapCubeUvs,type EngineTarget} from './engine-audit.js';
import {diagnoseAnimation,keyValues} from './animation-quality.js';

type Obj=Record<string,any>;
type Pair={bone:Obj;min:number[];max:number[]};
type Options={character?:Parameters<typeof reviewCharacter>[1];target:EngineTarget;mirror_x:number;tolerance:number;limit:number;
  remap_uv:boolean;deduplicate:boolean;close_small_loops:boolean;optimize_geometry:boolean;include_model:boolean};
const vec=(v:unknown):v is number[]=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const diff=(a:number[],b:number[])=>a.map((n,i)=>n-b[i]);
const rotated=(node:Obj)=>node.rotation!=null&&(!vec(node.rotation)||node.rotation.some(x=>x!==0));

// Cap examples, not counts. Large scenes must not put every face into the reply.
function bucket(limit:number){
  const counts:Record<string,number>={},examples:Obj[]=[];
  let total=0;
  return {
    add(code:string,details:Obj){
      counts[code]=(counts[code]??0)+1;
      total++;
      if(examples.length<limit)examples.push({code,...details});
    },
    report:()=>({total,counts,examples,omitted:total-examples.length})
  };
}

export function inspectShape(model:Obj,o:Pick<Options,'limit'|'tolerance'|'mirror_x'|'optimize_geometry'>){
  const lookup=textureLookup(model.textures??[]),atlas=o.optimize_geometry?atlasUsage():undefined;
  const shape=bucket(o.limit),uv=bucket(o.limit);
  const elements=new Map<string,Obj>(),bones=new Map<string,Obj>();
  for(const e of model.elements)if(e?.uuid)elements.set(e.uuid,e);
  for(const g of model.groups??[])if(g?.uuid)bones.set(g.uuid,g);
  const byName=new Map<string,Pair|null>(),seen=new Set<string>();
  let measuredCubes=0,pairedBones=0,texturedFaces=0,densityFaces=0,skippedRotated=0;
  const spanMin=[Infinity,Infinity,Infinity],spanMax=[-Infinity,-Infinity,-Infinity];

  function inspectFaces(cube:Obj){
    const size=diff(cube.to,cube.from);
    for(const [dir,face] of Object.entries(cube.faces??{}) as [string,Obj][]){
      if(!face||!Array.isArray(face.uv)||face.uv.length!==4||!face.uv.every(Number.isFinite))continue;
      const t=lookup(face.texture);
      if(!t)continue;
      texturedFaces++;
      const at={cube:cube.uuid,face:dir};
      const [u,v,x,y]=face.uv,du=Math.abs(x-u),dv=Math.abs(y-v);
      if(!du||!dv){uv.add('UV_COLLAPSED',at);continue;}
      // Animated sheets can have a different frame height. Do not infer it.
      const w=t.uv_width??model.resolution?.width,h=t.uv_height??model.resolution?.height;
      atlas?.add(t,face.uv,w,h);
      if(![w,h,t.width,t.height].every(n=>Number.isFinite(n)&&n>0))continue;
      if(t.frame_count>1||t.frameCount>1||((t.frame_time||t.fps>0)&&t.height>t.width&&t.height%t.width===0))continue;
      densityFaces++;
      const px=du*t.width/w,py=dv*t.height/h;
      if(Math.min(px,py)<1-1e-6)uv.add('UV_SUBPIXEL',{...at,pixels:[px,py]});
      if(!Number.isInteger(face.rotation??0)||(face.rotation??0)%90!==0)continue;
      const axes=dir==='up'||dir==='down'?[0,2]:dir==='east'||dir==='west'?[2,1]:[0,1];
      if((face.rotation??0)%180!==0)axes.reverse();
      const [a,b]=axes.map(i=>size[i]);
      if(a<=0||b<=0)continue;
      const ratio=(px/a)/(py/b);
      if(ratio>2||ratio<.5)uv.add('UV_STRETCH',{...at,density:[px/a,py/b]});
    }
  }

  // Resolve both nested 4.x groups and 5.x UUID-only outliner nodes.
  // Compare only direct cube children in an unrotated rest pose.
  function walk(nodes:any[],parent?:Pair,turned=false,depth=0){
    if(!Array.isArray(nodes)||depth>128)return;
    for(const node of nodes){
      const id=typeof node==='string'?node:node?.uuid;
      if(!id||seen.has(id))continue;
      seen.add(id);
      const cube=elements.get(id);
      if(cube){
        if((cube.type??'cube')!=='cube'||cube.export===false||!vec(cube.from)||!vec(cube.to))continue;
        inspectFaces(cube);
        if(turned||rotated(cube)){skippedRotated++;continue;}
        measuredCubes++;
        for(let i=0;i<3;i++){
          spanMin[i]=Math.min(spanMin[i],cube.from[i]);
          spanMax[i]=Math.max(spanMax[i],cube.to[i]);
          if(parent){
            parent.min[i]=Math.min(parent.min[i],cube.from[i]);
            parent.max[i]=Math.max(parent.max[i],cube.to[i]);
          }
        }
        continue;
      }
      const bone=bones.get(id)??node;
      if(!bone||typeof bone!=='object'||bone.export===false||/^(hitbox$|shadow$|b_|ob_)/i.test(bone.name??''))continue;
      const entry={bone,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
      const turn=turned||rotated(bone);
      walk(node.children??bone.children,entry,turn,depth+1);
      if(turn||!vec(entry.min)||!vec(entry.max))continue;
      const name=String(bone.name??'').toLowerCase();
      byName.set(name,byName.has(name)?null:entry);
      const pivot=bone.origin;
      if(!vec(pivot))continue;
      const gap=Math.hypot(...pivot.map((v,i)=>Math.max(0,entry.min[i]-v,v-entry.max[i])));
      if(gap>Math.max(o.tolerance,Math.hypot(...diff(entry.max,entry.min))*.5))
        shape.add('PIVOT_DISTANT',{bone:id,name,gap});
    }
  }
  walk(model.outliner);
  for(const [name,left] of byName){
    if(!left||!/(^|_)left(_|$)/.test(name))continue;
    const right=byName.get(name.replace(/(^|_)left(?=_|$)/,'$1right'));
    if(!right)continue;
    pairedBones++;
    const ids={left:left.bone.uuid,right:right.bone.uuid};
    const a=diff(left.max,left.min),b=diff(right.max,right.min);
    if(diff(a,b).some(d=>Math.abs(d)>o.tolerance))
      shape.add('PAIR_SIZE',{...ids,leftSize:a,rightSize:b});
    const mirrorDelta=(l:number[],r:number[])=>[l[0]+r[0]-2*o.mirror_x,l[1]-r[1],l[2]-r[2]];
    const center=(p:Pair)=>p.min.map((v,i)=>(v+p.max[i])/2);
    const shift=mirrorDelta(center(left),center(right));
    if(shift.some(d=>Math.abs(d)>o.tolerance))shape.add('PAIR_CENTER',{...ids,delta:shift});
    if(vec(left.bone.origin)&&vec(right.bone.origin)){
      const delta=mirrorDelta(left.bone.origin,right.bone.origin);
      if(delta.some(d=>Math.abs(d)>o.tolerance))shape.add('PAIR_PIVOT',{...ids,delta});
    }
  }
  return {measuredCubes,skippedRotated,pairedBones,texturedFaces,densityFaces,
    unrotatedSize:measuredCubes?diff(spanMax,spanMin):null,shape:shape.report(),uv:uv.report(),...(atlas?{atlas:atlas.report(model.textures??[],o.limit)}:{})};
}

function repairTracks(model:Obj,o:Options,changes:ReturnType<typeof bucket>){
  for(const clip of model.animations??[]){
    if(!Number.isFinite(clip.length)||clip.length<=0)continue;
    for(const [bone,track] of Object.entries(clip.animators??{}) as [string,Obj][]){
      if(bone==='effects'||track.type!=='bone'||!Array.isArray(track.keyframes))continue;
      const remove=new Set<Obj>();
      for(const channel of ['position','rotation','scale']){
        const keys:Obj[]=track.keyframes.filter((k:Obj)=>k.channel===channel);
        if(keys.length<2||keys.some(k=>!Number.isFinite(k.time)||k.time<0||k.time>clip.length||
          k.interpolation!=='linear'||!keyValues(k)))continue;
        const at={clip:clip.name,bone,channel};
        // Never pick a winner among conflicting keys at the same time.
        const times=new Map<number,Obj[]>();
        for(const key of keys){
          if(!times.has(key.time))times.set(key.time,[]);
          times.get(key.time)!.push(key);
        }
        if(o.deduplicate){
          const signature=({uuid,...key}:Obj)=>JSON.stringify(key);
          for(const [time,group] of times){
            if(group.length<2)continue;
            const first=signature(group[0]);
            if(new Set(group).size!==group.length||!group.every(k=>signature(k)===first))continue;
            for(const key of group.slice(1))remove.add(key);
            changes.add('DEDUPLICATE_KEYS',{...at,time,removed:group.length-1});
          }
        }
        if(!o.close_small_loops||channel!=='rotation'||clip.loop!=='loop'||track.quaternion_interpolation||
          times.size<3||!times.has(0)||!times.has(clip.length)||
          keys.filter(k=>!remove.has(k)).length!==times.size)continue;
        const start=times.get(0)![0],end=times.get(clip.length)![0];
        const delta=Math.hypot(...diff(keyValues(start)!,keyValues(end)!));
        if(delta<=.01||delta>.5)continue;
        const p=start.data_points[0],q=end.data_points[0];
        changes.add('CLOSE_SMALL_LOOP',{...at,time:clip.length,degrees:delta,from:[q.x,q.y,q.z],to:[p.x,p.y,p.z]});
        Object.assign(q,{x:p.x,y:p.y,z:p.z});
      }
      if(remove.size)track.keyframes=track.keyframes.filter((k:Obj)=>!remove.has(k));
    }
  }
}

function inspectMotion(model:Obj,limit:number){
  const hints=bucket(limit);
  let inspected=0,skipped=0;
  for(const clip of model.animations??[]){
    const result=diagnoseAnimation(clip);
    inspected+=result.inspected;
    skipped+=result.skipped;
    for(const {code,...detail} of result.findings)
      hints.add(code,{clip:clip.name,...detail});
  }
  return {clips:model.animations?.length??0,inspected,skipped,...hints.report()};
}

export function qualityPass(source:Obj,o:Options){
  if(!Array.isArray(source.elements)||!Array.isArray(source.outliner))
    throw Error('Expected a .bbmodel with elements and outliner arrays');
  for(const key of ['groups','textures','animations'])
    if(source[key]!=null&&!Array.isArray(source[key]))throw Error('Expected an array: '+key);
  const engine=(audit:ReturnType<typeof auditModel>)=>{
    const errors=bucket(o.limit),warnings=bucket(o.limit);
    for(const {severity,code,...item} of audit.findings)
      (severity==='error'?errors:warnings).add(code,item);
    return {ok:audit.ok,errors:errors.report(),warnings:warnings.report()};
  };
  const before={engine:engine(auditModel(source,o.target)),motion:inspectMotion(source,o.limit)};
  const canCompact=o.optimize_geometry&&!Object.keys(before.engine.errors.counts).some(c=>c!=='BETTERMODEL_UV_SPACE');
  const resolution=source.resolution;
  const remap=o.target!=='modelengine'&&o.remap_uv&&resolution&&source.textures?.some((t:Obj)=>
    (t.uv_width??resolution.width)!==resolution.width||(t.uv_height??resolution.height)!==resolution.height);
  const fixTracks=(o.deduplicate||o.close_small_loops)&&source.animations?.length;
  // In report-only mode keep untouched geometry and embedded bitmaps by reference.
  // No mutating step may receive shared data.
  const model=o.include_model||o.character?.contact?.plant||o.character?.fit_uv.length||remap||canCompact?structuredClone(source)
    :fixTracks?{...source,animations:structuredClone(source.animations)}:source;
  const compact=canCompact?compactSiblings(model,o.limit):undefined;
  const uvRemaps=remap?remapCubeUvs(model):[];
  const edits=bucket(o.limit);
  if(fixTracks)repairTracks(model,o,edits);
  const tracks=edits.report();
  const character=o.character?reviewCharacter(model,o.character,o.limit):undefined;
  const changed=character?.contact?.planted||character?.uv.moved.length;
  const after={
    engine:changed||tracks.total||uvRemaps.length||compact?.removed?engine(auditModel(model,o.target)):before.engine,
    motion:changed||tracks.total?inspectMotion(model,o.limit):before.motion
  };
  const geometry=inspectShape(model,o);
  const next=[];
  if(compact?.removed)next.push('Compare the optimized copy against the source: mc_visual_compare');
  if(!after.engine.ok)next.push('Resolve engine errors before export: mc_audit_model');
  if(!geometry.measuredCubes||geometry.shape.total||geometry.skippedRotated)
    next.push('Check silhouette and joint positions: mc_visual_capture / mc_visual_detail');
  if(geometry.uv.total)next.push('Review flagged faces: mc_visual_texture');
  if(after.motion.total)next.push('Sample flagged clips: mc_visual_animation; check specified pairs and planted feet: mc_visual_motion_review');
  if(!next.length)next.push('Inspect the model and playback in the target engine');
  return {target:o.target,sourceUnchanged:true,visualVerified:false,runtimeVerified:false,
    ...(character?{character}:{}),before,after,geometry,changes:{tracks,uvRemaps,...(o.optimize_geometry?{geometry:compact??{removed:0,skipped:'Resolve engine errors first'}}:{})},next,
    ...(o.include_model?{model}:{})};
}
