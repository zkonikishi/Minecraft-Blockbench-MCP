import {VERSION} from '../relay/protocol.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';
const code=readFileSync(resolve(process.env.BLOCKBENCH_TEST_DIR,'plugin.js'),'utf8');
const settle=()=>new Promise(ok=>setImmediate(ok));
function host(autoconnect=true, timers={setTimeout,clearTimeout}){
 const sockets=[],actions=new Map(),settings={minecraft_blockbench_mcp_token:{value:'test-token-never-a-real-secret'},minecraft_blockbench_mcp_autoconnect:{value:autoconnect}};
 const context=vm.createContext({console,URL,...timers,TextEncoder,TextDecoder,settings,BarItems:{},Blockbench:{showQuickMessage(){}},MenuBar:{addAction(){}},Plugin:{register(_id,definition){context.plugin=definition;}},
 Setting:class{constructor(id,options){settings[id]={...options};}},
 Action:class{constructor(id,options){this.id=id;this.click=options.click;actions.set(id,this);context.BarItems[id]=this;}delete(){actions.delete(this.id);delete context.BarItems[this.id];}},
 WebSocket:class{static OPEN=1;constructor(url){this.url=url;this.sent=[];this.readyState=0;sockets.push(this);}send(data){this.sent.push(String(data));}close(){this.closed=true;this.readyState=3;}},
 });return {context,sockets,actions,settings};
}
test('plugin load auto-connects once and unload releases socket while retaining credentials',async()=>{
 const h=host();vm.runInContext(code,h.context);h.context.plugin.onload();await settle();assert.equal(h.sockets.length,1);assert.equal(h.actions.size,2);h.context.plugin.onunload();assert(h.sockets[0].closed);assert.equal(h.actions.size,0);assert(h.settings.minecraft_blockbench_mcp_token.value);
});
test('network disconnect retries, manual stop cancels retry, and policy rejection does not compete',async()=>{
 const pending=new Map();let next=0;
 const h=host(true,{setTimeout(fn,delay){const id=++next;pending.set(id,{fn,delay});return id;},clearTimeout(id){pending.delete(id);}});
 vm.runInContext(code,h.context);h.context.plugin.onload();await settle();
 h.sockets[0].onclose({code:1006});assert.equal(pending.size,1);
 const [id,timer]=[...pending][0];assert.equal(timer.delay,500);pending.delete(id);timer.fn();await settle();assert.equal(h.sockets.length,2);
 h.sockets[1].onclose({code:1006});assert.equal([...pending.values()][0].delay,1000);
 h.actions.get('minecraft_blockbench_mcp_disconnect').click();assert.equal(pending.size,0);
 h.actions.get('minecraft_blockbench_mcp_connect').click();await settle();h.sockets[2].onclose({code:1008});assert.equal(pending.size,0);
 h.context.plugin.onunload();
});
test('half-open handshake, lost relay pings and stale timeout generation',async()=>{
 const pending=new Map();let serial=0;
 const h=host(true,{setTimeout(fn,ms){pending.set(++serial,{fn,ms});return serial},clearTimeout(id){pending.delete(id)}});
 const fire=async ms=>{
   const item=[...pending].find(([,v])=>v.ms===ms);assert(item);
   pending.delete(item[0]);item[1].fn();await settle();
 };
 vm.runInContext(code,h.context);h.context.plugin.onload();await settle();
 const old=h.sockets[0];await fire(15000);assert(old.closed);await fire(500);
 const ws=h.sockets[1];ws.readyState=1;ws.onopen();
 await ws.onmessage({data:JSON.stringify({type:'ready',version:VERSION,compatible:true,heartbeatIntervalMs:2000,pongTimeoutMs:5000})});
 const id=serial;
 await ws.onmessage({data:JSON.stringify({type:'ping',nonce:'alive'})});
 assert(!pending.has(id));assert.equal(pending.size,1);
 const stale=pending.get(serial).fn;
 await fire(16000);assert(ws.closed);await fire(500);
 stale();await settle();assert.equal(h.sockets.length,3);assert(!h.sockets[2].closed);
 h.context.plugin.onunload();assert.equal(pending.size,0);
});
test('plugin replacement releases old instance and leaves one action pair',async()=>{
 const h=host();vm.runInContext(code,h.context);h.context.plugin.onload();await settle();vm.runInContext(code,h.context);h.context.plugin.onload();await settle();assert.equal(h.sockets.length,2);assert(h.sockets[0].closed);assert(!h.sockets[1].closed);assert.equal(h.actions.size,2);h.context.plugin.onunload();
});
test('disabled auto-connect does not open a socket and immediate unload cancels pending connect',async()=>{
 const h=host(false);vm.runInContext(code,h.context);h.context.plugin.onload();await settle();assert.equal(h.sockets.length,0);h.settings.minecraft_blockbench_mcp_autoconnect.value=true;h.context.plugin.onload();h.context.plugin.onunload();await settle();assert.equal(h.sockets.length,0);
});
test('saving a token after load auto-connects once and batches setting updates',async()=>{
 const pending=new Map();let next=0;
 const h=host(true,{setTimeout(fn){const id=++next;pending.set(id,fn);return id;},clearTimeout(id){pending.delete(id);}});
 h.settings.minecraft_blockbench_mcp_token.value='';vm.runInContext(code,h.context);h.context.plugin.onload();await settle();assert.equal(h.sockets.length,0);
 h.settings.minecraft_blockbench_mcp_token.value='new-test-token-not-a-secret';h.settings.minecraft_blockbench_mcp_token.onChange();h.settings.minecraft_blockbench_mcp_relay.onChange();assert.equal(pending.size,1);
 const fn=[...pending.values()][0];pending.clear();fn();await settle();assert.equal(h.sockets.length,1);
 h.settings.minecraft_blockbench_mcp_autoconnect.value=false;h.settings.minecraft_blockbench_mcp_autoconnect.onChange();assert(h.sockets[0].closed);assert.equal(pending.size,0);h.context.plugin.onunload();
});
test('correcting credentials after rejection reconnects; unloading removes callbacks',async()=>{
 const pending=new Map();let next=0;const h=host(true,{setTimeout(fn){const id=++next;pending.set(id,fn);return id;},clearTimeout(id){pending.delete(id);}});
 vm.runInContext(code,h.context);h.context.plugin.onload();await settle();h.sockets[0].onclose({code:1008});assert.equal(pending.size,0);
 h.settings.minecraft_blockbench_mcp_token.value='corrected-test-token';h.settings.minecraft_blockbench_mcp_token.onChange();const fn=[...pending.values()][0];pending.clear();fn();await settle();assert.equal(h.sockets.length,2);
 h.context.plugin.onunload();assert.equal(h.settings.minecraft_blockbench_mcp_token.onChange,undefined);
});
test('plugin hello advertises version, protocol and editor identity; ping gets an immediate pong and incompatible ready stops retry',async()=>{
 const h=host();vm.runInContext(code,h.context);h.context.plugin.onload();await settle();
 const ws=h.sockets[0];ws.readyState=1;ws.onopen();
 const hello=JSON.parse(ws.sent[0]);
 assert.equal(hello.type,'hello');assert.equal(hello.version,VERSION);assert.equal(hello.protocol,2);
 assert(typeof hello.editorId==='string'&&hello.editorId.length>=8);assert.equal(hello.mode,'web');
 ws.onmessage({data:JSON.stringify({type:'ping',nonce:'n-1',sentAt:12345})});
 await settle();
 const pong=JSON.parse(ws.sent.at(-1));
 assert.deepEqual({type:pong.type,nonce:pong.nonce,sentAt:pong.sentAt,busy:pong.busy},{type:'pong',nonce:'n-1',sentAt:12345,busy:0});
 assert.equal(pong.project,null);
 ws.onmessage({data:JSON.stringify({type:'ready',version:VERSION,protocol:2,compatible:false,status:'version_mismatch',suggestion:'Update the Blockbench plugin'})});
 await settle();
 assert.equal(ws.closed,true);
 h.context.plugin.onunload();
});

