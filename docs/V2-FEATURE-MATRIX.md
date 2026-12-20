# 2.0.0 功能覆盖与验证矩阵

**2026-12-20 更新**：[本轮 373 项项目测试及 228 + 1057 项上游测试](reports/TEST-REPORT.md)通过；窗口隔离、批处理返回、过期请求与构建配对见[迁移说明](MIGRATION-V2.md)。本轮桌面实测见 [Desktop](reports/EDITOR-SMOKE.md)，Windows Relay 可选 DPAPI。以下为此前开发版验收范围，保留历史实机记录，不将其视为新构建实测。

生成时间：2026-12-16 · 版本 `2.0.0-dev` · 协议 2

**范围声明：** 本版在本机完成了静态检查、自动化测试（356 项）、loopback Relay/MCP SDK、暂存包离线验证，并在**独立 profile 的 Blockbench 5.2.4 Desktop** 上完成了有限的 v2 真实编辑器冒烟（22 个调用，含关键帧压缩 apply/Undo/Redo 与过渡片段创建/Undo，详见 [EDITOR-SMOKE.md](reports/EDITOR-SMOKE.md)）、真实重连/PNG 解码补测与隔离 Paper 26.4 + ModelEngine 服务端导入/召唤观察。没有操作正在运行的共享 Relay/Blockbench；仅操作了 E 盘独立隔离测试服并已停止，没有上传/下载私有样本，没有推送 GitHub 或发布正式版。验证层级使用五个布尔层：`staticVerified`、`editorVerified`、`exportVerified`、`serverVerified`、`runtimeVerified`；不得把静态/离线成功写成游戏内通过。

## 1. 数量与入口

| 项目 | 结果 |
|---|---:|
| 声明的 v2 公开工具 | 57（工具入口均已实现；Server package/validate/feedback 为离线辅助，不代表服务端验收） |
| 旧工具（完整旧目录，含 2 个 v2 新增内部工具分类） | 322 个名字；其中 **320 个旧能力全部唯一映射**；2 个内部名 `mc2_animation_optimize` / `mc2_animation_transition` 是新能力 |
| 动作总数 | 326 个动作定义（自动统计见 `docs/api-v2-map.json`） |
| 默认实际可暴露上限（桌面高级、Server 预检开启且插件提供内部能力） | 57；Server 预检未配置时少 1 个 = 56 |
| 旧工具默认暴露 | 0；通过 `/mcp/legacy` 或 `/mcp/compact/*` 兼容访问 |
| 公开工具映射未覆盖旧名 | 0（`docs/V2-COVERAGE.json`） |
| 映射验证 | `tests/api-v2.test.mjs` 逐个比对旧目录与 runtime 清单 |

## 2. Blockbench 能力覆盖矩阵

“已有入口”指 2.0.0-dev v2 工具或保留的旧能力；“验证”中 `静态` 包含单元测试、源码/清单检查、loopback 仿真；`Desktop smoke` 仅指 [EDITOR-SMOKE.md](reports/EDITOR-SMOKE.md) 的有限真实 Blockbench 5.2.4 Desktop 流程（不代表表中全部动作已实机验证）。

