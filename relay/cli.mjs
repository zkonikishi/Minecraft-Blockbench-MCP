import { startOrReuseRelay } from './launcher.mjs';
import {resolve} from 'node:path';
import { configuredClients } from './client-config.mjs';
try {
  const outcome = await startOrReuseRelay({
    token: process.env.MINECRAFT_BLOCKBENCH_TOKEN,
    clients: configuredClients(),
    port: Number(process.env.MINECRAFT_BLOCKBENCH_PORT || 39800),
    pluginFile: process.env.MINECRAFT_BLOCKBENCH_PLUGIN_FILE || (process.env.BLOCKBENCH_BUILD_DIR ? resolve(process.env.BLOCKBENCH_BUILD_DIR,'minecraft_blockbench_mcp.js') : new URL('../dist/minecraft_blockbench_mcp.js', import.meta.url)),
  });
  if (outcome.reused) {
    console.error(`Minecraft Blockbench MCP: reusing compatible relay at ${outcome.existing.url} (version ${outcome.existing.relayVersion}, protocol ${outcome.existing.protocolVersion}). No duplicate process was started.`);
  } else {
    const relay = outcome.relay;
    console.error(`Minecraft Blockbench MCP: http://127.0.0.1:${relay.port}/mcp`);
    console.error('Public tools: /mcp (or /mcp/v2).');
    console.error('Load minecraft_blockbench_mcp.js in Blockbench Desktop or Web, set the same token, then Connect Minecraft MCP.');
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void relay.close().then(() => process.exit(0)); });
  }
} catch (error) {
  console.error(`${error.code ?? 'RELAY_START_FAILED'}: ${error.message}`);
  process.exitCode = 1;
}
