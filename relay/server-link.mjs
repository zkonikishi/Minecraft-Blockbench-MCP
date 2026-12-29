// The server package is selected by the relay operator, never by MCP arguments.
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {join,resolve} from 'node:path';
import {readFile,stat} from 'node:fs/promises';

const protocols=new Map([['26.3',777],['26.4',778],['26.4.1',779]]);
const required=['get-player-state','list-nearby-entities'];
export const preflightTool={
 name:'mc_server_preflight',
 description:'Check a local Server MCP client and optional current BetterModel/ModelEngine export summaries. Offline only; no server login, installation or rendering.',
 inputSchema:{type:'object',additionalProperties:false,properties:{
  version:{type:'string',enum:[...protocols.keys()],default:'26.3'},
  project:{type:'boolean',description:'Require the connected editor (true), skip it (false), or auto if omitted.'}
 }}
};

export const nativeProtocol=value=>protocols.get(nativeVersion(value));

export function nativeVersion(value='26.3'){
 if(!protocols.has(value))throw Error(`Expected native version ${[...protocols.keys()].join(' or ')}`);
 return value;
}

export async function serverEntry(folder){
 if(typeof folder!=='string'||!folder.trim())throw Error('Specify a built Minecraft Server MCP directory');
 const root=resolve(folder),entry=join(root,'dist','main.js');
 const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
 if(pkg.name!=='minecraft-server-mcp'||!(await stat(entry)).isFile())throw Error('Expected a built Minecraft Server MCP');
 return {root,entry};
}

export function assessCapabilities(version,inventory,caps,status){
 const expected=protocols.get(nativeVersion(version));
 if(caps.source!=='configured'||caps.mode!=='native'||caps.clientVersion!==version||caps.clientProtocol!==expected)
  throw Error('Unexpected Server MCP native protocol');
 if(status.sessions!==0||status.autoReconnect!==false||status.pending!==false)
  throw Error('Expected isolated preflight without a game session');
 const missing=required.filter(name=>!inventory.has(name)||!Array.isArray(caps.enabled)||!caps.enabled.includes(name));
 return {compatible:missing.length===0,clientVersion:version,clientProtocol:expected,source:'configured',missing,
  gameConnected:false,pluginsVerified:false,visualVerified:false};
}

// Server MCP connects immediately on startup. Reserve a private loopback
// endpoint and discard the connection, even if a real game is running nearby.
export async function probeServer(folder,version='26.3',signal,combat){
 nativeVersion(version);
 const {root,entry}=await serverEntry(folder);
 const sink=createServer(s=>s.destroy());
 const client=new Client({name:'blockbench-preflight',version:'1'});
 sink.listen(0,'127.0.0.1');
 await once(sink,'listening');
 try{
  const transport=new StdioClientTransport({command:process.execPath,cwd:root,stderr:'ignore',
   env:{...Object.fromEntries(['TEMP','TMP','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]])),...(combat?{MCP_BLOCKBENCH_DIR:combat.directory}:{})},
   args:[entry,'--host','127.0.0.1','--port',String(sink.address().port),'--version',version,
    '--connection-mode','native','--behavior-mode','player','--auth','offline','--username','BenchGate','--no-auto-reconnect']});
  const deadline=AbortSignal.timeout(50000);
  const options={timeout:45000,signal:signal?AbortSignal.any([deadline,signal]):deadline};
  options.signal.throwIfAborted();
  await client.connect(transport,options);
  const peer=client.getServerVersion();
  if(peer?.name!=='minecraft-server-mcp')throw Error('Unexpected Server MCP identity');
  const inventory=new Set();
  let cursor;
  for(let i=0;i<8;i++){
   const page=await client.listTools(cursor?{cursor}:{},options);
   for(const item of page.tools)inventory.add(item.name);
   cursor=page.nextCursor;if(!cursor)break;
  }
  async function local(name,args={}){
   if(!inventory.has(name))throw Error('Missing Server MCP capability tool: '+name);
   const r=await client.callTool({name,arguments:args},undefined,options);
   if(r.isError)throw Error('Server MCP failed: '+name);
   return r.structuredContent??JSON.parse(r.content[0].text);
  }
  const caps=await local('get-capabilities'),status=await local('get-connection-status');
  const result={serverMcp:peer.version,...assessCapabilities(version,inventory,caps,status)};
  if(!combat)return result;
  const {plan,catalog,events}=combat;
  const preview=await local('plan-dungeon',plan);
  const check=await local('check-dungeon',{plan,...catalog});
  for(const data of [preview,check]){
   const items=data.blockbench?.models,bindings=data.animationBindings??[];
   if(!data.blockbench?.bytesVerified||items?.length!==plan.blockbench.length||
      !plan.blockbench.every(({model,manifest})=>{
        const item=items.find(m=>m.model===model);
        return item?.verified&&['bettermodel','modelengine'].every(k=>item.manifest?.models?.[k]===manifest.models[k]);
      })||
     bindings.length!==events.length||!events.every(e=>bindings.some(b=>b.model===(e.model??plan.blockbench[0].model)&&
      ['trigger','clip','delayTicks','skill'].every(k=>b[k]===e[k]))))
      throw Error('Server MCP returned mismatched models or skill bindings');
  }
  assessCapabilities(version,inventory,caps,await local('get-connection-status'));
  return {...result,verifiedModels:plan.blockbench.map(b=>b.model),matched:check.matched===true,unresolved:check.unresolved,bytesVerified:true,
    animationBindings:check.animationBindings,serverVerified:false,runtimeVerified:false};
 }finally{
  try{await client.close();}finally{await new Promise(done=>sink.close(done));}
 }
}

export function projectSummary(data){
 if(!data?.previewOnly||!Array.isArray(data.variants))throw Error('Brief engine preview required');
 const engines=['bettermodel','modelengine'].map(target=>{
  const r=data.variants.find(v=>v.target===target)?.report;
  if(typeof r?.ok!=='boolean')throw Error('Incomplete engine report');
  const count=x=>Object.values(x??{}).reduce((a,v)=>Number.isSafeInteger(v)&&v>=0?a+v:a,0);
  return {target,ok:r.ok,errors:count(r.errors),warnings:count(r.warnings),remappedFaces:Number.isSafeInteger(r.remappedFaces)?r.remappedFaces:0};
 });
 return {status:engines.every(x=>x.ok)?'passed':'needs-fixes',engines};
}

export function serverLink(folder){
 let busy=false;
 const stop=new AbortController();
 const fail=text=>({isError:true,content:[{type:'text',text}]});
 return {
  close:()=>stop.abort(),
  async call(args,preview){
   if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!['version','project'].includes(k))||
      (args.version!==undefined&&!protocols.has(args.version))||(args.project!==undefined&&typeof args.project!=='boolean'))
    return fail(`Only native version ${[...protocols.keys()].join('/')} and boolean project are accepted`);
   if(busy)return fail('Server preflight already running');
   if(args.project===true&&!preview)return fail('Connect Blockbench with brief engine export support');
   busy=true;
   try{
    const result=await probeServer(folder,args.version,stop.signal);
    let project={status:args.project===false?'skipped':'unavailable'};
    if(preview&&args.project!==false){
     try{
      const r=await preview();
      if(r.isError)throw Error();
      project=projectSummary(JSON.parse(r.content[0].text));
     }catch{return fail('Blockbench engine preview failed; check the current project');}
    }
    return {content:[{type:'text',text:JSON.stringify({...result,project})}]};
   }catch{return fail('Server preflight failed. Check BLOCKBENCH_SERVER_MCP_ROOT, dist/main.js and native client support.');}
   finally{busy=false;}
  }
 };
}