| 领域 | v2 入口 / 现有能力 | 状态 | 本版验证 | 说明 |
|---|---|---|---|---|
| 工程管理 | `mc_project_create/open/save/manage/admin`；工程信息、上下文、撤销/重做、集合、作用域 | 已整合 | 静态 + Relay 仿真 + Desktop smoke（create） | `/mcp/legacy` 旧接口保留；3 个创建实现统一 `create`，按字段/provider 路由 |
| Cube | `mc_model_create/edit/batch/query`；`mc_build_batch` 的有预检/ticket/commit 的事务 | 已整合 | 静态；旧 build-batch 测试通过 | 创建/修改在 Relay 层做 schema 预校验后转内部工具 |
| Mesh | `mc_model_mesh`：挤出、细分、knife、环切、移点、合并、面选择、删除 | 已整合 | 静态 | 以插件提供的能力为准，Web/Desktop 差异仍由插件清单处理 |
| Group | `mc_model_create/add_group`、`mc_model_edit`、`mc_bone_*` | 已整合 | 静态 | 重挂父级与手臂/尾等标签沿用既有工具 |
| Locator / NullObject / IK | `mc_model_create.control_node`、`mc_bone_bind`（IK/权重）、Armature 工具 | 部分覆盖 | 静态 | 原生 Locator/NullObject 的专用新增适配未做全量实机核对 |
| Texture | `mc_texture_create/apply/paint/query`、`mc_import_asset`、`mc_export_texture`、`mc_effect_manage` | 已整合 | 静态 + Desktop smoke（创建 128×128 贴图） | 图片返回保持 MCP image content；summary 不返回 Base64 |
| UV Editor | `mc_uv_edit`、`mc_uv_optimize`、`mc_texture_query.get_uv_layout/map` | 已整合 | 静态 + Desktop smoke（pack_box_uv） | 自动排布、自动修 UV 沿用上游 provider，未在本版新增求解算法 |
| Paint | `mc_texture_paint`：像素、形状、笔刷、填充、渐变、图层、选区、调色板 | 已整合 | 静态 | 真实 Web canvas 验收未在本版运行 |
| 骨骼 | `mc_bone_create/edit/bind/query`、`mc_rig_scaffold`、Armature | 已整合 | 静态 + Desktop smoke（龙 scaffold 28 部件） | 包括父级检查、左右侧、权重、IK、骨架生成 |
| 动画片段 / 关键帧 | `mc_animation_create/edit/query/preview/generate/retarget` | 已整合 | 静态 + Relay 仿真 + Desktop smoke（创建 6 个动画槽） | 数值关键帧保留；表达式/Bezier 不强行求值 |
| 动画控制器 | YSM：`mc_ysm_director`、`mc_ysm_convert`；原生 Blockbench 控制器 | 部分覆盖 | 静态 | YSM 控制器离线检查有；未发现/实现专用原生控制器全量编辑入口 |
| Timeline / Keyframe | `mc_animation_edit`（时间轴、图编、缓动、批量）、`mc_animation_retarget` | 已整合 | 静态 | GeckoLib 缓动 get/list/set/reverse 都保留 |
| Molang | 变量表、脚本化关键帧、YSM 表达式/动画保留 | 部分覆盖 | 静态 | 数值诊断明确跳过未求值/非数值轨道；不提供通用 Molang 执行器或安全沙箱承诺 |
| Display | `mc_display_edit`（进入显示模式、读写展示变换） | 已整合 | 静态 | — |
| Camera / Preview | `mc_animation_preview`、`mc_review_visual`（offscreen view、截图、对比、参考图） | 已整合 | 静态 + 旧测试 + Desktop smoke（真实 PNG 返回） | 图像 content 与摘要资源引用分离；截图只证明返回链路，不是视觉质量验收 |
| Undo / Redo | `mc_project_save` 的 `undo/redo/save_checkpoint`、`undo_stack` | 已整合 | 静态 | 主要插件 provider 的单写者串行泳道保留；不等同于跨 provider 通用事务 |
| Codec / 导入导出 | `mc_import_model/asset`、`mc_export_model/animation/pack/texture`、`mc_export_model.export_engine_variants` | 已整合 | 静态 + 暂存包离线验证 | 暂存包验证只做离线 YSM/Bedrock 导出与 repack；未做目标 Minecraft 实机导入 |
| 插件扩展 / 高级管理 | `mc_project_admin`（脚本、UI、插件安装/卸载）；`mc_workflow` 能力查询；Blockbench 5.2 `mc_diagnose.blockbench_52` | 默认关闭 | 静态 | 高级工具仍需插件 Advanced 设置 + Relay `advanced` 权限；不把上游 eval 当安全沙箱 |
| Blockbench 官方 API 版本 | 以仓库已固定的 Blockbench 5.x / 5.2 工具及适配层为准 | 未重新在线核查 | 静态 | 本会话未联网核对“当下最新稳定版”与全部官方 API；该项保持未验证，详见 §4 |
| Camera/参考图/UI 高级扩展 | 实验性上游能力 | 部分 | 静态 | 依赖私有/不稳定 UI 的入口只在高级模式且不保证跨版本稳定 |

