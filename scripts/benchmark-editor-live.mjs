// Real isolated Blockbench Desktop measurements: reconnect after relay outage
// and Chromium image decode of 2048/4096 PNGs. Requires an explicitly launched
// isolated profile with loopback CDP; never targets a shared editor.
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {parseArgs} from 'node:util';
import WebSocket from 'ws';
import {startRelay} from '../relay/server.mjs';
import {root} from './bundle-options.mjs';

if (!process.argv.includes('--confirm-isolated-desktop')) throw Error('Pass --confirm-isolated-desktop');
const {values: o} = parseArgs({options: {out: {type: 'string'}, cdp: {type: 'string'}, 'plugin-file': {type: 'string'}, 'confirm-isolated-desktop': {type: 'boolean'}}});
if (!o.out) throw Error('Missing --out');
const out = resolve(o.out), cdpBase = o.cdp ?? 'http://127.0.0.1:39803';
const plugin = resolve(o['plugin-file'] ?? resolve(root, 'dist/minecraft_blockbench_mcp.js'));
const token = randomBytes(32).toString('hex'), sleep = ms => new Promise(r => setTimeout(r, ms));
let relay = await startRelay({port: 0, token, pluginFile: plugin});
const port = relay.port;
const evidence = {schema: 1, testedAt: new Date().toISOString(), app: 'Blockbench Desktop', cdp: cdpBase, plugin, editorReconnectAfterOutageMs: null, textureDecode: [], runtimeVerified: false};
let cdp;
try {
  const targets = await (await fetch(cdpBase + '/json/list')).json();
  const target = targets.find(t => t.type === 'page' && t.url.startsWith('file:') && t.title.includes('Blockbench'));
  if (!target) throw Error('No Blockbench page');
  cdp = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r, j) => { cdp.once('open', r); cdp.once('error', j); });
  let next = 0; const pending = new Map();
  cdp.on('message', bytes => { const msg = JSON.parse(String(bytes)); if (msg.id) { pending.get(msg.id)?.(msg); pending.delete(msg.id); } });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++next; const timer = setTimeout(() => reject(Error('CDP timeout ' + method)), 60000);
    pending.set(id, msg => { clearTimeout(timer); msg.error ? reject(Error(JSON.stringify(msg.error))) : resolve(msg.result); }); cdp.send(JSON.stringify({id, method, params})); });
  const evaluate = async expression => { const r = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw Error('CDP evaluate failed ' + JSON.stringify(r.exceptionDetails).slice(0, 800)); return r.result.value; };
  await send('Runtime.enable');
  evidence.app = await evaluate('({version:Blockbench.version,isApp,platform:Blockbench.platform})');
  await evaluate(`new Plugin().loadFromFile({path:${JSON.stringify(plugin)},name:'minecraft_blockbench_mcp.js',content:''},false);true`);
  for (let i = 0; i < 150 && !(await evaluate('Boolean(BarItems.minecraft_blockbench_mcp_connect && settings.minecraft_blockbench_mcp_token && settings.minecraft_blockbench_mcp_relay)')); i++) await sleep(100);
  await evaluate(`settings.minecraft_blockbench_mcp_token.value=${JSON.stringify(token)};settings.minecraft_blockbench_mcp_relay.value=${JSON.stringify(`ws://127.0.0.1:${port}/bridge`)};settings.minecraft_blockbench_mcp_autoconnect.value=true;BarItems.minecraft_blockbench_mcp_connect.trigger();true`);
  for (let i = 0; i < 200 && !relay.connected(); i++) await sleep(100);
  if (!relay.connected()) throw Error('Editor did not connect initially');
  // Close the relay without touching Blockbench; wait, then bring relay back on
  // the same loopback port and measure until the plugin reconnects.
  await relay.close(); await sleep(1200);
  const outage = await fetch(`http://127.0.0.1:${port}/health`).then(() => false).catch(() => true);
  if (!outage) throw Error('Relay port still answered during outage');
  relay = await startRelay({port, token, pluginFile: plugin});
  const started = Date.now();
  while (!relay.connected() && Date.now() - started < 30000) await sleep(50);
  const reconnectMs = relay.connected() ? Date.now() - started : null;
  evidence.editorReconnectAfterOutageMs = reconnectMs;
  evidence.editorReconnectTargetMs = 10000;
  evidence.editorReconnectPass = reconnectMs !== null && reconnectMs <= 10000;
  // Decode PNGs inside the real Electron renderer (Chromium createImageBitmap).
  const decode = await evaluate(`(async()=>{const rows=[];for(const size of [2048,4096]){const c=new OffscreenCanvas(size,size);const x=c.getContext('2d');x.fillStyle='#358070';x.fillRect(0,0,size,size);x.fillStyle='#183f38';x.fillRect(0,0,16,16);const blob=await c.convertToBlob({type:'image/png'});const t0=performance.now();const bmp=await createImageBitmap(blob);const ms=performance.now()-t0;rows.push({size,bytes:blob.size,decodeMs:Number(ms.toFixed(2)),width:bmp.width,height:bmp.height});bmp.close();}return rows;})()`);
  evidence.textureDecode = decode;
  evidence.pass = {reconnect: evidence.editorReconnectPass, textureDecode: decode.length === 2 && decode.every(r => r.width === r.size && r.height === r.size)};
  writeFileSync(out, JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({app: evidence.app, editorReconnectAfterOutageMs: reconnectMs, editorReconnectPass: evidence.editorReconnectPass, textureDecode: decode, pass: evidence.pass}, null, 2));
} catch (error) {
  evidence.error = String(error?.message ?? error).slice(0, 1500); process.exitCode = 1; console.error(evidence.error);
  try { writeFileSync(out, JSON.stringify(evidence, null, 2) + '\n'); } catch {}
} finally {
  cdp?.close(); await relay.close(); await sleep(150);
}
