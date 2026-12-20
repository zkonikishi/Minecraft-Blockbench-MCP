> 历史资料。2.1 起请使用 [统一目录](TOOL-CATALOG-V2.md)，本页旧工具、旧地址不再有效。

# MCP 任务目录 / Task catalog

## 2.0.0 默认 v2 目录

默认 `/mcp` 的公开工具、动作与参数发现以 [TOOL-CATALOG-V2.md](TOOL-CATALOG-V2.md) 和自动生成的 [api-v2-map.json](api-v2-map.json) 为准；57 个任务工具映射旧目录全部 320 个能力，旧 `mc_tool_catalog`（本文下方描述）仍可在 `/mcp/legacy` 使用。迁移说明见 [MIGRATION-V2.md](MIGRATION-V2.md)。

## 旧 /mcp/legacy 任务目录（仍保留）

[1.58.0 一键转换与预览分卷](FX-REFERENCE.md)：`mc_ysm_export` 返回 `play`、`catalog`、`playClips` 和 `playVolumes`（主模型有动作时）。`page:{output,section:"play",clip:"walk"}` 查预览文件或未收录原因。`section:"clips"` 仍查编辑卷。`section:"play"` 可查看 `events`、`linkedScales` 和估算副本的 `drive`、`estimateKeys`。基岩动画导出与重封装为独立命令行操作，不增加 MCP 工具。

[1.56.0 使用说明](1.51-1.56.md)：mc_ysm_export（收件箱、批量、分页及对照）、mc_ysm_director（重放和采样）、mc_ysm_fx、mc_blockbench_52（能力查询及原生编辑）、mc_quality_pass（足部接触和 UV）。[一键还原与预览](YSM-51.md)

[批量建模](BUILD-1.9.md)：/mcp/compact/build 提供 mc_build_batch。默认只预检，commit:true 才写入。

[增量读取](CONTEXT-1.8.md)：/mcp/compact/context 仅保留 6 项工程检查工具；用 mc_context 跟踪工程变化。

[低 Token 入口](COMPACT-1.7.md)：日常用 /mcp/compact，只检查用 /mcp/compact/check。先调用 mc_review_batch 可一次获得质检与双引擎预检，不返回模型。以下说明针对完整 /mcp。

先调用只读工具 `mc_tool_catalog`，参数 `{}`。它返回六个任务组、每组当前数量和推荐入口。工具前缀说明来源，不是任务分类；例如同一组可同时包含 `studio_*` 和 `anim_*`。原有工具名、参数和 `tools/list` 均保留。

| category | 适用场景 | 首选入口（编辑器连接时） |
|---|---|---|
| project | 工程、状态、管理、撤销 | `mc_status` 查环境，`mc_get_workflow` 看制作流程 |
| model | 建模、几何与层级 | `craft_apply_geometry_batch` 批改几何，`anim_add_meshes` 批量建网格，`studio_extrude_mesh` 挤出，`anim_plan_model` 规划，`anim_bevel_cubes` 倒角 |
| animation | 骨骼、蒙皮、关键帧 | `mc_scaffold_creature` 搭骨架，`mc_transform_keyframes` 调整已有关键帧 |
| texture | 贴图、材质、绘制与 UV | `craft_get_uv_layout` 读布局，`craft_set_face_uv` 修改单面 |
| review | 预览、截图与诊断 | [`mc_quality_pass`](QUALITY-PASS.md) 整模质检， `mc_audit_model` 查兼容性，[`mc_visual_motion_review` 和 `mc_visual_compare`](VISUAL.md) 查滑步、穿模与画面差异，`mc_animation_diagnose` 查动画 |
| engine | 目标引擎、格式导入导出与恢复 | `mc_engine_profile` 查目标能力，`mc_export_engine_variants` 导出，`mc_ysm_inspect` 可离线检查 |

示例：`{"category":"model","query":"网格","limit":10}` 返回前十个匹配项。若 `nextOffset` 不是 null，把它作为下一次调用的 `offset`。只传分类可列出整组；只传关键词可跨组搜索。支持工具名、描述和部分常用中文词，不是语义搜索。

The read-only `mc_tool_catalog` is served by the relay. Call it with no arguments for counts and suggested entry points, or filter using a category ID and/or query. Results are paginated (default 25; max 100). Disconnected editors contribute no tools; the catalog and two offline YSM tools remain available. An unknown extension tool appears under `other` until classified. Discovery does not enable Advanced tools or call an editor action.

[1.3 引导建模示例 / Guided modeling example](UPGRADE-1.3.md)
