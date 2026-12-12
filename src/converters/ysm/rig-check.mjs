import {pivotSampler} from './pose.mjs';

// Support both nested 4.x groups and 5.x detached group records. Normalize
// the lookup keys to UUIDs before sampling, so reused labels never bind by luck.
export function rigIndex(model){
 const definitions=new Map((model.groups??[]).map(g=>[g.uuid,g]));
 const ids=new Map(),labels=new Map(),elements=new Set(model.elements.map(e=>e.uuid));
 function walk(list,parent=null,depth=0){
  if(!Array.isArray(list)||depth>128)throw Error('Invalid or excessively deep outliner');
  const groups=[];
  for(const raw of list){
   const id=typeof raw==='string'?raw:raw?.uuid;
   if(!id||elements.has(id))continue;
   const g=definitions.get(id)??raw;
   if(typeof g!=='object')continue;
   if(ids.has(id))throw Error('Ambiguous group UUID');
   const node={uuid:id,name:id,origin:g.origin??[0,0,0],rotation:g.rotation??[0,0,0],children:[]};
   ids.set(id,{node,parent,label:g.name,locked:g.locked||raw.locked});
   labels.set(g.name,labels.has(g.name)?null:id);
   node.children=walk(raw.children??g.children??[],id,depth+1);
   groups.push(node);
  }
  return groups;
 }
 const roots=walk(model.outliner);
 function resolve(key){
  const id=ids.has(key)?key:labels.get(key);
  if(!id)throw Error('Missing or ambiguous bone: '+key);
  return id;
 }
 return {roots,ids,resolve,legacy:parseInt(model.meta?.format_version??'4',10)<5};
}

function inverseVector([a,b,c],v){
 const cross=(x,y)=>x.map((_,i)=>x[(i+1)%3]*y[(i+2)%3]-x[(i+2)%3]*y[(i+1)%3]);
 const dot=(x,y)=>x.reduce((s,n,i)=>s+n*y[i],0);
 const det=dot(a,cross(b,c));
 if(!Number.isFinite(det)||Math.abs(det)<1e-8)throw Error('Foot parent has singular scale');
 return [cross(b,c),cross(c,a),cross(a,b)].map(r=>dot(r,v)/det);
}
const metric=n=>Math.round(n*1e6)/1e6;
function summarize(points,forward){
 const first=points[0].world;
 let slip=0,vertical=0,backward=0;
 for(const {world,hip,knee} of points){
  slip=Math.max(slip,Math.hypot(world[0]-first[0],world[2]-first[2]));
  vertical=Math.max(vertical,Math.abs(world[1]-first[1]));
  if(hip&&knee&&hip[1]>knee[1]&&knee[1]>world[1]){
   const f=(hip[1]-knee[1])/(hip[1]-world[1]);
   const along=knee[2]-hip[2]-f*(world[2]-hip[2]);
   if((forward==='-z'?-along:along)<-.01)backward++;
  }
 }
 return {samples:points.length,slip:metric(slip),heightDrift:metric(vertical),backwardKneeSamples:backward};
}

