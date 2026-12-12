import {buildProfile,profileForPath,catalogTool} from './tool-catalog.mjs';
import {ysmTools,callYsm,inboxTool} from './ysm-tools.mjs';
import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ListToolsResultSchema, CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
const fail=message=>({isError:true,content:[{type:'text',text:message}]});
/** Derived from package.json so the relay banner cannot drift from the release. */
const VERSION=(()=>{try{return JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version||'unknown';}catch{return 'unknown';}})();
function equal(a,b){if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}

/** A loopback MCP endpoint shared by the desktop and Web plugin. */
export async function startRelay({token,port=39800,requestTimeout=120000,pluginFile,maxPayload=128*1024*1024}={}) {
  if(typeof token!=='string'||token.length<16||token==='REPLACE_WITH_YOUR_RANDOM_TOKEN')throw new Error('MINECRAFT_BLOCKBENCH_TOKEN must be a private token of at least 16 characters, not the example placeholder');
  if(!Number.isInteger(port)||port<0||port>65535)throw new Error('Invalid loopback port');
  if(!Number.isSafeInteger(maxPayload)||maxPayload<1024||maxPayload>256*1024*1024)throw new Error('Invalid bridge payload limit');
  const origins=new Set(['https://web.blockbench.net','https://www.blockbench.net','https://blockbench.net','null','file://']);
  const trustedOrigin=origin=>!origin||origins.has(origin)||/^http:\/\/(127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin);
  let bridge=null;
  const pending=new Map();
  const transports=new Set();
  const wsServer=new WebSocketServer({noServer:true,maxPayload});
  const rejectPending=message=>{for(const {resolve,timer} of pending.values()){clearTimeout(timer);resolve(fail(message));}pending.clear();};
  const inbox=process.env.BLOCKBENCH_YSM_INBOX;
  const localTools=[catalogTool,...ysmTools,...(inbox?[inboxTool]:[])];
  let activeTools=localTools;
  // At most eleven projections per bridge. No per-request or model data is cached.
  const profiles=new Map();
  function inventory(profile){
    if(!profiles.has(profile))profiles.set(profile,buildProfile(activeTools,profile));
    return profiles.get(profile);
  }
  function setEditorTools(tools){
    activeTools=[...localTools,...tools];
    profiles.clear();
  }
  const invoke=(profile,name,raw)=>{
    const {names,lookup,defaults}=inventory(profile);
    if(profile!=='full'&&!names.has(name))return Promise.resolve(fail('Not in this profile. Use /mcp for the full catalogue.'));
    const args=defaults(name,raw);
    if(name===catalogTool.name){
      try{return Promise.resolve({content:[{type:"text",text:JSON.stringify(lookup(args))}]});}
      catch(e){return Promise.resolve(fail(e.message));}
    }
    if(ysmTools.some(t=>t.name===name)||(inbox&&name===inboxTool.name))return callYsm(name,args,inbox);
    if(!bridge||bridge.readyState!==WebSocket.OPEN)return Promise.resolve(fail('Blockbench disconnected. Load the plugin, then Tools → Connect Minecraft MCP.'));
    if(!names.has(name))return Promise.resolve(fail(`Unknown tool: ${name}`));
    if(pending.size>=64)return Promise.resolve(fail('Too many outstanding requests'));
    const id=randomUUID();
    return new Promise(resolve=>{
      const timer=setTimeout(()=>{pending.delete(id);resolve(fail('Tool response timed out. The editor may still be executing; inspect its state before retrying.'));},requestTimeout);
      pending.set(id,{resolve,timer});
      try{bridge.send(JSON.stringify({type:'call',id,name,arguments:args??{}}));}
      catch{clearTimeout(timer);pending.delete(id);resolve(fail('Bridge send failed'));}
    });
  };
  const app=http.createServer(async(req,res)=>{
    const host=req.headers.host||'';
    if(!/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host)){res.writeHead(403).end();return;}
    if(!trustedOrigin(req.headers.origin)){res.writeHead(403).end();return;}
    if(req.url==='/minecraft_blockbench_mcp.js'&&req.method==='GET'&&pluginFile){
      try{const code=await readFile(pluginFile);res.writeHead(200,{'Content-Type':'application/javascript','Access-Control-Allow-Origin':req.headers.origin||'*','Cache-Control':'no-store'}).end(code);}catch{res.writeHead(404).end();}return;
    }
    if(req.url==='/health'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({service:'Minecraft Blockbench MCP',ok:true}));return;}
    const profile=profileForPath(req.url);
    if(!profile){res.writeHead(404).end();return;}
    if(!equal(req.headers.authorization,`Bearer ${token}`)){res.writeHead(401).end();return;}
    if(req.method!=='POST'){res.writeHead(405,{Allow:'POST'}).end();return;}
    const server=new Server({name:'minecraft-blockbench-mcp',version:VERSION},{capabilities:{tools:{}}});
    server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:inventory(profile).tools}));
    server.setRequestHandler(CallToolRequestSchema,async request=>invoke(profile,request.params.name,request.params.arguments));
    // SDK defaults to 4 MiB. A supported 32 MiB YSM input needs ~43 MiB of
    // base64 JSON; retain that contract while keeping the HTTP request bounded.
    const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true,maxRequestBodySize:48*1024*1024});
    transports.add(transport);
    res.on('close',()=>{transports.delete(transport);void server.close();});
    try{await server.connect(transport);await transport.handleRequest(req,res);}
    catch{if(!res.headersSent)res.writeHead(500).end();}
  });
  app.on('upgrade',(req,socket,head)=>{
    const host=req.headers.host||'';
    if(req.url!=='/bridge'||!/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host)||!trustedOrigin(req.headers.origin)){socket.destroy();return;}
    wsServer.handleUpgrade(req,socket,head,ws=>{
      let authenticated=false;
      const timer=setTimeout(()=>ws.close(1008,'Authentication timeout'),5000);
      ws.on('error',error=>{console.error(`Minecraft MCP bridge error: ${error.code||'unknown'}`);});
      ws.on('message',raw=>{
        let data;try{data=JSON.parse(raw.toString());}catch{ws.close(1008,'Invalid JSON');return;}
        if(!data||typeof data!=='object'||Array.isArray(data)){ws.close(1008,'Expected message object');return;}
        if(!authenticated){
          if(data.type!=='hello'||!equal(data.token,token)){ws.close(1008,'Authentication failed');return;}
          if(bridge){ws.close(1008,'Another Blockbench window is connected');return;}
          // Legacy plugins did not advertise a version. The doctor checks
          // those via mc_status. Reject explicit mixed versions before edits.
          if(data.version!==undefined&&data.version!==VERSION){ws.close(1008,'Version mismatch; install relay and plugin '+VERSION);return;}
          const catalogue=ListToolsResultSchema.safeParse({tools:data.tools});
          if(!catalogue.success||catalogue.data.tools.length>512||catalogue.data.tools.some(t=>localTools.some(local=>local.name===t.name))||new Set(catalogue.data.tools.map(t=>t.name)).size!==catalogue.data.tools.length){ws.close(1008,'Invalid tool catalogue');return;}
          clearTimeout(timer);authenticated=true;bridge=ws;setEditorTools(catalogue.data.tools);ws.send(JSON.stringify({type:'ready',version:VERSION}));return;
        }
        if(data.type!=='result'||typeof data.id!=='string')return;
        const waiter=pending.get(data.id);if(!waiter)return;
        const result=CallToolResultSchema.safeParse(data.result);
        clearTimeout(waiter.timer);pending.delete(data.id);waiter.resolve(result.success?result.data:fail('Editor returned invalid MCP content'));
      });
      ws.on('close',code=>{clearTimeout(timer);if(bridge===ws){bridge=null;setEditorTools([]);rejectPending(code===1009?'Editor response exceeded bridge payload limit; export a single engine or download locally. The project remains in the editor.':'Blockbench disconnected during execution; inspect state before retrying.');}});
    });
  });
  app.requestTimeout=150000;app.headersTimeout=15000;
  await new Promise((resolve,reject)=>{app.once('error',reject);app.listen(port,'127.0.0.1',resolve);});
  return {port:app.address().port,connected:()=>!!bridge,
    stats:()=>({pending:pending.size,transports:transports.size,profiles:profiles.size}),
    async close(){rejectPending('Relay stopped');for(const ws of wsServer.clients)ws.terminate();for(const t of transports)await t.close();wsServer.close();app.closeAllConnections();await new Promise(resolve=>app.close(resolve));}};
}
