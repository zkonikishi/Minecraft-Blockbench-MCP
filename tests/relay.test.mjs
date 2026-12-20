import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request} from 'node:http';
import {WebSocket} from 'ws';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {startRelay} from '../relay/server.mjs';
import {VERSION, PROTOCOL_VERSION} from '../relay/protocol.mjs';
const token='test-only-token-not-a-deployed-secret';
const catalogue=[{name:'studio_list_outline',description:'mock host probe',inputSchema:{type:'object'}}];
test('example token cannot start a deployed relay',async()=>{await assert.rejects(startRelay({token:'REPLACE_WITH_YOUR_RANDOM_TOKEN',port:0}),/placeholder/);});
test('SDK preserves exports exceeding the old 16 MiB bridge limit',async()=>{
 const relay=await startRelay({token,port:0});let ws,client;
 const payload='x'.repeat(17*1024*1024);
 try{
  ws=await editor(relay.port);
  ws.on('message',raw=>{const msg=JSON.parse(raw);if(msg.type==='call')ws.send(JSON.stringify({type:'result',id:msg.id,result:{content:[{type:'text',text:payload}]}}));});
  client=new Client({name:'large-export-test',version:'1'});
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));
  const result=await client.callTool({name:'mc_model_query',arguments:{action:'outline',detail:'full',args:{}}});assert.equal(JSON.parse(result.content[0].text).data,payload);assert.equal(relay.connected(),true);
 }finally{await client?.close();ws?.terminate();await relay.close();}
});
test('malformed JSON shapes close only their unauthenticated socket',async()=>{
  const relay=await startRelay({token,port:0});
  try{for(const value of [null,[],42,{type:'hello',token:{},tools:[]}]){
    const ws=new WebSocket(`ws://127.0.0.1:${relay.port}/bridge`);await once(ws,'open');
    const closed=once(ws,'close');ws.send(JSON.stringify(value));assert.equal((await closed)[0],1008);
    assert.equal((await fetch(`http://127.0.0.1:${relay.port}/health`)).status,200);
  }}finally{await relay.close();}
});

test('SDK upgrade retains large inputs and rejects requests beyond the explicit HTTP limit',async()=>{
 const relay=await startRelay({token,port:0});let ws,client;
 try{
  ws=await editor(relay.port);
  ws.on('message',raw=>{const msg=JSON.parse(raw);if(msg.type==='call')ws.send(JSON.stringify({type:'result',id:msg.id,result:{content:[{type:'text',text:String(msg.arguments.data.length)}]}}));});
  client=new Client({name:'large-input-test',version:'1'});
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));
  const size=5*1024*1024;
  const result=await client.callTool({name:'mc_model_query',arguments:{action:'outline',detail:'full',args:{data:'x'.repeat(size)}}});
  assert.equal(Number(JSON.parse(result.content[0].text).data),size);
  const status=await new Promise((resolve,reject)=>{
   const req=request(`http://127.0.0.1:${relay.port}/mcp`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',Accept:'application/json, text/event-stream','Content-Length':48*1024*1024+1}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
   req.on('error',reject);req.setTimeout(5000,()=>req.destroy(Error('HTTP size rejection timed out')));req.end();
  });
  assert.equal(status,413);assert.equal(relay.connected(),true);
 }finally{await client?.close();ws?.terminate();await relay.close();}
});
async function editor(port,secret=token,origin='https://web.blockbench.net',tools=catalogue){
  const ws=new WebSocket(`ws://127.0.0.1:${port}/bridge`,{origin});
  await once(ws,'open');
  // Long-running tests (e.g. real stdio Server MCP probes) must keep the mock
  // editor responsive to the relay's app-level heartbeat.
  ws.on('message',raw=>{try{const message=JSON.parse(raw.toString());if(message.type==='ping')ws.send(JSON.stringify({type:'pong',nonce:message.nonce,sentAt:message.sentAt,project:{uuid:'mock',name:'mock'}}));}catch{}});
  const response=Promise.race([once(ws,'message'),once(ws,'close')]);ws.send(JSON.stringify({type:'hello',token:secret,tools,version:VERSION,protocol:PROTOCOL_VERSION}));await response;return ws;
}
test('installed Electron file origin authenticates but still rejects a wrong token',async()=>{
  const relay=await startRelay({token,port:0});let ws;
  try{
    const bad=await editor(relay.port,'wrong','file://');assert.notEqual(bad.readyState,WebSocket.OPEN);assert.equal(relay.connected(),false);
    ws=await editor(relay.port,token,'file://');assert.equal(relay.connected(),true);
  }finally{ws?.terminate();await relay.close();}
});
test('real SDK initialize/list/call crosses authenticated HTTP + WebSocket and preserves image content',async()=>{
  const relay=await startRelay({token,port:0});let ws,client;
  try {
    ws=await editor(relay.port);
    ws.on('message',raw=>{const msg=JSON.parse(raw);if(msg.type==='call')ws.send(JSON.stringify({type:'result',id:msg.id,result:{content:[{type:'text',text:JSON.stringify(msg.arguments)},{type:'image',mimeType:'image/png',data:'aGVsbG8='}]}}));});
    client=new Client({name:'integration-test',version:'1'});
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));
    assert((await client.listTools()).tools.some(t=>t.name==='mc_model_query'));
    const result=await client.callTool({name:'mc_model_query',arguments:{action:'outline',detail:'full',args:{probe:42}}});assert.equal(JSON.parse(result.content[0].text).data.probe,42);assert.equal(result.content[1].type,'image');
  }finally{await client?.close();ws?.terminate();await relay.close();}
});
test('HTTP auth, origin, invalid bridge token and multi-editor admission',async()=>{
  const relay=await startRelay({token,port:0});let ws,second;
  try{
    const endpoint=`http://127.0.0.1:${relay.port}/mcp`;
    assert.equal((await fetch(endpoint,{method:'POST'})).status,401);
    assert.equal((await fetch(endpoint,{method:'POST',headers:{Origin:'https://evil.example',Authorization:`Bearer ${token}`}})).status,403);
    const bad=await editor(relay.port,'wrong');assert.notEqual(bad.readyState,WebSocket.OPEN);assert.equal(relay.connected(),false);
    ws=await editor(relay.port);second=await editor(relay.port);assert.equal(second.readyState,WebSocket.OPEN);assert.equal(relay.connected(),true);
    assert.equal(relay.status().editors.length,2);
  }finally{ws?.terminate();second?.terminate();await relay.close();}
});
test('disconnect while command pending resolves as error',async()=>{
  const relay=await startRelay({token,port:0});let ws,client;
  try{
    ws=await editor(relay.port);ws.on('message',raw=>{if(JSON.parse(raw).type==='call')ws.close();});
    client=new Client({name:'test',version:'1'});await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));
    assert.equal((await client.callTool({name:'mc_model_query',arguments:{action:'outline',detail:'full',args:{}}})).isError,true);
  }finally{await client?.close();ws?.terminate();await relay.close();}
});

