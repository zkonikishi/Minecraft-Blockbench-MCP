# Minecraft Blockbench MCP

**2.0.0** · [v2 migration guide](docs/MIGRATION-V2.md) · [feature & verification matrix](docs/V2-FEATURE-MATRIX.md) · [public tool catalogue](docs/TOOL-CATALOG-V2.md) · [legacy → v2 map](docs/API-V2-MAP.md) · [CHANGELOG](CHANGELOG.md)

> **2.0.0 stable · Desktop.** This branch is **AGPL-3.0-only** (see [LICENSE](LICENSE)); the upstream GPL notices remain in `THIRD_PARTY_NOTICES.md` and `vendor/`.
>
> - **Default entry is `/mcp` v2**: 57 task tools, one uniform `{action,args,detail,fields,editor}` envelope and `summary` output. Discover actions on demand through `mc_tool_catalog`; old tool names remain on **`/mcp/legacy`** and v1 compact profiles under `/mcp/compact/*` are unchanged. See the [migration guide](docs/MIGRATION-V2.md).
> - **Multi-AI / multi-editor Relay**: one loopback Relay can be reused by compatible clients, each with its own token and permissions (`read`, `edit`, `export`, `filesystem`, `advanced`, `admin`). Multiple Blockbench windows get editor IDs; writes are project-locked and never guessed. Old shared `MINECRAFT_BLOCKBENCH_TOKEN` still works for compatibility.
> - **Version/protocol**: package.json is the single source (`2.0.0`, `mcpProtocol=2`); `node scripts/build.mjs` writes and verifies `dist/build-info.json`; `node scripts/verify-build.mjs` checks artifacts. `/mcp` status and handshake diagnose `version_mismatch`, `unresponsive`, `degraded`, etc.
> - **Installation**: `Blockbench-Manager.cmd` supports install/upgrade, check, rollback, start, doctor and repair. `scripts/manage.mjs` stages verified version directories and switches atomically; failed upgrade keeps the old active build.
> - **2.0.0 Desktop**: [373 project tests, 228 + 1057 upstream checks](docs/reports/TEST-REPORT.md). [Blockbench 5.2.4](docs/reports/EDITOR-SMOKE.md) verified two client roles, animation undo/redo, texture UV bounds, preview and both exported models reopened from disk. This is not in-game verification. Use Node 22+ and install the plugin and relay from the same release. See the migration guide for Windows DPAPI and per-client permissions.
> - **Previous verification scope (Dec 16–17)**: 356 offline tests, loopback Relay/MCP SDK, staged-package offline verification, a limited real **Blockbench 5.2.4 Desktop** v2 smoke (isolated profile, 22 calls including animation optimize apply/Undo/Redo and transition create/Undo), real editor reconnect (314 ms) and PNG decode (2048² 64.7 ms, 4096² 69.1 ms) measurements, an offline Server MCP **3.0.0** preflight (native 26.3/26.4 compatible, synthetic dual-engine relay test 15/15), and a limited isolated **Paper 26.4 + ModelEngine R4.2.0** import/summon observation (`serverVerified=true` only for that server-side scope) passed. No graphical client render or visual verification was performed (`visualVerified=false`, `runtimeVerified=false`); BetterModel is not validated; multi-level LOD currently produces volume-threshold bbmodel copies only. See [editor smoke](docs/reports/EDITOR-SMOKE.md), [Server preflight](docs/reports/SERVER-LINK-PREFLIGHT.md), [live server acceptance](docs/reports/LIVE-SERVER-ACCEPTANCE.md), and [performance report](docs/reports/PERFORMANCE.md); token and performance reports state measured numbers and unmet targets explicitly.

## Historical 1.58.0 material

