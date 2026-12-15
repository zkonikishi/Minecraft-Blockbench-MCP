import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {convertAssets} from './model.mjs';
const provenance=JSON.parse(readFileSync(new URL('../../../vendor/ysmparser/provenance.json',import.meta.url),'utf8'));
export function identifyYsm(bytes){
 const b=Buffer.from(bytes);if(b.length<8)return {supported:false,format:'unknown'};
 const magic=b.subarray(0,4).toString('hex');
 const version=b.readUInt32BE(4);
 return {format:magic==='59534750'?'YSGP':b.subarray(0,7).toString('hex')==='efbbbf59534750'?'BOM-v3':'unknown',containerVersion:magic==='59534750'?version:null,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')};
}
async function runParser(bytes,format){
 const b=Buffer.from(bytes);if(!b.length||b.length>32*1024*1024)throw Error('YSM input must be 1 byte to 32 MiB');
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./worker.mjs',import.meta.url),{workerData:{bytes:b,format},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:256}});
  const timer=setTimeout(()=>{void worker.terminate();reject(Error('YSM parser exceeded 30 second limit'));},30000);
  const finish=(err,result)=>{clearTimeout(timer);err?reject(err):resolve(result);};
  worker.once('message',m=>finish(m.error?Error(m.error):null,m.files));worker.once('error',e=>finish(e));worker.once('exit',code=>{if(code)finish(Error(`Parser worker exited ${code}`));});
 });
}

export async function extractYsm(bytes){
 const files=await runParser(bytes);
 for(const f of files)if(!f.path||f.path.split('/').some(part=>!part||part==='..'||part==='.')||f.path.startsWith('/')||/[\\:\x00]/.test(f.path))throw Error('Unsafe extracted asset path');
 return files;
}
// Opt-in container conversion only. Do not infer any edits from a BBModel.
export async function repackYsm(bytes,format){
 if(!['v1','v2','v3'].includes(format))throw Error('Expected v1, v2 or v3');
 const input=Buffer.from(bytes);
 const before=await extractYsm(input);
 const output=Buffer.from(await runParser(input,format));
 const header=identifyYsm(output);
 if(format==='v3'?header.format!=='BOM-v3':header.containerVersion!==Number(format[1]))throw Error('Unexpected writer output format');
 const after=await extractYsm(output);
 const expected=new Map(before.map(f=>[f.path,f.data]));
 if(before.length!==after.length||expected.size!==before.length||
    after.some(f=>expected.get(f.path)!==f.data||!expected.delete(f.path))||expected.size){
  throw Error('Repack refused: extracted paths or contents changed');
 }
 return output;
}
export async function recoverYsm(bytes,{texture,measure=false}={}){
 const b=Buffer.from(bytes);
 const files=await extractYsm(b);
 const result=convertAssets(files,{texture,measure});
 return {...result,assets:files,report:{...result.report,input:identifyYsm(b),parser:`OpenYSM/YSMParser ${provenance.version}`,clientVerified:false,lossless:false}};
}
