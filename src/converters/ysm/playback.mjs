import {previewMotion} from './preview-model.mjs';

const DRIVE='DRIVE.bbmodel',DRIVE_BYTES=64*1024*1024;
const FIRST=80000,NORMAL=140000,SINGLE=150000,CLIPS=128,PAGES=16;
const volumeName=i=>i===0?'PLAY.bbmodel':'play/part-'+String(i+1).padStart(2,'0')+'.bbmodel';
const priority=(c,preview)=>c.name==='walk'?0:c.name==='run'?1:c.name==='extra1'?2:
 c.uuid===preview?3:c.name==='idle'?4:/^(jump|fly|swim|sneak|extra\d+)$/.test(c.name)?5:6;
const partial=c=>c.unresolved>0||c.skippedDrive>0;
const reasons=['empty','events','runtime','unsupported','drive','geometry','scene-limit','channel-limit','clip-limit','oversize','budget'];

// A zero-padded variable assignment on a helper bone is a signal,
// not an authored rotation. Report it but never use its RHS as a pose.
function signalsOnly(animators){
 let writes=0;
 for(const [id,t] of Object.entries(animators)){
  if(id==='effects')continue;
  for(const k of t.keyframes)for(const p of k.data_points)for(const v of [p.x,p.y,p.z]){
   if(v===0)continue;
   if(typeof v!=='string'||!/^\s*(?:v|variable)\.[a-z_][\w.]*\s*=(?!=)[^;]+;?\s*$/i.test(v))return false;
   writes++;
  }
 }
 return writes>0;
}

function excluded(a,clip,scene){
 if(!clip)return 'clip-limit';
 if(scene.limit.groups||scene.limit.cubes)return 'scene-limit';
 if(!scene.cubes.length)return 'geometry';
 if(clip.tracks.some(t=>!t[3]))return null;
 if(clip.tracks.length)return 'drive';
 if(clip.limited)return 'channel-limit';
 const bones=Object.entries(a.animators).filter(([id,t])=>id!=='effects'&&t.keyframes.length);
 if(!bones.length)return a.animators.effects?.keyframes.length?'events':'empty';
 return bones.some(([,t])=>t.keyframes.some(k=>k.data_points.some(p=>[p.x,p.y,p.z].some(x=>typeof x==='string'))))
  ?'runtime':'unsupported';
}

// Estimate exactly before allocating any sampled keys. Greedy packing by
// descending size prevents a single long motion from starving later clips.
// A clip is indivisible: do not change knots, time origins or interpolation
// to fit a nearly full page. Keep a useful, lighter first window.
export function planPlayback(model,scene,{firstKeys=FIRST,maxKeys=NORMAL,maxClips=CLIPS,maxPages=PAGES}={}){
 const source=new Map(scene.clips.map(c=>[c.id,c]));
 const clips=model.animations.map((a,index)=>{
  const clip=source.get(a.uuid);
  const row={index,uuid:a.uuid,name:a.name,title:clip?.title,file:null,keys:0,baked:0,hidden:0,
   unresolved:clip?.omitted??0,skippedDrive:clip?.driven??0,events:a.animators.effects?.keyframes.length??0};
  const reason=excluded(a,clip,scene);
  if(reason)return {...row,reason,...(reason==='runtime'&&signalsOnly(a.animators)?{signal:true}:{})};
  if(clip.stateLinks?.length){
   row.linkedScales=clip.stateLinks.length;
   row.layers=[...new Set(clip.stateLinks.map(s=>s.layer))];
  }
  try{
   const {keys,baked,hidden}=previewMotion(scene,clip,{countOnly:true},SINGLE).data;
   return {...row,keys,baked,hidden};
  }catch(e){
   if(e instanceof RangeError)return {...row,reason:'oversize'};
   throw e;
  }
 });
 const pages=[],remaining=[];
 const ranked=clips.filter(c=>!c.reason).sort((a,b)=>priority(a,scene.preview)-priority(b,scene.preview)||a.index-b.index);
 const first={keys:0,rows:[]};
 for(const row of ranked){
  if(first.keys+row.keys>firstKeys||first.rows.length>=maxClips){remaining.push(row);continue;}
  first.rows.push(row);first.keys+=row.keys;
 }
 if(maxPages&&first.rows.length)pages.push(first);
 else for(const row of first.rows)row.reason='budget';
 const rest=[];
 for(const row of remaining.sort((a,b)=>b.keys-a.keys||a.index-b.index)){
  let page=rest.find(p=>p.keys+row.keys<=maxKeys&&p.rows.length<maxClips);
  if(!page){
   if(pages.length+rest.length>=maxPages){row.reason='budget';continue;}
   page={keys:0,rows:[]};rest.push(page);
  }
  page.rows.push(row);page.keys+=row.keys;
 }
 for(const page of rest)page.rows.sort((a,b)=>a.index-b.index);
 return {clips,pages:pages.concat(rest)};
}

