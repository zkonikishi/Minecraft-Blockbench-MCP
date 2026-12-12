import {createHash} from 'node:crypto';
import {readFile,lstat,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {rigIndex} from './rig-check.mjs';
import {pivotSampler} from './pose.mjs';
import {resolveParticles} from './expressions.mjs';
import {inputAt,validateInputs} from './physics.mjs';

const sha=data=>createHash('sha256').update(data).digest('hex');
const id=v=>typeof v==='string'&&!!v.trim()&&v.length<=256;
const xyz=v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<1e8);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const distance=(p,q)=>Math.hypot(...p.map((v,i)=>v-q[i]));
const time=t=>Number.isFinite(t)&&t>=0&&t<=86400;
const ordered=(items,limit)=>Array.isArray(items)&&items.length<=limit&&items.every((e,i)=>time(e?.time)&&(!i||items[i-1].time<=e.time));
const key=e=>JSON.stringify([e.channel,e.effect,e.space??'relative']);
const point=p=>p&&[-p[0],p[1],p[2]];
const listOf=(map,k)=>{if(!map.has(k))map.set(k,[]);return map.get(k);};

export function validateRecording(ref){
 if(!ref||ref.schema!==1||ref.coordinates!=='editor-model-units'||!['game','blockbench','fixture'].includes(ref.source)||
   !id(ref.version)||!id(ref.clip)||!hash(ref.modelSHA256)||
   ref.source==='game'&&(!id(ref.modVersion)||!id(ref.loader)))throw Error('Expected a versioned, hash-bound reference in editor-model-units');
 if(ref.frames!==undefined&&!ordered(ref.frames,4096))throw Error('Expected sorted sample times');
 if(ref.events!==undefined&&!ordered(ref.events,50000))throw Error('Expected sorted reference events');
 if(ref.textures!==undefined&&(!Array.isArray(ref.textures)||ref.textures.length>256))throw Error('Expected reference textures');
 if(!ref.frames?.length&&ref.events===undefined&&!ref.textures?.length)throw Error('Empty reference');
 let n=0;
 for(const f of ref.frames??[]){
  if(!Array.isArray(f.bones)||!f.bones.length||f.bones.some(b=>!id(b?.bone)||!xyz(b.position))||
     new Set(f.bones.map(b=>b.bone)).size!==f.bones.length||(n+=f.bones.length)>60000)throw Error('Invalid or duplicate reference bone');
 }
 for(const e of ref.events??[]){
  if(!['particle','sound'].includes(e.channel)||!id(e.effect)||!['relative','absolute',undefined].includes(e.space)||
     e.position!==undefined&&!xyz(e.position))throw Error('Invalid reference event');
 }
 for(const t of ref.textures??[])if(!id(t?.name)||!hash(t.sha256))throw Error('Invalid texture evidence');
 if(new Set((ref.textures??[]).map(t=>t.name)).size!==(ref.textures?.length??0))throw Error('Duplicate texture evidence');
 validateInputs(ref.variables);
}

function gatherEvents(clip,rig,sample,varsAt){
 const all=new Map();
 let count=0,unknown=0,bytes=0;
 function add(e){
  if(++count>50000)throw Error('Event comparison budget exceeded');
  listOf(all,key(e)).push(e);
 }
 for(const k of clip.animators?.effects?.keyframes??[]){
  for(const p of k.data_points??[]){
   if(['sound','particle'].includes(k.channel)){
    if(!p.effect){unknown++;continue;}
    add({channel:k.channel,effect:p.effect,time:k.time});
   }
   if(k.channel!=='timeline'||typeof p.script!=='string')continue;
   bytes+=p.script.length;
   if(bytes>16*1024*1024)throw Error('Timeline budget exceeded');
   const variables=varsAt(k.time),frame=sample(clip.uuid,k.time,variables);
   const pivots={get(name){try{return frame.get(rig.resolve(name));}catch{return null;}}};
   for(const call of resolveParticles(p.script,{variables,pivots},50001-count)){
    if(!call.effect||call.conditional){unknown++;continue;}
    add({channel:'particle',effect:call.effect,time:k.time,position:point(call.position),space:call.absolute?'absolute':'relative'});
   }
  }
 }
 for(const group of all.values())group.sort((a,b)=>a.time-b.time);
 return {all,count,unknown};
}

