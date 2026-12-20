import {v2MapRows} from '../relay/api-v2.mjs';
// Standalone QA fixtures identify the implementation whose output they verify.
// Only canonical requests go on the wire. No runtime alias registration.
const operations = new Map(v2MapRows().flatMap(({tool,action,targets}) =>
  targets.map(id=>[id,{tool,action,...(targets.length>1 ? {provider:id.split('_')[0]} : {})}])));
export const operation = id => operations.get(id);
export async function editorCall(client,id,args={},options) {
  const route=operation(id);
  if(!route) throw Error('Unknown editor operation: '+id);
  const result=await client.callTool({name:route.tool,arguments:{
    action:route.action,detail:'full',args:route.provider?{...args,provider:route.provider}:args,
  }},undefined,options);
  if(result.isError)return result;
  const [text,...extra]=result.content;
  const {data}=JSON.parse(text.text);
  return {...result,content:[{type:'text',text:typeof data==='string'?data:JSON.stringify(data)},...extra]};
}
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
export function editorTransport(env=process.env){
  const url=new URL(env.MINECRAFT_BLOCKBENCH_URL || 'http://127.0.0.1:'+ (env.MINECRAFT_BLOCKBENCH_PORT || 39800) +'/mcp');
  if(url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password)
    throw Error('Editor tools require loopback HTTP without URL credentials');
  if(!env.MINECRAFT_BLOCKBENCH_TOKEN)throw Error('Set MINECRAFT_BLOCKBENCH_TOKEN');
  return new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:'Bearer '+env.MINECRAFT_BLOCKBENCH_TOKEN},redirect:'error'}});
}