## 3. 建模与动画智能化清单

| 能力 | 2.0.0-dev 状态 | 证据 / 缺口 |
|---|---|---|
| 自动对称建模、镜像审计 | 已有：`mc_model_edit.mirror_element`、`mc_model_batch.mirror_elements`、`mc_review_model.audit_symmetry` | 上游/静态测试；不是自动替用户决定对称面 |
| 自动骨骼层级 / 旋转中心 / 比例 | 已有：`mc_bone_create.create_rig`、`mc_rig_scaffold.scaffold_creature/studio`、`quality_pass` 的 pivot/bone 检查 | 通用能力；特定脸型/服装没有专用求解器 |
| 穿模/重叠面/Z-fighting 检测与修复 | 已有：`mc_visual_motion_review`、`mc_review_model.check_model`、`mc_model_optimize.fix_z_fighting/audit_complexity` | 静态测试；复杂旋转/蒙皮穿模仍需真实预览 |
| UV 自动排布/修复 | 已有：`mc_uv_optimize.pack_uv/auto_uv_cubes/pack_box_uv/auto_uv_mesh` | 依赖 Blockbench/provider 实现；自动压缩/重排不会静默丢 UV |
| 纹理分辨率匹配 | 已有：`mc_texture_create.mc_texture_workflow`、`mc_export_model` 的 remap UV | 静态 |
| 多级精度模型（LOD） | **已实现副本生成**：`mc_model_optimize.lod` / `mc2_model_lod` | 按 cube 体积从小到大去掉最小、未锁定/未隐藏、非 `hitbox` 名称元素，生成 1–5 个独立 bbmodel 副本；保留 bones/outliner/动画引用。只返回副本、不改当前工程、不写文件，没有骨骼简化/动画重定向/视觉验收；`tests/model-lod.test.mjs` 通过 |
| 可逆优化方案 | 部分：`mc_quality_pass optimize_geometry`、`mc_model_optimize.bevel_cubes`、新增关键帧压缩 `mc_animation_optimize`（默认 dry-run，`apply` 写 Undo） | 关键帧压缩在真实 Blockbench 5.2.4 通过 apply→读取→Undo→Redo（5→2→5→2）；Bezier/表达式/锁轨仍跳过，完整角色视觉未验收 |
| 面部立体轮廓、下巴脸颊过渡、二次元五官比例、防阶梯面 | **无专用一键求解器** | 通用方块/网格/倒角/挤压/测量可做，但不能声称已自动解决《血红嫁衣》经验问题 |
| 发丝分层、衣袖/裙摆层次 | 部分：`mc_model_create.hair/flare/wing/extrude_chain` 可建模 | 无专用服装自动分层/布料求解 |
| 鞋底贴地与脚底接触 | 已有：`mc_quality_pass` 的 `contact` 分析/plant、`scripts/foot-contact.mjs`、`mc_visual_motion_review` | 原未提交成果已保留并提交；本版未重跑真实编辑器 |
| 饰品独立骨骼、手指与道具握持 | 通用骨骼/权重/父子/手臂标签可用 | 没有专用握持/饰品绑定自动方案；不声称已实现 |
| 自动步态 | 已有：`mc_animation_generate.generate_animation` / `animate_mechanism` | 生成质量依赖 rig；本版未做真实步态视觉验收 |
| 防滑步、重心、惯性、发丝/衣袖/饰品次级运动 | 部分：质量检查的 contact/stance、`mc_animation_generate.animation_chain` 追随、`mc_rig_scaffold.studio` 的 secondary | 通用参数化；不是物理仿真，未在游戏内验证 |
| 动画循环平滑/过渡衔接 | **新增** `mc_animation_optimize`（压缩冗余线性关键帧、微小首尾接缝）、`mc_animation_transition`（两片段间共享数值线性轨道的过渡片段，`detail/summary` 预览，`apply:true` 才写） | 新增纯函数测试通过；非数值/非共享轨道明确跳过，不宣称通用无损或自动全动画适用 |
| 武器/道具联动 | 通用父子/动画轨道/脚本关键帧可用 | 无专用联动生成器 |
| 动画穿模、运动范围、关键帧压缩、过渡 | `mc_review_animation`、`mc_animation_optimize`、`mc_animation_transition`；原 `mc_visual_motion_review`、`mc_animation_chain` | 静态/单元测试；真实 Blockbench 5.2.4 已验证线性关键帧压缩与过渡 apply/Undo/Redo 受控样例；穿模/复杂动画视觉未验收 |

