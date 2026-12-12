// Local CLI only. Never open a model path supplied by a recording.
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,mkdtemp,readdir,readFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {compareRecording,validateRecording,writeComparison} from '../src/converters/ysm/compare.mjs';

const MiB=1024*1024;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const parse=bytes=>JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
const isReference=name=>/\.reference\.json$/i.test(name);
const message=error=>(error instanceof SyntaxError?'Invalid JSON':String(error.message)).replace(/[\x00-\x1f]/g,' ').slice(0,300);

async function directory(path){
 if(!(await lstat(path)).isDirectory())throw Error('Expected a local directory: '+path);
}
async function size(file,max){
 const st=await lstat(file);
 if(!st.isFile()||st.size>max)throw Error('Expected a regular file within size limits');
 return st.size;
}

// Stream candidate hashes. Parse only a matching model and reuse that parse for
// all clips / versions of the same project. Check the exact bytes again before use.
async function* candidates(root){
 const dirs=(await readdir(root,{withFileTypes:true}))
  .filter(d=>d.isDirectory()&&/-export-[\w-]{6}$/i.test(d.name))
  .map(d=>d.name).sort();
 if(dirs.length>256)throw Error('Use at most 256 export folders at a time');
 let budget=8192*MiB;
 for(const dir of ['',...dirs]){
  const folder=join(root,dir),file=join(folder,'OPEN.bbmodel');
  await directory(folder);
  try{budget-=await size(file,512*MiB);}
  catch(e){if(e.code==='ENOENT')continue;throw e;}
  if(budget<0)throw Error('Limit the input folder to 8 GiB of OPEN.bbmodel files');
  const digest=createHash('sha256');
  for await(const chunk of createReadStream(file))digest.update(chunk);
  yield {file,dir:dir||'.',hash:digest.digest('hex')};
 }
}

async function compareGroup({file,dir,hash},group){
 await size(file,512*MiB);
 const data=await readFile(file);
 if(sha(data)!==hash)throw Error('Model changed while reading; repeat the check');
 const model=parse(data);
 for(const {ref,row} of group){
  try{
   const result=compareRecording(model,ref,hash);
   row.export=dir;
   row.result={...result,referenceSHA256:row.referenceSHA256};
   row.status=result.matched?'matched':'different';
  }catch(e){row.error=message(e);}
 }
}

// "game" is a declaration by the person supplying the data, not attestation.
// A zero-event assertion and a texture hash alone do not measure gameplay.
export async function checkGame(input,exportRoot,reportRoot){
 input=resolve(input);
 const st=await lstat(input);
 const inbox=st.isDirectory()?input:dirname(input);
 await directory(inbox);
 const root=exportRoot?resolve(exportRoot):inbox;
 const output=reportRoot?resolve(reportRoot):inbox;
 await directory(root);await directory(output);
 if(!st.isDirectory()&&(!st.isFile()||!isReference(basename(input))))throw Error('Supply a *.reference.json file or its folder');
 const names=st.isDirectory()?(await readdir(inbox)).filter(isReference).sort():[basename(input)];
 if(!names.length||names.length>128)throw Error('Supply 1–128 *.reference.json recordings / 请选择含有实测文件的目录');
 const groups=new Map(),rows=[];
 let budget=64*MiB;
 for(const name of names){
  const row={name,status:'invalid'};
  rows.push(row);
  try{
   const file=join(inbox,name);
   const length=await size(file,16*MiB);
   if(length>budget)throw Error('Recordings exceed 64 MiB per batch');
   budget-=length;
   const bytes=await readFile(file);
   row.referenceSHA256=sha(bytes);
   const ref=parse(bytes);
   if(ref?.source!=='game')throw Error('Game recording required; editor / fixture data is not accepted');
   validateRecording(ref);
   if(!ref.frames?.length&&!ref.events?.length)throw Error('Supply measured poses or non-empty events, not just textures or an empty timeline');
   if([ref.version,ref.loader,ref.modVersion].some(s=>/^(?:n\/?a|unknown|none|null|undefined|待填|未知|-+)$/i.test(s.trim())))
    throw Error('Fill in the game, loader and mod versions');
   Object.assign(row,{modelSHA256:ref.modelSHA256,clip:ref.clip,version:ref.version,loader:ref.loader,modVersion:ref.modVersion});
   if(!groups.has(ref.modelSHA256))groups.set(ref.modelSHA256,[]);
   groups.get(ref.modelSHA256).push({row,ref});
  }catch(e){row.error=message(e);}
 }
 if(groups.size)for await(const candidate of candidates(root)){
  const group=groups.get(candidate.hash);
  if(!group)continue;
  try{await compareGroup(candidate,group);}
  catch(e){for(const {row} of group)row.error=message(e);}
  groups.delete(candidate.hash);
  if(!groups.size)break;
 }
 for(const group of groups.values())for(const {row} of group)
  row.error='Missing matching OPEN.bbmodel; use the original export, not a saved copy or EDIT volume';
 const folder=await mkdtemp(join(output,'game-check-'));
 const counts={matched:0,different:0,invalid:0};
 for(const [i,row] of rows.entries()){
  counts[row.status]++;
  if(!row.result)continue;
  const r=row.result;
  row.report=String(i+1).padStart(3,'0')+'.compare.json';
  await writeComparison(join(folder,row.report),r);
  Object.assign(row,{pose:r.pose,events:r.events,textures:r.textures,counts:r.counts,failures:r.failures});
  delete row.result;
 }
 const summary={schema:1,source:'game',runtimeVerified:false,scope:'Only the supplied samples. Source is declared, not independently verified.',counts,rows};
 await writeComparison(join(folder,'summary.json'),summary);
 return {folder,...summary,exitCode:counts.invalid?1:counts.different?2:0};
}
