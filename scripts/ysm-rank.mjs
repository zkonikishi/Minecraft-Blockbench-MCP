import {readdir,readFile,stat,open,lstat} from 'node:fs/promises';
import {join,relative,resolve} from 'node:path';
import {fork} from 'node:child_process';
import {identifyYsm} from '../src/converters/ysm/index.mjs';
import {byEffects} from '../src/converters/ysm/metrics.mjs';
const [source,dest,jobs='2']=process.argv.slice(2);
if(!source||!dest||!/^[1-4]$/.test(jobs))throw Error('Usage: node scripts/ysm-rank.mjs DIRECTORY NEW_REPORT.json [1-4]');
const root=resolve(source),queue=[],results=[],cache=new Map();
async function visit(dir){
  for(const f of await readdir(dir,{withFileTypes:true})){
    if(f.isSymbolicLink())continue;
    const p=join(dir,f.name);
    if(f.isDirectory())await visit(p);
    else if(f.isFile()&&/\.ysm$/i.test(f.name))queue.push(p);
  }
}
if((await lstat(root)).isSymbolicLink())throw Error('Choose a real directory');
await visit(root);
if(!queue.length)throw Error('No YSM files');
const output=await open(dest,'wx');
const checkpoint=await open(dest+'.jsonl','wx');
function lane(){
  let child,uses=0;
  function stop(){if(child?.connected)child.disconnect();child=null;}
  async function run(data){
    if(!child?.connected||uses>=64){
      stop();
      child=fork(new URL('./ysm-rank-child.mjs',import.meta.url),[],{
        execArgv:['--max-old-space-size=512'],serialization:'advanced',silent:true,windowsHide:true
      });
      child.stderr.resume();child.stdout.resume();uses=0;
    }
    const proc=child;uses++;
    return new Promise((done,fail)=>{
      const watchdog=setTimeout(()=>proc.kill(),45000);
      function clear(){
        clearTimeout(watchdog);
        proc.off('exit',exit);proc.off('error',error);proc.off('message',message);
      }
      function exit(code){error(Error('Parser exited: '+code));}
      function error(err){clear();stop();fail(err);}
      function message(r){clear();r.error?fail(Error(r.error)):done(r);}
      proc.once('error',error);proc.once('exit',exit);proc.once('message',message);
      proc.send(data);
    });
  }
  return {run,stop};
}
const total=queue.length;
console.log('Files:',total);
async function worker(){
  const {run,stop}=lane();
  try{while(queue.length){
    const p=queue.pop(),row={file:relative(root,p)};
    try{
      if((await stat(p)).size>33554432)throw Error('Input exceeds 32 MiB');
      const data=await readFile(p),id=identifyYsm(data);
      if(!id.sha256)throw Error('Short input');
      Object.assign(row,id);
      if(!cache.has(id.sha256))cache.set(id.sha256,run(data).catch(e=>{
        if(!e.message.startsWith('Parser exited:'))throw e;
        return run(data);
      }));
      Object.assign(row,await cache.get(id.sha256));
    }catch(e){row.error=String(e.message).slice(0,200);}
    results.push(row);await checkpoint.appendFile(JSON.stringify(row)+'\n');
    if(results.length%200===0)console.log(results.length+'/'+total,'unique',cache.size);
  }}finally{stop();}
}
try{
  await Promise.all(Array.from({length:Number(jobs)},worker));
  const errors=results.filter(r=>r.error);
  const ranked=results.filter(r=>!r.error).sort(byEffects);
  const summary={total,unique:cache.size,errors:errors.length,unreadable:ranked.filter(r=>r.unreadable).length};
  await output.writeFile(JSON.stringify({summary,ranked,errors},null,2));
  console.log(JSON.stringify({summary,top:ranked[0]}));
  if(!ranked.length)process.exitCode=1;
}finally{await checkpoint.close();await output.close();}