test('late close of a retired bridge leaves the new connection intact; stale requests expire',async()=>{
 const h=host();h.context.AbortController=AbortController;
 vm.runInContext(code,h.context);h.context.plugin.onload();await settle();
 const old=h.sockets[0];
 h.actions.get('minecraft_blockbench_mcp_connect').click();await settle();
 const ws=h.sockets[1];ws.readyState=1;ws.onopen();
 old.onclose({code:1006});
 await ws.onmessage({data:JSON.stringify({type:'call',id:'expired',name:'mc_status',arguments:{},deadlineAt:Date.now()-1000})});
 const answer=JSON.parse(ws.sent.at(-1));
 assert.equal(answer.id,'expired');assert.equal(answer.result.isError,true);
 assert.match(answer.result.content[0].text,/expired/i);
 h.context.plugin.onunload();
});

test('duplicate load and unchanged settings do not interrupt the first editor writes',async()=>{
 const h=host();vm.runInContext(code,h.context);
 h.context.plugin.onload();await settle();
 const ws=h.sockets[0];h.context.plugin.onload();
 h.settings.minecraft_blockbench_mcp_relay.onChange();await settle();
 assert.equal(h.sockets.length,1);assert(!ws.closed);
 ws.readyState=1;ws.onopen();
 for(const entry of Object.values(h.settings))entry.onChange();
 assert(!ws.closed);
 h.settings.minecraft_blockbench_mcp_advanced.value=true;
 h.settings.minecraft_blockbench_mcp_advanced.onChange();
 assert(ws.closed);h.context.plugin.onunload();
});

test('manual Connect on a matching open socket is idempotent',async()=>{
 const h=host();vm.runInContext(code,h.context);h.context.plugin.onload();await settle();
 const original=h.sockets[0];original.readyState=1;original.onopen();
 h.actions.get('minecraft_blockbench_mcp_connect').click();await settle();
 assert.equal(h.sockets.length,1);assert.equal(original.readyState,1);h.context.plugin.onunload();
});

test('re-evaluating an active plugin preserves the same editor, settings and commands',async()=>{
 const h=host();vm.runInContext(code,h.context);h.context.plugin.onload();await settle();
 const ws=h.sockets[0];ws.readyState=1;ws.onopen();
 const connect=h.actions.get('minecraft_blockbench_mcp_connect');
 const first=h.context.minecraft_blockbench_mcp_cleanup;
 vm.runInContext(code,h.context);h.context.plugin.onload();await settle();
 assert.equal(first,h.context.minecraft_blockbench_mcp_cleanup);
 assert.equal(h.actions.get('minecraft_blockbench_mcp_connect'),connect);
 assert.equal(h.sockets.length,1);assert(!ws.closed);
 assert.equal(first.reuse('different-build'),undefined);
 h.context.plugin.onunload();assert(ws.closed);assert.equal(h.actions.size,0);
});
