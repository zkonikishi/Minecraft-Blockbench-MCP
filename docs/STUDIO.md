# Blockbench MCP · Studio / 使用说明

Local builds, not published. [Earlier gait options](GAIT-1.14.md).

## 1.15.0 — 连续过渡和步频

Use continuous with auto_rig + recovery for a single fall_rise clip.

mc_export_engine_variants：开启 auto_rig、recovery、continuous，改播 2.5 秒的 fall_rise 避开中途停止和重启动作。不能与非零偏移、已有同名或自行编写的三段动作组合。walk_ticks 指每周期 tick 数（10/15/20/30/40，默认 20），按 20 × 每周期行程 / 移速选择最接近的值。只调整节奏，不推断地形或实时速度。

## 1.16.0 — 参数化生物设计

mc_design_creature generates standalone editable geometry, not a live project mutation.

用 archetype（biped、quadruped、dragon），build（regular、stocky、slim）、scale（0.5–3）和 detail 控制对称骨架、眼眉、护腕、头饰及翼尾。默认仅回摘要，brief:false 取 .bbmodel JSON，另用 mc_import_bbmodel 在新页打开。

## 1.17.0 — 材质与 UV 防渗色

Select copper, moss or frost via palette to pack and paint a padded RGBA PNG.

mc_design_creature 的 palette 为可选参数。按面打包，从 64 到 512 自动选择可容纳的正方形贴图。用边缘像素填满四边及角落各 1 像素，减少采样渗色。只处理新生成模型，不改已有贴图。

## 1.18.0 — 轻量设计入口与增量返回

Use /mcp/compact/design for a small tool list. Reuse the revision as since.

mc_design_creature 缓存每个运行实例最近 3 份纯生成结果，每份最多 1 Mi 字符，不缓存编辑中的项目。参数与输出模式不变时，传回 since 可仅得到 unchanged 和 revision。摘要的 revision 不用于完整模型。

## 1.19.0 — 双引擎与 YSM 交接

Use mc_ysm_recover with output:summary or output:model, then pass the selected model to mc_prepare_variants.

YSM 离线恢复默认仍为 full；summary 仅返回报告，model 搭配从 0 起的 model_index 取单模型，不附原始资源清单。将 model 传给 mc_prepare_variants，另给小写 name，target 可选 both、bettermodel、modelengine。默认预检，brief:false 输出副本。仅复用解析后的 Blockbench 几何和动作，不转换控制器、不保证表达式与效果兼容。先检查 report，再导入。

## 1.20.0 — 一句话原型工作流

mc_make_creature runs preset design, texture, rig, quality repair and engine checks. Start with preview.

示例：`{"prompt":"小型冰霜机器人 快步","name":"frost_walker","output":"preview"}`。output 改为 open 在新页打开，改为 export 返回双引擎文件内容（target 可选 bettermodel 或 modelengine），不写磁盘。可用 /mcp/compact/design。按中英文关键词选双足/四足/龙，铜/苔/冰霜，壮/纤细，大型/小型，简约，快步/慢步；不识别的修饰词忽略，不是任意造型生成。先看 recipe。自动尝试 UV、轨道和重复几何修复；引擎检查有错误则不打开或导出。碰撞箱按静态整体外包络拟合，翅尾很长时请按玩法手调。
