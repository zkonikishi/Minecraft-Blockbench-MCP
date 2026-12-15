import {readFile,lstat} from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {exportInbox,hashFile} from '../src/converters/ysm/export.mjs';
import {identifyYsm,recoverYsm} from '../src/converters/ysm/index.mjs';
let recovering=false;
export const ysmTools=['mc_ysm_inspect','mc_ysm_recover'].map(name=>({name,description:name==='mc_ysm_inspect'?'Identify a supplied YSM container offline; no editor or Minecraft needed.':'Recover a supplied YSM container offline to editable bbmodel JSON plus original assets and an explicit loss report. No editor import or disk writes. Controller records may be recovered; runtime semantics are not emulated. Optional import uses mc_import_bbmodel separately.',inputSchema:{type:'object',properties:{data:{type:'string',description:'Base64 encoded .ysm bytes (maximum 32 MiB decoded).',maxLength:44739244},texture:{type:'string',maxLength:512},...(name==='mc_ysm_recover'?{output:{type:'string',enum:['full','summary','model']},model_index:{type:'integer',minimum:0}}:{})},required:['data'],additionalProperties:false}}));
export const inboxTool={name:'mc_ysm_export',description:'Local YSM → bbmodel. play: numeric preview, open: edit, catalog: offline directory. page:{output,section:"play",clip:"walk"} finds preview volume or skip reason by name, title or UUID; "clips" locates edit volumes. Controllers stay in OPEN.bbmodel. No arguments if the configured inbox has one file. Compact by default. detail:full for totals, page:{output,section,offset,limit} to inspect a prior single export. batch:true resumes a batch. compare:{output,reference} checks an inbox *.reference.json against exported OPEN.bbmodel. Runtime fidelity is not guaranteed.',
 inputSchema:{type:'object',properties:{file:{type:'string',maxLength:255},
 detail:{enum:['brief','full'],type:'string'},batch:{type:'boolean'},workers:{type:'integer',minimum:1,maximum:2},resume:{type:'boolean'},
 compare:{type:'object',additionalProperties:false,required:['output','reference'],properties:{output:{type:'string',maxLength:80},reference:{type:'string',maxLength:150},
  tolerance:{type:'number',minimum:0,maximum:16},timeTolerance:{type:'number',minimum:0,maximum:1},limit:{type:'integer',minimum:0,maximum:100}}},
 page:{type:'object',additionalProperties:false,required:['output'],properties:{output:{type:'string',maxLength:80},section:{type:'string',enum:['issues','physics','entries','clips','play']},clip:{type:'string',minLength:1,maxLength:256},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:50}}},
 variables:{type:'array',maxItems:32,description:'Optional physics drive inputs. Omit for separate example curves; [] disables. Use name plus value/end or points:[[seconds,value],...]. ctrl.* accepted. Inputs recorded locally.',
 items:{type:'object',additionalProperties:false,oneOf:[{required:['name','value']},{required:['name','points']}],properties:{points:{type:'array',minItems:1,maxItems:256,items:{type:'array',minItems:2,maxItems:2,items:{type:'number'}}},name:{type:'string',maxLength:96},value:{type:'number',minimum:-1e6,maximum:1e6},end:{type:'number',minimum:-1e6,maximum:1e6}}}}},additionalProperties:false}};
export async function callYsm(name,args,inbox){

 try {
  if(name===inboxTool.name){

    if(recovering)throw Error('YSM recovery busy');
    recovering=true;
    try{return {content:[{type:'text',text:JSON.stringify(await operate(inbox,args))}]};}
    finally{recovering=false;}
  }
  if(!args||typeof args.data!=='string'||args.data.length>44739244||!args.data.length||Buffer.from(args.data,'base64').toString('base64')!==args.data)throw Error('Expected valid base64 YSM data, max 32 MiB');
  const fields=name==='mc_ysm_recover'?['data','texture','output','model_index']:['data','texture'];
  if(args.output!==undefined&&!['full','model','summary'].includes(args.output))throw Error('Invalid YSM output');
  if(args.model_index!==undefined&&(args.output!=='model'||!Number.isSafeInteger(args.model_index)||args.model_index<0))throw Error('model_index requires model output and a nonnegative integer');
  if(Object.keys(args).some(k=>!fields.includes(k))||(args.texture!==undefined&&(typeof args.texture!=='string'||args.texture.length>512)))throw Error('Invalid YSM arguments');
  const bytes=Buffer.from(args.data,'base64');
  let result;
  if(name==='mc_ysm_inspect')result=identifyYsm(bytes);
  else {if(recovering)throw Error('YSM recovery busy; wait for the current conversion');recovering=true;try{result=await recoverYsm(bytes,{texture:args.texture});}finally{recovering=false;}}
  if(name==='mc_ysm_recover'&&args.output&&args.output!=='full'){
    const report={...result.report,sourceAssetsPreserved:false,assetsOmitted:result.assets.length};
    if(args.output==='summary')result={report};
    else{
      const selected=result.models[args.model_index??0];
      if(!selected)throw Error('Model index outside recovered model list');
      result={...selected,report};
    }
  }
  return {content:[{type:'text',text:JSON.stringify(result)}]};
 }catch(e){return {isError:true,content:[{type:'text',text:e.message}]};}
}
function brief(s){
 const {output,open,models,driveMode,verifiedSource,lossless,issues}=s;
 const physics=s.physics.reduce((a,p)=>{
  a.source+=p.baked;a.external+=p.drive?.baked??0;
  a.missing+=p.detected-p.baked-(p.drive?.baked??0);return a;
 },{source:0,external:0,missing:0});
 return {output,open,...(s.playback?{play:s.playback.file,drive:s.playback.drive,driveClips:s.playback.driveClips,catalog:s.playback.catalog,playClips:s.playback.clips,playVolumes:s.playback.volumes}:{}),...(s.editing?{full:s.editing.full,editIndex:s.editing.index,volumes:s.editing.volumes,deferred:s.editing.deferred}:{}),models,driveMode,verifiedSource,lossless,issues,physics,report:'recovery-report.json'};
}

