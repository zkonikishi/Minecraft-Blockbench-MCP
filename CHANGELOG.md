# Changelog

## 3.0.0 · 正式版

- 插件和 relay 按构建标识成对校验，避免混装同版本的不同构建。升级时请一并替换插件和 relay，再通过 mc_status 核实配对。
- 新增精细建模、UV 与纹理优化、骨骼和布料动态、动作穿模复核、技能特效编辑与多演员导演流程。
- 支持双引擎适配、资源包检查、批处理和 Server MCP 交接。保留 57 个工具、303 个动作、协议 2 和 schema:1。
- 多人观测逐轮逐对核对时序，可另传原始模型核对动作，区分端间一致、动作一致和游戏实测。详见 [3.0 使用说明和验收边界](docs/V3.0.md)。

## 3.0.0-rc.1 · 候选版

更新间接依赖 Hono 4.13.24 → 4.13.28。插件与 relay 使用联合构建标识；检查锁文件、安装目录、启动及复用端口的实际配对，拒绝同版错包。多人同步明确区分端间一致与原始动作一致；新增独立蓝图、初态、父子变换及逐刻数值比对，异常退出不计通过。真实编辑器验收脚本增加矩阵与重连后的配对检查。[验证口径](docs/V3.0.md)

## 3.0.0-dev.11 · 开发版

同片段共享姿态采样、保守裁剪与双倍 FPS 原生复检；双彗尾与花瓣轨迹、倾角、分层/三视图及变速预览；2–4 席多轮同步和逐对延迟审计。原有工具入口和 schema:1 不变。[使用说明与验证边界](docs/V3.0.md)

## 3.0.0-dev.10 · 开发版

布料回正与循环平滑、双股粒子轨迹和缓动、2–4 端动作与粒子证据比对、静默连接回收与编辑器重连实测。[参数及限制](docs/V3.0.md)

## 3.0.0-dev.9 · 开发版

新增逐面 UV 分段骨架、布料离线烘焙、多对穿模修复、技能粒子分层编辑与 MM 时间轴导出。沿用已有工具与 schema:1。[流程与限制](docs/V3.0.md)

## 2.9.0 · 一键生产、批量交付与增量输出

在 mc_rig_scaffold.studio 调用 produce，使用 design 加可选 variants（最多 3 个具名预设）和 production。默认先实机复核再打包；高级选项复用 studio_pack。按条目分离输出，失败或需复核的条目不交付文件。默认仅返回计数与 revision，include_files:true 才带文件内容；existing 可按 SHA-256 跳过相同文件。

默认会打开新标签；不自动关闭标签，不写本地磁盘或服务器。production.check:false 仅运行静态预检，editorChecked 将为 false。批量产物按名称分目录独立使用。动作采样不等于完整游戏实测。

[API](docs/V2.9.md)

## 2.8.0 · 多格式资源与离线交接

studio_pack 的 handoff:true 生成与 mc_server_validate 兼容的双引擎 SHA-256 清单，并列出本次所有材质、特效与 GeckoLib 文件。可选 playback 输入为已转换模型 play-index.json 的 inventory、exclusions 摘要，原样保留来源统计，与当前工程数量分开。

请替换 revision。把返回的 manifest 和两个 .bbmodel 的 JSON 按 bettermodel、modelengine 键传给 mc_server_validate 的 validate 动作。统计来自调用方，不证明外部文件身份。GeckoLib 为实验输出，不安装到游戏或服务器。

[API](docs/V2.8.md)

## 2.7.0 · 动作事件与特效演出

studio_pack 的 cues 将粒子、音效、相机标记绑定到动作和骨骼，按秒与 20 Hz 时间刻度导出时间线。校验片段长度、重复事件与不存在的骨骼；支持按种子生成确定性环、螺旋和爆发采样。

将 revision 换成 studio 返回的值。演出文件是可移植的编排数据，非特定模组脚本。坐标相对挂点，以模型单位计；音效和粒子使用外部资源 ID，不复制素材、不执行命令。

[API](docs/V2.7.md)

## 2.6.0 · 组合动作与阻尼跟随

studio 的 design.combo 支持 2–6 段 attack、hurt、turn 和 ik_reach 组合。对已有片段重采样并按过渡时长平滑衔接，可给发丝、袖摆、腕铃等附属骨骼增加阻尼跟随。转身需要 performance，IK 需要合法的 ik 链。

只为生成骨架新增 combo 片段；不重写源动作和足底支撑。离线离散弹簧不是布料碰撞求解。

