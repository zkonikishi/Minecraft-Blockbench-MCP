import {createHash} from 'node:crypto';
import {lstat,readdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {compareFiles,writeComparison} from '../src/converters/ysm/compare.mjs';

async function bytes(file,limit){
 const st=await lstat(file);
 if(!st.isFile()||st.size>limit)throw Error('Unsupported file type or size');
 return readFile(file);
}
try{
 const argv=process.argv.slice(2);
 if(argv[0]==='--game'){
  if(argv.length<2||argv.length>4)throw Error('Usage: --game RECORDING_OR_FOLDER [EXPORT_ROOT [REPORT_ROOT]]');
  const {checkGame}=await import('./ysm-game-check.mjs');
  const {rows,counts,folder,exitCode}=await checkGame(...argv.slice(1));
  const labels={matched:'样本匹配',different:'存在差异',invalid:'无效输入'};
  for(const row of rows){
   const line=row.error??(row.clip+' | '+row.pose.measured+'/'+row.pose.requested+' positions | '+row.failures+' differences');
   console.log((labels[row.status]+' / '+row.status+' | '+row.name+' | '+line).replace(/[\x00-\x1f]/g,' '));
  }
  console.log('仅核对所提供的数据，不证明游戏表现完全一致。Supplied samples only.');
  console.log(JSON.stringify({folder,counts}));
  process.exitCode=exitCode;
 }else if(argv[0]==='--template'){
  const [,file,clip,names,out]=argv;
  if(argv.length!==5)throw Error('Usage: --template MODEL CLIP BONE[,BONE] NEW.reference.json');
  const data=await bytes(file,512*1024*1024);
  const animations=JSON.parse(data.toString('utf8').replace(/^\uFEFF/,'')).animations??[];
  const clips=animations.filter(a=>a.name===clip||a.uuid===clip);
  if(clips.length!==1)throw Error('Select a unique animation');
  const length=clips[0].length;
  if(!(Number.isFinite(length)&&length>0))throw Error('Template needs an animation with a known duration');
  const bones=names.split(',').map(bone=>({bone,position:null}));
  const frames=Array.from({length:9},(_,i)=>({time:i*length/8,bones}));
  await writeFile(out,JSON.stringify({schema:1,source:'game',version:null,loader:null,modVersion:null,
    modelSHA256:createHash('sha256').update(data).digest('hex'),coordinates:'editor-model-units',
    clip,frames},null,2),{flag:'wx'});
  console.log('Fill in versions and measured positions before comparing: '+out);
 }else if(argv[0]==='--matrix'){
  const [,dir,out]=argv;
  if(argv.length!==3||!(await lstat(dir)).isDirectory())throw Error('Usage: --matrix REPORT_DIR NEW.json');
  const files=(await readdir(dir,{withFileTypes:true})).filter(v=>v.isFile()&&/\.compare\.json$/i.test(v.name));
  if(!files.length||files.length>1024)throw Error('Supply 1–1024 .compare.json reports');
  const rows=[];
  for(const f of files){
   const r=JSON.parse((await bytes(join(dir,f.name),2*1024*1024)).toString('utf8'));
   if(r.schema!==1||typeof r.matched!=='boolean'||!r.modelSHA256||!r.pose||!r.version||r.runtimeVerified!==false)
    throw Error('Unsupported comparison report: '+f.name);
   rows.push({name:f.name,source:r.source,version:r.version,loader:r.loader,modVersion:r.modVersion,clip:r.clip,
    hash:r.modelSHA256,measured:r.pose.measured,poseMax:r.pose.max,events:r.events?.matched??null,
    failures:r.failures,matched:r.matched});
  }
  rows.sort((a,b)=>a.name.localeCompare(b.name));
  await writeComparison(out,{rows,scope:'per recording, not a general compatibility guarantee'});
  console.log('Indexed '+rows.length+' recordings');
 }else{
  const [model,source,out]=argv;
  if(argv.length!==3)throw Error('Usage: node scripts/ysm-compare.mjs MODEL REFERENCE.json NEW.compare.json');
  const result=await compareFiles(model,source);
  await writeComparison(out,result);
  console.log(JSON.stringify({out,matched:result.matched,pose:result.pose,counts:result.counts}));
  if(!result.matched)process.exitCode=2;
 }
}catch(error){console.error(error.message);process.exitCode=1;}