**1.58.0** · [Bedrock animation export and YSMWriter](docs/UPSTREAM-SYNC.md) · [YSM → BBModel: one-click conversion and animation volumes](docs/FX-REFERENCE.md#english) · [1.51–1.56 guide and limits](docs/1.51-1.56.md)

**Not tested in Minecraft.** Earlier builds had selected poses checked in Blockbench 5.2.4 desktop. Byte-exact source recovery does not guarantee in-game physics, sound, particles or shading. End-to-end testing in the public Web editor is still pending.

- Windows x64: fully extract `Windows-x64-Portable.zip` for bundled Node.js 24.24.0 and runtime dependencies. With Node.js 22+ already installed, use `Windows-offline.zip`. The smaller `Windows.zip` requires local Node.js and, for MCP installation, npm. Do not run `npm ci` inside either bundled package.
- **Just converting YSM?** Extract `YSM-to-BBModel-1.58.0-Windows-x64.zip` and drop files or a folder onto its single `.cmd` launcher. In the full MCP package use `YSM-Drop.cmd`. Results go under `导出/`. No game, mod, relay or token required. For output next to the input, use `YSM-Export.cmd` or `YSM-Batch.cmd` in the full package.
- `FX.html` shows the character, emitter estimates, reference frame differences and clip volumes. Place measured `*.reference.json` files next to the original project and drop them on `YSM-Compare.cmd` for hash-bound comparison. This does not record gameplay.
- **Drive estimates:** eligible input-only and timeline-linked clips are saved separately in `DRIVE.bbmodel` when space permits. Form examples and time-zero constants are estimates, never edits to the source. Use `PLAY.html` to locate events.
- **Preview:** search `PLAY.html` by action name, label or UUID. Open `PLAY.bbmodel` or the listed volume in Animate mode. Only numeric tracks are included; scripts and effects are not replayed. **Edit:** open `EDIT.bbmodel` when present, otherwise `OPEN.bbmodel`. Open one volume at a time, save separately and keep private originals local.
- For MCP run `Blockbench-Manager.cmd`: 1 install/upgrade, 2 verify and locate the plugin, 3 roll back, 4 start the relay, 5 check the connection. Keep your private `.env` next to `active.json`. Reload the matching plugin and restart the relay after switching. This release adds native mesh edits, stance correction, UV checks, compact replies and resumable batches.

[![Release](https://img.shields.io/github/v/release/zkonikishi/Minecraft-Blockbench-MCP?include_prereleases)](https://github.com/zkonikishi/Minecraft-Blockbench-MCP/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)

**English** | [简体中文](README.zh-CN.md)

**1.50.0 stable archive** · [Studio workflow, API and verification scope](docs/STUDIO-150.md)

Update both the plugin and the relay, restart and reconnect. Keep /mcp for the full catalog, or use /mcp/compact/quick for prompts and /mcp/compact/studio for all Studio tools. Call `mc_studio` with `{"design":{"prompt":"forest dragon"}}`, then reuse the revision to open, review or export. Includes cuboid rigs, silhouette hulls, 3D IK, clip transitions and saved recipes. Armourer’s Workshop is excluded.

**[v1.20.0 archive](https://github.com/zkonikishi/Minecraft-Blockbench-MCP/releases/tag/v1.20.0)** · [Upgrade and verification notes](docs/STUDIO.md)

**1.20.0:** mc_make_creature runs preset design, texture, rig, quality repair and engine checks. Start with preview.

**1.19.0:** Use mc_ysm_recover with output:summary or output:model, then pass the selected model to mc_prepare_variants.

**1.18.0:** Use /mcp/compact/design for a small tool list. Reuse the revision as since.

**1.17.0:** Select copper, moss or frost via palette to pack and paint a padded RGBA PNG.

**1.16.0:** mc_design_creature generates standalone editable geometry, not a live project mutation.

**1.15.0:** Use continuous with auto_rig + recovery for a single fall_rise clip.

**1.14.0:** Opt in to planted for an in-place walk on paired legs. Calibrate newly generated recover clips with recovery_offset_ticks (−3 to +3).

**1.13.0:** Opt in to auto_rig + recovery for an explicit death → recover → attack sequence. Motion review now checks individual parts and separates foot contacts with ground_y.

**1.12.0:** mc_export_engine_variants now supports optional auto_rig and auto_hitbox on export copies. Preview with brief:true.

**1.11.0:** Set atlas.paint in mc_build_batch to fill transparent pixels with wood, stone, metal or cloth. Optional base color and seed. One Undo for geometry, UV and pixels.

**1.10.0:** Optional atlas mapping in mc_build_batch binds an existing texture, packs new cube faces and supports opt-in tile reuse. Existing cubes require map:true. No PNG pixels are rewritten.

**1.9.0:** Use `mc_build_batch` via `/mcp/compact/build` or the daily compact endpoint to add groups and cubes and edit existing cubes. Preflight by default; explicit commits run static checks in one undo transaction. Upgrade relay and plugin together.

**[1.8.0](docs/CONTEXT-1.8.md):** Use `mc_context` on `/mcp/compact/context` or the daily compact endpoint. Pass `since` for deltas. Capture with `economy:true` for smaller images and optional repeat suppression. Upgrade both relay and plugin; previous endpoints remain available.

**[1.7.0](docs/COMPACT-1.7.md):** Use `/mcp/compact` for daily work or `/mcp/compact/check` for checks. Run `mc_review_batch` once for quality and both export previews. Compact exports preview by default; pass `brief:false` for full models. Upgrade the plugin and relay together. The original `/mcp` remains full.

**[1.6.0](docs/OPTIMIZATION-1.6.md):** Use `mc_quality_pass` with `optimize_geometry` to compact exact sibling cube duplicates on a copy and report UV coverage. Faster audits, texture lookup and motion sampling. Dependencies and build tools updated; upgrade the plugin and relay together.

**[1.5.0](docs/VISUAL.md):** Lock multiple views with `mc_visual_compare` and compare against a baseline or an aligned PNG. Use `mc_visual_motion_review` to identify possible overlaps and planted-foot drift, then inspect the suggested frames. Update both plugin and relay.

**1.4.0:** Run `mc_quality_pass` to review paired proportions, pivots, UVs and all clips. It previews repairs by default. Set `include_model: true` to receive a separate copy. Tiny rotation seam closure requires opt-in. Upgrade the plugin and relay together.

**[1.3.1](docs/OPTIMIZATION-1.3.1.md):** Faster registry rebuilds on reconnect and indexed catalog search. Animation validators compile on first use, so the first call may take slightly longer. Tool schemas, permissions and configuration are unchanged. Upgrade the plugin and relay together.

**[1.3.0](docs/UPGRADE-1.3.md):** Plan parts, materials and cube budgets with `anim_plan_model`; use `anim_bevel_cubes` for stepped edges. Guided builds use passes of up to 60 cubes. Start with `anim_get_guide` (quickstart). That release used YSMParser v0.4.1. Upgrade the plugin and relay together.

**Retained from 1.2.0:** BetterModel export now scales explicit cube face UVs to the project resolution on a copy. It preserves PNG pixels, the open project and the separate ModelEngine variant. Inspect `report.uvRemaps` or pass `remap_uv: false` to diagnose the original coordinates. Box UV and textures shared with meshes require manual review. See [export behavior](docs/WORKFLOW-TOOLS.md#automatic-uv-export).

This build also adds task-based discovery and a Blockbench → Minecraft Server MCP workflow. Remove previous `add_mesh` double-offset workarounds: `from` sets the start and `origin` the pivot. The relay pins `ws` 8.23.2. For the runtime ZIP, extract into a new folder, run `npm ci --omit=dev --ignore-scripts`, configure the local token, restart the relay and reload the bundled plugin. For a source checkout, use `npm ci` and rebuild first.

Let AI author Minecraft models, textures and skeletal animation in **Blockbench
Desktop and Web**, and export to **BetterModel, ModelEngine and CraftEngine**.

One Blockbench plugin, one local MCP service, one shared serial execution queue. The
available tools depend on editor and local settings; consult `tools/list` after connecting.

Find tools by task: call `mc_tool_catalog` with `{}` for six groups and suggested starting points. See the [task catalog](docs/TOOL-CATALOG.md).

[Minecraft Server MCP integration](docs/SERVER-MCP.md): opt in with `BLOCKBENCH_SERVER_MCP_ROOT` to check native 26.3 / 26.4 client compatibility and the current dual-engine project via `mc_server_preflight` without joining a game. Export and live observation are separate.

## Current implementation

- **Upstream sync.** The [pinned integrations](docs/UPSTREAM-SYNC.md) include Jason’s Bedrock animation exporter (`97a8a80d`), SwagRee, sosadly and a local OpenYSM Web build (`1b84f01c`, after v0.4.1). One-click export does not repack the input.
- **Verifiable packaging.** A staged release now carries a generated dependency
  license inventory, `SHA256SUMS`, the GPL text and the third-party notices, and the
  verification gate fails if any of them is missing.
- **Reproducible upstream pin.** `upstream-lock.json` records the upstream sources'
  own SHA-256 over 442 files, so the snapshot can be re-checked against upstream.
- **Historical 1.1.0 editor, engine, upgrade and stability acceptance.** Connection, automatic reconnect,
  visual capture, undo recovery and the full authoring workflow pass against Blockbench
  5.2.1 Web and the installed Blockbench 5.1.6 Desktop; the exported models load and
  generate resource packs on Paper with ModelEngine R4.2.0, CraftEngine
  26.9.2-SNAPSHOT and BetterModel 3.5.0; upgrading from the released `v0.1.0-alpha.10`
  and rolling back both preserve the open project and the token; and a 15-minute soak
  with 9 relay restarts showed no failures, no handle leak and no memory growth.
- **Single-sourced version.** The plugin, the relay and `mc_status` all derive their
  version from `package.json`.
- **Offline YSM recovery.** `mc_ysm_inspect` / `mc_ysm_recover` and a CLI recover
  `.bbmodel`, textures and bone animation from `.ysm` containers without Minecraft,
  the mod, or an editor.
- **Animation and visual review.** Read-only animation diagnostics, dry-run bone
  chain variants, playable frame atlases, and six shared visual tools (multi-view,
  framing, texture/UV, animation frames, before/after comparison).

## What you can do

| Area | Current capability |
| --- | --- |
| Creature modelling | Cube and mesh editing, multi-level bones, wings, tails, jaws, attachment points, editable skeleton drafts |
| Textures and preview | UV layout, pixel painting, multi-view screenshots, framing from the current animated pose |
| Skeletal animation | Keyframes, mirroring and phase, Molang/Bezier data, IK control points, pose preview |
| BetterModel / ModelEngine | Engine rule checks, hitbox and eye height, bone tags, per-engine `.bbmodel` export with embedded textures |
| CraftEngine | Static item and furniture blueprints, engine model references for dynamic furniture, resource-pack merge plans |
| Model import | Native `.bbmodel` JSON import; OptiFine CEM/JEM geometry and UV import that preserves the existing project |
| Connection and large files | Automatic reconnect, shared execution queue, 128 MiB bridge response limit |

Skeleton templates are a starting point; animation slots still need real keyframes.
Pathfinding, combat AI and skill logic remain the job of the game or server plugin.

## Engine support scope

| Target | What this MCP does | Runtime dependency and boundary |
| --- | --- | --- |
| BetterModel | Creature bones, animation authoring, rule checks, model export | BetterModel on the server; behaviour and skills are implemented server-side |
| ModelEngine | Creature bones, animation, hitbox, tag checks, model export | ModelEngine on the server; verify features against your target version |
| CraftEngine | Static item / furniture blueprints, dynamic furniture model references, pack merge plans | CE generates and distributes the resource pack; dynamic models depend on BetterModel / ModelEngine |
| YSM | Offline container parsing, bbmodel recovery, difference reports | Verified on one representative sample per container family; runtime semantics are bounded |
| Armourer's Workshop | Offline recovery route is registered | No converter or usable import interface yet |

## Quick start from source

Requires **Node.js 22+**, **Blockbench 5.1+**, and an AI client that supports
**Streamable HTTP MCP with Bearer headers**. The Web editor also needs this MCP
service running locally.

### 1. Install and start the service

```powershell
git clone https://github.com/zkonikishi/Minecraft-Blockbench-MCP.git
cd Minecraft-Blockbench-MCP
npm.cmd ci --ignore-scripts
npm.cmd run build
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Put the generated value into `MINECRAFT_BLOCKBENCH_TOKEN` in `.env`, then start:

```powershell
npm.cmd start
```

The instructions above are for a source checkout. For release ZIPs, follow the manager instructions at the top instead. Load the plugin from the active installation. The plugin JS alone does not replace the local service.

The release page lists a SHA-256 digest for every uploaded asset, so a download can be
checked without a separate checksum file. Inside the ZIP, `manifest.json` records a
SHA-256 for all packaged files and `dist/SHA256SUMS` covers the plugin bundle;
with dependencies present, `node scripts/verify-release.mjs <unpacked-directory>`
re-checks the whole manifest.

### 2. Connect Blockbench

1. Open **File → Plugins → Load Plugin from File** and select
   `dist/minecraft_blockbench_mcp.js`.
2. Find **Minecraft MCP token** in the settings and enter the same value as the
   server.
3. Keep the bridge URL at `ws://127.0.0.1:39800/bridge`.
4. Click **Tools → Connect Minecraft MCP**.

The Web edition uses the same file-loading path. Blockbench's plugin URL installer
does not accept plain HTTP; a file-loaded plugin is also not persisted across page
reloads. See [persistent loading and reconnect](docs/LOCAL-WEB-LIFECYCLE.md) for a
local Web host.

When upgrading, update both the plugin and the relay sources and restart the relay;
an existing token keeps working. Reconnect and refresh the client's tool list after
changing tool settings.

### 3. Configure your AI client

These are the connection details; field names differ between clients:

```json
{
  "url": "http://127.0.0.1:39800/mcp",
  "headers": {
    "Authorization": "Bearer YOUR_RANDOM_TOKEN"
  }
}
```

Call `mc_status` after connecting to check the version, the current project and the
tool count. The service listens on the loopback interface only, so a cloud client
cannot reach `127.0.0.1` on your machine. One relay serves one editor window.

### 4. Verify it really works

Starting the MCP service, the client discovering tools, and Blockbench connecting are
three independent steps. Treat a successful `mc_status` that returns editor state as
the signal; seeing a tool list alone does not mean you can edit a model.

| Symptom | What to check |
| --- | --- |
| Client cannot reach the MCP service | The service is running, the URL and port match, and the Bearer token is correct |
| Tools list, but the editor is reported as disconnected | Load the plugin in Blockbench, check the bridge URL and token, then run Connect Minecraft MCP |
| Tools stop working after a Web page reload | Reload the plugin, or configure persistent loading as described for the local Web host |
| A second editor window fails to connect | One relay serves one editor; disconnect the first window or keep using it |
| A model operation times out | Inspect the project and the result in the editor first, and avoid duplicate imports or duplicate creation |

## Example requests

Once connected you can describe a goal directly, for example:

- "Build a quadruped for BetterModel with jaw and tail bones and idle / walk
  animations, check it, then export."
- "Check whether the current model conforms to ModelEngine, list the bone, texture
  and animation problems, fix them, and export both engine variants."
- "Export the current Java Block model as a CraftEngine static furniture content pack
  and generate the resource-pack merge plan."

These are authoring examples; results still need previewing and engine verification.
AI does not get complete motion or combat behaviour from a skeleton template alone.

## Three authoring workflows

### BetterModel / ModelEngine creatures

Call `mc_get_workflow` and `mc_engine_profile` first, then create or import a project:

1. `mc_create_project` / `mc_import_bbmodel` → modelling and texturing.
2. Author bone animation and check the motion with the preview tools.
3. `mc_audit_model` → fix the compatibility problems for the target engine.
4. `mc_export_bbmodel` / `mc_export_engine_variants` → export.

`target: "both"` applies conservative shared rules; it does not mean every engine
feature converts. ModelEngine's `animation.override` must be a boolean — validation
reports an error instead of writing a value for you. See
[compatibility](docs/COMPATIBILITY.md) and
[workflow tools](docs/WORKFLOW-TOOLS.md).

### CraftEngine items and furniture

Call `mc_craftengine_profile` to inspect the scope, then `mc_craftengine_export` to
generate the file manifest of a CE content pack:

- Static models use a Java Block/Item project, per-face UV and an embedded PNG, and
  CE blueprints generate the resource-pack model.
- Dynamic furniture references an installed BetterModel / ModelEngine model; the
  corresponding engine still owns the animation.
- `mc_craftengine_pack_plan` produces a merge plan that preserves existing entries
  and follows CE's normal pack distribution.

The release ships a content-pack installer that pre-checks and refuses to overwrite an
existing directory. The MCP never uploads a resource pack or modifies server
credentials. See [CraftEngine](docs/CRAFTENGINE.md) for full parameters, installation
and reloading.

### Importing existing models

- `mc_import_bbmodel`: pass parsed model JSON and create a project through the native
  codec; embedded PNGs are required. [Parameters and limits](docs/JSON-IMPORT.md)
- `mc_import_cem`: pass JEM JSON to restore native geometry and UV, strip texture paths
  and reject external JPM references; CEM animation expressions are not converted.
  [Parameters and limits](docs/CEM-IMPORT.md)

Tool parameters are defined by the schemas returned from `tools/list`. Avoid switching
projects while editing; after a long operation times out, inspect the editor state
before deciding whether to retry.

## Verification status

For **1.20.0**, see [verification and limitations](docs/STUDIO.md). The table below records **1.1.0** only.

| Scope | What passes |
| --- | --- |
| Project regression | `npm run check` — type checking, build and 85 tests |
| Upstream adaptation | `npm run test:upstream` — 117 tests (69 shared/host/startup plus 48 sosadly) |
| Dependency audit | `npm audit --omit=dev --audit-level=moderate` — 0 advisories |
| Release gate | `scripts/stage-release.mjs` + `scripts/verify-release.mjs` — 158 staged files, licenses and checksums asserted |
| Upstream pin | Every vendored file matches the pinned upstream commit (428 files) |
| Web editor acceptance | Blockbench 5.2.1 Web over HTTPS: connected (`mode: web`, 264 tools), auto-reconnected in ~2 s after a relay restart, `craft_capture_views` returned a PNG, and `live-workflow` passed 44/44 calls |
| Desktop editor acceptance | Installed Blockbench 5.1.6 Desktop (`isApp: true`, `Origin: file://`): 279 tools, undo recovery assertions, `live-workflow` 44/44 calls, 0 uncaught exceptions |
| Engine acceptance | Isolated Paper 26.3 build 49 with ModelEngine R4.2.0, CraftEngine 26.9.2-SNAPSHOT and BetterModel 3.5.0: ModelEngine imported the exported blueprint, BetterModel packed 13 bone models into `build.zip`, and CraftEngine generated a resource pack containing `assets/mcp_ce/*` |
| CI matrix | 10 jobs green: 7 platform/Node checks (ubuntu / windows / macos × Node 22 and 24, plus ubuntu × Node 26) and 3 runs of the vendored Jason upstream suite |
| Vendored upstream suite | `npm run test:jason` — 1035 tests across 76 files, run unmodified with `bun test` from inside `vendor/jason` |
| Upgrade and rollback | From the released `v0.1.0-alpha.10` to `1.0.0` and back: the open project and the token survived both, the model shape stayed identical, and import returns `previousProject` instead of overwriting |
| Stability soak | 15 minutes: 284 calls plus 224 concurrent calls with **0 failures**, 9 relay restarts all recovered by the plugin, handles 13 → 13 and no memory growth |

Historic acceptance records, listed for context:

| Scope | Completed verification |
| --- | --- |
| Alpha 8 local Web | Real SDK connection, 211 tools, CE export and merge-plan calls, active project unchanged |
| CraftEngine 26.8.2 | Content loading, resource-pack generation, verification and compression in an isolated environment on Paper 26.2-121 |
| Desktop Blockbench 5.1.6 | Real connection and 44 authoring-flow calls in an earlier version |
| BetterModel 3.4.1 / ModelEngine R4.1.1 | Model import, resource-pack generation and display-entity data verification in earlier isolated tests |

These records do not cover every tool, every model or future engine versions. The engine
flows above were verified **server-side** — model import and resource-pack generation on
an isolated Paper server — and not by eye in a running client. **The graphical Minecraft
client result and the actual Beta upload have not been accepted.** See
[runtime acceptance](docs/RUNTIME-ACCEPTANCE.md) and
[CE acceptance scope](docs/CRAFTENGINE.md#acceptance-and-boundaries).

## Development and tool sources

```powershell
npm.cmd run check
npm.cmd run test:upstream
# The following create a new project in a dedicated test editor:
npm.cmd run test:live -- --confirm-disposable
node scripts/live-workflow.mjs --confirm-disposable
# Web editor acceptance in a headless browser (one-off: npm i playwright-core):
$env:MINECRAFT_BLOCKBENCH_TOKEN = '<your relay token>'
npm.cmd run test:web
```

`BLOCKBENCH_BUILD_DIR` and `BLOCKBENCH_TEST_DIR` set the build and test output
directories. Original upstream snapshots are pinned by `upstream-lock.json`; the
adaptation code lives in `src/` and `scripts/`. See
[architecture](docs/ARCHITECTURE.md).

| Tool prefix | Source |
| --- | --- |
| `craft_*` | [SwagRee/BlockBenchMCP](https://github.com/SwagRee/BlockBenchMCP) |
| `studio_*` | [jasonjgardner/blockbench-mcp-plugin](https://github.com/jasonjgardner/blockbench-mcp-plugin) |
| `anim_*` | [sosadly/blockbench-mcp](https://github.com/sosadly/blockbench-mcp) |
| `mc_*` | This project's Minecraft workflows, engine adaptation, import and export tools |

Advanced script execution, general UI control and plugin administration are off by
default and must be enabled in the local editor settings. Enabling them grants local
editor privileges, not a restricted sandbox.

## Roadmap

Offline YSM recovery shipped in this line; **Armourer's Workshop (AM/AW) is still not
implemented.** Next: broader YSM format and sample coverage, animation controllers and
complex material mapping. See [YSM scope](docs/YSM.md) and
[development roadmap](docs/ROADMAP.md).

## License

**AGPL-3.0-only.** The four upstream projects' authors and licenses are preserved;
when redistributing, also provide the corresponding source, the licenses and the
[third-party notices](THIRD_PARTY_NOTICES.md). See [LICENSE](LICENSE).

This project is not an official Blockbench, BetterModel, ModelEngine or CraftEngine
product.
