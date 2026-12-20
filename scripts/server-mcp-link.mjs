// Two MCP clients, two trust boundaries. No server commands, file installation, or GUI automation.
import {editorCall} from './editor-transport.mjs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {editorTransport} from './editor-transport.mjs';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve,join} from 'node:path';
import {nativeVersion,probeServer,serverEntry} from '../relay/server-link.mjs';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const targets=['bettermodel','modelengine'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const client=()=>new Client({name:'blockbench-server-handoff',version:'1'});
async function call(c,name,args={}){
  const r=name==='mc_export_engine_variants'?await editorCall(c,name,args):await c.callTool({name,arguments:args});
  if(r.isError||r.content[0]?.type!=='text')throw Error(name+' failed: '+String(r.content[0]?.text??'no text').slice(0,300));
  return r.content[0].text;
}
export async function stageModels(o,fromEditor){
  let c;
  try{
    let variants;
    if(fromEditor){
      c=client();await c.connect(editorTransport());
      variants=JSON.parse(await call(c,'mc_export_engine_variants',{brief:false})).variants;
    }
    const items=await Promise.all(targets.map(async target=>{
      const v=variants?.find(v=>v.target===target);
      if(fromEditor&&(!v?.report?.ok||!v.model))throw Error('Missing or rejected editor export: '+target);
      const bytes=fromEditor?Buffer.from(JSON.stringify(v.model,null,2)):await readFile(o[target]);
      const model=JSON.parse(bytes);
      if(!Array.isArray(model.elements)||!model.elements.length)throw Error('Empty or invalid bbmodel: '+target);
      return {target,bytes,sha256:sha(bytes)};
    }));
    await mkdir(o.out); // refuse existing directory rather than overwrite prior evidence
    for(const i of items)await writeFile(join(o.out,i.target+'.bbmodel'),i.bytes,{flag:'wx'});
    const manifest={schema:1,source:fromEditor?'live-blockbench-mcp':'existing-export',models:Object.fromEntries(items.map(i=>[i.target,i.sha256]))};
    await writeFile(join(o.out,'handoff.json'),JSON.stringify(manifest,null,2),{flag:'wx'});return manifest;
  }finally{if(c)await c.close()}
}
export async function checkInputs(manifest,paths){
  if(manifest.schema!==1)throw Error('Unknown handoff schema');
  for(const k of targets)if(sha(await readFile(paths[k]))!==manifest.models?.[k])throw Error(k+' model does not match handoff');
}
export async function preflight(o){
  const version=nativeVersion(o.version);
  let handoff;
  if(o.manifest){
    const manifest=JSON.parse(await readFile(o.manifest,'utf8'));
    const paths=Object.fromEntries(targets.map(k=>[k,o[k]??join(dirname(o.manifest),k+'.bbmodel')]));
    await checkInputs(manifest,paths);
    handoff={hashesMatch:true,targets};
  }else if(o.bettermodel||o.modelengine)throw Error('Pass --manifest to verify exported model files');
  return {...await probeServer(o['server-mcp']??process.env.BLOCKBENCH_SERVER_MCP_ROOT,version),...(handoff?{handoff}:{})};
}
async function verify(o){
  const version=nativeVersion(o.version);
  const port=Number(o.port),auth=o.auth??'offline',username=o.username;
  if(!Number.isInteger(port)||port<1||port>65535||!['microsoft','offline'].includes(auth)||!/^\w{1,16}$/.test(username??''))throw Error('Pass an explicit test port, auth and Minecraft username');
  const manifest=JSON.parse(await readFile(o.manifest,'utf8'));
  await checkInputs(manifest,o);
  const {root,entry}=await serverEntry(o['server-mcp']??process.env.BLOCKBENCH_SERVER_MCP_ROOT);
  const c=client(),report={schema:1,manifest,host:'127.0.0.1',port,username,version,visualVerified:false,protocolObserved:false};
  const args=[entry,'--host',report.host,'--port',String(port),'--connection-mode','native','--version',version,'--username',username,'--auth',auth,'--behavior-mode','player'];
  await mkdir(o.out);
  try{
    await c.connect(new StdioClientTransport({command:process.execPath,args,cwd:root,stderr:'inherit'}));
    const names=(await c.listTools()).tools.map(t=>t.name);
    for(const n of ['get-player-state','list-nearby-entities'])if(!names.includes(n))throw Error('Missing Server MCP tool: '+n);
    let last='';
    for(let i=0;i<40;i++){
      try{
        const state=JSON.parse(await call(c,'get-player-state'));
        if(!Number.isFinite(state.position?.x)||state.connection?.clientVersion!==version||state.connection?.endpoint?.host!==report.host||state.connection?.endpoint?.port!==port)throw Error('Wrong or unavailable server state');
        const displays=await call(c,'list-nearby-entities',{type:'item_display',maxDistance:32});
        const ids=new Set([...displays.matchAll(/^- id=(\d+) /gm)].map(m=>m[1]));
        if(!ids.size)throw Error('No item displays observed near test player');
        report.player=state.username;report.position=state.position;report.itemDisplayCount=ids.size;report.entities=displays;
        report.protocolObserved=true;break;
      }catch(err){last=err.message;await wait(1000)}
    }
    if(!report.protocolObserved)throw Error('Server observation failed: '+last);
    // Keep the observer present for one full fixture animation cycle.
    await wait(21000);
    report.endState=JSON.parse(await call(c,'get-player-state'));
    return report;
  }catch(e){report.error=e.message;throw e}
  finally{try{await c.close()}finally{await writeFile(join(o.out,'server-receipt.json'),JSON.stringify(report,null,2),{flag:'wx'})}}
}
if(import.meta.main??(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))){
  const {values:o,positionals:[mode]}=parseArgs({allowPositionals:true,options:Object.fromEntries(['out','bettermodel','modelengine','server-mcp','port','username','auth','manifest','version'].map(k=>[k,{type:'string'}]))});
  if(mode==='preflight'){
    const result=await preflight(o);
    console.log(JSON.stringify(result));if(!result.compatible)process.exitCode=2;
  }else{
    if(!o.out||!['export','from-files','observe'].includes(mode))throw Error('Usage: server-mcp-link.mjs preflight|export|from-files|observe (see docs/SERVER-MCP.md)');
    console.log(JSON.stringify(mode==='observe'?await verify(o):await stageModels(o,mode==='export')));
  }
}