test('removed URLs and provider actions cannot dispatch, even with full permissions',async()=>{
  const relay=await startRelay({token,port:0});
  const c=new Client({name:'retirement',version:'1'});
  const base='http://127.0.0.1:'+relay.port+'/mcp';
  const headers={Authorization:'Bearer '+token};
  let ws,calls=0;
  try{
    for(const path of ['/legacy','/compact','/compact/engine','/compact/design','/compact/quick']){
      assert.equal((await fetch(base+path,{method:'POST',headers})).status,404,path);
    }
    await c.connect(new StreamableHTTPClientTransport(new URL(base),{requestInit:{headers}}));
    const call=async(name,action,args={})=>JSON.parse((await c.callTool({name,arguments:{action,args}})).content[0].text);
    const listed=async()=> (await c.listTools()).tools.map(t=>t.name);
    assert(!(await listed()).includes('mc_model_query'));
    ws=await editor(relay.port);
    ws.on('message',raw=>{if(JSON.parse(raw).type==='call')calls++});
    assert((await listed()).includes('mc_model_query'));
    assert(!(await listed()).includes('studio_list_outline'));
    assert.equal((await call('studio_list_outline','outline')).code,'UNKNOWN_TOOL');
    assert.equal((await call('mc_model_query','list_outline')).code,'UNKNOWN_ACTION');
    assert.equal((await call('mc_tool_catalog','legacy')).code,'UNKNOWN_ACTION');
    assert.equal((await call('mc_tool_catalog','actions',{tool:'mc_model_query',limit:1})).data.total,1);
    assert.equal((await call('mc_tool_catalog','actions',{tool:'mc_model_query',wrong:1})).ok,false);
    assert.equal(calls,0);
    const closed=once(ws,'close');ws.close();await closed;
    assert(!(await listed()).includes('mc_model_query'));
    ws=await editor(relay.port,token,'file://',[]);
    assert(!(await listed()).includes('mc_model_query'));
  }finally{ws?.terminate();await c.close();await relay.close();}
});