// An events array describes a complete clip, not arbitrary spot checks.
// Match in temporal order within each effect and coordinate space. A single
// occurrence may not satisfy several reference events.
export function compareRecording(model,ref,actualHash,{tolerance=.01,timeTolerance=.025,limit=12}={}){
 validateRecording(ref);
 if(ref.modelSHA256!==actualHash)throw Error('Reference is for different model bytes');
 if(!(Number.isFinite(tolerance)&&tolerance>=0&&tolerance<=16&&Number.isFinite(timeTolerance)&&timeTolerance>=0&&timeTolerance<=1&&
   Number.isInteger(limit)&&limit>=0&&limit<=100))throw Error('Invalid comparison thresholds');
 const matches=(model.animations??[]).filter(c=>c.uuid===ref.clip||c.name===ref.clip);
 if(matches.length!==1)throw Error('Missing or ambiguous reference clip');
 const clip=matches[0],rig=rigIndex(model),sample=pivotSampler(rig.roots,[clip],rig.legacy);
 const varsAt=t=>{
  const vars=new Map([['q.anim_time',t]]);
  for(const v of ref.variables??[])vars.set(v.name.toLowerCase(),inputAt(v,t,clip.length||1));
  return vars;
 };
 const residuals=[],examples=[],counts={};
 const issue=(code,data)=>{counts[code]=(counts[code]??0)+1;if(examples.length<limit)examples.push({code,...data});};
 let requested=0;
 for(const frame of ref.frames??[]){
  const t=frame.time,points=sample(clip.uuid,t,varsAt(t));
  if(clip.length>0&&t>clip.length+1e-6)throw Error('Reference time outside clip');
  for(const {bone,position} of frame.bones){
   requested++;
   let p;
   try{p=points.probe(rig.resolve(bone))?.world;}catch{ /* unresolved */ }
   if(!p){issue('pose_unresolved',{time:t,bone});continue;}
   const error=distance(p,position);residuals.push(error);
   if(error>tolerance)issue('pose_delta',{time:t,bone,error});
  }
 }
 let events=null;
 if(ref.events!==undefined){
  const {all,count,unknown}=gatherEvents(clip,rig,sample,varsAt);
  const expected=new Map();
  for(const e of ref.events)listOf(expected,key(e)).push(e);
  events={expected:ref.events.length,actual:count,matched:0,maxTimeError:0,positions:0,maxPositionError:null,unknown};
  if(unknown)issue('event_unresolved',{count:unknown});
  for(const id of new Set([...all.keys(),...expected.keys()])){
   const left=expected.get(id)??[],right=all.get(id)??[];
   let i=0,j=0;
   while(i<left.length||j<right.length){
    const a=left[i],b=right[j];
    if(!b||a&&a.time<b.time-timeTolerance-1e-9){
     issue('event_missing',{time:a.time,effect:a.effect});i++;continue;
    }
    if(!a||b.time<a.time-timeTolerance-1e-9){
     issue('event_extra',{time:b.time,effect:b.effect});j++;continue;
    }
    events.matched++;events.maxTimeError=Math.max(events.maxTimeError,Math.abs(a.time-b.time));
    if(a.position){
     if(!b.position)issue('emitter_unresolved',{time:a.time,effect:a.effect});
     else{
      const error=distance(a.position,b.position);
      events.positions++;events.maxPositionError=Math.max(events.maxPositionError??0,error);
      if(error>tolerance)issue('emitter_delta',{time:a.time,effect:a.effect,error});
     }
    }
    i++;j++;
   }
  }
 }
 let matchedTextures=0;
 for(const t of ref.textures??[]){
  const textures=(model.textures??[]).filter(v=>v.name===t.name);
  const src=textures[0]?.source;
  if(textures.length!==1||typeof src!=='string'||!src.startsWith('data:image/png;base64,'))issue('texture_unresolved',{name:t.name});
  else if(sha(Buffer.from(src.slice(22),'base64'))!==t.sha256)issue('texture_bytes',{name:t.name});
  else matchedTextures++;
 }
 residuals.sort((a,b)=>a-b);
 const failures=Object.values(counts).reduce((a,b)=>a+b,0);
 return {schema:1,modelSHA256:actualHash,clip:clip.name,source:ref.source,version:ref.version,modVersion:ref.modVersion,loader:ref.loader,
  tolerance,timeTolerance,pose:{requested,measured:residuals.length,max:residuals.at(-1)??null,
   p95:residuals[Math.ceil(.95*residuals.length)-1]??null},events,
  textures:{requested:ref.textures?.length??0,matched:matchedTextures},counts,examples,failures,
  matched:failures===0,scope:'supplied evidence only',runtimeVerified:false};
}
async function checked(file,max){
 const st=await lstat(file);
 if(!st.isFile()||st.size>max)throw Error('Expected a regular file within comparison limits');
 return readFile(file);
}
const parse=data=>JSON.parse(data.toString('utf8').replace(/^\uFEFF/,''));
export async function compareFiles(modelPath,refPath,options){
 const ref=parse(await checked(refPath,16*1024*1024));
 validateRecording(ref);
 const data=await checked(modelPath,512*1024*1024);
 return compareRecording(parse(data),ref,sha(data),options);
}
export async function compareInbox(inbox,request){
 if(!inbox||!request||Object.keys(request).some(k=>!['output','reference','tolerance','timeTolerance','limit'].includes(k))||
    typeof request.output!=='string'||!/^([^<>:"/\\|?*\x00-\x1f]{1,64})-export-[\w-]{6}$/.test(request.output)||
    typeof request.reference!=='string'||!/^[^<>:"/\\|?*\x00-\x1f]{1,128}\.reference\.json$/i.test(request.reference))
   throw Error('Expected single export and local *.reference.json');
 const root=resolve(inbox),dir=join(root,request.output);
 if(!(await lstat(root)).isDirectory()||!(await lstat(dir)).isDirectory())throw Error('Expected local directories');
 return compareFiles(join(dir,'OPEN.bbmodel'),join(root,request.reference),request);
}
export async function writeComparison(path,result){
 await writeFile(path,JSON.stringify(result,null,2),{flag:'wx'});
}