async function readPage(inbox,request){
 if(!inbox||!request||Array.isArray(request)||typeof request!=='object'||Object.keys(request).some(k=>!['output','section','offset','limit','clip'].includes(k)))
   throw Error('Invalid page selection');
 const {output,section='issues',offset=0,limit=10,clip}=request;
 if(typeof output!=='string'||!/^([^<>:"/\\|?*\x00-\x1f]{1,64})-export-[\w-]{6}$/.test(output)||
    !['issues','physics','entries','clips','play'].includes(section)||
    clip!==undefined&&(!['clips','play'].includes(section)||typeof clip!=='string'||!clip.length||clip.length>256)||!Number.isSafeInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>50)
   throw Error('Expected single-export directory and a page of 1–50 rows');
 const root=resolve(inbox),dir=join(root,output),file=join(dir,'recovery-report.json');
 if(!(await lstat(root)).isDirectory()||!(await lstat(dir)).isDirectory())throw Error('Not an export directory');
 const st=await lstat(file);
 if(!st.isFile()||st.size>64*1024*1024)throw Error('Invalid report');
 const r=JSON.parse(await readFile(file,'utf8'));
 if(!r.sourceRoundTrip||r.archiveField!=='ysm_archive'||!Array.isArray(r.manifest))throw Error('Invalid recovery report');
 let data;
 if(section==='clips'||section==='play'){
   data=[];
   const play=section==='play',kind=play?'play':'edit',name=kind+'-index.json';
   if(play?r.playback?.index:r.editing){
    const entry=r.manifest.find(f=>f.path===name),p=join(dir,name);
    const st=await lstat(p);
    if(!entry||!st.isFile()||st.size>32*1024*1024||st.size!==entry.bytes||await hashFile(p)!==entry.sha256)
     throw Error('Invalid '+kind+' index');
    const index=JSON.parse(await readFile(p,'utf8'));
    const matches=c=>clip===undefined||c.name===clip||c.uuid===clip||play&&c.title===clip;
    data=play?index.clips.filter(matches)
     .map(({index,name,uuid,title,file,keys,unresolved,skippedDrive,events,reason,estimateKeys,signal,linkedScales,layers})=>
       ({index,name,uuid,title,file,keys,unresolved,skippedDrive,events,reason,signal,linkedScales,layers,...(estimateKeys?{drive:'DRIVE.bbmodel',estimateKeys}:{})})):
     index.models.flatMap(m=>m.clips.filter(matches)
      .map(c=>({model:m.full,index:c.index,name:c.name,uuid:c.uuid,file:c.file,keys:c.keys})));
   }
 }else data=section==='physics'?r.physics.flatMap(p=>(p.drive??p).failures.map(f=>({model:p.model,...f}))):r[section];
 const rows=data.slice(offset,offset+limit).map(r=>{
  const t=JSON.stringify(r);
  return t.length<=768?r:{truncated:true,preview:t.slice(0,768)};
 });
 return {section,total:data.length,rows,next:offset+limit<data.length?offset+limit:null};
}

async function operate(inbox,args){
 if(!args||Array.isArray(args)||typeof args!=='object'||Object.keys(args).some(k=>!['file','variables','detail','batch','workers','resume','page','compare'].includes(k))||
  (args.file!==undefined&&typeof args.file!=='string')||!['brief','full',undefined].includes(args.detail))throw Error('Invalid export arguments');
 if(args.compare!==undefined){
  if(Object.keys(args).length!==1)throw Error('Comparison cannot be combined with export');
  const {compareInbox}=await import('../src/converters/ysm/compare.mjs');
  return compareInbox(inbox,args.compare);
 }
 if(args.page!==undefined){
  if(Object.keys(args).length!==1)throw Error('A report page cannot be combined with an export');
  return readPage(inbox,args.page);
 }
 if(args.batch===true){
  if(args.file!==undefined||!inbox)throw Error('Batch requires an inbox and no filename');
  const {exportBatch}=await import('../src/converters/ysm/batch.mjs');
  const {items,report,...stats}=await exportBatch(inbox,inbox,args);
  const limit=args.detail==='full'?32:3;
  return {...stats,report:relative(inbox,report),examples:items.slice(0,limit).map(r=>({name:r.name,status:r.status,open:r.open,play:r.play,drive:r.drive,catalog:r.catalog,
   output:r.output?relative(inbox,r.output):undefined})),omitted:Math.max(0,items.length-limit)};
 }
 if((args.batch!==undefined&&args.batch!==false)||args.workers!==undefined||args.resume!==undefined)throw Error('Invalid batch options');
 const result=await exportInbox(inbox,args.file,args.variables);
 return args.detail==='full'?result:brief(result);
}
