# Architecture

## 2.0.0 additions

The default `/mcp` endpoint now serves a **v2 facade** (`relay/api-v2.mjs`): 57 task tools with uniform `{action,args,detail,fields,editor}` input, compact per-action schemas loaded on demand through `mc_tool_catalog`, and uniform envelopes. The facade resolves each action to the existing editor provider tool, validates its schema, then dispatches through the same authenticated Relay path. `/mcp/legacy` and the v1 `/mcp/compact/*` profiles keep old tool names and behaviour; all 320 old catalog names map uniquely to v2 (plus two v2-only internal animation tools). `mc_workflow.pipeline` orchestrates up to 25 v2 steps in one request with per-step permissions/preflight and failure location; it is orchestration, not a cross-tool transaction.

Relay traffic is now **stateful Streamable HTTP**: each client gets an independent `Mcp-Session-Id`, a client id from its bearer token, and explicit permissions (`read`, `edit`, `export`, `filesystem`, `advanced`, `admin`). Multiple editor WebSockets connect to `/bridge` with editor ids and protocol/version metadata. A compatible single editor is selected automatically; with more than one, the caller must name `editor`. Reads run on a shared reader lane when no write is active (plugin `ToolRegistry`); writes use one exclusive lane per editor and a relay project-level lock. Wrong editors/projects are never guessed.

Protocol compatibility is negotiated from `package.json` (`version` and `mcpProtocol`): same major and protocol are compatible across minor/patch releases; mismatches produce a `version_mismatch` handshake/status with both versions and a suggestion. The plugin sends `protocol`, `editorId` and `project` in hello, answers app-level `ping` with `pong` (main-thread responsiveness), handles `cancel`, and caps reconnect backoff at 4 s. The Relay offers tiered timeouts, queue limits, circuit breaker/half-open probes, heartbeat-unresponsive detection (~7 s default), stale connection cleanup, cancellation that reports `CANCELLED_OUTCOME_UNKNOWN` for possibly-started writes, and no automatic retry of unknown writes. `/health` is minimal; `/relay-info` requires a token and lets a launcher reuse a compatible relay instead of starting a duplicate or killing another process.

Builds go into a sibling staging directory, get a versioned `build-info.json` plus SHA-256 integrity check, then atomically replace `dist/`; the installer (`scripts/manage.mjs`) stages verified version directories with install/upgrade/repair/rollback. Root licensing changed to AGPL-3.0-only while upstream GPL notices remain in `vendor/`. See `docs/MIGRATION-V2.md`, `docs/V2-FEATURE-MATRIX.md`, and `docs/reports/` for measured results and unverified scope. The statements below describe the preserved 1.58 foundation; no 2.0 real Blockbench/game runtime verification has been run.

## 1.58 foundation (preserved)

AI client → authenticated loopback Streamable HTTP MCP → Node relay → authenticated WebSocket → one Blockbench plugin → shared tool registry → original provider handlers.

The desktop and Web variants share the same bundle. No three-server process chain is required. Node-specific file tools are omitted from the Web catalogue. Advanced script/UI/plugin administration tools require a local opt-in. The relay binds IPv4 loopback, validates Host/Origin and bearer authentication, limits outstanding calls, rejects a second editor and validates catalogue/result shapes.

## Source integration

- `src/vendor-runtime.mjs` registers all three selected provider inventories.
- `src/jason-factory.ts` adapts Jason's factory while retaining full Zod parsing.
- `scripts/bundle-options.mjs` applies explicit build transforms: Swag RPC exports and Generic format support; Jason JSON import compatibility; sosadly direct dispatch with workflow checks, JSON-compatible responses and no standalone HTTP server or argument tracing.
- `src/schema.ts` runs integrated schemas on patched Zod 4 with native JSON Schema generation; the bundler maps upstream bare `zod` imports to that adapter. Raw upstream tests use a separate scratch snapshot with pinned test-only Zod 3 / SDK dependencies; those legacy packages are not shipped as production dependencies.
- `src/registry.ts` serializes reads and writes across providers. Each queued call captures the active project and checks it before running.
- `src/engine-audit.ts` reads exported project data; it is neither engine emulation nor resource-pack generation.
- `upstream-lock.json` records the pinned upstream sources' own SHA-256 hashes over 442 files (jason 332, SwagRee 96, sosadly 14). The three vendored source trees use LF and are byte-identical to those commits; `.gitattributes` enforces `vendor/** text eol=lf`, with the YSM `.wasm` kept binary. A fourth source, OpenYSM/YSMParser (local Web build; 4 files under `vendor/ysmparser/`), is pinned by `vendor/ysmparser/provenance.json` instead of the lock. `vendor/` is a selected source snapshot, not a complete clone: it carries the transitive import closure of the registered tool families, including the selected upstream tests and their support modules, plus the Bedrock animation codec and legacy migration but not the headless server. Optional upstream Hytale, server UI and original bridge transports are excluded from runtime.

Imported original guides are attribution/reference material. Their names, setup and scope are upstream-specific; use the root README and live prefixed schemas for this integration.

## Lifecycle limits

Disconnect cancels queued operations but cannot undo or cancel arbitrary already-running upstream JavaScript. Reconnect waits for the prior registry to drain within the same loaded plugin. A client timeout reports uncertain completion. Do not automatically retry a mutation after timeout. Native Undo behavior varies by provider; the shared lane prevents MCP calls from overlapping their edits but is not a universal transaction/rollback system.

The project checks detect manual switching before and after execution. They cannot prevent a user switching tabs midway through an upstream asynchronous handler. Avoid interacting with project tabs while a mutation is running. Uninstall the old plugin before upgrading; re-importing the same file without unloading can create duplicate actions in Blockbench.

Tools are listed from the currently connected editor. Connect Blockbench first, then discover tools. The relay does not push tool-list change notifications; clients must refresh after reconnect or capability changes. MCP cancellation cannot abort arbitrary editor JavaScript. The relay is local-only and not designed as a multi-user remote gateway.

The ordinary tools edit models and can replace or remove content. The advanced toggle only gates general script/UI/plugin administration, not all destructive editing. Save your working project and review AI edits through the editor's normal workflow.

## Verification

`npm test` bundles the actual adapter imports and exercises collision-free inventories, provider validation/read calls, queue/project-change behavior, engine rules, upstream hashes and real MCP SDK HTTP/WebSocket communication with a mock editor. `npm run test:upstream` runs 228 tests (69 shared/host/startup plus 159 sosadly) with output-path adapters.

`npm run test:live -- --confirm-disposable` creates a fresh project in a connected editor, invokes all three provider families, authors texture/UV/keyframes, obtains a PNG view and verifies embedded bitmap/keyframe data in exported `.bbmodel`. It writes a catalogue, full call evidence, preview and model to the test output directory. This creates a test asset, not a finished creature or game-runtime certification.

Build output (`dist/`) contains the plugin bundle `minecraft_blockbench_mcp.js`, the GPL `LICENSE`, `THIRD_PARTY_NOTICES.md`, `SHA256SUMS` and `licenses/` (generated dependency license files, including `sosadly-MIT.txt` and `dependency-inventory.json`). The esbuild direct-eval warning originates in an advanced upstream UI tool; that tool is disabled by default. No upstream script is represented as a hardened sandbox.