test('version mismatch is diagnosed over the handshake and never registers the wrong catalogue; a matching plugin can connect next',async()=>{
 const relay=await startRelay({token,port:0});
 const open=async version=>{
  const ws=new WebSocket('ws://127.0.0.1:'+relay.port+'/bridge');
  await once(ws,'open');
  const response=Promise.race([once(ws,'message'),once(ws,'close')]);
  ws.send(JSON.stringify({type:'hello',token,tools:catalogue,version}));
  return [ws,await response];
 };
  try{
   const [badWs,bad]=await open('0.0.1');
   const refusal=JSON.parse(String(bad[0]));
   assert.equal(refusal.compatible,false);assert.equal(refusal.status,'version_mismatch');assert.equal(refusal.pluginVersion,'0.0.1');
   assert.equal(refusal.relayVersion,VERSION);assert.match(refusal.suggestion,/plugin/i);assert(!relay.connected());
   assert.equal(relay.status().status,'version_mismatch');
   badWs.terminate();
   const [ws,ok]=await open(VERSION);assert.equal(JSON.parse(String(ok[0])).version,VERSION);assert(relay.connected());ws.terminate();
 }finally{await relay.close();}
});

test('Server MCP preflight is opt-in, scoped to server_preflight and ignores caller paths',async()=>{
 for(const serverMcpRoot of ['', 'not-a-server-build']){
  const relay=await startRelay({token,port:0,serverMcpRoot});
  const c=new Client({name:'server-preflight-test',version:'1'});
  try{
   await c.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:'+relay.port+'/mcp'),{requestInit:{headers:{Authorization:'Bearer '+token}}}));
   const name='mc_server_preflight';
   assert.equal((await c.listTools()).tools.some(x=>x.name===name),!!serverMcpRoot);
   const bad=await c.callTool({name,arguments:{action:'server_preflight',args:{host:'remote'},detail:'full'}});
   assert(bad.isError);
   if(serverMcpRoot){
    assert.equal(JSON.parse(bad.content[0].text).code,'INVALID_ARGUMENTS');
    const r=await c.callTool({name,arguments:{action:'server_preflight',args:{project:true},detail:'full'}});
    assert(r.isError);assert.match(r.content[0].text,/Connect Blockbench/);
   }
  }finally{await c.close();await relay.close();}
 }
});

// Opt-in: actual Server MCP stdio, actual relay and a synthetic editor project.
if(process.env.BLOCKBENCH_TEST_SERVER_MCP_ROOT)test('linked native Server MCP preflight with a brief dual-engine editor project',async()=>{
 const {runtime,modelFixture}=await import('./helpers.mjs');
 const serverMcpRoot=process.env.BLOCKBENCH_TEST_SERVER_MCP_ROOT;
 const relay=await startRelay({token,port:0,serverMcpRoot});
 const c=new Client({name:'link-acceptance',version:'1'});
 let ws;
 const m=modelFixture();m.textures[0].uv_width=32;
 const before=structuredClone(m);
 const saved=['Project','Codecs','Collection'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]);
 try{
  globalThis.Project={uuid:'test'};globalThis.Codecs={project:{compile:()=>m}};globalThis.Collection={all:[]};
  const host=runtime.createRuntime(),name='mc_server_preflight';
  ws=await editor(relay.port,token,undefined,host.list().filter(t=>t.name==='mc_export_engine_variants'));
  const calls=[];
  ws.on('message',async bytes=>{
   const req=JSON.parse(bytes);if(req.type!=='call')return;
   calls.push(req.arguments);
   const result=await host.call(req.name,req.arguments);
   ws.send(JSON.stringify({type:'result',id:req.id,result}));
  });
  await c.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:'+relay.port+'/mcp'),{requestInit:{headers:{Authorization:'Bearer '+token}}}));
  for(const [version,clientProtocol] of [['26.3',777],['26.4',778]]){
   const r=await c.callTool({name,arguments:{action:'server_preflight',args:{version,project:true},detail:'full'}});
   assert(!r.isError,r.content[0].text);
   const data=JSON.parse(r.content[0].text).data;
   assert.equal(data.compatible,true);assert.equal(data.clientProtocol,clientProtocol);
   assert.equal(data.gameConnected,false);assert.equal(data.visualVerified,false);
   assert.equal(data.project.status,'passed');
   assert.deepEqual(data.project.engines.map(x=>x.remappedFaces),[1,0]);
   assert(Buffer.byteLength(r.content[0].text)<1024);
  }
  assert.deepEqual(calls,Array(2).fill({brief:true,remap_uv:true}));assert.deepEqual(m,before);
 }finally{
  for(const [key,d] of saved){if(d)Object.defineProperty(globalThis,key,d);else delete globalThis[key];}
  await c.close();ws?.terminate();await relay.close();
 }
});
