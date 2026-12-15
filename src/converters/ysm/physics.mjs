import {interpolate,ordered} from './curve.mjs';
import {physicsValue,scalar,initialInputs} from './expressions.mjs';

// A bounded local approximation, not the client's integrator. Filter state
// belongs to a single scalar expression and never leaks to another clip.
function integrate(order,args,previous,dt){
 const [target,f,damping,response]=args;
 if(f<0||f>60||order===2&&(f===0||damping<0||damping>5||Math.abs(response)>20))throw Error();
 if(!previous)return {y:target,v:0,last:target};
 if(order===1)return {y:f===0?target:target+(previous.y-target)*Math.exp(-dt/f),v:0,last:target};
 const w=2*Math.PI*f;
 const steps=Math.ceil(dt*w*4)+1,h=dt/steps,rate=(target-previous.last)/dt;
 let {y,v}=previous;
 for(let i=1;i<=steps;i++){
  const x=previous.last+rate*h*i;
  v=(v+h*(w*w*(x-y)+response*damping*w*rate))/(1+2*damping*w*h);
  y+=h*v;
 }
 return {y,v,last:target};
}

function series(keys,duration,inputs,remaining,loop,rotation,report,direct=false){
 const steps=Math.max(1,Math.ceil(duration*20));
 if(steps+1>remaining||keys.length>128)return 'capped';
 const times=new Set([0,duration]);
 for(let i=1;i<steps;i++){
  const t=i*duration/steps;
  if(!keys.some(k=>k.time<=duration&&Math.abs(k.time-t)<1/1200))times.add(t);
 }
 // Preserve custom input bends between the 20 Hz grid points.
 if(direct)for(const v of inputs)for(const [t] of v.points??[])if(t<=duration)times.add(t);
 const incoming=new Map();
 if(direct)for(let i=1;i<keys.length;i++){
  if(keys[i-1].interpolation==='step')incoming.set(keys[i].time,keys[i-1].data_points.at(-1));
 }
 const explicit=new Map();
 for(const k of keys)if(k.time<=duration){times.add(k.time);explicit.set(k.time,k);}
 if(times.size>remaining)return 'capped';
 const result=Object.create(null),vars=new Map(),states=new Map();
 // Advance each distinct dynamic expression once per tick, even as it moves
 // from the next control point to the current one. No shared clip state.
 const expressions=new Set();
 for(const k of keys)for(const p of k.data_points)for(const axis of ['x','y','z']){
  const v=p[axis];
  if(typeof v==='string'&&/ysm\.(first|second)_order/i.test(v))expressions.add(v);
 }
 if(expressions.size>24)return 'capped';
 let previous=0;
 for(const t of [...times].sort((a,b)=>a-b)){
  for(const v of inputs)vars.set(v.name.toLowerCase(),inputAt(v,t,duration));
  vars.set('q.anim_time',t);
  const cache=new Map();
  function value(expr){
   if(cache.has(expr))return cache.get(expr);
   const v=physicsValue(expr,vars,(order,id,args,slot)=>{
    const key=JSON.stringify([expr,slot,order,id]);
    const next=integrate(order,args,states.get(key),t-previous);
    states.set(key,next);return next.y;
   },(bone,axis)=>rotation(bone,axis,t,vars),report);
   if(v===null)throw Error('Unsupported physics input');
   cache.set(expr,v);
   return v;
  }
  const read=p=>[value(p.x),value(p.y),value(p.z)];
  try{
   for(const expr of expressions)value(expr);
   const post=interpolate(keys,t,read,false,loop);
   const pre=incoming.has(t)?read(incoming.get(t)):explicit.get(t)?.data_points.length===2?interpolate(keys,t,read,true,loop):null;
   if(!post.every(Number.isFinite)||pre&&!pre.every(Number.isFinite))return null;
   result[String(t)]=pre&&pre.some((x,i)=>x!==post[i])?{pre,post}:post;
  }catch{return null;}
  previous=t;
 }
 return result;
}

