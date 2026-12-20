// Isolated loopback Minecraft acceptance helper. It logs a test player into a
// server the operator started separately, asks that player (after an explicit
// RCON op on the isolated test server) to run `/meg summon <model>`, and records
// what Server MCP can actually observe. It never stops/restarts the server and
// never claims visual/runtime verification from item-display entities alone.
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {parseArgs} from 'node:util';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {resolve, join} from 'node:path';
import net from 'node:net';

const {values: o} = parseArgs({options: {
  'server-root': {type: 'string'}, 'server-log': {type: 'string'}, out: {type: 'string'},
  port: {type: 'string'}, 'rcon-port': {type: 'string'}, 'rcon-password-file': {type: 'string'},
  username: {type: 'string'}, model: {type: 'string'}, version: {type: 'string'},
  'hold-ms': {type: 'string'}, 'ready-timeout-ms': {type: 'string'},
}});
if (!o['server-root'] || !o.out || !o.port || !o.model) throw new Error('Missing --server-root/--out/--port/--model');
const port = Number(o.port), rconPort = Number(o['rcon-port'] ?? 25600);
if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(rconPort) || rconPort < 1 || rconPort > 65535) throw new Error('Invalid port');
const username = o.username ?? 'McpModelProbe', model = o.model, version = o.version ?? '26.4';
if (!/^\w{1,16}$/.test(username) || !/^[a-z][a-z0-9_]{0,63}$/.test(model)) throw new Error('Invalid username or model id');
const holdMs = Number(o['hold-ms'] ?? 21000), readyTimeoutMs = Number(o['ready-timeout-ms'] ?? 90000);
const serverRoot = resolve(o['server-root']), out = resolve(o.out);
const password = o['rcon-password-file'] ? readFileSync(o['rcon-password-file'], 'utf8').trim() : 'isolated-acceptance-only';
const wait = ms => new Promise(r => setTimeout(r, ms));

async function rcon(commands) {
  const socket = net.createConnection({host: '127.0.0.1', port: rconPort});
  let buffer = Buffer.alloc(0), id = 0; const waiting = new Map();
  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const length = buffer.readInt32LE(0); if (buffer.length < 4 + length) break;
      const packet = buffer.subarray(4, 4 + length), rid = packet.readInt32LE(0), body = packet.subarray(8, -2).toString('utf8');
      buffer = buffer.subarray(4 + length); waiting.get(rid)?.(body); waiting.delete(rid);
    }
  });
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
  const send = (type, payload, rid) => new Promise(res => {
    waiting.set(rid, res); const p = Buffer.from(payload, 'utf8'), b = Buffer.alloc(14 + p.length);
    b.writeInt32LE(10 + p.length, 0); b.writeInt32LE(rid, 4); b.writeInt32LE(type, 8); p.copy(b, 12); socket.write(b);
  });
  const auth = await send(3, password, ++id); if (auth !== '') { socket.destroy(); throw new Error('RCON authentication failed'); }
  const replies = [];
  for (const command of commands) replies.push({command, reply: await send(2, command, ++id)});
  socket.end(); return replies;
}

function text(result) { return result.content?.filter(part => part.type === 'text').map(part => part.text).join('\n') ?? ''; }
async function call(c, name, args, timeoutMs = 15000) {
  return await Promise.race([
    c.callTool({name, arguments: args}),
    new Promise((_, reject) => setTimeout(() => reject(new Error(name + ' timed out')), timeoutMs)),
  ]);
}
async function state(c) {
  try {
    const r = await call(c, 'get-player-state', {}, 5000); if (r.isError) return null;
    const s = JSON.parse(text(r)); return Number.isFinite(s.position?.x) ? s : null;
  } catch { return null; }
}
async function displays(c) {
  const r = await call(c, 'list-nearby-entities', {type: 'item_display', maxDistance: 64});
  const value = text(r); const ids = new Set([...value.matchAll(/^- id=(\d+) /gm)].map(match => match[1]));
  return {isError: !!r.isError, text: value, count: ids.size, ids: [...ids]};
}

mkdirSync(out, {recursive: true});
const receipt = {schema: 1, testedAt: new Date().toISOString(), serverRoot, serverMcpVersion: JSON.parse(readFileSync(join(serverRoot, 'package.json'), 'utf8')).version,
  endpoint: `127.0.0.1:${port}`, username, model, version, holdMs,
  scope: 'isolated Paper 26.4 + ModelEngine R4.2.0; server-side import and item-display observation only', serverVerified: false,
  visualVerified: false, runtimeVerified: false, protocolObserved: false, engineImportObserved: false, summonCommandIssued: false, itemDisplayCount: 0};
const transport = new StdioClientTransport({command: process.execPath,
  args: [join(serverRoot, 'dist', 'main.js'), '--host', '127.0.0.1', '--port', String(port), '--connection-mode', 'native',
    '--version', version, '--username', username, '--auth', 'offline', '--behavior-mode', 'player'], cwd: serverRoot, stderr: 'pipe'});