// Share the unmodified geometry but do not copy scripts, effects, controllers
// or the source archive. IDs are deterministic even across volume boundaries.
export function playbackFor(model,scene,page,volume=1,drive=false){
 if(!page?.rows.length)return null;
 const source=new Map(scene.clips.map(c=>[c.id,c]));
 const animations=[],stats={version:2,full:'OPEN.bbmodel',volume,index:'play-index.json',
  clientVerified:false,complete:false,keys:0,sampleHz:120,adaptive:true,baked:0,hidden:scene.hidden.length,
  clips:[],skipped:model.animations.length-page.rows.length};
 if(drive)Object.assign(stats,{drive:true,estimated:true,inputHz:20});
 let serial=(drive?PAGES:volume-1)*SINGLE;
 const uuid=()=>'00000000-0000-4000-8100-'+(++serial).toString(16).padStart(12,'0');
 for(const row of page.rows){
  const {animation,data}=previewMotion(scene,source.get(row.uuid),{drive},SINGLE,uuid);
  if(data.keys!==row.keys)throw Error('Playback key count changed');
  animation.name=row.name;
  animations.push(animation);stats.keys+=data.keys;stats.baked+=data.baked;
  stats.clips.push({id:row.uuid,keys:data.keys,baked:data.baked,hidden:data.hidden,
   ...(drive&&row.linkedScales?{linkedScales:row.linkedScales,layers:row.layers}:{}),
   unresolved:data.unresolved,skippedDrive:data.skippedDrive});
 }
 const {meta,name,model_identifier,resolution,elements,outliner,textures}=model;
 return {meta,name:(drive?'DRIVE · 估算 · ':'PLAY · ')+name,model_identifier,resolution,elements,outliner,...(Array.isArray(model.groups)?{groups:model.groups}:{}),textures,animations,
  ysm_numeric_preview:stats};
}

function summary(index){
 const selected=index.clips.filter(c=>c.file);
 return {file:index.volumes[0]?.file??null,...(index.drive?{drive:DRIVE,driveClips:index.drive.clips}:{}),index:'play-index.json',catalog:'PLAY.html',
  volumes:index.volumes.length,firstClips:index.volumes[0]?.clips??0,clips:selected.length,
  keys:selected.reduce((n,c)=>n+c.keys,0),baked:selected.reduce((n,c)=>n+c.baked,0),hidden:index.hidden,
  partial:selected.filter(partial).length,skipped:index.clips.length-selected.length};
}

// Serialize one bounded volume at a time. A report is emitted even if all
// clips are script-only so a missing PLAY is never mistaken for lost data.
export async function writePlayback(model,scene,save,measure,{maxBytes=512*1024*1024,...limits}={}){
 if(!model.animations.length)return;
 const {clips,pages}=planPlayback(model,scene,limits);
 const inventory={elements:model.elements.length,bones:scene.groups.length,cubes:scene.cubes.length,
  textures:model.textures?.length??0,clips:clips.length,limited:Object.values(scene.limit).some(n=>n>0)};
 const volumes=[],index={schema:1,inventory,full:'OPEN.bbmodel',hidden:scene.hidden.length,volumes,clips};
 let remaining=maxBytes;
 for(const page of pages){
  const file=volumeName(volumes.length);
  const project=playbackFor(model,scene,page,volumes.length+1);
  const bytes=measure(project);
  if(bytes>remaining){
   for(const row of page.rows)row.reason='budget';
   continue;
  }
  await save(file,project);remaining-=bytes;
  volumes.push({file,bytes,keys:page.keys,clips:page.rows.length});
  for(const row of page.rows)row.file=file;
 }
 // Previously excluded drive-only clips get their own clearly labelled
 // project. Never spend space needed for an ordinary playback volume.
 const available=Math.min(remaining,DRIVE_BYTES);
 if(available>0&&clips.some(c=>c.reason==='drive'||c.linkedScales&&c.file)){
  const byId=new Map(scene.clips.map(c=>[c.id,c]));
  const primary=clips.filter(c=>c.reason==='drive');
  const linked=clips.filter(c=>c.linkedScales&&c.file);
  const rows=[];let keys=0;
  for(const row of [...primary,...linked]){
   if(rows.length>=CLIPS)break;
   try{
    const n=previewMotion(scene,byId.get(row.uuid),{drive:true,countOnly:true},SINGLE-keys).data.keys;
    rows.push({...row,keys:n});keys+=n;
   }catch(e){if(!(e instanceof RangeError))throw e;}
  }
  // Never let added mixed previews evict the original drive-only set.
  while(rows.length){
   const project=playbackFor(model,scene,{rows},1,true),bytes=measure(project);
   if(bytes<=available){
    await save(DRIVE,project);
    index.drive={file:DRIVE,bytes,keys,clips:rows.length};
    for(const r of rows)clips[r.index].estimateKeys=r.keys;
    break;
   }
   const mixed=rows.findIndex(r=>r.file);
   if(mixed<=0)break;
   for(const r of rows.splice(mixed))keys-=r.keys;
  }
 }
 index.exclusions=Object.fromEntries(reasons.map(reason=>[reason,clips.filter(c=>c.reason===reason).length]).filter(([,n])=>n));
 return {index,playback:summary(index)};
}

