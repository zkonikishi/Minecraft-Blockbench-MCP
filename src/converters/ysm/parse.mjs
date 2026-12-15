import fs from 'node:fs';
import vm from 'node:vm';
import {randomFillSync} from 'node:crypto';
// Pinned trusted parser. Only its virtual filesystem receives model input.
const base=new URL('../../../vendor/ysmparser/',import.meta.url);
const compiled=new WebAssembly.Module(fs.readFileSync(new URL("YSMParser.wasm",base)));
export async function parse(workerData,format){
if(format!==undefined&&!['v1','v2','v3'].includes(format))throw Error('Invalid YSM output format');
let context;let stage="init";
try {
 context=vm.createContext({console:{log(){},error(){}},WebAssembly,TextDecoder,TextEncoder,setTimeout,clearTimeout,performance,URL,crypto:{getRandomValues:array=>randomFillSync(array)}});
 vm.runInContext(fs.readFileSync(new URL('YSMParser.js',base),'utf8'),context,{timeout:10000});
 // The pinned web build does not consume Module.wasmBinary. Instantiate the
 // trusted local bytes explicitly, without fetch or access to the host filesystem.
 const m=await context.YSMParserModule({noInitialRun:true,instantiateWasm(imports,receive){
  const instance=new WebAssembly.Instance(compiled,imports);
  receive(instance);return instance.exports;
 }});
 const F=m.FS;F.mkdir('/input');F.mkdir('/output');F.writeFile('/input/model.ysm',new Uint8Array(workerData));
 stage=format?'write '+format:'parse';
 const args=['-i','/input','-o','/output','-q'];
 if(format)args.push('--output-format',format);
 const code=m.callMain(args);
 if(format){
  // Upstream can return zero even when the individual conversion failed.
  const path='/output/model.ysm';
  if(code||!F.readdir('/output').includes('model.ysm'))throw Error('Writer did not produce a compatible YSM');
  const size=F.stat(path).size;
  if(!size||size>32*1024*1024)throw Error('Repacked YSM exceeds size limit');
  return F.readFile(path);
 }
 const files=[];let total=0;
 function walk(dir){for(const name of F.readdir(dir).filter(n=>n!=='.'&&n!=='..')){const path=dir+'/'+name,stat=F.stat(path);if(F.isDir(stat.mode))walk(path);else{total+=stat.size;if(total>128*1024*1024||files.length>=2048)throw Error('Extracted assets exceed limit');files.push({path:path.slice('/output/model/'.length),data:Buffer.from(F.readFile(path)).toString('base64')});}}}
 stage='read output';walk('/output');if(code||!files.length)throw Error(`Parser failed (${code}); unsupported or malformed YSM`);
 return files;
}catch(e){throw Error(stage+': '+String(e.message||JSON.stringify(e)));}
}
