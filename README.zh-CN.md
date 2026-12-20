# Minecraft Blockbench MCP

**2.0.0** · [v2 迁移指南](docs/MIGRATION-V2.md) · [功能覆盖与验证矩阵](docs/V2-FEATURE-MATRIX.md) · [公开工具目录](docs/TOOL-CATALOG-V2.md) · [新旧 API 映射表](docs/API-V2-MAP.md) · [CHANGELOG](CHANGELOG.md)

> **2.0.0 桌面正式版。** 根项目现为 **AGPL-3.0-only**（见 [LICENSE](LICENSE)）；上游 GPL 声明保留在 `THIRD_PARTY_NOTICES.md` 与 `vendor/`。
>
> - **默认入口是 `/mcp` v2**：57 个任务工具，统一 `{action,args,detail,fields,editor}` 包络与 `summary` 输出；动作按需用 `mc_tool_catalog` 发现。旧工具名保留在 **`/mcp/legacy`**，`/mcp/compact/*` v1 compact profiles 行为不变。详见[迁移指南](docs/MIGRATION-V2.md)。
> - **多 AI / 多编辑器 Relay**：兼容的客户端可复用同一 loopback Relay，各自 token 与权限（`read`、`edit`、`export`、`filesystem`、`advanced`、`admin`）。多个 Blockbench 窗口有独立编辑器 ID，写操作按工程加锁且不猜测目标。旧共享 `MINECRAFT_BLOCKBENCH_TOKEN` 仍兼容。
> - **版本/协议**：`package.json` 是唯一版本源（`2.0.0`、`mcpProtocol=2`）；`node scripts/build.mjs` 生成并校验 `dist/build-info.json`，`node scripts/verify-build.mjs` 校验产物。`/mcp` 状态与握手会明确诊断 `version_mismatch`、`unresponsive`、`degraded` 等。
> - **安装**：`Blockbench-Manager.cmd` 支持安装/升级、检查、回滚、启动、连接诊断和修复；`scripts/manage.mjs` 逐版本目录校验并原子切换，升级失败不替换活动版本。
> - **2.0.0 桌面验收**：[373 项项目测试、228 + 1057 项上游回归](docs/reports/TEST-REPORT.md)。[真实 Blockbench 5.2.4](docs/reports/EDITOR-SMOKE.md) 已验证双客户端权限、动画撤销重做、UV、预览、双引擎导出与磁盘重开，不代表游戏内实测。用 Node 22+，插件和 Relay 同包升级。Windows 可选 DPAPI；多客户端权限见迁移指南。
> - **历史验证范围（12 月 16–17 日）**：离线自动测试（356 项）、loopback Relay/MCP SDK、暂存包离线验证、隔离 profile 的**真实 Blockbench 5.2.4 Desktop v2 冒烟（22 个调用）**、真实 Server MCP **3.0.0** 的离线预检（26.3/26.4 兼容，15/15），以及 E 盘独立 **Paper 26.4 + ModelEngine R4.2.0** 的真实导入与召唤观察（`serverVerified=true` 仅此服务端范围）已通过。没有图形客户端渲染确认：`visualVerified=false`、`runtimeVerified=false`；BetterModel 未通过实机；多级 LOD 仅有体积阈值副本生成。见[编辑器冒烟](docs/reports/EDITOR-SMOKE.md)、[Server 预检](docs/reports/SERVER-LINK-PREFLIGHT.md)、[隔离服务端验收](docs/reports/LIVE-SERVER-ACCEPTANCE.md)。

## 1.58.0 历史说明

**1.58.0** · [基岩动画导出与 YSM 重封装](docs/UPSTREAM-SYNC.md) · [YSM 一键转 BBModel 与动作分卷](docs/FX-REFERENCE.md) · [1.51–1.56 用法、验收与限制](docs/1.51-1.56.md)

**未做 Minecraft 游戏内实测。** 此前版本曾在 Blockbench 5.2.4 桌面版核对部分动作。原件可逐字节恢复不等于游戏内物理、音效、粒子或着色完全一致。公开 Web 编辑器尚未完成端到端验收。