export function verifyPlayback(index,playback,sizes,original){
 const nat=n=>Number.isSafeInteger(n)&&n>=0;
 if(index?.schema!==1||index.full!=='OPEN.bbmodel'||!nat(index.hidden)||!Array.isArray(index.clips)||
    index.clips.length!==original.length||!Array.isArray(index.volumes)||index.volumes.length>PAGES||
    !sizes.has('PLAY.html')||!sizes.has('play-index.json'))throw Error('Invalid playback index');
 const totals=new Map(),ids=new Set();
 for(const [i,v] of index.volumes.entries()){
  if(v.file!==volumeName(i)||!nat(v.bytes)||!v.bytes||sizes.get(v.file)!==v.bytes||!nat(v.clips)||!v.clips||v.clips>CLIPS||
     !nat(v.keys)||!v.keys||v.keys>(v.clips===1?SINGLE:NORMAL))throw Error('Invalid playback volume');
  totals.set(v.file,{keys:0,clips:0});
 }
 for(const path of sizes.keys())if((path==='PLAY.bbmodel'||path.startsWith('play/'))&&!totals.has(path))
  throw Error('Unindexed playback volume');
 for(const [i,c] of index.clips.entries()){
  if(c.index!==i||c.uuid!==original[i].uuid||c.name!==original[i].name||ids.has(c.uuid)||
     ![c.keys,c.baked,c.hidden,c.unresolved,c.skippedDrive,c.events].every(nat))throw Error('Invalid playback clip');
  ids.add(c.uuid);
  if(c.file===null){
   if(!reasons.includes(c.reason))throw Error('Missing playback exclusion reason');
   continue;
  }
  const v=totals.get(c.file);
  if(!v||!c.keys||c.reason!==undefined)throw Error('Missing playback clip volume');
  v.clips++;v.keys+=c.keys;
 }
 for(const v of index.volumes)if(v.clips!==totals.get(v.file).clips||v.keys!==totals.get(v.file).keys)
  throw Error('Playback volume count mismatch');
 for(const c of index.clips){
  if(c.signal!==undefined&&(c.signal!==true||c.reason!=='runtime'))throw Error('Invalid playback signal');
  if(c.layers!==undefined||c.linkedScales!==undefined){
   if(!nat(c.linkedScales)||!c.linkedScales||c.linkedScales>c.skippedDrive||!Array.isArray(c.layers)||
      !c.layers.length||c.layers.length>c.linkedScales||new Set(c.layers).size!==c.layers.length||
      c.layers.some(id=>!ids.has(id)||id===c.uuid))throw Error('Invalid playback layer link');
  }
 }
 if(index.inventory!==undefined||index.exclusions!==undefined){
  const i=index.inventory,counts=index.exclusions;
  if(!i||!counts||i.clips!==original.length||![i.elements,i.bones,i.cubes,i.textures].every(nat)||
     typeof i.limited!=='boolean'||Object.keys(counts).some(k=>!reasons.includes(k)||!nat(counts[k]))||
     reasons.some(k=>(counts[k]??0)!==index.clips.filter(c=>c.reason===k).length))throw Error('Playback inventory mismatch');
 }
 const estimates=index.clips.filter(c=>c.estimateKeys!==undefined);
 if(index.drive!==undefined||sizes.has(DRIVE)||estimates.length||playback?.drive!==undefined||playback?.driveClips!==undefined){
  const d=index.drive;
  if(d?.file!==DRIVE||!nat(d.bytes)||!d.bytes||d.bytes>DRIVE_BYTES||sizes.get(DRIVE)!==d.bytes||
     !nat(d.keys)||!d.keys||d.keys>SINGLE||d.clips!==estimates.length||!d.clips||d.clips>CLIPS||
     estimates.some(c=>!nat(c.estimateKeys)||!c.estimateKeys||!c.skippedDrive||
      !(c.reason==='drive'&&c.file===null||c.file&&c.linkedScales))||
     estimates.reduce((s,c)=>s+c.estimateKeys,0)!==d.keys)throw Error('Invalid playback drive project');
 }
 for(const [key,value] of Object.entries(summary(index)))if(playback?.[key]!==value)
  throw Error('Playback summary mismatch');
}
