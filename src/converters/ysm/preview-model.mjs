import {editorTime,interpolate} from './curve.mjs';

export function unpackKeys(raw){
 return Array.isArray(raw[0])?raw.map(k=>({
  time:k[0],interpolation:['linear','step','catmullrom'][k[4]??0],
  data_points:k.length>5?[k.slice(1,4),k.slice(5,8)]:[k.slice(1,4)]
 })):raw;
}

// Preserve every source knot. Insert grid points only for curved spans on
// affected tracks. Each grid includes all 20 Hz ticks. Slower grids are used
// only when the cubic's chord error is bounded by 0.00005 per component.
// The second derivative of a cubic is linear, so its absolute maximum is at
// one of the two ends. A snapped endpoint can lengthen a grid step slightly.
export function splineRate(keys,i,loop){
 const a=keys[i],b=keys[i+1],n=keys.length;
 const before=i>0?i-1:loop&&n>=3?n-2:-1;
 const after=i+2<n?i+2:loop&&n>=3?1:-1;
 const p=a.data_points.at(-1),q=b.data_points[0];
 const l=before>=0&&a.data_points.length===1?keys[before].data_points.at(-1):p;
 const r=after>=0&&b.data_points.length===1?keys[after].data_points[0]:q;
 let accel=0;
 for(let j=0;j<3;j++){
  const v=(q[j]-l[j])/2,w=(r[j]-p[j])/2,d=6*(q[j]-p[j]);
  accel=Math.max(accel,Math.abs(d-4*v-2*w),Math.abs(-d+2*v+4*w));
 }
 if(!Number.isFinite(accel))throw new RangeError('动作采样值无效');
 if(accel===0)return 0;
 const span=b.time-a.time;
 for(const hz of [20,40,60])if(accel*(1/hz+2/1200)**2<=8*.00005*span*span)return hz;
 return 120;
}

// In the 5.2.4 editor an outgoing split key on a spline can interpolate
// the next segment instead. Just deleting even identical pre/post values
// changes the tangent. Sample only affected numeric channels in a derived
// clip. Retain exact source knots, steps and both sides of discontinuities.
export function reviewKeys(keys,loop,stats,max=150000,countOnly=false){
 const needsBake=keys.some((k,i)=>k.data_points.length===2&&keys[i+1]&&k.interpolation!=='step'&&
  (k.interpolation==='catmullrom'||keys[i+1].interpolation==='catmullrom'));
 stats.keys+=keys.length;
 if(stats.keys>max)throw new RangeError('动作副本超出关键帧预算，请使用原始工程或编辑分卷');
 if(!needsBake)return keys;
 stats.baked++;
 const rows=[];
 for(const [i,k] of keys.entries()){
  const b=keys[i+1];
  if(!countOnly)rows.push({...k,interpolation:k.interpolation==='step'?'step':'linear'});
  if(!b||k.interpolation==='step'||(k.interpolation!=='catmullrom'&&b.interpolation!=='catmullrom'))continue;
  const hz=splineRate(keys,i,loop);
  if(!hz)continue;
  let start=Math.floor(k.time*hz)+1,end=Math.ceil(b.time*hz);
  if(!Number.isSafeInteger(end)||!Number.isSafeInteger(start))throw new RangeError('动作过长，无法安全采样');
  if(start/hz-k.time<1/1200)start++;
  if(b.time-(end-1)/hz<1/1200)end--;
  stats.keys+=Math.max(0,end-start);
  if(stats.keys>max)throw new RangeError('动作采样超出关键帧预算，请使用原始工程或编辑分卷');
  if(countOnly)continue;
  for(let j=start;j<end;j++){
   const t=j/hz;
   const value=interpolate(keys,editorTime(keys,t),v=>v,true,loop);
   if(!value.every(Number.isFinite))throw new RangeError('动作采样值无效');
   rows.push({time:t,interpolation:'linear',data_points:[value]});
  }
 }
 return rows;
}