- Windows x64 推荐完整解压 `Windows-x64-Portable.zip`，内含 Node.js 24.24.0 和生产依赖。已有 Node.js 22+ 可用 `Windows-offline.zip`；精简 `Windows.zip` 需要本机 Node.js，安装 MCP 还需 npm。不要在前两种包内运行 `npm ci`。
- **只转 YSM**：下载 `YSM-to-BBModel-1.58.0-Windows-x64.zip` 并完整解压，拖文件或文件夹到 `一键转换.cmd`。完整 MCP 包中相同入口是 `YSM-Drop.cmd`，结果写在工具旁的 `导出/`。不需要游戏、Mod、中继或令牌。想输出到输入文件旁，可用完整包的 `YSM-Export.cmd` 或 `YSM-Batch.cmd`。
- `FX.html` 可预览人物、发射点、参考帧差异及动作分卷。将实测的 `*.reference.json` 放在完整工程旁，拖到 `YSM-Compare.cmd` 按文件哈希核对。不会自动采集游戏数据。
- **驱动估算**：仅驱动动作和含时间轴联动的动作会尝试另存为 `DRIVE.bbmodel`。表单示例与零秒赋值仅用于估算，不改变原工程。可用 `PLAY.html` 查看收录情况及定位事件。
- **看动作**：用浏览器离线打开 `PLAY.html`，按名称、别名或 UUID 查找。在 Blockbench 中打开 `PLAY.bbmodel` 或对应分卷，进入动画模式播放。仅收录可用的数值轨道，不执行脚本或特效。**做编辑**：优先打开 `EDIT.bbmodel`，没有则打开 `OPEN.bbmodel`。每次开一卷，修改请另存，保留原件并勿公开私有素材。
- MCP 安装、升级、校验、回滚用 `Blockbench-Manager.cmd`。将私有 `.env` 放在安装目录的 `active.json` 旁。切换版本后，重新载入管理器显示的插件并重启中继。本版还包含原生网格编辑、足部接触校正、UV 检查、精简响应和批量续跑。