## 4. Blockbench 适配核查与缺口

- 2.0.0-dev **沿用** 1.58.0 固定的 Blockbench 5.x/5.2 适配层（`src/blockbench-52.ts`、上游锁文件与 `UPSTREAM-LOCK` 记录）；没有修改 `vendor/` 上游源码快照。
- 本会话**没有**重新在线核对“开发时最新稳定版 Blockbench”与官方 API 逐项 diff；这是明确的未完成项。任何由于上游新版本新增的 Mesh/Controller/Timeline 等 API 都尚未实现或验证，不得据本表声称覆盖最新版。
- 覆盖矩阵中的“已整合”只表示 v2 有入口且旧实现/参数保留；不等于表中所有动作已在最新 Blockbench 版本上实际运行。`editorVerified=true` 仅适用于 Blockbench 5.2.4 Desktop 的那 22 个 v2 冒烟调用（含受控的动画压缩/过渡 Undo/Redo 样例）；Web、其它版本、全部 326 动作、完整导出/所有 Undo 路径/复杂动画视觉均未覆盖。

## 5. YSM 一键转换

- v2 入口：`mc_ysm_inspect`（`ysm_inspect`）、`mc_ysm_convert`（`ysm_recover` / `ysm_export`；无 inbox 时 export 不可用）、`mc_ysm_preview`（`ysm_director` / `ysm_fx`）。
- 原转换器、损失报告、手动/批量导出、恢复缓存校验、重新打包与解析器锁文件的既有测试全部通过；新增暂存包 `verify-release` 走通 `/mcp` → `mc_ysm_convert.ysm_recover` 的离线恢复。
- 保留原始骨骼名称/层级/旋转中心、可恢复动画数值/表达式标注、多模型/附件关联由原转换器能力与测试覆盖；近似项在报告中标注，**不宣称无损**。
- 时装工坊 `.armour/.awskin` 仍未开发；私人样本未加入仓库或上传。YSM 转换后的真实 Blockbench 回读不在本次 22 调用 Desktop smoke 内，仍未验证。

## 6. Minecraft Server MCP 联动

| 项目 | 状态 |
|---|---|
| 保留的未提交联动代码与测试 | 已纳入提交 `a901f25`，并随本分支保留 |
| `mc_server_preflight`（v2 action `server_preflight`） | 可用；仅操作者配置 `BLOCKBENCH_SERVER_MCP_ROOT` 时注册，离线探测工具/能力/协议，不登录游戏。已对复制到 E 盘隔离区的真实 Server MCP **3.0.0 / AGPL-3.0-only** 副本验证原生 26.3/26.4 均 `compatible=true`；真实 Relay 测试含合成双引擎工程 **15/15 通过**，详见 [SERVER-LINK-PREFLIGHT.md](reports/SERVER-LINK-PREFLIGHT.md) |
| 导出与观察 CLI `scripts/server-mcp-link.mjs export/observe` | 保留；仅隔离测试服显式操作，本次未执行 |
| `mc_server_package` | 已实现离线辅助（需 `export` 权限 + 已连接编辑器）：经编辑器导出生成交接 manifest 与双引擎模型 SHA-256；**不写磁盘、不登录服务器**；CLI 仍负责把模型写入交接目录 |
| `mc_server_validate` | 已实现纯离线校验：调用方提供 manifest 与模型对象或 base64 原始字节，检查 schema、SHA-256、有效 JSON 与非空 elements；不连接服务器 |
| `mc_server_feedback` | 已实现纯离线反馈解析：接收隔离测试观察/错误文本，按骨骼/动画/贴图/碰撞箱/出生/依赖/导出分类给修复建议；不连接服务器，`visualVerified/runtimeVerified` 保持 false |
| ModelEngine/BetterModel/MythicMobs/ItemsAdder/Oraxen/原版资源包兼容矩阵、服务端验收回执自动回传 | 本版未完成；需独立测试服与后续适配 |
| 隔离测试服/真实服务端验证 | **已做 ModelEngine 有限实测**：E 盘独立 Paper 26.4 + ModelEngine R4.2.0 导入 `mcp_acceptance.bbmodel`（无 `--Error`，`2 models loaded`），测试玩家 `/meg summon mcp_acceptance` 后 Server MCP 3.0.0 观察到 7→14 个 `item_display`（21s）。`serverVerified=true` 仅此服务端导入/召唤/观察范围；无客户端渲染，`visualVerified=false`、`runtimeVerified=false`。BetterModel 未测（当前无 26.4 构建）。见 [LIVE-SERVER-ACCEPTANCE.md](reports/LIVE-SERVER-ACCEPTANCE.md) |