const client = new Client({name: 'v2-live-acceptance', version: '1'});
const stderrTail = [];
transport.stderr?.on('data', chunk => { const line = String(chunk).trim(); if (line) { stderrTail.push(line); if (stderrTail.length > 40) stderrTail.shift(); } });
try {
  await client.connect(transport);
  const tools = (await client.listTools()).tools.map(tool => tool.name);
  for (const required of ['get-player-state', 'list-nearby-entities', 'send-chat']) if (!tools.includes(required)) throw new Error('Server MCP is missing ' + required);
  receipt.toolCount = tools.length;
  const deadline = Date.now() + readyTimeoutMs; let current = null;
  while (Date.now() < deadline) { current = await state(client); if (current) break; await wait(500); }
  if (!current) throw new Error('Test player did not connect; Server MCP stderr tail: ' + stderrTail.slice(-5).join(' | '));
  receipt.playerBefore = {username: current.username, position: current.position,
    connection: {clientVersion: current.connection?.clientVersion, requested: current.connection?.requestedClientVersion, endpoint: current.connection?.endpoint, mode: current.connection?.mode},
    gameMode: current.gameMode, health: current.health, onGround: current.onGround};
  if (current.connection?.clientVersion !== version || current.connection?.endpoint?.host !== '127.0.0.1' || current.connection?.endpoint?.port !== port)
    throw new Error('Player connected to the wrong endpoint or protocol');
  const op = await rcon(['op ' + username]);
  receipt.rcon = op; // password is deliberately never written
  if (!/operator/i.test(op[0]?.reply ?? '')) throw new Error('Could not op isolated test player: ' + op[0]?.reply);
  await wait(700);
  const sent = await call(client, 'send-chat', {message: '/meg summon ' + model});
  if (sent.isError) throw new Error('send-chat failed: ' + text(sent));
  receipt.summonCommand = '/meg summon ' + model;
  receipt.summonCommandIssued = true;
  const started = Date.now(); let observed = null;
  while (Date.now() - started < 30000) {
    const d = await displays(client); if (d.count > 0) { observed = d; break; } await wait(1000);
  }
  if (!observed) throw new Error('No item_display entities observed within 30s after summon');
  receipt.observationStartedAt = new Date().toISOString();
  receipt.protocolObserved = true; receipt.itemDisplayCount = observed.count; receipt.itemDisplayIds = observed.ids; receipt.entities = observed.text;
  await wait(holdMs);
  const held = await displays(client), after = await state(client);
  receipt.holdObservedAt = new Date().toISOString(); receipt.holdItemDisplayCount = held.count; receipt.holdItemDisplayIds = held.ids;
  receipt.entitiesAfterHold = held.text; receipt.playerAfter = after ? {position: after.position, health: after.health, gameMode: after.gameMode} : null;
  receipt.heldThenStillVisible = held.count > 0;
  if (o['server-log']) {
    const lines = readFileSync(o['server-log'], 'utf8').split(/\r?\n/).map(line => line.replace(/\x1b\[[0-9;]*m/g, ''));
    const marker = 'Importing ' + model + '.bbmodel.';
    let index = -1; lines.forEach((line, i) => { if (line.includes(marker)) index = i; });
    receipt.importBlock = index >= 0 ? lines.slice(index, index + 6) : [];
    receipt.engineImportObserved = index >= 0 && receipt.importBlock.some(line => line.includes(model + '.bbmodel'))
      && receipt.importBlock.some(line => /loaded\.|models loaded\.|Resource pack zipped/.test(line))
      && !receipt.importBlock.some(line => line.includes('--Error:'));
    receipt.summonLog = lines.filter(line => line.includes('issued server command: /meg summon ' + model)).slice(-3);
    receipt.modelLoadWarnings = receipt.importBlock.filter(line => line.includes('--Warning:'));
  }
  receipt.serverVerified = receipt.engineImportObserved && receipt.protocolObserved;
  receipt.note = 'Engine imported the blueprint and Server MCP observed item displays after the real /meg summon command. No Minecraft client rendered a screenshot; visualVerified and runtimeVerified remain false.';
  console.log(JSON.stringify({protocolObserved: receipt.protocolObserved, engineImportObserved: receipt.engineImportObserved,
    itemDisplayCount: receipt.itemDisplayCount, holdItemDisplayCount: receipt.holdItemDisplayCount, serverVerified: receipt.serverVerified,
    player: receipt.playerBefore.position, ids: receipt.itemDisplayIds}, null, 2));
} catch (error) {
  receipt.error = String(error?.message ?? error).slice(0, 1500); receipt.stderrTail = stderrTail.slice(-10); process.exitCode = 1;
  console.error(receipt.error);
} finally {
  await client.close().catch(() => {});
  writeFileSync(join(out, 'live-server-evidence.json'), JSON.stringify(receipt, null, 2) + '\n');
}