export function previewMotion(scene,clip,options={},max=150000,uuid=()=>crypto.randomUUID()){
 if(!clip.tracks.some(t=>!t[3]||options.drive))throw Error('没有可预览的数值轨道，请查看原工程');
 const animators={};
 const data={version:1,sourceClip:clip.id,clientVerified:false,complete:false,
  keys:0,baked:0,sampleHz:120,adaptive:true,hidden:0,skippedDrive:0,unresolved:clip.omitted,drive:!!options.drive,skin:options.skin??0};
 function append(g,axis,keys){
  if(options.countOnly)return;
  const [,,,id,name]=scene.groups[g],channel=['position','rotation','scale'][axis];
  const tr=animators[id]??={name,type:'bone',keyframes:[],rotation_global:false};
  for(const k of keys){
   tr.keyframes.push({uuid:uuid(),channel,time:k.time,interpolation:k.interpolation,uniform:false,
    data_points:k.data_points.map(([x,y,z])=>({x,y,z}))});
  }
 }
 const overridden=new Set(clip.overrides);
 for(const [g,axis,packed,drive] of clip.tracks){
  if(drive&&!options.drive){data.skippedDrive++;continue;}
  if(axis===2)overridden.add(g);
  append(g,axis,reviewKeys(unpackKeys(packed),clip.loop,data,max,options.countOnly));
 }
 if(options.layers!==false)for(const g of scene.hidden)if(!overridden.has(g)){
  data.hidden++;
  append(g,2,reviewKeys([{time:0,interpolation:'linear',data_points:[[0,0,0]]}],false,data,max,options.countOnly));
 }
 const animation={uuid:clip.id,name:clip.label,loop:clip.loop?'loop':clip.hold?'hold':'once',
   length:options.drive?Math.max(clip.length,clip.driveLength??0):clip.length,snapping:20,animators};
 return {animation,data};
}

// A one-click numeric rehearsal, NOT a replacement for OPEN.bbmodel. Only
// geometry and channels already permitted in the offline viewer are used.
// No need to re-read a very large project, run a relay or embed the archive.
export function previewModel(scene,clip,options={}){
 if(!scene||!clip)throw Error('请选择带人物或附属模型的动作');
 if(scene.limit.groups||scene.limit.cubes)throw Error('该场景已截断，请打开完整工程');
 const {animation,data}=previewMotion(scene,clip,options);
 const outliner=[],nodes=[],uuid=()=>crypto.randomUUID();
 for(const [parent,origin,rotation,id,name] of scene.groups){
  const node={uuid:id,name,origin,rotation,children:[],export:true,isOpen:false};
  nodes.push(node);(parent<0?outliner:nodes[parent].children).push(node);
 }
 const tex=(scene.variants[data.skin-1]??scene).texture;
 const [uv_width,uv_height]=scene.size,textures=[];
 if(tex){
  const head=atob(tex.slice(22,54));
  if(head.length<24||head.slice(12,16)!=='IHDR')throw Error('无法读取 PNG 尺寸');
  const image=new DataView(Uint8Array.from(head,c=>c.charCodeAt(0)).buffer);
  textures.push({uuid:uuid(),id:'0',name:'preview.png',source:tex,mode:'bitmap',namespace:'',folder:'',
   file_format:'png',width:image.getUint32(16),height:image.getUint32(20),uv_width,uv_height});
 }
 const sides=['north','south','east','west','up','down'];
 const elements=scene.cubes.map(([g,from,to,origin,rotation,inflate,uv,id,name])=>{
  nodes[g].children.push(id);
  const faces={};
  for(const [i,side] of sides.entries()){
   const f=uv[i];
   faces[side]={uv:f?f.slice(0,4):[0,0,0,0],rotation:f?f[4]*90:0,texture:f&&tex?0:null};
  }
  return {uuid:id,type:'cube',name:name??nodes[g].name,from,to,origin,rotation,inflate,
   box_uv:false,uv_offset:[0,0],mirror_uv:false,autouv:0,faces};
 });
 return {meta:{format_version:'4.10',model_format:'bedrock',box_uv:false},name:'Preview · '+clip.label,
   model_identifier:'geometry.preview',resolution:{width:uv_width,height:uv_height},
   elements,outliner,textures,animations:[animation],ysm_numeric_preview:data};
}