// Only explicitly specified stance windows are editable. The supplied model
// is already a private copy. Unknown channels abort rather than becoming zeros.
export function contactPass(model,o){
 const rig=rigIndex(model),matches=(model.animations??[]).filter(a=>a.uuid===o.animation||a.name===o.animation);
 if(matches.length!==1)throw Error('Select a unique animation');
 const clip=matches[0];
 if(!Number.isFinite(clip.length)||clip.length<=0||clip.length>30)throw Error('Contact check expects 0–30s clips');
 const motion=o.velocity??[0,0,0],hz=o.hz??20;
 const frameFor=()=>pivotSampler(rig.roots,[clip],rig.legacy);
 const sample=frameFor(),fixed=new Set(),jobs=[];
 for(const leg of o.feet){
  const id=rig.resolve(leg.bone),{node,locked}=rig.ids.get(id);
  if(!(leg.start>=0&&leg.end>leg.start&&leg.end<=clip.length))throw Error('Invalid contact range');
  if(fixed.has(id))throw Error('Specify each foot only once');
  fixed.add(id);
  const hip=leg.hip&&rig.resolve(leg.hip),knee=leg.knee&&rig.resolve(leg.knee);
  if(!!hip!==!!knee)throw Error('Provide both hip and knee for bend diagnostics');
  const track=clip.animators[id];
  if(o.plant&&(locked||clip.locked||!track||track.locked))throw Error('Need an existing unlocked foot animator');
  // An expression on a parent is just as significant as one on the foot.
  for(let b=id;b;b=rig.ids.get(b).parent){
   if(clip.animators[b]?.rotation_global)throw Error('Global rotation needs editor sampling');
  }
  const positionKeys=track?.keyframes.filter(k=>k.channel==='position')??[];
  if(o.plant&&positionKeys.some(k=>k.locked||!Number.isFinite(k.time)||k.time<0||k.time>clip.length||
   (k.interpolation??'linear')!=='linear'||k.data_points?.length!==1||
   ['x','y','z'].some(a=>!Number.isFinite(Number(k.data_points[0][a])))))throw Error('Plant only supports unlocked numeric linear position tracks');
  function at(probe,t){
   const frame=probe(clip.uuid,t,new Map([['q.anim_time',t]]));
   const shift=p=>p.map((n,i)=>n+motion[i]*t);
   const foot=frame.probe(id,leg.point??node.origin);
   const h=hip&&frame.probe(hip),k=knee&&frame.probe(knee);
   if(!foot||hip&&(!h||!k))throw Error('Unresolved foot or ancestor pose: '+leg.bone);
   return {...foot,world:shift(foot.world),hip:h&&shift(h.world),knee:k&&shift(k.world)};
  }
  const times=[leg.start];
  for(let i=1;leg.start+i/hz<leg.end-1e-7;i++)times.push(leg.start+i/hz);
  times.push(leg.end);
  const points=times.map(t=>at(sample,t));
  const before=summarize(points,o.forward),goal=points[0].world;
  const job={id,bone:leg.bone,before,at,times,track};
  jobs.push(job);
  if(!o.plant)continue;
  const start=Math.max(0,leg.start-1/hz),end=Math.min(clip.length,leg.end+1/hz);
  const timeline=[...new Set([0,start,...times,end,clip.length,...positionKeys.map(k=>k.time)])].sort((a,b)=>a-b);
  const correction=new Map();
  for(const t of timeline){
   const p=at(sample,t);
   const delta=t>=leg.start&&t<=leg.end?inverseVector(p.parentMatrix,goal.map((x,i)=>x-p.world[i])):[0,0,0];
   if(delta.some(n=>!Number.isFinite(n))||Math.hypot(...delta)>(o.max_shift??2))throw Error('Correction exceeds max_shift: '+leg.bone);
   correction.set(t,p.position.map((v,i)=>(rig.legacy&&i===0?-1:1)*(v+delta[i])));
  }
  // Guard tiny time differences that the editor would merge. Preserve keys
  // outside the modified interval, IDs and all non-position channels.
  const known=new Map(positionKeys.map(k=>[k.time,k]));
  const selected=[];
  for(const t of timeline){
   const last=selected.at(-1);
   if(last!==undefined&&t-last<1/1200){
    if(known.has(last)&&known.has(t))throw Error('Position keys collide');
    if(known.has(t)||!known.has(last)&&times.includes(t))selected[selected.length-1]=t;
   }else selected.push(t);
  }
  job.keys=selected.map(t=>{
   const [x,y,z]=correction.get(t),old=known.get(t);
   return {...(old??{uuid:globalThis.crypto.randomUUID()}),channel:'position',time:t,interpolation:'linear',
    data_points:[{...old?.data_points?.[0],x,y,z}]};
  });
 }
 if(o.plant){
  for(const id of fixed)for(let p=rig.ids.get(id).parent;p;p=rig.ids.get(p).parent)
   if(fixed.has(p))throw Error('Coupled ancestor/descendant corrections are not supported');
  for(const job of jobs)job.track.keyframes=[...job.track.keyframes.filter(k=>k.channel!=='position'),...job.keys].sort((a,b)=>a.time-b.time);
 }
 const after=frameFor();
 return {clip:clip.name,planted:!!o.plant,hz,velocity:motion,feet:jobs.map(job=>{
  const post=summarize(job.times.map(t=>job.at(after,t)),o.forward);
  if(o.plant&&(post.slip>1e-4||post.heightDrift>1e-4))throw Error('Contact verification failed: '+job.bone);
  return {bone:job.bone,uuid:job.id,before:job.before,after:post};
 }),scope:'sampled contacts only',runtimeVerified:false};
}

// Suggestions are measurements, not permission to change a motion. Do not
// infer a travel speed from the same data used to evaluate a correction.
export function suggestStance(model){
 const clips=(model.animations??[]).filter(c=>/(^|[.:/])walk$/i.test(c.name));
 if(clips.length!==1||!Number.isFinite(clips[0].length)||clips[0].length<=0||clips[0].length>30)return {reason:'no_unique_walk'};
 const clip=clips[0],rig=rigIndex(model);
 const find=pattern=>[...rig.ids].filter(([,g])=>pattern.test(g.label?.replace(/[_ .-]/g,'')));
 const left=find(/^(leftfoot|footleft|lfoot|footl|左脚|左足)$/i);
 const right=find(/^(rightfoot|footright|rfoot|footr|右脚|右足)$/i);
 if(left.length!==1||right.length!==1)return {reason:'no_unique_foot_pair'};
 const sampler=pivotSampler(rig.roots,[clip],rig.legacy);
 const n=Math.min(120,Math.max(20,Math.ceil(clip.length*20)));
 const feet=[];
 for(const [id,g] of [left[0],right[0]]){
  const points=Array.from({length:n+1},(_,i)=>{
   const t=i*clip.length/n;
   return sampler(clip.uuid,t,new Map([['q.anim_time',t]])).probe(id)?.world;
  });
  if(points.some(p=>!p))return {reason:'unresolved_ancestor'};
  const y=points.map(p=>p[1]),lo=Math.min(...y),hi=Math.max(...y);
  if(hi-lo<.01)return {reason:'no_clear_lift'};
  const threshold=lo+(hi-lo)*.12;
  let best=0,first=0,len=0;
  for(const [i,v] of y.entries()){
   len=v<=threshold?len+1:0;
   if(len>best){best=len;first=i-len+1;}
  }
  if(best<3)return {reason:'insufficient_samples'};
  feet.push({bone:g.label,id,start:first*clip.length/n,end:(first+best-1)*clip.length/n,lift:metric(hi-lo)});
 }
 return {animation:clip.name,feet,point:'pivot',assumed:true};
}
