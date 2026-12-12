// Run after npm test: node tests/bench-runtime.mjs [runtime.mjs] [tool-catalog.mjs]
// Local CPU measurements only. No editor, relay, network, or user projects.
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const url=path=>pathToFileURL(resolve(path)).href;
const {createRuntime}=await import(url(process.argv[2]??'.test-output/runtime.mjs'));
const directory=await import(url(process.argv[3]??'relay/tool-catalog.mjs'));
const now=()=>performance.now();
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
function connect(){
  const start=now(),runtime=createRuntime(),tools=runtime.list();
  const serialized=JSON.stringify(tools);
  return {runtime,tools,serialized,elapsed:now()-start};
}
const first=connect();
const start=now();
const guide=await first.runtime.call('anim_get_guide',{topic:'quickstart'});
const firstGuideMs=now()-start;
assert(!guide.isError);
const invalid=await first.runtime.call('anim_add_cube',{from:'bad',to:[1,2,3]});
assert(invalid.isError);
first.runtime.stop();
const reconnects=[];
for(let i=0;i<9;i++){
  const current=connect();
  assert.equal(current.serialized,first.serialized);
  reconnects.push(current.elapsed);
  current.runtime.stop();
}
const query=directory.createCatalog?.(first.tools)??(args=>directory.catalog(args,first.tools));
const filters=[{},{category:'model',query:'网格'},{query:'animation',limit:10},{category:'texture',limit:10},{query:'倒角'}];
const searches=[];
let hits=0;
for(let round=0;round<6;round++){
  const t=now();
  for(let i=0;i<200;i++)hits+=query(filters[i%filters.length]).total;
  if(round)searches.push(now()-t);
}
console.log(JSON.stringify({
  node:process.version,tools:first.tools.length,bytes:Buffer.byteLength(first.serialized),
  digest:createHash('sha256').update(first.serialized).digest('hex'),hits,
  firstConnectMs:first.elapsed,firstGuideMs,
  reconnectMs:median(reconnects),search200Ms:median(searches)
}));
