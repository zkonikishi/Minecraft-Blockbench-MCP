// After npm test: node tests/bench-build.mjs <runtime.mjs> [js-tiktoken/dist/index.js]
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {installBuildHost,bitmapHost} from './build-host.mjs';
const url=file=>pathToFileURL(resolve(file)).href;
const {createRuntime}=await import(url(process.argv[2]));
const enc=process.argv[3]?(await import(url(process.argv[3]))).getEncoding('o200k_base'):null;
const paint=process.argv.includes('--paint');
const atlas=paint||process.argv.includes('--atlas');
const ops=Array.from({length:atlas?40:47},(_,i)=>({kind:'cube',name:'p'+i,parent:'body',from:[i,2,0],to:[i+1,3,1]}));
if(!atlas)ops.push({kind:'edit',name:'rim',by:[0,-1,0]});
const runtime=createRuntime();
async function run(batched){
  const host=installBuildHost(globalThis);
  const sheet=paint?bitmapHost(globalThis):null;
  try{
    const calls=batched?[ops]:ops.map(o=>[o]),texts=[];
    const start=performance.now();
    for(const list of calls){
      const args={ops:list,commit:true,...(atlas?{atlas:{texture:'skin',...(paint?{paint:{material:'stone',seed:10}}:{})}}:{})};
      const out=await runtime.call('mc_build_batch',args);
      assert(!out.isError,out.content[0].text.slice(0,150));
      texts.push(JSON.stringify(args),out.content[0].text);
    }
    const ms=performance.now()-start;
    assert.equal(host.calls.finish,calls.length);
    return {ms,texts,model:host.model(),pixels:sheet?.pixels,updates:sheet?.stats.updates,compiles:host.calls.compile,undo:host.calls.finish};
  }finally{host.restore();}
}
const series=[[],[]],stats=[];
for(let i=0;i<13;i++){
  const results=[];
  for(const idx of [i%2,1-i%2]){
    const result=await run(idx===1);
    results[idx]=result;
    if(i>=3)series[idx].push(result.ms);
    if(i===12)stats[idx]={updates:result.updates,undo:result.undo,compiles:result.compiles,
      bytes:result.texts.reduce((sum,t)=>sum+Buffer.byteLength(t),0),
      tokens:enc?result.texts.reduce((sum,t)=>sum+enc.encode(t).length,0):undefined};
  }
  assert.deepEqual(results[0].model,results[1].model);
  if(paint){
    assert.deepEqual(results[0].pixels,results[1].pixels);
    assert.equal(results[0].pixels.filter((n,i)=>i%4===3&&n===255).length,240);
  }
}
for(const [i,times] of series.entries()){
  times.sort((x,y)=>x-y);
  stats[i].medianMs=+((times[4]+times[5])/2).toFixed(3);
}
console.log(JSON.stringify({node:process.version,atlas,samePixels:paint||undefined,operations:ops.length,warmup:3,iterations:10,
  encoding:enc?'o200k_base':null,single:stats[0],batch:stats[1],sameGeometry:true}));
