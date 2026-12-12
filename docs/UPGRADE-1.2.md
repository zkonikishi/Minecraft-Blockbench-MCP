# 1.2.0：建模、诊断与升级兼容性

基线 v1.1.1；1.2.0 为未发布的本地构建。

## 2026-12-12：BetterModel 自动 UV 换算

直接调用 `mc_export_engine_variants`（参数 `{}`），无需先改工程。插件在 BetterModel 副本上按两个轴分别换算逐面 UV，独立 ModelEngine 副本保留原值。整模 `mc_export_bbmodel` 的 bettermodel / both 和集合 `mc_export_collection` 的 bettermodel 也默认换算。单文件 both 只提供一套换算后的坐标。使用 `remap_uv: false` 关闭换算，原始审计仍会报告不匹配。检查 `report.uvRemaps` 与 `report.ok`；若一张贴图还用于盒式 UV、网格或有无效面，不对它做部分换算。详见[导出规则](WORKFLOW-TOOLS.md#automatic-uv-export)。

Windows / Node 24：类型检查、102 项项目测试、194 项上游适配测试、1057 项 Jason 测试通过。用 12 月 2 日保留的真实导出模型离线回放：13 个方块共 78 面从 256×256 换算至 128×128，BetterModel 与手工修正版、ModelEngine 与未换算对照的模型 JSON 分别一致，贴图内容未变。该回放没有重新启动图形客户端；下文是旧开发版和手工修正版的历史记录。

## 1.2.0-dev.0 开发记录

| 来源 | 本次取舍 |
| --- | --- |
| [sosadly 0.4.0](https://github.com/sosadly/blockbench-mcp/commit/b024728b396691772d273b1d6b12960ce3d30c02)（MIT） | 同步选取的源码和测试，沿用 anim_*，不引入第二套 HTTP 服务。支持批量网格、纯色贴图、元素平移、网格信息、透视切换，以及该提交内的形状、机械动画、调色板和本地参考图工具。 |
| [RenasDemirbas/BlockBenchMCP](https://github.com/RenasDemirbas/BlockBenchMCP)（GPL-3.0） | 参考几何查询与模型验证分工，在已有 mc_audit_model 中独立实现网格面顶点引用检查。已有视图截图和参考图比较，不新增同义工具。 |
| [adhi-jp/minecraft-blockbench-mcp](https://github.com/adhi-jp/minecraft-blockbench-mcp)（MIT） | 参考逐面 UV、旋转和几何读回工作流，在原审计中加入非 90° 倍数的立方体面旋转提示；关闭的面不误报。 |
| [sikorafranciszek/blockbench-mcp-addon](https://github.com/sikorafranciszek/blockbench-mcp-addon)（MIT） | 嵌套元素、网格原语、Undo 与现有 anim_* / craft_* 重叠；复用，并通过批量网格与撤销测试覆盖，不复制另一套桥接和插件。 |

后三者只参考设计，没有复制第三方实现或增加运行时依赖。构建时不把 Node 图片搜索和下载器放入编辑器。参考图仍使用 data_url 或桌面路径。Web/桌面共用一个工具队列，脚本工具仍需本地 Advanced 开关。

**兼容提醒**：旧工作流若补偿了 add_mesh 的重复偏移，请去掉补偿；from 现在决定起点，origin 是枢轴。不适用的编辑参数及不存在的网格贴图现在会报错。

**验证边界**：项目集成测试、上游套件和独立安装包可在 Windows 本地运行；它们不能代替真实 Blockbench 操作、目标引擎导入和 Minecraft 客户端渲染验收。

**本机结果**：Windows / Node 24，全新锁文件安装；95 个项目测试、194 个适配测试、1057 个 Jason 测试通过。生产依赖 cross-spawn 7.0.6 → 7.1.2，npm audit --omit=dev 零告警。干净暂存包的 162 个清单项、独立 SDK 连接和离线模型恢复通过；未发布。


## Blockbench Desktop 5.2.4：旧模型和网格批量撤销

在独立编辑器配置中，原版 1.1.1 与修复前开发版均被 relay 拒绝：部分 craft 工具用旧转换器处理 Zod 4，发出的参数定义只有 $schema，缺少 MCP 要求的 type: object。开发版已改用 Zod 4 自带转换器，保留原有 relay 校验。回归测试同时检查所有工具的顶层类型和创建项目工具的实际字段。

- 用只替换上述转换器的 1.1.1 临时副本生成两种旧网格（普通坐标、手动偏移补偿），保存后用修复后的开发版重新导入。两者的实际顶点、枢轴、旋转、面数均保留。未修改发布包，不表示原版 1.1.1 在该编辑器上可以直接连接。
- 通过真实 MCP 批量创建楔体和平面。原生顶点求得的边界与工具读回值、请求坐标一致；面数及顶点数无附带方块。一次 Undo 只移除该批，一次 Redo 完整恢复。
- 只读导入已有 Bedrock 箭矢样本，按 UUID 核对 27 个立方体的 from/to，原文件未改写。此次范围不含 Web、引擎导入或游戏客户端。


## Blockbench Web 5.2.4：浏览器端验收

2026-12-01，独立 Edge 会话访问官方 HTTPS 编辑器，加载本地开发版 1.2.0-dev.0。确认 isApp=false、MCP mode=web，注册 278 个编辑器工具。仅重启测试 relay，未刷新页面，约 2 秒后自动重连。

- 通过 MCP 一次创建非零枢轴的平面和楔体，用编辑器原生顶点核对边界、顶点数及面数。单次 Undo 整批移除；单次 Redo 恢复相同 UUID 与几何。
- 编排工作流保留 45 次工具调用（含截图），0 个工具错误。截图为非单色 768×768 PNG；BetterModel、ModelEngine 两份导出均有 16 个元素和 6 段动画，另有 3 个元素的集合导出。
- 复跑入口：scripts/web-acceptance.mjs。以上验证的是官方 Web 编辑器中的制作和导出，不是游戏引擎导入、客户端显示或美术质量验收。


## 2026-12-01：Web 导出的双引擎导入

同一轮 Web 编辑器导出的 BetterModel / ModelEngine 文件逐字节相同（SHA-256：35ea0bc65a873f16f9f69bc3af24b34c22667a2bcdf3e489fc3a43d148a3846e）。仅改导入文件名为 web_bm_probe / web_me_probe，便于区分插件默认资源。独立 Paper 26.3 build 271（Java 25），新世界，仅回环监听，未使用真实服配置或存档。

- BetterModel 3.5.0：新建 build.zip 含 13 个带测试模型前缀的骨骼物品定义。
- ModelEngine R4.2.0：日志明确记录导入 web_me_probe.bbmodel 并完成压包；新建资源包有 13 个对应骨骼物品定义。
- 两包所有 JSON 均可解析，13 对同名骨骼的每条物品 → 模型引用均指向本包现存文件。临时服务正常停止，退出码 0。
- 首次启动有世界生成 layers 配置提示、模型 ID 缓存缺失、MineSkin 未设密钥及 spark 统计超时，不是零告警运行。没有玩家或图形客户端接入，未验证召唤、动画播放、贴图观感或 CraftEngine。


## 2026-12-01：双引擎实体与动画（无玩家）

同一份 Web 导出在独立 Paper 实例中挂载到两个实际实体：BetterModel tracker 读到 19 个骨骼，ModelEngine active model 读到 17 个。此处是各引擎运行时计数，不等同于包内可绘制骨骼数。

- ModelEngine 对六个动画都在第 6 tick 返回播放中且时间大于零。BetterModel 的 animate 对 idle、walk、hurt 返回 true，对 spawn、death、attack 返回 false；无玩家时该次采样没有读到同名运行骨骼。返回值不是画面验收。
- 原始导出中只有 walk 有普通骨骼关键帧（两条前腿各 3 帧）。idle 是 null_object 表达式，attack 是效果时间线，spawn、death、hurt 无关键帧。不要用这份样本证明六段可见动作正常。
- 未接入图形客户端，未验收贴图、动画画面或方向。下一轮需使用已登录客户端，并另做包含六段可见骨骼动作的正向对照；保留当前样本作空轨和效果轨对照。


## 2026-12-02：六段骨骼动画正向对照（无客户端）

保留原 Web 导出。测试副本仅替换六段动画的轨道，分别驱动尾巴、前腿、翅膀、身体、下颌和头部，各骨骼在 0、0.5、1 秒有不同姿态。沿用相同服务器探针与引擎版本，两个引擎均创建了实体。BetterModel 的 animate 六次均返回 true（原样本三次返回 false）；ModelEngine 六段在第 6 tick 均处于播放状态且时间已推进。没有玩家时 BetterModel 此次采样的同名运行骨骼数仍均为零，因此不判为客户端动作验收。

两个资源包各 13 个骨骼物品的模型面贴图引用都能解析。两份 PNG 与源贴图解码后的 128×128 像素逐点相同（ModelEngine 的 PNG 编码字节不同）。未验证客户端资源包加载、UV 方向、遮挡或动画画面；HMCL 未配置账户。独立测试服退出码 0。


## 2026-12-02：从当前编辑器导出到普通玩家观察

在隔离的 Blockbench Desktop 5.2.4 中通过 MCP 导入六动作对照模型（16 个元素、1 张贴图、24 个关键帧），再调用 `mc_export_engine_variants`。本次交接来源为 `live-blockbench-mcp`，不是复用旧导出。两份新导出的 SHA-256 均为 `06cbf524b512a8f145f24dd438ef849c2755b062272adaec3cdcd37ada0f7f50`；服务器加载路径中的文件与本次交接清单一致。

隔离 Paper 26.3 上，Minecraft Server MCP 以普通玩家 McpModelProbe 入服，观察到两个附近的 item_display。该玩家在线时，idle、walk、spawn、death、attack、hurt 在主测试模型上均有 BetterModel 接受且匹配到运行骨骼、ModelEngine 播放且时间大于零的采样。展示实体数量不能用来判断每个引擎的渲染内容。此次没有图形客户端资源包加载和画面证据，不计为贴图、朝向或最终动作验收。

## Minecraft 26.3 客户端：BetterModel 紫黑占位模型

两份包均回报 SUCCESSFULLY_LOADED，但客户端拒绝了四个 BetterModel 模型（Expected between 1 and 6 unique faces, got 0）。对应测试与对照实体各自的 jaw 和 left_front_leg。源 PNG 与项目为 128×128，贴图 UV 为 256×256。保持 PNG 不变，将方块 UV 坐标按比例换算回项目空间后，BetterModel 3.5.0 在同一次生成中：原样对照两骨骼均 0 面，修正版均为 6 面，修正版 13 个骨骼物品均未发现空面元素。新版审计在 BetterModel 导出遇到这种不一致时报告 BETTERMODEL_UV_SPACE；不对 ModelEngine 单独导出施加此限制。此结果是生成包对照，不代表修复后的客户端画面已经通过。


## 2026-12-02：Minecraft 26.3 修正版画面复验

独立客户端使用已安装的原版 26.3 渲染器、全新游戏目录与专用离线测试角色，仅连接回环白名单夹具。两份引擎资源包都收到 SUCCESSFULLY_LOADED 回执。包加载后从游戏帧缓冲区采集 54 帧，人工对照带 walk 和 attack 标识的画面，未复现下颌与左前腿的紫黑占位块。在模型所在的固定高度范围内，同一紫色检测规则在原故障截图命中 5317 像素，修复版 54 帧均为 0；原来四条 BetterModel 模型加载错误也未复现。仍有 minecraft:builtin/entity 警告，不能称零告警。本次确认特定缺面回归，不代表两个引擎动作逐帧相同、所有视角美术验收或在线账户认证验证。
