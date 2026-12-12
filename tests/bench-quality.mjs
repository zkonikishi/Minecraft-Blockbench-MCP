// node tests/bench-quality.mjs <baseline runtime.mjs> [candidate runtime.mjs]
// Compare the same inputs and verify identical default API responses before timing.
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const runtimes=[];
for(const file of process.argv.slice(2)){
  const {createRuntime}=await import(pathToFileURL(resolve(file)));
  runtimes.push(createRuntime());
}
assert(runtimes.length);
const rows=[];
async function measure(workload,tool,args){
  const run=async r=>{
    const result=await r.call(tool,args);
    assert(!result.isError,result.content[0].text.slice(0,150));
    return result.content[0].text;
  };
  const expected=await run(runtimes[0]);
  for(const r of runtimes)assert.equal(await run(r),expected);
  const samples=runtimes.map(()=>[]);
  for(let k=0;k<20;k++){
    for(let i=0;i<runtimes.length;i++){
      const index=(i+k)%runtimes.length,start=performance.now();
      const out=await run(runtimes[index]);
      const duration=performance.now()-start;
      assert.equal(out,expected);
      if(k>=5)samples[index].push(duration);
    }
  }
  rows.push({workload,medianMs:samples.map(values=>Number(values.sort((a,b)=>a-b)[7].toFixed(3)))});
}
for(const count of [1,256]){
  const textures=Array.from({length:count},(_,i)=>({uuid:'tex-'+i,id:''+i,width:64,height:64}));
  const elements=Array.from({length:1500},(_,i)=>({uuid:'cube-'+i,type:'cube',from:[i,0,0],to:[i+1,1,1],
    faces:Object.fromEntries(['north','south','east','west','up','down'].map(dir=>[dir,{texture:count===1?0:'tex-'+(i%count),uv:[0,0,1,1]}]))}));
  const model={meta:{model_format:'free'},name:'perf',resolution:{width:64,height:64},elements,textures,
    outliner:[{uuid:'b',name:'body',origin:[0,0,0],children:elements.map(e=>e.uuid)}],animations:[]};
  await measure('quality-'+count,'mc_quality_pass',{model});
  if(count>1)await measure('audit-'+count,'mc_audit_model',{model});
}
const part=(name,x)=>({name,uuid:name,mesh:{updateWorldMatrix(){},matrixWorld:{elements:[1,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1]},
  geometry:{attributes:{position:{count:25000,getX:i=>i%3,getY:i=>i%5,getZ:i=>i%7}}}}});
const foot=part('foot',0);
Object.assign(globalThis,{Project:{},Group:{all:[]},Outliner:{elements:[foot,part('body',1)]},
  Animation:{all:[{uuid:'walk',length:1}]},Timeline:{time:0,setTime(){}},Modes:{id:'edit',options:{edit:{select(){}}}}});
for(const r of runtimes)r.definitions.get('mc_preview_animation').execute=({time})=>{foot.mesh.matrixWorld.elements[12]=time;};
await measure('motion-50000x12','mc_visual_motion_review',{animation:'walk',times:Array.from({length:12},(_,i)=>i/11),pairs:[['foot','body']],feet:[{node:'foot',start:0,end:1}]});
console.log(JSON.stringify({node:process.version,warmup:5,iterations:15,rows}));
