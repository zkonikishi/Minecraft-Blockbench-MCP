// Usage: node tests/bench-context.mjs <runtime.mjs> [js-tiktoken/dist/index.js]
// Synthetic native codec, no real editor or filesystem model access.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const url=path=>pathToFileURL(resolve(path)).href;
const {createRuntime}=await import(url(process.argv[2]));
const enc=process.argv[3]?(await import(url(process.argv[3]))).getEncoding('o200k_base'):null;
const size=t=>({bytes:Buffer.byteLength(t),tokens:enc?.encode(t).length});
const median=arr=>arr.slice().sort((l,r)=>l-r)[Math.floor(arr.length/2)];
const r=createRuntime();
const model={name:'demo',meta:{model_format:'free'},resolution:{width:16,height:16},textures:[{uuid:'texture'}],animations:[],
  elements:Array.from({length:1500},(_,i)=>({type:'cube',name:'box_'+i,uuid:'part-'+i,
    from:[i,0,0],to:[i+1,1,1],faces:{north:{texture:0,uv:[0,0,1,1]}}}))};
model.outliner=[{uuid:'body',name:'body',children:model.elements.map(e=>e.uuid)}];
globalThis.Project={name:model.name};
globalThis.Codecs={project:{compile(){return model;}}};
const call=async(args,name='mc_context')=>{
  const start=performance.now(),res=await r.call(name,args),ms=performance.now()-start;
  assert(!res.isError,res.content[0].text.slice(0,100));
  const text=res.content[0].text;
  return {ms,text,value:JSON.parse(text)};
};
const times={initial:[],same:[],one:[]},cost={initial:[],same:[],one:[]};
for(let i=0;i<18;i++){
  const initial=await call({limit:0}),since=initial.value.revision;
  const same=await call({since});assert.equal(same.value.changes,0);
  model.elements[749].from[1]=i%2?.1:.2;
  const one=await call({since});assert.equal(one.value.changes,1);assert.equal(one.value.items[0].id,'part-749');
  if(i>=3)for(const [key,v] of Object.entries({initial,same,one})){
    times[key].push(v.ms);cost[key].push(size(v.text));
  }
}
const full=await call({},'mc_export_bbmodel');
const rows={};
for(const key in times)rows[key]={medianMs:+median(times[key]).toFixed(3),bytes:median(cost[key].map(s=>s.bytes)),
  tokens:enc?median(cost[key].map(s=>s.tokens)):undefined};
console.log(JSON.stringify({node:process.version,encoding:enc?'o200k_base':null,cubes:1500,iterations:15,fullExport:size(full.text),rows}));
