# 全局视觉工作流

视觉工具属于整个 MCP，不依赖 YSM、BetterModel、ModelEngine 或 CraftEngine。
它们向支持图片的 MCP 客户端返回原生 `image` 内容块；无需另一个视觉服务器。

1.8.0 支持[小图与重复画面省略](CONTEXT-1.8.md)，需主动开启 economy。

## 1.5.0 · 同机位对照与动画复查 / Visual feedback

本地构建，未发布。解压到新目录，执行 `npm ci --omit=dev --ignore-scripts`，按 README 配置本机令牌，重启 relay 并重新加载 `dist/minecraft_blockbench_mcp.js`。无需新增依赖。回退时同时换回 1.4.0 的插件和 relay。原先不传 frame 的自动取景对比保持不变。

### 修改前后，哪里变了？

先从 `mc_visual_detail` 取回目标部位的 `frame`，替换下面示例的中心和跨度。保存基线，修改后再对比。为避免光照、贴图动画、背景或材质模式的改变干扰判断，尽量保持其他设置不变。

```json
{"tool":"mc_visual_compare","arguments":{"operation":"save","key":"body","capture":{"frame":{"center":[0,12,0],"span":36},"views":["north","east","iso"],"render":"textured","max_edge":512}}}
{"tool":"mc_visual_compare","arguments":{"operation":"compare","key":"body","pixel_diff":true}}
```

第一段文本的 `diffs` 按视角列出变化像素数、比例、平均差值和边界框（左上为原点，端点含在内；无变化为 null）。每像素取预乘透明度的 RGB 与 alpha 四通道中最大的绝对差，范围 0–255，大于 8 才计入变化。面积不代表美术质量。清理用 `operation:"clear"` 和原 key。

已有参考图时，改用 `operation:"reference"`，不传 key；传 `reference_png`（本地 PNG 的 data URL，总长不超过 8 Mi 字符）和上例的 capture，views 仅选一个方向。图片宽高须等于 max_edge；不拉伸，不自动配准，不访问外部地址。返回参考图、当前图及差分数据。比较不同构图时先对齐相机和背景。

### 动画哪几帧值得看？

暂停播放。先用 [整模质检](QUALITY-PASS.md) 定位动画，再按动画长度和落脚阶段选取时刻。节点填唯一名称或 UUID，不要求统一命名。示例：

```json
{"tool":"mc_visual_motion_review","arguments":{"animation":"walk","times":[0,0.125,0.25,0.375,0.5],"pairs":[["hand_l","torso"]],"feet":[{"node":"foot_l","start":0,"end":0.25}],"overlap_tolerance":0.05,"slide_tolerance":0.1}}
```

- 2–61 个递增时刻（秒）。pairs 最多 16 对，不允许共享子元素；feet 最多 8 个支撑时段，每段至少包含两个采样点（含端点）。至少指定一类检查。目标缺失、重名或没有可见几何时返回错误，不当作通过。
- `pairs[].samples[].overlap` 是世界轴对齐包围盒交集的最短边。仅接触计为 0。旋转、空心部件和组内间隙会造成误报。不是三角面穿透深度。
- `feet[].samples[].drift` 是在指定支撑期内，包围盒中心相对该段首个采样点的 XZ 距离；`bottomY` 为最低高度。阈值单位均为编辑器世界坐标单位。转脚、根运动或支撑期选择不当也会产生位移。
- `flagged` 表示峰值超过阈值。依次调用 `review` 中的工具和参数，可按同一取景框检查峰值与支撑起点，每批最多 8 帧。只检查采样点，必要时加密时刻。复核后再决定是否修改；工具不会自动改关键帧或几何。

### 验证边界

回归覆盖重名、共享节点、隐藏几何、支撑区间、错误恢复与工程切换。独立 Edge 画布测试用 64×64 PNG 验证了 8×4 色块差分和零差分。模拟编辑器的世界矩阵与截图接口不代表真实 Blockbench 或 Minecraft 客户端验收。

## 公共工具

| 工具 | 用途 |
|---|---|
| `mc_visual_capabilities` | 查询能力和限制 |
| `mc_visual_capture` | 多方向 PNG，支持 current/textured/solid/wireframe |
| `mc_visual_detail` | 指定节点局部特写、骨骼叠加，或显式固定取景框 |
| `mc_visual_texture` | `kind: texture` 贴图或 `kind: uv` 带标签 UV 图 |
| `mc_visual_animation` | 指定动画和时刻，逐帧、多视角返回图片 |
| `mc_visual_compare` | 基线或参考 PNG 对比，可选差分 |
| `mc_visual_motion_review` | 采样包围盒重叠与支撑脚位移，返回复查参数 |

```json
{"tool":"mc_visual_capture","arguments":{"views":["iso","north","east"],"render":"wireframe","max_edge":512}}
{"tool":"mc_visual_texture","arguments":{"kind":"uv","texture":"skin"}}
{"tool":"mc_visual_animation","arguments":{"animation":"walk","times":[0,0.25,0.5],"views":["iso"]}}
{"tool":"mc_visual_compare","arguments":{"operation":"save","key":"before"}}
{"tool":"mc_visual_compare","arguments":{"operation":"compare","key":"before"}}
{"tool":"mc_visual_compare","arguments":{"operation":"clear","key":"before"}}
```

对比基线保存在当前插件运行时内存，最多 4 份、每份 16 MiB，不覆盖已有 key，不跨工程复用。重新加载插件后失效。相同方向自动取景不等于锁定同机位：模型边界变化会改变取景比例，不能把图片差异直接当作模型变化量。

需要严格同机位时，先调用 `mc_visual_detail({focus:["head"],views:["north"],bones:true})`，保存返回的 `frame`；修改后用相同 `frame`、`views`、`max_edge` 再调用（不再传 focus）。`frame` 是世界坐标中心及取景跨度，显式固定后不会随新边界自动缩放。骨骼叠加为投影连线与关节点，不表示实际骨骼碰撞体。

动画必须先暂停播放，每次最多 8 个时刻、7 个视角，恢复原动画选择、时间和模式；工程切换时停止，不切回或修改另一个工程。截图恢复原显示模式，不写模型文件。

## 通用离线图册

```powershell
node --env-file=.env scripts/review-model.mjs D:/models/model.bbmodel D:/reviews/new-review --confirm-new-project
```

支持所有可以原生导入的、贴图内嵌的 bbmodel；只在需要图册时连接编辑器。
输出 HTML、PNG、源文件 SHA-256 和 JSON 报告。最多前三个非零时长动画的四个时刻，加静止姿态，共 39 张图。输出目录不覆盖。`review-ysm.mjs` 是兼容别名，共用同一实现。

## 验收边界

- 图片采集成功、AI/人工视觉验收、Minecraft 客户端验收是三个独立状态。
- 不自动宣布穿模消失、参考图相似或游戏内行为正确。像素差异需结合原图判断。
- 常规模型截图按立方体边界自动取景，纯网格工程改用 `mc_visual_detail`（读取渲染顶点）。已支持局部特写、骨骼投影叠加与固定取景框。
- 静态骨骼/UV/引擎约束继续使用现有 `mc_inspect_nodes`、`craft_get_uv_layout`、`mc_audit_model` 等工具；静态诊断不是视觉诊断。
- Web 和 Desktop 复用同一工具实现；必须加载包含这些工具的新插件。代码/模拟测试通过不等于已在两个编辑器上实测。
