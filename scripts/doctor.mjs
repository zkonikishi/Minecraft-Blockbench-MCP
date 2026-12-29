import {resolve} from 'node:path';
import {loadPluginBuild} from './build-info.mjs';
import {configuredClients} from '../relay/client-config.mjs';
import {readFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const report={installedVersion:JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version,relay:null,initialized:false,editorHost:null,editorConnected:false,ready:false};
const client=new Client({name:'minecraft-blockbench-doctor',version:'1'});
// Three independent services: the relay, the editor host, and the editor that connects
// to the relay. Reporting them separately keeps "nothing is serving an editor" distinct
// from "an editor exists but the plugin never connected".
const editorHost=process.env.MINECRAFT_BLOCKBENCH_EDITOR_URL||'http://127.0.0.1:39801/';
try{
 const clients=Object.values(configuredClients()??{});
 const token=process.env.MINECRAFT_BLOCKBENCH_TOKEN??clients[0]?.token;
 if(!token||token.length<16||token==='REPLACE_WITH_YOUR_RANDOM_TOKEN')throw Error('Set a private random MINECRAFT_BLOCKBENCH_TOKEN in your env file');
 const url=new URL(process.env.MINECRAFT_BLOCKBENCH_URL||`http://127.0.0.1:${process.env.MINECRAFT_BLOCKBENCH_PORT||39800}/mcp`);
 if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.protocol!=='http:'||url.username||url.password)throw Error('Doctor accepts only loopback HTTP endpoints without URL credentials');

 const health=new URL('/health',url);
 try{
  const response=await fetch(health,{signal:AbortSignal.timeout(4000)});
  report.relay={url:url.href,status:response.status};
 }catch(error){
  throw Error(`Relay is not reachable at ${url.href}. Start it with "npm start" and check MINECRAFT_BLOCKBENCH_PORT. (${error instanceof Error?error.message:String(error)})`);
 }
 try{
  const editor=new URL(editorHost);
  const response=await fetch(editor,{signal:AbortSignal.timeout(4000)});
  report.editorHost={url:editor.href,status:response.status};
 }catch(error){
  report.editorHost={url:editorHost,status:null,error:error instanceof Error?error.message:String(error)};
 }

 await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));report.initialized=true;report.relayVersion=client.getServerVersion()?.version;
 const list=await client.listTools();report.toolCount=list.tools.length;
 const required=['mc_status','mc_tool_catalog','mc_project_create','mc_model_create','mc_validate_project','mc_export_model','mc_review_visual','mc_animation_preview'];
 const result=await client.callTool({name:'mc_status',arguments:{action:'status'}},undefined,{timeout:15000});
 if(result.isError)throw Error('Relay status call failed');
 const envelope=JSON.parse(result.content.find(c=>c.type==='text')?.text);
 if(!envelope.ok)throw Error(`Relay status failed: ${envelope.code}`);
 const status=envelope.data;
 report.relayStatus=status.status;report.apiVersion=status.apiVersion;report.protocolVersion=status.protocolVersion;
 report.editorCount=status.editors?.length??0;
 report.editors=(status.editors??[]).map(e=>({blockbench:e.blockbenchVersion??null,plugin:e.pluginVersion,protocol:e.pluginProtocol,compatible:e.compatible}));
 report.platform=process.platform;report.node=process.versions.node;
 report.editorConnected=status.editors?.some(e=>e.compatible)??false;
 if(status.status==='version_mismatch'){
  report.pluginVersion=status.pluginVersion??status.editors?.[0]?.pluginVersion??null;
  throw Error(`Version mismatch: relay ${report.relayVersion??'unknown'}, plugin ${report.pluginVersion??'unknown'}. ${status.suggestion??'Update the Blockbench plugin or relay.'}`);
 }
 if(!report.editorConnected){
  const cause=report.editorHost?.status===null
   ? `No editor page is being served at ${report.editorHost.url}. Serve a local Web editor host, or open the official editor and load minecraft_blockbench_mcp.js from file.`
   : `An editor host answered at ${report.editorHost.url}, but no compatible editor is connected to the relay. Load minecraft_blockbench_mcp.js in the editor, set the same token there, and choose Tools > Connect Minecraft MCP.`;
  throw Error(`Editor bridge is disconnected. ${cause}`);
 }
 report.editorConnected=true;report.version=status.pluginVersion??status.editors?.[0]?.pluginVersion??null;report.mode=status.mode??status.editors?.[0]?.mode??null;report.projectOpen=!!(status.project??status.editors?.[0]?.project);
 const localPlugin=process.env.MINECRAFT_BLOCKBENCH_PLUGIN_FILE||(process.env.BLOCKBENCH_BUILD_DIR
  ? resolve(process.env.BLOCKBENCH_BUILD_DIR,'minecraft_blockbench_mcp.js')
  : new URL('../dist/minecraft_blockbench_mcp.js',import.meta.url));
 const local=await loadPluginBuild(localPlugin);
 report.installedBuild=local.buildId;
 report.relayBuild=status.buildId??null;
 report.buildsMatch=status.buildId===local.buildId&&status.editors.every(e=>e.pluginBuild===local.buildId&&e.buildStatus==='OK');
 if(!report.buildsMatch)throw Error('Build mismatch: the installed bundle, active relay and editor do not share one build. Restart the matching pair.');
 report.versionsMatch=report.installedVersion===report.relayVersion&&status.compatible&&status.editors.every(e=>e.compatible);
 if(!report.versionsMatch){
  const bad=status.editors.find(e=>!e.compatible);
  throw Error(`Version mismatch: relay ${report.relayVersion??'unknown'}, plugin ${bad?.pluginVersion??'unknown'}. ${bad?.suggestion??'Reload the matching plugin and relay.'}`);
 }
 report.missingTools=required.filter(name=>!list.tools.some(t=>t.name===name));
 report.ready=report.missingTools.length===0;
 if(!report.ready)report.error='Required v2 public tools are missing';
}catch(error){report.error=error.message;}
finally{await client.close();}
console.log(JSON.stringify(report,null,2));if(!report.ready)process.exitCode=1;
