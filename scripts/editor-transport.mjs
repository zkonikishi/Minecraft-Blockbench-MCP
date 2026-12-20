import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
export function editorTransport(env=process.env){
  // Legacy helper scripts call legacy tool names; the v2 default entry is /mcp.
  const url=new URL(env.MINECRAFT_BLOCKBENCH_URL || 'http://127.0.0.1:'+ (env.MINECRAFT_BLOCKBENCH_PORT || 39800) +'/mcp/legacy');
  if(url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password)
    throw Error('Editor tools require loopback HTTP without URL credentials');
  if(!env.MINECRAFT_BLOCKBENCH_TOKEN)throw Error('Set MINECRAFT_BLOCKBENCH_TOKEN');
  return new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:'Bearer '+env.MINECRAFT_BLOCKBENCH_TOKEN},redirect:'error'}});
}