## 7. 安全与权限

- 已实现：loopback 监听、Host/Origin 校验、Bearer token（SHA-256 摘要存储、不返回）、每客户端权限（read/edit/export/filesystem/advanced/admin）、按权限过滤工具/动作/工具清单、每 MCP 会话独立、工程级写锁、队列上限、时间/熔断/取消/不自动重试未知写、默认不启用 CDP、无额外调试端口。
- 未实现/限制：操作系统凭据管理器接入（当前为环境变量或 `@file` JSON 客户端配置）；通用写入前备份（部分导出/保存工具自带防覆盖/拒绝覆盖，但不是所有工具统一备份）；凭据热轮换（需更新配置并重启 Relay）；完整进程级隔离/多用户远程访问（Relay 只为本机设计）。
- 依赖已添加 `gpt-tokenizer@4.1.2` 为 devDependency（仅测试/基准，不入生产包）；生产依赖版本仍锁定，见 `package-lock.json`。未为追新而升级兼容性未知的生产依赖。

## 8. 验证层级总表（本变更集）

| 层级 | 状态 | 证据 |
|---|---|---|
| `staticVerified` | **true** | `npm test`（离线全量测试，见 `docs/reports/TEST-REPORT.md`）、`tsc --noEmit`、`node scripts/build.mjs` + `verify-build.mjs` |
| `editorVerified` | **true（有限范围）** | 隔离 profile 的 Blockbench 5.2.4 Desktop，v2 `/mcp` **22 个调用**通过：status、新建工程、28 部件 scaffold、6 动画槽、关键帧压缩 apply/Undo/Redo（5→2→5→2）、过渡片段创建/重名拒绝/Undo/重建、贴图、UV pack、quality pass、PNG 返回、pipeline。见 [EDITOR-SMOKE.md](reports/EDITOR-SMOKE.md)；测试后进程与 CDP 端口已关闭。不覆盖 Web/全部动作/完整旧工作流。 |
| `exportVerified` | **partial（仅 ModelEngine 服务端导入）** | 暂存包离线校验通过；另在隔离 Paper 26.4 + ModelEngine R4.2.0 上实际导入生成的 `mcp_acceptance.bbmodel` 并召唤出 item_display。BetterModel 未装入游戏；无客户端渲染/贴图确认，不能宣称全目标导出验收 |
| `serverVerified` | **true（有限范围）** | E 盘独立 Paper 26.4 + ModelEngine R4.2.0：模型实际导入、玩家 `/meg summon`、Server MCP 观察到 7→14 个 item_display 并保持 21 秒。见 [LIVE-SERVER-ACCEPTANCE.md](reports/LIVE-SERVER-ACCEPTANCE.md)。未验证 BetterModel、贴图渲染或正式服 |
| `runtimeVerified` | **false** | 未连接图形客户端或做渲染截图；只证明服务端导入/召唤/实体观察，所有 v2 响应与报告保持 `runtimeVerified=false` |
