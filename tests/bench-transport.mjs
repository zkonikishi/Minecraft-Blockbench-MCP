// node --expose-gc tests/bench-transport.mjs <runtime.mjs> [path/to/js-tiktoken/dist/index.js] [rounds]
// Set BASELINE_RELAY to an earlier server.mjs to measure /mcp only.
import {VERSION, PROTOCOL_VERSION} from '../relay/protocol.mjs';
import {operation} from '../scripts/editor-transport.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';

const [file,tokenizer,rounds='0']=process.argv.slice(2);
const url=f=>pathToFileURL(resolve(f)).href;
const {startRelay}=await import(process.env.BASELINE_RELAY?url(process.env.BASELINE_RELAY):'../relay/server.mjs');
const {createRuntime}=await import(url(file));
const enc=tokenizer?(await import(url(tokenizer))).getEncoding('o200k_base'):null;
const measure=text=>({bytes:Buffer.byteLength(text),tokens:enc?.encode(text).length});
const project={uuid:'bench',name:'bench'};
let compiles=0,large=false;
const model={meta:{model_format:'free'},name:'bench',resolution:{width:16,height:16},
  elements:[{uuid:'e',name:'part',type:'cube',from:[0,0,0],to:[4,4,4],faces:{north:{texture:0,uv:[0,0,4,4]}}}],
  outliner:[{uuid:'g',name:'body',origin:[0,0,0],children:['e']}],
  textures:[{uuid:'sheet',id:'0',uv_width:32,uv_height:32,width:32,height:32}],animations:[]};
Object.assign(globalThis,{Project:project,Format:{id:'free'},Codecs:{project:{compile({bitmaps}){
  compiles++;
  return bitmaps?{...model,textures:[{...model.textures[0],source:'data:image/png;base64,'+(large?'A'.repeat(1024*1024):'aGVsbG8=')}]}:model;
}}}});
const runtime=createRuntime(),token=randomBytes(32).toString('hex'),relay=await startRelay({port:0,token});
let ws,wireBytes=0;
const clients=[],rows={};
async function attach(){
  ws=new WebSocket('ws://127.0.0.1:'+relay.port+'/bridge');await once(ws,'open');
  const ready=once(ws,'message');ws.send(JSON.stringify({type:'hello',token,version:VERSION,protocol:PROTOCOL_VERSION,tools:runtime.list()}));
  assert.equal(JSON.parse((await ready)[0]).type,'ready');
  ws.on('message',async raw=>{
    const msg=JSON.parse(raw);
    if(msg.type!=='call')return;
    const {id,name,arguments:args}=msg;
    const result=await runtime.call(name,args);
    const body=JSON.stringify({type:'result',id,result});
    wireBytes+=Buffer.byteLength(body);
    ws.send(body);
  });
}
async function detach(){
  const closed=once(ws,'close');ws.close();await closed;
  for(let i=0;i<100&&relay.connected();i++)await wait(5);
  assert(!relay.connected());
}
async function call(client,id,args={}){
  const {tool,action}=id==='mc_tool_catalog'?{tool:id,action:'list'}:id==='mc_status'?{tool:id,action:'status'}:operation(id);
  const res=await client.callTool({name:tool,arguments:{action,args,detail:client.detail}});
  assert(!res.isError,res.content[0].text.slice(0,120));
  return res.content[0].text;
}
try{
  await attach();
  for(const profile of ['full','summary','minimal']){
    const path='/mcp';
    const client=new Client({name:'bench',version:'1'});
    client.detail=profile;clients.push(client);
    await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:'+relay.port+path),{requestInit:{headers:{Authorization:'Bearer '+token}}}));
    const list=(await client.listTools()).tools;
    const row=rows[profile]={tools:list.length,list:measure(JSON.stringify(list)),
      status:measure(await call(client,'mc_status')),catalog:measure(await call(client,'mc_tool_catalog'))};
    if(profile==='full'||profile==='summary'){
      row.quality=measure(await call(client,'mc_quality_pass'));
      row.variants=measure(await call(client,'mc_export_engine_variants'));
      large=true;wireBytes=0;
      const out=await call(client,'mc_export_engine_variants');
      row.large={body:Buffer.byteLength(out),bridge:wireBytes};
      assert.equal(out.includes('data:image'),profile==='full');
      large=false;
    }
    if(profile!=='full'){
      compiles=0;
      row.batch=measure(await call(client,'mc_review_batch'));
      assert.equal(compiles,1);
    }
  }
  const samples=[];
  if(Number(rounds)>0){
    const client=clients[2];assert(client);
    for(let i=0;i<=Number(rounds);i++){
      if(i>0){await detach();await attach();}
      for(let j=0;j<10;j++){
        await Promise.all(Array.from({length:10},(_,k)=>call(client,k%2?'mc_status':'mc_review_batch')));
      }
      await wait(30);global.gc?.();
      const {heapUsed,external}=process.memoryUsage();
      const stats=relay.stats();
      assert.equal(stats.pending,0);assert.equal(stats.transports,clients.length);
      samples.push({round:i,heapUsed,external,...stats});
    }
  }
  console.log(JSON.stringify({node:process.version,encoding:enc?'o200k_base':null,rows,samples}));
}finally{
  for(const client of clients)await client.close();
  ws?.terminate();runtime.stop();await relay.close();
}