[API](docs/V2.6.md)

## 2.5.0 · 像素材质与贴图输出

studio 新增 design.materials，按实际 UV 岛输出同尺寸法线与 ORM 贴图。通过材质角色区分织物、刺绣、金属和宝石。studio_pack 统一输出原色、法线、ORM 和可用的发光图及材质说明，沿用哈希、冲突和去重检查。

法线为切线空间 +Y，ORM 的 R 为常量 255、G 为粗糙度、B 为金属度。是独立资源，不自动安装着色器，不保证引擎自动识别。

[API](docs/V2.5.md)

## 2.4.0 · 图片建模与面部轮廓

mc_rig_scaffold.studio_reference 新增 hullBudget（8–256），生成能直接传给 studio 的轮廓建模配方。单张正面图可用 relief（1–16）生成逐层变化的厚度。人形搭配 hair 可用 face:tapered 收窄下颌。

轮廓相交不是隐藏结构还原。超预算按 2 倍降采样，细节可能合并，hull.scale 和 approximated 标明近似。

[API](docs/V2.4.md)

## 2.3.0 · 正式版

- 延续 57 个公开工具、302 个动作。通过 mc_rig_scaffold 的 studio 选择原版低细节或刺绣风格，studio_reference 可直接从活动模型提取三视图轮廓与四种颜色。
- 新增团扇、腕铃、武器和披风联动，以及快跑和上身转向。新增 deliver：在新标签中检查五个视角、四帧行走画面及九个时点的指定部件重叠；对前裙摆、扇子尝试一次修正并复核。改差时切回原生成标签。
- export 可附加独立发光蒙版。BBModel 数值播放索引记录场景统计与未纳入预览的原因。升级 MCP SDK 至 1.32.3，ws 至 8.23.4。
- [2.3 使用与验收范围](docs/V2.3.md)

## 2.2.0 · 正式版

- 保持 57 个公开工具，302 个动作（按权限和连接状态过滤）。在 mc_model_optimize 中新增 repair：预览越界 UV 和可选的同级重复方块，凭一次性票据提交，可原生撤销。
- mc_rig_scaffold 的 studio 支持三种人物比例、分段发丝、水袖、裙摆和原地步态检查。mc_model_batch 的 build_batch 可将 2–4 组操作合为一次事务，最多 384 项。
- 兼容分离式 groups / outliner 的 BBModel 预览和播放分卷。精简公共参数说明，不恢复旧端点。
- [使用示例与验收范围](docs/V2.2.md)

## 2.1.0 · 正式版

