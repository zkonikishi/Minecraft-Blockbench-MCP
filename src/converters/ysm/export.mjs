import {createReadStream} from 'node:fs';
import {open} from 'node:fs/promises';
import {formExamples} from './presentation.mjs';
import {linkStates} from './state-links.mjs';
import {sceneFor} from './scene.mjs';
import {writePlayback,verifyPlayback} from './playback.mjs';
import {playbackPage} from './play-index.mjs';
import {editCopy,writeEditVolumes,verifyEditIndex} from './edit-volumes.mjs';
import {pivotSampler} from './pose.mjs';
import {bakePhysics,drivePhysics,exampleDrive,validateInputs} from './physics.mjs';
import {restPivots} from './expressions.mjs';
import {fxPage} from './viewer.mjs';
import {createHash} from 'node:crypto';
import {readFile,writeFile,lstat,mkdir,mkdtemp,readdir} from 'node:fs/promises';
import {join,dirname,basename,resolve} from 'node:path';
import {recoverYsm} from './index.mjs';


const sha=data=>createHash('sha256').update(data).digest('hex');
const safe=s=>typeof s==='string'&&s.split('/').every(part=>part&&!/[. ]$|[\\:*?"<>|\x00-\x1f]/.test(part)&&!/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part));
const exclusive={flag:'wx'};
async function regular(file){
  const st=await lstat(file);
  if(!st.isFile()||st.isSymbolicLink()||st.size>33554432)throw Error('Expected a regular file up to 32 MiB');
  return readFile(file);
}
function payload(model){
  const archive=model.ysm_archive;
  if(!archive||archive.version!==1||typeof archive.data!=='string')throw Error('No embedded YSM archive. Use the original OPEN.bbmodel before re-saving in Blockbench.');
  const data=Buffer.from(archive.data,'base64');
  if(data.length!==archive.bytes||data.length>33554432||data.toString('base64')!==archive.data||sha(data)!==archive.sha256)
    throw Error('Embedded YSM checksum mismatch');
  return data;
}
export async function restoreOriginal(file,target){
  const data=payload(JSON.parse(await readFile(file,'utf8')));
  await writeFile(target,data,exclusive);
  return {bytes:data.length,sha256:sha(data)};
}

// No model-provided path outside assets/. Never merge into an existing directory.
// The final manifest is the commit marker; a failed write leaves no success report.
export async function exportYsm(file,parent=dirname(resolve(file)),variables){
  const driveInputs=validateInputs(variables===undefined?exampleDrive:variables);
  if(!/\.ysm$/i.test(file))throw Error('Choose one .ysm file');
  const input=await regular(file);
  const result=await recoverYsm(input,{measure:true});
  const {assets,models,report}=result;
  const metric=result.inventory;
  const seen=new Set();
  for(const a of assets){
    if(!safe(a.path)||seen.has(a.path.toLowerCase()))throw Error('Ambiguous or unsupported asset path');
    seen.add(a.path.toLowerCase());
  }
  function score({model}){
    const path=model.ysm_recovery.source;
    const role=report.bindings.find(b=>b.model===path)?.role;
    return (role==='main'?2e6:/(^|\/)main(\.geo)?\.json$/i.test(path)?1e6:0)+model.elements.length;
  }
  const main=models.reduce((a,b)=>score(a)>=score(b)?a:b);
  const output=await mkdtemp(join(parent,basename(file).slice(0,64)+'-export-'));
  const manifest=[];
  async function save(path,data){
    manifest.push({path,...await writeVerified(join(output,path),data)});
  }
  await save('original.ysm',input);
  for(const a of assets)await save('assets/'+a.path,Buffer.from(a.data,'base64'));
  const entries=[],events=[],samplers=new Map(),pivots=new Map(),preview={},motion={},physics=[];
  let scene=null;
  const parts=[],edits=[];
  const budget={remaining:768*1024*1024,measure:model=>{
    let n=0;
    for(const piece of projectChunks(model))n+=Buffer.byteLength(piece);
    return n;
  }};
  for(const item of models){
    const path=item===main?'OPEN.bbmodel':'models/'+item.filename;
    const model=item.model;
    const sample=bakePhysics(model.animations,{roots:model.outliner});
    const curves=sample.stats.baked?'physics/'+(item===main?'OPEN':item.filename)+'.animation.json':null;
    if(curves)await save(curves,JSON.stringify(sample.document));
    const forms=variables===undefined&&item===main?formExamples(model,assets):null;
    const extra=driveInputs.length?drivePhysics(model.animations,sample,driveInputs,model.outliner,forms):null;
    const driveFile=extra?.stats.baked?'physics/'+(item===main?'OPEN':item.filename)+'.drive.animation.json':null;
    if(driveFile)await save(driveFile,JSON.stringify(extra.document));
    if(item===main){
      scene=sceneFor(model,sample,extra,assets);scene.path=path;scene.parts=parts;
      if(variables===undefined)linkStates(model,scene);
    }else if(parts.length<2&&model.elements.length<=5000&&model.animations.length<=128){
      const part=sceneFor(model,sample,extra,assets);part.path=path;parts.push(part);
    }
    physics.push({model:path,curves,...sample.stats,bindings:sample.rows,failures:sample.failures,
      drive:extra?{file:driveFile,...extra.stats,bindings:extra.rows,failures:extra.failures}:null});
    samplers.set(path,pivotSampler(model.outliner,model.animations));
    pivots.set(path,restPivots(model.outliner));
    if(item===main)model.ysm_archive={version:1,sha256:sha(input),bytes:input.length,data:input.toString('base64')};
    for(const a of model.animations){
      for(const key of a.animators.effects?.keyframes??[])
        events.push({model:path,clip:a.name,uuid:a.uuid,time:key.time,channel:key.channel,points:key.data_points});
    }
    if(item===main&&!payload(model).equals(input))throw Error('Source archive mismatch');
    await save(path,projectChunks(model));
    const plan=await writeEditVolumes(model,path,entries.length+1,manifest.at(-1).bytes,
       (file,m)=>save(file,projectChunks(m)),budget);
    if(plan)edits.push(plan);
    entries.push({path,source:model.ysm_recovery.source,elements:model.elements.length,animations:model.animations.length,
      controllers:model.animation_controllers?.length??0,states:(model.animation_controllers??[]).reduce((n,c)=>n+c.states.length,0)});
  }
  let editing;
  if(edits.length){
    const index={schema:1,models:edits,
      note:'Open one volume at a time. Full projects retain controllers and all clips. Null file = use --edit by UUID. Save edits separately.'};
    const encoded=JSON.stringify(index,null,2);
    if(Buffer.byteLength(encoded)>32*1024*1024)throw Error('Edit index exceeds budget');
    await save('edit-index.json',encoded);
    const map=new Map(manifest.map(f=>[f.path,f.sha256]));
    editing={open:verifyEditIndex(index,map),full:'OPEN.bbmodel',index:'edit-index.json',
      volumes:edits.reduce((n,m)=>n+m.volumes.length,0),deferred:edits.reduce((n,m)=>n+m.deferred,0)};
  }
  const play=await writePlayback(main.model,scene,(file,m)=>save(file,projectChunks(m)),budget.measure);
  const playback=play?.playback;
  if(play){
    const encoded=JSON.stringify(play.index);
    if(Buffer.byteLength(encoded)>32*1024*1024)throw Error('Playback index exceeds budget');
    await save(playback.index,encoded);
    await save(playback.catalog,playbackPage(play.index));
    verifyPlayback(play.index,playback,new Map(manifest.map(f=>[f.path,f.bytes])),main.model.animations);
  }
  await save('events.json',JSON.stringify(events));
  await save('FX.html',fxPage(events,pivots,preview,motion,samplers,scene,edits,play?.index));
  const {movedTracks,movedKeys,supplementalClips,emptyClips}=report.repair;
  const bindingRepair={movedTracks,movedKeys,clips:supplementalClips.length,empty:emptyClips.length};
  const summary={motion,driveMode:variables===undefined?'example':driveInputs.length?'custom':'off',physics:physics.map(({bindings,drive,failures,...stats})=>({...stats,drive:drive&&{file:drive.file,baked:drive.baked,direct:drive.direct,keys:drive.keys,multiBaked:drive.multiBaked}})),diagnostics:report.repair.diagnostics,bindingRepair,output,open:editing?.open??'OPEN.bbmodel',editing,playback,models:entries.length,assets:assets.length,events:events.length,
    inventory:metric,preview,controllers:entries.reduce((n,r)=>n+r.controllers,0),verifiedSource:true,sourceSHA256:sha(input),lossless:false,clientVerified:false,issues:report.issues.length};
  const first=editing?('Start: '+editing.open+' | First open ONE volume. All animations and controllers: OPEN.bbmodel (large, may exceed editor memory). See edit-index.json.\r\n先打开 '+editing.open+'，一次只开一个分卷。查动作看 edit-index.json；完整工程 OPEN.bbmodel 可能超出编辑器内存。控制器只在完整工程。\r\n'):'';
  const playNote=playback?('Animation guide: PLAY.html / play-index.json. Numeric previews only. No scripts, controllers or effects.\r\n'+
    '用浏览器打开 PLAY.html 搜索动作、分卷和未收录原因。主模型共 '+playback.clips+' 个数值预览（含 '+playback.partial+' 个部分轨道），'+playback.skipped+' 个不在 PLAY 分卷。\r\n'+
    (playback.drive?'DRIVE.bbmodel：'+playback.driveClips+' 个驱动或联动估算动作，非原作，假设值见本目录报告。\r\n':'')+
    (playback.file?'先用 Blockbench 打开 PLAY.bbmodel，进入动画模式，选动作并播放。首卷 '+playback.firstClips+' 个，共 '+playback.volumes+' 卷，逐卷打开。预览不含脚本、事件、控制器和未解析通道。\r\n':'')):'';
  await save('README.txt',playNote+first+'Full project: OPEN.bbmodel. Save edits as a new project. Keep original.ysm and the entire folder. The embedded source may be dropped on re-save. See events.json and recovery-report.json. Runtime controllers, scripts, sound and particles are not guaranteed to play.\r\n完整主工程为 OPEN.bbmodel，修改后请另存。原容器和所有提取资源已校验；重新保存可能丢失内嵌原件。用浏览器打开 FX.html 看人物与粒子轨迹估算；可保存单动作数值预览副本（不含脚本和控制器）；若配置可识别，可返回默认展示、切换人物贴图或关闭前置隐藏；physics 目录（如有）仅供另行导入预览，其中 .drive.animation.json 为示例或自定义变量驱动，不是源动画或完整模拟，事件见 events.json，未还原项见 recovery-report.json。切勿将含原始资源的工程公开分发。');
  await writeFile(join(output,'recovery-report.json'),JSON.stringify({...report,inventory:metric,preview,motion,scene:{groups:scene.groups.length,cubes:scene.cubes.length,clips:scene.clips.length,limit:scene.limit,
      preview:scene.preview,alternateTextures:scene.variants.length,estimatedHides:scene.hidden.length,parts:parts.map(p=>p.path)},physics,driveInputs,driveMode:summary.driveMode,entries,editing,playback,manifest,
    unresolved:{boneReferences:report.issues.filter(s=>s.includes('animation bone ')).length,
      controllerReferences:report.issues.filter(s=>s.includes('missing or ambiguous animation')||s.includes('missing transition target')).length,
      runtime:'YSM queries, particle simulation, sound playback and state conditions need in-game verification.'},
    sourceRoundTrip:true,archiveField:'ysm_archive',eventKeys:events.length},null,2),exclusive);
  return summary;
}

export async function exportInbox(folder,name,variables){
  if(!folder)throw Error('Set BLOCKBENCH_YSM_INBOX locally first');
  const root=resolve(folder),st=await lstat(root);
  if(!st.isDirectory()||st.isSymbolicLink())throw Error('Choose a real inbox directory');
  const files=(await readdir(root,{withFileTypes:true})).filter(f=>f.isFile()&&/\.ysm$/i.test(f.name));
  if(name===undefined&&files.length!==1)throw Error('Put exactly one .ysm in the inbox or supply its filename');
  const f=files.find(f=>f.name===(name??files[0].name));
  if(!f)throw Error('No matching file in inbox');
  const result=await exportYsm(join(root,f.name),root,variables);
  return {...result,output:basename(result.output)};
}

// Recheck staged files without importing code, following links, or trusting
// paths supplied by a project. Integrity is not a signature or a fidelity test.
export async function verifyExport(directory,expectedSource){
 const root=resolve(directory);
 if(!(await lstat(root)).isDirectory())throw Error('Invalid output directory');
 const reportPath=join(root,'recovery-report.json'),meta=await lstat(reportPath);
 if(!meta.isFile()||meta.size>64*1024*1024)throw Error('Missing or oversized report');
 const report=JSON.parse(await readFile(reportPath,'utf8'));
 if(!Array.isArray(report.manifest)||report.manifest.length>50000)throw Error('Invalid manifest');
 const names=new Set(),hashes=new Map(),folders=new Set();
 let source,original;
 for(const {path,bytes,sha256} of report.manifest){
  if(!safe(path)||names.has(path.toLowerCase())||!Number.isSafeInteger(bytes)||bytes<0||bytes>512*1024*1024)throw Error('Invalid manifest entry');
  names.add(path.toLowerCase());
  let parent=root;
  for(const segment of path.split('/').slice(0,-1)){
   parent=join(parent,segment);
   if(!folders.has(parent)&&!(await lstat(parent)).isDirectory())throw Error('Invalid directory: '+path);
   folders.add(parent);
  }
  const dest=join(root,path),st=await lstat(dest);
  if(!st.isFile()||st.size!==bytes)throw Error('Invalid size: '+path);
  if(await hashFile(dest)!==sha256)throw Error('Checksum mismatch: '+path);
  hashes.set(path,sha256);
  if(path==='OPEN.bbmodel'){
   const model=JSON.parse(await readFile(dest,'utf8'));
   source=sha(payload(model));
   original=model.animations.map(({uuid,name})=>({uuid,name}));
  }
 }
 if(!source||source!==hashes.get('original.ysm')||(expectedSource&&source!==expectedSource))throw Error('Archive and source mismatch');
 for(const path of ['events.json','FX.html','README.txt',...report.entries.map(r=>r.path),
   ...report.physics.flatMap(p=>[p.curves,p.drive?.file].filter(Boolean))]){
  if(!hashes.has(path))throw Error('File absent from manifest: '+path);
 }
 if(report.playback?.index||hashes.has('DRIVE.bbmodel')||hashes.has('play-index.json')||hashes.has('PLAY.html')||[...hashes.keys()].some(k=>k.startsWith('play/'))){
  const path=join(root,'play-index.json');
  if(!hashes.has('play-index.json')||(await lstat(path)).size>32*1024*1024)throw Error('Missing playback index');
  verifyPlayback(JSON.parse(await readFile(path,'utf8')),report.playback,new Map(report.manifest.map(f=>[f.path,f.bytes])),original);
 }else if(report.playback||hashes.has('PLAY.bbmodel')){
  // Earlier local one-volume exports had no catalogue.
  if(report.playback?.file!=='PLAY.bbmodel'||!hashes.has('PLAY.bbmodel'))throw Error('Playback project missing or invalid');
 }
 let openPath='OPEN.bbmodel';
 if(report.editing||hashes.has('edit-index.json')){
  const st=await lstat(join(root,'edit-index.json'));
  if(!(st.isFile()&&st.size<=32*1024*1024&&hashes.has('edit-index.json')))throw Error('Missing edit index');
  const index=JSON.parse(await readFile(join(root,'edit-index.json'),'utf8'));
  openPath=verifyEditIndex(index,hashes);
  if(report.editing?.open!==openPath||report.editing?.index!=='edit-index.json'||
     report.editing?.volumes!==index.models.reduce((n,m)=>n+m.volumes.length,0)||
     report.editing?.deferred!==index.models.reduce((n,m)=>n+m.deferred,0))throw Error('Edit summary mismatch');
 }
 return {files:names.size,open:openPath,play:report.playback?.file,drive:report.playback?.drive,catalog:report.playback?.catalog,sourceSHA256:source,verifiedSource:true,clientVerified:false};
}
// Serialize in stable property order, in bounded array windows. Do not hold
// two stringified projects, a parsed copy and a read-back Buffer at once.
export function* projectChunks(model){
 let comma='';
 yield '{';
 for(const [key,value] of Object.entries(model)){
  if(value===undefined)continue;
  const head=comma+JSON.stringify(key)+':';comma=',';
  if(!Array.isArray(value)){yield head+JSON.stringify(value);continue;}
  yield head+'[';
  const size=key==='animations'?2:256;
  for(let i=0;i<value.length;i+=size){
   yield (i?',':'')+JSON.stringify(value.slice(i,i+size)).slice(1,-1);
  }
  yield ']';
 }
 yield '}';
}
export async function hashFile(path){
 const hash=createHash('sha256');
 for await(const part of createReadStream(path,{highWaterMark:1024*1024}))hash.update(part);
 return hash.digest('hex');
}
async function writeVerified(dest,data){
 const hash=createHash('sha256');
 let bytes=0;
 await mkdir(dirname(dest),{recursive:true});
 const file=await open(dest,'wx');
 try{
  for(const piece of typeof data==='string'||Buffer.isBuffer(data)?[data]:data){
   const chunk=Buffer.isBuffer(piece)?piece:Buffer.from(piece);
   hash.update(chunk);bytes+=chunk.length;
   for(let off=0;off<chunk.length;){
    const {bytesWritten}=await file.write(chunk,off,chunk.length-off);
    if(!bytesWritten)throw Error('Short write');
    off+=bytesWritten;
   }
  }
 }finally{await file.close();}
 const sha256=hash.digest('hex');
 if(await hashFile(dest)!==sha256)throw Error('Write verification failed: '+basename(dest));
 return {bytes,sha256};
}

// An individual whole clip is also available without starting the renderer.
export async function singleEdit(file,selector,target){
 if(!selector||typeof selector!=='string'||!/\.bbmodel$/i.test(file)||!/\.bbmodel$/i.test(target))throw Error('Expected MODEL.bbmodel CLIP_NAME_OR_UUID NEW.bbmodel');
 const st=await lstat(file);
 if(!st.isFile()||st.size>512*1024*1024)throw Error('Expected a regular project up to 512 MiB');
 const model=JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));
 if(!model.ysm_recovery||model.ysm_edit_volume||!Array.isArray(model.animations))throw Error('Choose an original full YSM export');
 const rows=model.animations.flatMap((a,index)=>a.name===selector||a.uuid===selector?[{index}]:[]);
 if(rows.length!==1)throw Error('Choose one unique animation name or UUID');
 const subset=editCopy(model,rows,basename(file));
 const value=await writeVerified(target,projectChunks(subset));
 return {...value,file:target,clip:subset.animations[0].name,full:basename(file),includesControllers:false};
}