// Two input shapes: an endpoint ramp or an ordered recording in seconds.
// Interpolate recordings between samples, holding the endpoints outside them.
const inputValue=v=>Number.isFinite(v)&&Math.abs(v)<=1e6;
export function validateInputs(variables=[]){
 if(!Array.isArray(variables)||variables.length>32)throw Error('Expected up to 32 variables');
 const seen=new Set();
 for(const v of variables){
  if(!v||typeof v.name!=='string'||!/^(?:v|q|ysm|ctrl)\.[a-z_][\w.]{0,95}$/i.test(v.name))throw Error('Invalid physics variable');
  const id=v.name.toLowerCase();
  if(id==='q.anim_time'||seen.has(id))throw Error('Duplicate or reserved input: '+id);
  if(v.points!==undefined){
   if(Object.keys(v).some(k=>k!=='name'&&k!=='points')||!Array.isArray(v.points)||!v.points.length||v.points.length>256||
    v.points.some((p,i)=>!Array.isArray(p)||p.length!==2||!Number.isFinite(p[0])||p[0]<0||p[0]>86400||
      (i>0&&p[0]<=v.points[i-1][0])||!inputValue(p[1])))throw Error('Expected ordered [seconds,value] points');
  }else if(Object.keys(v).some(k=>!['name','value','end'].includes(k))||!inputValue(v.value)||
    (v.end!==undefined&&!inputValue(v.end)))throw Error('Invalid physics variable');
  seen.add(id);
 }
 return variables;
}
function interval(rows,t){
 let l=0,r=rows.length;
 while(l<r){const m=(l+r)>>1;if(rows[m][0]<=t)l=m+1;else r=m;}
 return l;
}
export function inputAt(v,t,duration){
 if(!v.points)return v.value+((v.end??v.value)-v.value)*Math.min(1,t/duration);
 const i=interval(v.points,t),a=v.points[i-1],b=v.points[i];
 if(!a||!b)return (a??b)[1];
 return a[1]+(b[1]-a[1])*(t-a[0])/(b[0]-a[0]);
}
function column(curve){
 const rows=Object.entries(curve).map(([t,value])=>[Number(t),value]).sort((a,b)=>a[0]-b[0]);
 return (t,i)=>{
  const j=interval(rows,t),a=rows[j-1],b=rows[j];
  if(!a)return (b[1].pre??b[1])[i];
  const v=(a[1].post??a[1])[i];
  return b?v+((b[1].pre??b[1])[i]-v)*(t-a[0])/(b[0]-a[0]):v;
 };
}
function restAngles(roots){
 const stack=[...roots],seen=new Set(),angles=new Map();
 while(stack.length){
  const n=stack.pop();
  if(!n||typeof n!=='object'||seen.has(n))continue;
  seen.add(n);
  // Bind rotations are in editor coordinates. Expressions use source axes.
  const [x,y,z]=n.rotation??[0,0,0];
  angles.set(n.name,angles.has(n.name)?null:[-x,-y,z]);
  for(const child of n.children??[])if(typeof child==='object')stack.push(child);
 }
 return angles;
}
export function bakePhysics(animations,options={}){
 const {variables=[],duration=6,budget=60000,roots=[]}=options;
 if(!Number.isFinite(duration)||duration<.05||duration>10)throw Error('Expected 0.05–10 seconds');
 validateInputs(variables);
 const output=Object.create(null),rest=restAngles(roots);
 const stats={detected:0,baked:0,keys:0,multiKey:0,multiBaked:0,unsupported:0,unresolved:0,capped:0,clips:0,approximate:true};
 const rows=[],failures=[];
 let attempts=0;
 for(const [index,clip] of animations.entries()){
  const seconds=Math.min(clip.length>0?clip.length:duration,duration);
  const bones=Object.create(null),rotation=new Map(),jobs=[],seen=new Set(),ambiguous=new Set();
  const existing=options.base?.['animation.ysm_preview.'+index]?.bones;
  for(const [id,track] of Object.entries(clip.animators??{})){
   if(id==='effects'||track.type!=='bone'||!track.name)continue;
   if(seen.has(track.name))ambiguous.add(track.name);
   seen.add(track.name);
   const channels=new Map();
   for(const key of track.keyframes??[]){
    if(!['position','rotation','scale'].includes(key.channel))continue;
    let group=channels.get(key.channel);
    if(!group)channels.set(key.channel,group={name:track.name,channel:key.channel,keys:[],physics:false,global:track.rotation_global});
    group.keys.push(key);
    for(const p of key.data_points??[]){
     if([p.x,p.y,p.z].some(x=>typeof x==='string'&&/\bysm\.(?:first|second)_order\s*\(/i.test(x)))group.physics=true;
    }
   }
   for(const group of channels.values()){
    if(group.channel==='rotation')rotation.set(track.name,group);
    if(group.physics&&!existing?.[track.name]?.[group.channel])jobs.push(group);
   }
  }
  const visiting=new Set();let referenceBudget=250000;
  function solve(job){
   if(job.done)return;
   const {name,channel,keys,physics}=job;
   job.done=true;
   const multi=keys.length!==1||keys[0].time!==0||keys[0].data_points.length!==1;
   const expose=physics&&!existing?.[name]?.[channel];
   function fail(reason,ref){
    job.error={reason,ref};
    if(!expose)return;
    stats[reason==='budget'?'capped':reason==='invalid_keys'?'unsupported':'unresolved']++;
    if(failures.length<3000)failures.push({clip:clip.name,uuid:clip.uuid,bone:name,channel,reason,ref});
   }
   if(expose){stats.detected++;if(multi)stats.multiKey++;}
   if(ambiguous.has(name)||rest.get(name)===null)return fail('ambiguous_bone',name);
   if(existing?.[name]?.[channel]){job.sample=column(existing[name][channel]);return;}
   if(++attempts>3000||keys.length>128||stats.keys>=budget)return fail('budget');
   const sorted=ordered(keys);
   if(!sorted)return fail('invalid_keys');
   // Resolve each edge once per clip, never across another rig or clip.
   // Keep static references at their native key times instead of re-baking.
   let problem;
   const report=(reason,ref)=>{problem??={reason,ref};};
   const resolve=(bone,axis,t,vars)=>{
    if(--referenceBudget<0)return report('budget',bone);
    const i='xyz'.indexOf(axis),base=rest.get(bone),dep=rotation.get(bone);
    if(ambiguous.has(bone)||base===null)return report('ambiguous_bone',bone);
    if(!dep&&!base&&!seen.has(bone))return report('missing_bone',bone);
    if(dep?.global)return report('global_rotation',bone);
    if(!dep)return base?.[i]??0;
    if(visiting.has(dep))return report('rotation_cycle',bone);
    if(visiting.size>=48)return report('rotation_depth',bone);
    solve(dep);
    if(!dep.sample)return report(dep.error?.reason??'rotation_dependency',dep.error?.ref??bone);
    const delta=dep.sample(t,i,vars);
    return (base?.[i]??0)+(options.editorAxes&&i<2?-delta:delta);
   };
   if(!physics){
    job.sample=(t,i,vars)=>{
     if(visiting.has(job)||visiting.size>=48)throw Error('rotation_cycle');
     visiting.add(job);
     try{
      const p=interpolate(sorted,t,pt=>{
       const v=physicsValue(pt['xyz'[i]],vars,undefined,(b,a)=>resolve(b,a,t,vars),report);
       if(v===null)throw Error('unknown_rotation');
       return [v];
      },false,clip.loop==='loop');
      return p[0];
     }finally{visiting.delete(job);}
    };
    return;
   }
   visiting.add(job);
   const curve=series(sorted,seconds,variables,budget-stats.keys,clip.loop==='loop',resolve,report);
   visiting.delete(job);
   if(curve==='capped'||stats.keys+(curve?Object.keys(curve).length:0)>budget)return fail('budget');
   if(!curve)return fail(problem?.reason??'invalid_expression',problem?.ref);
   if(multi)stats.multiBaked++;
   stats.keys+=Object.keys(curve).length;stats.baked++;
   (bones[name]??=Object.create(null))[channel]=curve;
   if(channel==='rotation')job.sample=column(curve);
  }
  for(const job of jobs)solve(job);
  if(Object.keys(bones).length){
   const name=(options.base?'animation.ysm_drive.':'animation.ysm_preview.')+index;
   output[name]={animation_length:seconds,bones};stats.clips++;
   rows.push({name,clip:clip.name,uuid:clip.uuid,seconds});
  }
 }
 return {document:{format_version:'1.8.0',animations:output},stats,rows,failures};
}

// Demonstration signals never enter the authored project or source-only pass.
export const exampleDrive=[
 {name:'ysm.head_yaw',value:0,end:30},{name:'ysm.head_pitch',value:0,end:15},
 {name:'q.ground_speed',value:0,end:4},{name:'q.vertical_speed',value:0,end:1},
 {name:'q.yaw_speed',value:0,end:15},{name:'ctrl.im_pitch',value:0,end:20},
 {name:'ctrl.im_delta',value:0,end:12},{name:'ctrl.im_time',points:[[0,0],[6,6]]}
];

// Direct input expressions such as ysm.head_pitch / 9 need no filter.
// Spend only the budget left by filtered tracks, and never put assumed
// values into the authored or source-only preview. Unknowns stay unresolved.
function directInputs(animations,source,inputs,roots,out,forms){
 const {stats,document,rows,failures}=out;
 const ids=new Set(inputs.map(v=>v.name.toLowerCase()));
 const matches=(x,defaults)=>typeof x==='string'&&x.length<=2048&&
  (x.match(/\b(?:ysm|q|query|v|variable|ctrl)\.[a-z_][\w.]*/gi)??[])
   .some(id=>{
    const name=id.toLowerCase().replace(/^query\./,'q.').replace(/^variable\./,'v.');
    return forms?defaults.has(name):ids.has(name);
   });
 const rest=restAngles(roots);
 let attempts=0;
 const bindings=new Map(rows.map(row=>[row.name,row]));
 const ranked=Array.from(animations.entries());
 // Optional model hints run last; prioritize clips with no other drive.
 if(forms){
  const priority=ranked.map(([i,clip])=>{
   if(document.animations['animation.ysm_drive.'+i]||source.document.animations['animation.ysm_preview.'+i])return 2;
   return Object.values(clip.animators).some(t=>t.type==='bone'&&t.keyframes.some(k=>
    k.data_points.some(p=>[p.x,p.y,p.z].every(Number.isFinite))))?1:0;
  });
  ranked.sort(([a],[b])=>priority[a]-priority[b]);
 }
 for(const [index,clip] of ranked){
  const defaults=forms?initialInputs(clip,forms):new Map();
  for(const id of ids)defaults.delete(id);
  if(forms&&!defaults.size)continue;
  const signals=defaults.size?[...inputs,...Array.from(defaults,([name,value])=>({name,value}))]:inputs;
  const name='animation.ysm_drive.'+index,base=source.document.animations['animation.ysm_preview.'+index]?.bones;
  const seconds=Math.min(clip.length>0?clip.length:6,6);
  let binding=bindings.get(name);
  const tracks=Object.entries(clip.animators??{}).filter(([id,t])=>id!=='effects'&&t.type==='bone'&&t.name);
  const seen=new Set(),duplicates=new Set();
  for(const [,t] of tracks){if(seen.has(t.name))duplicates.add(t.name);seen.add(t.name);}
  for(const [,t] of tracks){
   if(t.rotation_global||duplicates.has(t.name)||rest.get(t.name)===null)continue;
   const channels=new Map();
   for(const k of t.keyframes??[]){
    if(!['rotation','position','scale'].includes(k.channel))continue;
    if(!channels.has(k.channel))channels.set(k.channel,[]);
    channels.get(k.channel).push(k);
   }
   for(const [channel,keys] of channels){
    if(base?.[t.name]?.[channel]||document.animations[name]?.bones[t.name]?.[channel])continue;
    if(!keys.some(k=>k.data_points.some(p=>matches(p.x,defaults)||matches(p.y,defaults)||matches(p.z,defaults))))continue;
    if(keys.length>128){stats.detected++;stats.capped++;stats.multiKey++;continue;}
    const expr=keys.flatMap(k=>k.data_points.flatMap(p=>[p.x,p.y,p.z]));
    if(expr.some(x=>typeof x==='string'&&/\bysm\.(first_order|second_order|bone_rot)\s*\(/i.test(x)))continue;
    // Do not replace a constant (e.g. a short-circuited expression).
    if(expr.every(x=>scalar(x,new Map())!==null))continue;
    const multi=keys.length!==1||keys[0].time!==0||keys[0].data_points.length!==1;
    stats.detected++;if(multi)stats.multiKey++;
    const sorted=ordered(keys);
    let problem;
    const report=(reason,ref)=>{problem??={reason,ref};};
    // A single time-zero value resolved entirely from literals needs one
    // key, not 121 identical samples per visibility or scale control.
    const fixed=!multi&&defaults.size&&sorted?expr.map(x=>scalar(x,defaults)):null;
    const constant=fixed?.every(Number.isFinite);
    let curve=++attempts>3000||stats.keys>=60000?'capped':constant?{0:fixed}:
     sorted&&series(sorted,seconds,signals,60000-stats.keys,clip.loop==='loop',()=>null,report,true);
    if(!curve||curve==='capped'){
     const capped=curve==='capped';
     stats[capped?'capped':sorted?'unresolved':'unsupported']++;
     if(failures.length<3000)failures.push({clip:clip.name,uuid:clip.uuid,bone:t.name,channel,
      reason:capped?'budget':!sorted?'invalid_keys':problem?.reason??'invalid_expression',ref:problem?.ref});
     continue;
    }
    if(forms&&!constant){
     const first=curve[0];
     if(Array.isArray(first)&&Object.values(curve).every(v=>Array.isArray(v)&&v.every((x,i)=>x===first[i])))curve={0:first};
    }
    if(!document.animations[name]){
     document.animations[name]={animation_length:seconds,bones:Object.create(null)};
     stats.clips++;binding={name,clip:clip.name,uuid:clip.uuid,seconds};rows.push(binding);
    }
    if(defaults.size&&binding){
     for(const x of expr)if(typeof x==='string')for(const id of x.match(/\b(?:v|variable)\.[\w.]+/gi)??[]){
      const ref=id.toLowerCase().replace(/^variable\./,'v.');
      if(defaults.has(ref))(binding.examples??=Object.create(null))[ref]=defaults.get(ref);
     }
    }
    (document.animations[name].bones[t.name]??=Object.create(null))[channel]=curve;
    stats.baked++;stats.direct++;stats.keys+=Object.keys(curve).length;
    if(multi)stats.multiBaked++;
   }
  }
 }
}

export function drivePhysics(animations,source,variables=exampleDrive,roots=[],forms=null){
 const out=bakePhysics(animations,{variables,base:source.document.animations,budget:60000,roots});
 out.stats.direct=0;
 if(variables.length){
  directInputs(animations,source,variables,roots,out,null);
  if(forms)directInputs(animations,source,variables,roots,out,forms);
 }
 return out;
}
