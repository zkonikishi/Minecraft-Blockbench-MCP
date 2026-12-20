// Compare the same 384 distinct cube edits, using the same isolated host fixture.
// Default: 2.1 four transactions vs one. For 2.2+, pass both runtimes
// and --paired to keep grouped inputs and the Undo count identical.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {strict as assert} from 'node:assert';
import {installBuildHost} from './build-host.mjs';
if(!process.argv[2])throw Error('Expected path to baseline runtime.mjs from the baseline release');
const load=path=>import(pathToFileURL(resolve(path)));
const baseline=await load(process.argv[2]),current=await load(process.argv[3]??'.test-output/runtime.mjs');
const paired=process.argv.includes('--paired');
const chunks=Array.from({length:4},(_,j)=>Array.from({length:96},(_,i)=>({
  kind:'edit',name:'part'+(j*96+i),by:[0,1,0]
})));
async function run(runtime,grouped){
  const r=runtime.createRuntime(),host=installBuildHost(globalThis);
  try{
    for(let i=0;i<500;i++)new host.Cube({name:'part'+i,from:[i,0,0],to:[i+1,1,1]}).init().addTo(host.body);
    const before=performance.now();
    for(const args of grouped?[{chunks}]:chunks.map(ops=>({ops}))){
      const result=await r.call('mc_build_batch',{...args,commit:true});
      if(result.isError)throw Error(result.content[0].text);
    }
    const ms=performance.now()-before;
    assert.equal(host.calls.finish,grouped?1:4);
    const saved=host.model();
    for(const [i,c] of saved.elements.slice(1).entries())assert.equal(c.from[1],i<384?1:0);
    return {ms,saved};
  }finally{host.restore();}
}
const times=[[],[]];
for(let i=0;i<16;i++){
  const values=[];
  for(const mode of i%2?[1,0]:[0,1]){
    const {ms,saved}=await run(mode?current:baseline,paired||mode);
    if(i>=4)times[mode].push(ms);
    values.push(saved);
  }
  assert.deepEqual(values[0],values[1]);
}
const [oldMs,newMs]=times.map(t=>{t.sort((a,b)=>a-b);return (t[5]+t[6])/2;});
console.log(JSON.stringify({fixture:paired?'501 cubes, 384 edits, one transaction on both versions':'500 cubes + 1 base cube, 384 edits; 4 transactions vs 1',samples:12,
  baselineMedianMs:oldMs,groupedMedianMs:newMs,throughputGainPercent:100*(oldMs/newMs-1),editorVerified:false}));
