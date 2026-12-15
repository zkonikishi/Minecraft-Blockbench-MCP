import {join,basename,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {fork} from 'node:child_process';
import {readFile,readdir,lstat,mkdir,writeFile} from 'node:fs/promises';
import {validateInputs} from './physics.mjs';
import {verifyExport,hashFile} from './export.mjs';
const version=JSON.parse(await readFile(new URL('../../../package.json',import.meta.url),'utf8')).version;
const digest=data=>createHash('sha256').update(data).digest('hex');

async function directory(path,create=false){
 if(create)try{await mkdir(path);}catch(e){if(e.code!=='EEXIST')throw e;}
 if(!(await lstat(path)).isDirectory())throw Error('A real directory is required');
 return resolve(path);
}

// Each converter runs in an isolated V8 heap. Bound concurrency even when
// workers hit their maximum heap simultaneously. Only this child is managed.
function convert(file,parent,variables){
 return new Promise((resolve,reject)=>{
  const child=fork(new URL('./batch-job.mjs',import.meta.url),[],{execArgv:['--max-old-space-size=6144'],silent:true,windowsHide:true});
  child.stdout.resume();child.stderr.resume();
  let result;
  const timer=setTimeout(()=>{child.kill();reject(Error('Batch item timed out'));},600000);
  child.once('message',data=>{result=data;});
  child.once('error',e=>{clearTimeout(timer);reject(e);});
  child.once('exit',code=>{
   clearTimeout(timer);
   if(code!==0||!result?.ok)reject(Error(result?.error??'Converter did not finish'));
   else resolve(result);
  });
  child.send({file,parent,variables});
 });
}

async function findCached(root,key,hash){
 const names=(await readdir(root,{withFileTypes:true})).filter(d=>d.isDirectory()&&d.name.startsWith('item-')).slice(-64);
 for(const item of names.reverse()){
  const dir=join(root,item.name);
  try{
   const marker=join(dir,'completed.json');
   const st=await lstat(marker);
   if(!st.isFile()||st.size>2048)continue;
   const info=JSON.parse(await readFile(marker,'utf8'));
   if(info.key!==key||!/^[^/\\:]+-export-[\w-]{6}$/.test(info.output))continue;
   const output=await directory(join(dir,info.output));
   const report=join(output,'recovery-report.json');
   if(!(await lstat(report)).isFile()||await hashFile(report)!==info.report)continue;
   // Never reuse a directory whose contents were edited after conversion.
   const {open,play,drive,catalog}=await verifyExport(output,hash);
   return {output,open,play,drive,catalog};
  }catch{ /* Interrupted, stale or modified: start a new generation. */ }
 }
}

export async function exportBatch(folder,parent,{variables,workers=1,resume=true,signal,progress}={}){
 if(![1,2].includes(workers)||typeof resume!=='boolean')throw Error('Invalid batch options');
 validateInputs(variables);
 const src=await directory(folder),out=await directory(parent);
 const files=(await readdir(src,{withFileTypes:true})).filter(f=>f.isFile()&&/\.ysm$/i.test(f.name))
   .map(f=>f.name).sort();
 if(!files.length||files.length>256)throw Error('Batch expects 1–256 regular .ysm files');
 const base=await directory(join(out,'YSM-Batch'),true);
 const jobs=Array(files.length);
 let cursor=0;
 async function next(){
  while(!signal?.aborted&&cursor<files.length){
   const index=cursor++,name=files[index],file=join(src,name);
   const start=performance.now();
   let job;
   try{
    const st=await lstat(file);
    if(!st.isFile()||st.size<1||st.size>33554432)throw Error('Expected 1 byte to 32 MiB');
    const hash=await hashFile(file);
    const key=digest(JSON.stringify([version,'volume-1-play-5',name,hash,variables??null]));
    const root=await directory(join(base,key),true);
    const previous=resume?await findCached(root,key,hash):null;
    const cached=!!previous;
    let {output,open,play,drive,catalog}=previous??{};
    if(!cached){
     const result=await convert(file,root,variables);
     output=result.output;open=result.open;play=result.play;drive=result.drive;catalog=result.catalog;
     if(result.hash!==hash)throw Error('Input changed during conversion');
     await writeFile(join(result.item,'completed.json'),JSON.stringify({key,output:basename(output),
       report:await hashFile(join(output,'recovery-report.json'))}),{flag:'wx'});
    }
    job={name,status:cached?'cached':'converted',output,open,play,drive,catalog,sha256:hash};
   }catch(e){job={name,status:'failed',error:String(e.message).slice(0,256)};}
   job.ms=Math.round(performance.now()-start);
   jobs[index]=job;
   progress?.(job);
  }
 }
 await Promise.all(Array.from({length:Math.min(workers,files.length)},next));
 const items=jobs.filter(Boolean);
 const count=status=>items.filter(j=>j.status===status).length;
 const result={version,total:files.length,converted:count('converted'),cached:count('cached'),failed:count('failed'),
  pending:files.length-items.length,items};
 const report=join(base,'summary-'+crypto.randomUUID()+'.json');
 await writeFile(report,JSON.stringify(result,null,2),{flag:'wx'});
 return {...result,report};
}
