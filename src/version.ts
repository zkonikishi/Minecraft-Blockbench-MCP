declare const __MCP_VERSION__: string;
declare const __MCP_PROTOCOL__: number;
/**
 * Injected from `package.json` at build time by `scripts/bundle-options.mjs`.
 * The `typeof` guard keeps unbundled / test imports from throwing.
 */
export const VERSION: string = typeof __MCP_VERSION__ === 'string' ? __MCP_VERSION__ : '0.0.0-unbundled';
/** Bridge/API compatibility number; negotiated by `relay/protocol.mjs`. */
export const PROTOCOL_VERSION: number = typeof __MCP_PROTOCOL__ === 'number' ? __MCP_PROTOCOL__ : 2;