- 默认动作去重：46 个 2.0 名称整理为 21 组，移除旧端点、独立目录及别名分派；保留差异化参数和功能。跨工具按中英日关键词搜索。
- 跨平台管理器、只读本地模型检查、实际 Blockbench 版本上报、主要菜单和目录的中英日显示。详见 [2.1](docs/V2.1.md)。
- [上游复核](docs/V2.1.md#上游和参考)：四个来源无提交差异，补充三个独立参考项目，未复制其代码或引入运行时依赖。

## 2.0.0 — 2026-12-20（Desktop）

- 重复加载同一实例或未变化的设置回调不再重建已连接的桥；桌面验收等待有效心跳后才执行首个写入。

- 修复 Generic 单图整模 UV 打包时工程与纹理单位不同步引起的越界和预览缺面。增加真实桌面双会话权限检查、预览有效像素检查及两份导出文件的重新打开验收。
- Windows 可选当前用户 DPAPI 客户端列表；管理器支持多客户端启动。精简按字段摘要和空计数。

- Relay 超时与失联通知取消；编辑器拒绝过期排队工作。活动写入不再因短锁 TTL 提前解锁。修复陈旧 pong、取消半开探测及旧连接关闭回调影响新连接的问题。
- 单窗口独立状态、清单和统一 provider 路由。pipeline 固定窗口，遇到连接故障不继续写其他工程；支持选择单步字段。
- 状态与工具发现支持精简查询；字段选择先于大数组截断。构建与打包验证同版本 Relay/插件输入配对。
- [迁移说明](docs/MIGRATION-V2.md) · [本轮离线回归](docs/reports/TEST-REPORT.md)

## 2.0.0-dev — 2026-12-16（开发版，未发布）

架构重构与功能整合，**不是正式 2.0.0**；验收通过后才由维护者改版本并发布。

### 变更

- **公开 API v2**：57 个任务工具、326 个动作；旧目录 320 个工具 100% 唯一映射。默认 `/mcp` 只暴露 v2；`/mcp/legacy` 与既有 `/mcp/compact/*` 保留旧行为。
- **多级 LOD 副本生成**：`mc_model_optimize.lod` / 插件 `mc2_model_lod` 按 cube 体积剔除最小、未锁定/未隐藏、非 `hitbox` 名称元素，生成 1–5 个独立 bbmodel 副本；保留 bones/outliner/动画引用，不改当前工程、不写文件。没有 rig/动画重定向或视觉验收；`tests/model-lod.test.mjs` 通过，全量 356。
- **统一参数与包络**：`action/args/detail/fields/editor`；`ok/code/data/runtimeVerified` 必选，`changes/warnings/next` 非空才返回；默认 `summary` 摘要投影，`minimal/full/debug` 可选。自动生成工具目录与新旧映射（`docs/TOOL-CATALOG-V2.md`、`docs/API-V2-MAP.md`、`docs/api-v2-map.json`）。
- **批量编排**：`mc_workflow.pipeline` 在一个 MCP 请求中顺序执行最多 25 个 v2 步骤，执行前预检形状/权限/动作，失败定位 `failedAt`，`stopOnError` 可关闭；它不是跨工具事务，无自动回滚。
- **版本与协议**：`package.json` 版本改为 `2.0.0-dev`、`mcpProtocol=2`；插件/Relay 从同一 manifest 读取版本与协议；小版本同协议兼容；版本不匹配返回结构化 `version_mismatch` 诊断与更新建议。构建产物记录 `dist/build-info.json`；构建先写临时目录并校验后原子替换，自动移除旧版本残留。新增 `verify:build`。
- **单实例 Relay 启动**：启动前探测 `/health` 与需鉴权的 `/relay-info`；已有兼容且 token 一致的 Relay 则复用，不重复启动、不杀进程；端口被未知服务/不兼容 Relay/不同 token 占用时返回明确错误码。
- **多 AI / 多编辑器 Relay**：有状态 MCP 会话（`Mcp-Session-Id`），客户端 token 独立权限（read/edit/export/filesystem/advanced/admin），多编辑器 ID 路由与必须显式指定，工程级写锁，读并发/写独占队列，心跳与主线程响应性检测，自动失联分类，分级超时、熔断/半开探测、请求取消、过期连接/锁清理。未知写结果不自动重试，取消时如实返回 `CANCELLED_OUTCOME_UNKNOWN`。
- **插件**：hello 发送 `version`、`protocol`、`editorId`、`project`；处理 `ping/pong`、`cancel`、`ready.compatible`；重连退避上限 4 s；ToolRegistry 改为读写锁（带只读标注或安全只读名并发，写独占），排队取消只取消尚未开始的调用。
- **动画增强**：新增内部工具 `mc2_animation_optimize`（线性数值关键帧压缩、微小循环接缝平滑，默认 dry-run，`apply:true` 写 Undo）与 `mc2_animation_transition`（两片段共享数值线性轨道间生成过渡片段，默认 dry-run）。纯函数/单元测试通过，并在真实 Blockbench 5.2.4 Desktop 上验证了 apply/Undo/Redo（见下）。
- **真实编辑器动画修复**：首次在 Blockbench 5.2.4 Desktop 上验证新动画工具时发现，替换整个 `animations` 或 `animator.keyframes` 会破坏 Blockbench Undo/只读 getter。现改为保留 live Animator 实例、通过原生 `remove()`/`addKeyframe()` 写入，并验证了 optimize 的 dry-run→apply→读取→Undo→Redo（5→2→5→2 键）及 transition 的创建/重名拒绝/Undo 后重建。真实编辑器冒烟扩展到 22 个 v2 调用。
- **安装/升级/修复/回滚**：管理器新增 `repair`（保留回滚点）、失败保留活动版本、修复后可回滚；`Blockbench-Manager.cmd` 增 Repair；暂存发行包新增版本化离线验证。升级/修复失败自动留在/恢复原活动版本。
- **许可证升级**：根项目从 GPL-3.0-only 改为 **AGPL-3.0-only**；替换根 `LICENSE` 为 AGPL-3.0 全文；同步 `package.json`、`package-lock.json` 根条目、构建 banner、README 中英文、`THIRD_PARTY_NOTICES.md`；上游 GPL 声明保留在 `vendor/`。
- **源码目录改名**：`Minecraft-Blockbench-MCP-Alpha` → `Minecraft-Blockbench-MCP`，旧路径保留 Junction；迁移见 `docs/MIGRATION-V2.md`。
- **开发/验证文档**：新增 `docs/MIGRATION-V2.md`、`docs/V2-FEATURE-MATRIX.md`、`docs/reports/TOKEN-OPTIMIZATION.md`、`docs/reports/PERFORMANCE.md`、`docs/reports/TEST-REPORT.md`、自动目录/映射与机器可读基准；`gpt-tokenizer` 作为 devDependency。
- **保留未提交成果**：原 Server MCP 联动、脚底接触脚本与测试先提交在 `a901f25`，没有丢失或覆盖。
- **Server MCP 离线预检实测**：在本机复制的真实 Server MCP `3.0.0 / AGPL-3.0-only` 副本上，`probeServer` 与 v2 `mc_server_preflight` 对原生 26.3/26.4 均返回 `compatible=true`；带合成双引擎工程的 Relay 测试 15/15 通过（真实 stdio、未登录服务器，`gameConnected=false`）。修正测试 mock 对新应用层心跳的自动 pong。详见 [SERVER-LINK-PREFLIGHT.md](docs/reports/SERVER-LINK-PREFLIGHT.md)。
- **隔离 Paper 26.4 + ModelEngine 真实装载**：在 E 盘新目录启动 Paper 26.4-64 / Java 25 / ModelEngine R4.2.0，实际导入 `mcp_acceptance.bbmodel`（修复合成的 fixture 缺合法 UUID、texture namespace 的问题后 `2 models loaded`、无 Error），白名单测试玩家 `/meg summon mcp_acceptance` 后 Server MCP 3.0.0 观察到 7→14 个 `item_display` 并保持 21 秒。`serverVerified=true` 仅此服务端范围；无客户端渲染，`visualVerified/runtimeVerified=false`；BetterModel 26.4 尚不可用。见 [LIVE-SERVER-ACCEPTANCE.md](docs/reports/LIVE-SERVER-ACCEPTANCE.md)。
- **真实编辑器性能补测**：隐藏后台的 Blockbench 5.2.4 Desktop 中，Relay 关闭 1.2 s 后同端口恢复，插件重新注册耗时 **314 ms**（目标 ≤10 s）；Chromium `createImageBitmap` 解码 2048² PNG **64.7 ms**、4096² PNG **69.1 ms**（单次，不含 GPU 上传/游戏帧）。脚本 `scripts/benchmark-editor-live.mjs`，证据 `docs/reports/editor-live-performance-evidence.json`。

### 已知未完成 / 未验证

- 已完成隔离 profile 的 **Blockbench 5.2.4 Desktop v2 冒烟**（22 调用：状态、新建工程、28 部件龙 scaffold、6 动画槽、关键帧压缩 apply/Undo/Redo、过渡片段创建与 Undo 后重建、贴图、UV pack、quality pass、真实 PNG 返回、pipeline；`editorVerified=true` 仅此有限范围）。**没有** Blockbench Web、完整旧工作流、真实 Minecraft 客户端或隔离 Server 的 2.0 验证：`serverVerified=false`、`runtimeVerified=false`。
- Server 工具：`mc_server_preflight` 与 CLI export/observe 可用；`mc_server_package`（编辑器导出→交接 manifest/SHA-256，不写磁盘）、`mc_server_validate`（manifest/哈希/JSON 离线校验）、`mc_server_feedback`（观察/错误文本→修复建议）已实现为离线辅助，均不连接服务器、不升级 `serverVerified/runtimeVerified`。
- 没有重新在线核对所有 Blockbench 最新稳定版官方 API；未实现多级 LOD、面部/服装专用求解器、通用原生动画控制器编辑、操作系统凭据管理器等，详见功能矩阵。
- 默认逐个调用时，小操作的返回 Token 因统一包络固定开销高于 v1.58.0（受控基准 +24.8%）；只有 `mc_workflow.pipeline` 路径达到 ≥60% 返回下降和 ≥50% 调用下降。详见 Token 报告的完整口径。
- 纹理 2048×2048/4096×4096 解码基准未运行；`editorReconnectAfterOutageMs` 未在真实编辑器上测量。

## 1.58.0 — 2026-12-15（历史）

基线版本：YSM 一键导出/驱动预览、验证重封装、Bedrock 动画导出；318 项自动化测试通过；详见 `docs/UPSTREAM-SYNC.md`、`docs/FX-REFERENCE.md`。
