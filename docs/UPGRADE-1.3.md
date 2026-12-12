# 1.3.0 · 引导建模与离线恢复 / Guided modeling and offline recovery

本地构建，未对外发布。升级时将 ZIP 解压至新目录，运行 `npm ci --omit=dev --ignore-scripts`，沿用自己的本地配置，重启 relay 并在 Blockbench 中重新加载新包内的 `dist/minecraft_blockbench_mcp.js`。无需安装第二个插件或再启动一个 HTTP 服务。回退时停止新 relay，恢复之前的 1.2.0 插件和配套 relay。

Local build, not published. Extract into a new directory, install production dependencies with the command above, keep your local settings private, restart the relay and reload the matching plugin. To roll back, use the previous relay and plugin together.

## 新建模型 / New model

1. 打开空白工程或使用 `mc_create_project`。先调用 `anim_get_guide`，参数 `{"topic":"quickstart"}`。指南沿用上游简写，在本项目中调用时加 `anim_` 前缀，以当前 `tools/list` 为准。参考图用 `anim_load_reference` 加载本地图片；没有引入网页搜图、上游审核面板或独立服务器。
2. 调用 `anim_plan_model`，例如以下可用于木箱的最小示例。根据返回的预算、部件清单和下一步建议分批制作。规划不会直接创建几何。
3. 用 `anim_add_cubes` 分批建模，`anim_bevel_cubes` 做阶梯倒角，`anim_generate_array` 的 `on` 参数沿表面排列细节。用 `anim_screenshot_views` 查看结果，`anim_check_model` 和 `anim_audit_complexity` 查问题。倒角会增加方块数，建议在 UV 排版和绘制前完成。
4. 完成贴图后使用 `mc_export_engine_variants`。保留 [1.2 的 UV 规则](WORKFLOW-TOOLS.md#automatic-uv-export)，不改变独立的 ModelEngine 副本。

```json
{
  "subject": "crate",
  "kind": "prop",
  "parts": ["box", "lid", "frame_trim", "corner_bracket", "hinge", "latch", "handle", "feet", "plank_band", "nail"],
  "materials": {"wood":"#866444","edge":"#c5a476","metal":"#53565d","shadow":"#352b29"},
  "motifs": ["brass studs", "dark corners"]
}
```

Start in an empty project, call `anim_plan_model` with the example above, then build and inspect in passes. The guide uses short names: add the `anim_` prefix. Use local references and the MCP conversation for review. Bevel before packing UVs. Keep the [1.2 export workflow](WORKFLOW-TOOLS.md#automatic-uv-export).

## 兼容性 / Compatibility

- 在空工程中接受计划或通过 `anim_new_project` 新建后，单次 `anim_add_cubes` 超过 60 个方块（镜像计入）会被拒绝。连续堆积未查看的方块、重复创建相同几何、过早整模绘制也可能被拒绝。按提示检查模型，不要自动重放失败批次。已有工程不会仅因导入就套用新工程的分批限制。
- 引导只作用于上游对应的 `anim_*` 路径，不拦截其他工具族。普通转发结果保留 JSON，按需携带 `progress`、`next`、`problems`。指南和计划是文本；`anim_add_cubes` 默认简报，需完整记录时传 `verbose: true`。
- Guided batches above 60 cubes are rejected before creation. Review the scene before continuing; do not replay a refused batch blindly. Coaching is per project and provider, not a global constraint. Ordinary forwarded responses remain JSON with optional feedback fields. Plans and guides are text. Use `verbose: true` for full batch output.
- 建模适配固定到 sosadly 0.5.0 的提交 `f0d67e96`，见 `upstream-lock.json`。OpenYSM/YSMParser 使用官方 v0.4.1 Web WASM，见 `vendor/ysmparser/provenance.json`。本次只更新现有 YSM 恢复链，不声明 MXC 支持，不包含该标签之后的源码改动。
- The YSM worker uses the pinned v0.4.1 Web WASM release, not a development snapshot. This does not certify MXC input, engine import or client rendering.