[![Release](https://img.shields.io/github/v/release/zkonikishi/Minecraft-Blockbench-MCP?include_prereleases)](https://github.com/zkonikishi/Minecraft-Blockbench-MCP/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)

[English](README.md) | **简体中文**

**1.50.0 历史正式版** · [制作工作台、参数和验收范围](docs/STUDIO-150.md)

同时升级插件和中继，重启后重新连接。保留原有 /mcp；快捷建模用 /mcp/compact/quick，完整工作台用 /mcp/compact/studio。先调用 `mc_studio`，参数 `{"design":{"prompt":"森林龙"}}`，再用返回的 revision 打开、复查或导出。支持自由骨架、轮廓体素化、三维 IK、动作过渡和配方库。时装工坊不在本版范围内。

**[v1.20.0 历史版](https://github.com/zkonikishi/Minecraft-Blockbench-MCP/releases/tag/v1.20.0)** · [升级与验证记录](docs/STUDIO.md)

**1.20.0：** 一句话原型工作流

**1.19.0：** 双引擎与 YSM 交接

**1.18.0：** 轻量设计入口与增量返回

**1.17.0：** 材质与 UV 防渗色

**1.16.0：** 参数化生物设计

**1.15.0：** 连续过渡和步频

**1.14.0：** planted 可生成交替支撑的原地踏步。recovery_offset_ticks 可对新生成的起身动作做双引擎校准（−3 至 +3 tick）。

**1.13.0：** auto_rig 搭配 recovery 可导出需显式播放的起身过渡。动作检查按部件判断重叠，支持用 ground_y 分段检查滑步和下陷。

**1.12.0：** mc_export_engine_variants 支持 auto_rig 和 auto_hitbox，在导出副本上绑定骨骼、补主碰撞箱和六段基础动作。用 brief:true 预检。

**1.11.0：** mc_build_batch 支持 atlas.paint，在透明像素上生成木纹、石材、金属或织物，支持基色和种子。几何、UV、像素共用一条撤销记录。

**1.10.0：** mc_build_batch 新增可选 atlas，自动为新立方体排布 UV、绑定已有纹理，可选复用同方向同尺寸的纹理区域。已有立方体需显式 map:true 才重排；不改 PNG 像素。

**1.9.0：** 在 `/mcp/compact/build` 或日常精简入口用 `mc_build_batch` 批量创建骨骼与立方体、修改已有立方体。默认预检，显式提交后做静态质检，成功只生成一条撤销记录。同步升级插件与 relay。

**[1.8.0](docs/CONTEXT-1.8.md)：** 在 `/mcp/compact/context` 或日常精简入口调用 `mc_context`，下次传 `since` 只读变化。截图选 `economy:true` 可用小图并跳过重复视角。同步更新插件和 relay，旧入口仍可用。

**[1.7.0](docs/COMPACT-1.7.md)：** 低 Token 入口 `/mcp/compact`（日常）和 `/mcp/compact/check`（只检查）。用 `mc_review_batch` 一次检查模型与双引擎导出。精简模式默认只预检，传 `brief:false` 才返回完整模型。同步更新插件与 relay，原 `/mcp` 仍为全量。

**[1.6.0](docs/OPTIMIZATION-1.6.md)：** `mc_quality_pass` 增加可选 `optimize_geometry`，在副本中精简同级重复立方体并统计 UV 覆盖率。减少重复质检、贴图查找和动画逐帧分配。运行依赖与构建工具已更新，请同时更新插件和 relay。

**[1.5.0](docs/VISUAL.md)：** 用 `mc_visual_compare` 锁定多视角取景，对比修改前后或参考 PNG。用 `mc_visual_motion_review` 定位疑似穿模与支撑脚滑动，按返回的时间点复查。请同步更新插件与 relay。

**1.4.0：** 新增 `mc_quality_pass`，一次检查左右比例、骨骼枢轴、贴图和全模型动画。默认预览修正前后差异，传 `include_model: true` 返回副本，不改原工程。微小循环接缝修正需单独开启。请同时更新插件和 relay。

**[1.3.1](docs/OPTIMIZATION-1.3.1.md)：** 优化重连时的工具表构建和目录搜索。动画工具的校验器改为首次使用时编译，首次调用可能略慢。工具定义、权限和配置不变。升级时请同时更换插件与 relay。

**[1.3.0](docs/UPGRADE-1.3.md)：** 用 `anim_plan_model` 规划部件、材质与方块预算，`anim_bevel_cubes` 创建阶梯倒角。规划后请分批建模，单次最多 60 个方块。用 `anim_get_guide` 读取快速指南。当时的离线恢复使用 YSMParser v0.4.1。升级时请同时更换插件与 relay。

**保留 1.2.0 的 UV 修正：** 导出 BetterModel 时，插件会在副本上把方块的逐面 UV 按比例换算到项目分辨率，不缩放 PNG，不改当前工程，独立的 ModelEngine 版本保留原坐标。查看 `report.uvRemaps` 可核对换算结果；传 `remap_uv: false` 可诊断原始坐标。盒式 UV 或与网格共用的贴图需人工检查。详见[导出规则](docs/WORKFLOW-TOOLS.md#automatic-uv-export)。

本版还新增任务分类目录和 Blockbench → Minecraft Server MCP 联动。旧脚本请去掉对 `add_mesh` 重复偏移的手动补偿：`from` 决定起点，`origin` 是枢轴。relay 的 `ws` 固定为 8.23.2。运行版 ZIP 请解压到新目录，执行 `npm ci --omit=dev --ignore-scripts`，配置本地令牌，重启 relay 并重新加载包内插件。使用源码则先执行 `npm ci` 并重新构建。

让 AI 在 **Blockbench 桌面版与 Web 版**中制作 Minecraft 模型、贴图和骨骼动画，
并对接 **BetterModel、ModelEngine、CraftEngine**。

一个 Blockbench 插件、一个本地 MCP 服务，共用串行执行队列。可用工具取决于编辑器和本地设置，以连接后的 `tools/list` 为准。

按任务找工具：先用 `mc_tool_catalog`（参数 `{}`）查看六类功能和首选入口，见[任务目录及用例](docs/TOOL-CATALOG.md)。

[Minecraft Server MCP 联动](docs/SERVER-MCP.md)：可选 `mc_server_preflight` 一次检查原生 26.3 / 26.4 客户端能力和当前工程的双引擎简报，不登录游戏。导出交接与测试服实体观察单独执行。

## 当前实现

- **上游同步。** [参考项目与命令](docs/UPSTREAM-SYNC.md)：补入 Jason 基岩动画导出（`97a8a80d`），保留 SwagRee 与 sosadly 固定快照，使用 OpenYSM `1b84f01c` 本地 Web 构建。一键转换不重封装原件。
- **可校验的发布包。** 暂存包包含生成的依赖许可证清单、`SHA256SUMS`、GPL 正文与
  第三方通知；缺失任何一项，校验门禁都会失败。
- **可复现的上游锁定。** `upstream-lock.json` 记录上游源码自身的 SHA-256，覆盖 442 个
  文件，快照可随时与上游重新比对。
- **1.1.0 历史编辑器与引擎验收。** 连接、自动重连、视觉截图、撤销恢复与完整编辑流程，在
  Blockbench 5.2.1 Web 与已安装的 Blockbench 5.1.6 Desktop 上均通过；导出的模型在
  Paper + ModelEngine R4.2.0 / CraftEngine 26.9.2-SNAPSHOT / BetterModel 3.5.0 上成功
  加载并生成资源包。
- **版本单一来源。** 插件、relay 与 `mc_status` 的版本号全部来自 `package.json`。
- **YSM 离线恢复。** `mc_ysm_inspect` / `mc_ysm_recover` 与离线 CLI 可从 `.ysm` 容器
  恢复 `.bbmodel`、贴图与骨骼动画，无需启动 Minecraft、YSM Mod 或编辑器。
- **动画与视觉复核。** 只读动画诊断、带 dry-run 的骨骼链变体、可播放的连续帧图册，
  以及 6 个公共视觉工具（多视角、局部特写、贴图/UV、动画逐帧、前后对比）。

## 可以做什么

| 方向 | 当前能力 |
| --- | --- |
| 生物建模 | 立方体与网格编辑、多层骨骼、翅膀、尾巴、下颚、挂点和可编辑骨架草模 |
| 贴图与预览 | UV 排布、像素绘制、多视角截图、按当前动画姿态取景 |
| 骨骼动画 | 关键帧、镜像与相位、Molang/Bezier 数据、IK 控制点、姿态预览 |
| BetterModel / ModelEngine | 引擎规范检查、碰撞箱与眼高、骨骼标签、分别导出内嵌贴图的 `.bbmodel` |
| CraftEngine | 静态物品与家具蓝图、动态家具的引擎模型引用、资源包合并配置方案 |
| 模型导入 | 原生 `.bbmodel` JSON 导入；OptiFine CEM/JEM 几何与 UV 导入，保留已有工程 |
| 连接与大文件 | 自动重连、共享执行队列、128 MiB 桥接响应上限 |

骨架模板是制作起点，动画槽需要写入真实关键帧。寻路、战斗 AI 和技能逻辑仍由游戏或
服务器插件负责。

## 引擎支持范围

| 目标 | MCP 负责 | 运行时依赖与边界 |
| --- | --- | --- |
| BetterModel | 生物骨骼、动画制作、规范检查与模型导出 | 服务器安装 BetterModel；行为与技能由服务器侧实现 |
| ModelEngine | 生物骨骼、动画、碰撞箱、标签检查与模型导出 | 服务器安装 ModelEngine；具体特性按目标版本检查 |
| CraftEngine | 静态物品 / 家具蓝图、动态家具模型引用与资源包合并方案 | CE 负责生成与分发资源包；动态模型依赖 BetterModel / ModelEngine |
| YSM | 离线容器解析、bbmodel 恢复与差异报告 | 已验证三个容器族代表样本，运行时语义有边界 |
| 时装工坊 | 已登记离线恢复路线 | 当前没有转换器或可用导入接口 |

## 从源码快速开始

需要 **Node.js 22+**、**Blockbench 5.1+**，以及支持 **Streamable HTTP MCP +
Bearer 请求头**的 AI 客户端。Web 编辑器同样需要本机运行 MCP 服务。

### 1. 安装并启动服务

```powershell
git clone https://github.com/zkonikishi/Minecraft-Blockbench-MCP.git
cd Minecraft-Blockbench-MCP
npm.cmd ci --ignore-scripts
npm.cmd run build
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

将生成的随机值填入 `.env` 的 `MINECRAFT_BLOCKBENCH_TOKEN`，然后启动：

```powershell
npm.cmd start
```

以上命令用于源码构建。使用发布 ZIP 时，按页首说明运行管理器，从当前安装目录加载插件。单独下载插件 JS 不能代替本地服务。

发布页会为每个产物列出 SHA-256 摘要，因此无需额外的校验文件即可核对下载。ZIP 包内的
`manifest.json` 记录了全部文件的 SHA-256，`dist/SHA256SUMS` 覆盖插件 bundle；
具备依赖后可执行 `node scripts/verify-release.mjs <解压目录>` 重新校验整份清单。

### 2. 连接 Blockbench

1. 打开 **文件 → 插件 → 从文件加载插件**，选择 `dist/minecraft_blockbench_mcp.js`。
2. 在设置中找到 **Minecraft MCP token**，填入与服务端相同的值。
3. 保持 bridge URL 为 `ws://127.0.0.1:39800/bridge`。
4. 点击 **工具 → Connect Minecraft MCP**。

Web 版使用相同的文件加载方式。Blockbench 的插件 URL 安装器不接受普通 HTTP 地址；
文件安装的插件也不会自动跨页面重载持久保存。本地 Web 主机可参考
[持久加载与重连说明](docs/LOCAL-WEB-LIFECYCLE.md)。

升级时更新插件和 relay 源码，并重启 relay；已有 token 可继续使用。修改工具设置后
重新连接并刷新客户端工具列表。

### 3. 配置 AI 客户端

以下是连接信息，不同客户端的配置字段可能不同：

```json
{
  "url": "http://127.0.0.1:39800/mcp",
  "headers": {
    "Authorization": "Bearer YOUR_RANDOM_TOKEN"
  }
}
```

连接后调用 `mc_status` 检查版本、当前工程和工具数量。服务仅监听本机回环地址，云端
客户端无法直接访问你电脑的 `127.0.0.1`。一个 relay 同时连接一个编辑器窗口。

### 4. 确认真正连通

MCP 服务启动、客户端发现工具、Blockbench 编辑器连接是三个独立环节。以 `mc_status`
成功返回编辑器状态为准，单纯看到工具列表不代表可以操作模型。

| 现象 | 检查方法 |
| --- | --- |
| 客户端无法连接 MCP | 确认本机服务正在运行、URL 与端口一致、Bearer token 正确 |
| 能列出工具，但提示编辑器未连接 | 在 Blockbench 加载插件，核对 bridge URL 与 token，再执行 Connect Minecraft MCP |
| Web 页面刷新后工具不可用 | 重新加载插件，或按本地 Web 主机说明配置持久加载 |
| 另一编辑器窗口连接失败 | 一个 relay 只连接一个编辑器；先断开原窗口，或继续使用原窗口 |
| 大模型操作超时 | 先检查编辑器中的工程与操作结果，避免重复导入或重复创建 |

## 示例请求

连接后可以直接对 AI 描述目标，例如：

- “制作一个用于 BetterModel 的四足生物，包含下颚、尾巴骨骼和 idle / walk 动画，
  检查后导出。”
- “检查当前模型是否符合 ModelEngine，列出骨骼、贴图和动画问题，修复后分别导出两个
  引擎版本。”
- “把当前 Java Block 模型导出为 CraftEngine 静态家具内容包，并生成资源包合并方案。”

这些是制作任务示例，最终结果仍需预览与引擎验证；AI 不会仅凭骨架模板自动获得完整
动作或战斗行为。

## 三条制作流程

### BetterModel / ModelEngine 生物

先调用 `mc_get_workflow`、`mc_engine_profile`，再创建或导入工程：

1. `mc_create_project` / `mc_import_bbmodel` → 建模与贴图。
2. 编写骨骼动画，使用预览工具检查动作。
3. `mc_audit_model` → 修复目标引擎的兼容性问题。
4. `mc_export_bbmodel` / `mc_export_engine_variants` → 导出。

`target: "both"` 使用保守的共同规则，不表示所有引擎特性都能互转。ModelEngine 的
`animation.override` 必须是布尔值；校验会报告错误，不会擅自补写。详见
[兼容性说明](docs/COMPATIBILITY.md)与[工作流工具](docs/WORKFLOW-TOOLS.md)。

### CraftEngine 物品与家具

调用 `mc_craftengine_profile` 查看范围，再用 `mc_craftengine_export` 生成 CE 内容包
文件清单：

- 静态模型使用 Java Block/Item 工程、逐面 UV 和内嵌 PNG，由 CE 蓝图功能生成资源包
  模型。
- 动态家具引用已安装的 BetterModel / ModelEngine 模型，动画仍由对应引擎负责。
- `mc_craftengine_pack_plan` 生成保留已有条目的合并方案，沿用 CE 的发包流程。

发布包附带内容包安装脚本，支持预检并拒绝覆盖已有目录。MCP 不会自动上传资源包或修改
服务器凭据。完整参数、安装与重载方法见 [CraftEngine 使用说明](docs/CRAFTENGINE.md)。

### 已有模型导入

- `mc_import_bbmodel`：传入解析后的模型 JSON，通过原生 codec 新建工程，要求内嵌
  PNG。[参数与限制](docs/JSON-IMPORT.md)
- `mc_import_cem`：传入 JEM JSON，恢复原生几何与 UV，移除纹理路径并拒绝外部 JPM
  引用；不转换 CEM 动画表达式。[参数与限制](docs/CEM-IMPORT.md)

工具参数以 `tools/list` 返回的 schema 为准。编辑期间避免切换工程；长操作超时后应先
检查编辑器状态再决定是否重试。

## 验证情况

**1.20.0** 的[实测范围和限制](docs/STUDIO.md)单独记录。下表仅为 **1.1.0 历史验收**。

| 范围 | 通过内容 |
| --- | --- |
| 项目回归 | `npm run check` —— 类型检查、构建与 85 项测试 |
| 上游适配 | `npm run test:upstream` —— 117 项测试（69 项 shared/host/startup + 48 项 sosadly） |
| 依赖审计 | `npm audit --omit=dev --audit-level=moderate` —— 0 项告警 |
| 发布门禁 | `scripts/stage-release.mjs` + `scripts/verify-release.mjs` —— 暂存 158 个文件，断言许可证与校验和 |
| 上游锁定 | 每个 vendored 文件都与固定的上游提交一致（428 个文件） |
| Web 编辑器实机 | HTTPS 下的 Blockbench 5.2.1 Web：连接成功（`mode: web`，264 个工具）、relay 重启后约 2 秒自动重连、`craft_capture_views` 返回 PNG、`live-workflow` 44/44 次调用通过 |
| Desktop 编辑器实机 | 已安装的 Blockbench 5.1.6 Desktop（`isApp: true`，`Origin: file://`）：279 个工具、撤销恢复断言、`live-workflow` 44/44 次调用、0 未捕获异常 |
| 引擎实机 | 隔离 Paper 26.3 build 49 + ModelEngine R4.2.0 / CraftEngine 26.9.2-SNAPSHOT / BetterModel 3.5.0：ModelEngine 导入导出的 blueprint、BetterModel 把 13 个骨骼模型打进 `build.zip`、CraftEngine 生成的资源包含 `assets/mcp_ce/*` |
| CI 多平台矩阵 | 10 个任务全绿：7 个平台/Node 检查（ubuntu / windows / macos × Node 22、24，外加 ubuntu × Node 26）+ 3 个 vendored Jason 上游套件 |
| Vendored 上游套件 | `npm run test:jason` —— 76 个文件、1035 项测试，在 `vendor/jason` 内用 `bun test` 原样运行 |
| 升级与回滚 | 从线上 `v0.1.0-alpha.10` 升级到 `1.0.0` 再回滚：打开的工程与 token 始终保留，模型形状完全一致，导入时返回 `previousProject` 不覆写 |
| 稳定运行 | 15 分钟浸泡：284 次调用 + 224 次并发调用 **0 失败**，9 次 relay 重启全部自愈，句柄 13→13、内存无增长 |

以下为历史验收记录，列出供参考：

| 范围 | 已完成的验证 |
| --- | --- |
| Alpha 8 本地 Web | 真实 SDK 连接、211 个工具、CE 导出与合并方案调用，当前工程保持不变 |
| CraftEngine 26.8.2 | 使用 Paper 26.2-121 在隔离环境完成内容加载、资源包生成、验证与压缩 |
| 桌面 Blockbench 5.1.6 | 先前版本已通过真实连接与 44 次制作流程调用 |
| BetterModel 3.4.1 / ModelEngine R4.1.1 | 先前隔离测试已通过模型导入、资源包生成与显示实体数据验证 |

这些记录不代表每个工具、每个模型或未来引擎版本均已验收。上表中的引擎流程是**服务端**验收
——在隔离 Paper 服务器上完成模型导入与资源包生成，并非在运行中的客户端里目视确认。
**图形 Minecraft 客户端效果与实际 Beta 上传尚未验收。** 详见
[引擎运行记录](docs/RUNTIME-ACCEPTANCE.md)与
[CE 验收范围](docs/CRAFTENGINE.md#acceptance-and-boundaries)。

## 开发与工具来源

```powershell
npm.cmd run check
npm.cmd run test:upstream
# 以下操作会在专用测试编辑器中新建工程：
npm.cmd run test:live -- --confirm-disposable
node scripts/live-workflow.mjs --confirm-disposable
# Web 编辑器实机验收，在无头浏览器中运行（一次性安装：npm i playwright-core）：
$env:MINECRAFT_BLOCKBENCH_TOKEN = '<你的 relay token>'
npm.cmd run test:web
```

`BLOCKBENCH_BUILD_DIR` 与 `BLOCKBENCH_TEST_DIR` 可分别指定构建及测试产物目录。原始
上游快照由 `upstream-lock.json` 锁定，适配代码位于 `src/` 和 `scripts/`。详见
[架构说明](docs/ARCHITECTURE.md)。

| 工具前缀 | 来源 |
| --- | --- |
| `craft_*` | [SwagRee/BlockBenchMCP](https://github.com/SwagRee/BlockBenchMCP) |
| `studio_*` | [jasonjgardner/blockbench-mcp-plugin](https://github.com/jasonjgardner/blockbench-mcp-plugin) |
| `anim_*` | [sosadly/blockbench-mcp](https://github.com/sosadly/blockbench-mcp) |
| `mc_*` | 本项目的 Minecraft 工作流、引擎适配、导入与导出工具 |

高级脚本执行、通用 UI 控制与插件管理默认关闭，需在本地编辑器设置中启用。启用后获得
的是本机编辑器权限，不是受限沙箱。

## 后续计划

YSM 离线恢复已在本发布线实现，**时装工坊（AM/AW）仍未实现。** 后续完善 YSM 更多
格式与样本覆盖、动画控制器和复杂材质映射。见 [YSM 范围](docs/YSM.md)与
[开发路线](docs/ROADMAP.md)。

## 许可证

**AGPL-3.0-only**。保留四个上游的作者与许可信息，分发时请同时提供对应源码、许可证与
[第三方通知](THIRD_PARTY_NOTICES.md)。详见 [LICENSE](LICENSE)。

本项目并非 Blockbench、BetterModel、ModelEngine 或 CraftEngine 官方产品。
