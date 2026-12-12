# 1.6.0 · 模型精简与性能 / Model compaction and performance

本地构建，未发布。解压 ZIP 到新目录，执行 `npm ci --omit=dev --ignore-scripts`，按 README 配置本机令牌，重启 relay 并重新加载 `dist/minecraft_blockbench_mcp.js`。源码使用 `npm ci` 后运行 `npm run check`。最低 Node 版本仍为 22。回退请同时换回 1.5.0 插件与 relay。

## 模型精简：先预览，再取副本

```json
{"tool":"mc_quality_pass","arguments":{"optimize_geometry":true,"deduplicate":false,"remap_uv":false}}
```

- 关闭关键帧去重和 UV 重映射，仅看本次几何调整。查看 `changes.geometry.removed` 和 `examples` 中保留、移除的 UUID。需要取回副本时再加 `include_model:true`，在新标签导入。不写当前工程。原有 [质检参数](QUALITY-PASS.md) 仍可独立使用。
- 只处理同一父节点下、除 UUID 外序列化字段一致的立方体。保留列表中第一个。名称或 UV 不同、不同父节点、隐藏、锁定、禁止导出、特殊辅助骨骼、存在额外 UUID 键或字符串引用时跳过。存在非 UV 空间类引擎错误则跳过整次精简。不会合并相邻几何。不会解读脚本或外部插件中的隐含引用；有意重叠的半透明材质请先复核。
- `geometry.atlas.examples` 按贴图槽列出受检立方体矩形 UV 的画布内并集覆盖率（0–1）。按各自 UV 尺寸裁切，翻转、重叠或共享区域不重复计数；并非 PNG 不透明像素比例，不含网格和未参与检查的节点。只给覆盖率，不重新排版或重画贴图。报告样例遵循 `limit`。
- 用 [固定机位对比](VISUAL.md) 复查。不同工程不能共享基线，请保留原工程截图的 PNG，用同一 frame 和视角执行 reference。包围盒、覆盖率和静态检查均不能代替实际画面。

## 性能数据

Windows，Node 24.24.0，同一进程交替调用 1.5.0 / 1.6.0 的工具注册表，逐次断言默认返回文本相同。每组预热 5 次、计时 15 次取中位数，独立运行 3 轮，再取三轮中位数。单位毫秒；越低越好。

| 负载 | 1.5.0 | 1.6.0 | 耗时减少 |
| --- | ---: | ---: | ---: |
| 整模质检，单贴图数字槽 | 21.585 | 4.551 | 79% |
| 整模质检，256 张贴图 UUID | 42.572 | 3.699 | 91% |
| 引擎检查，256 张贴图 UUID | 5.981 | 1.546 | 74% |
| 动画检查，5 万顶点 × 12 帧 | 26.151 | 12.196 | 53% |

前三项均为 1,500 个立方体、9,000 个面，报告模式，不开启新精简选项。字符串引用按次延迟建索引，数字槽直接访问。无变化时复用引擎报告；仅修关键帧时独立复制动画，返回模型或修改几何时仍完整复制。动画检查直接累加顶点边界，不再为每帧建立整份坐标列表。数据来自合成模型与模拟世界矩阵，不包含网络、截图、真实编辑器渲染、客户端 FPS 或大文件读写。

复现：在两个源码版本分别执行 `npm test` 后，用 1.6.0 源码执行 `node tests/bench-quality.mjs <旧版runtime.mjs> <新版runtime.mjs>`。工具在测试输出目录生成 runtime.mjs。

## 依赖核对（2026-12-12）

运行时直接依赖：@modelcontextprotocol/sdk 1.32.2、ajv 8.20.0、ws 8.23.2、zod 4.6.7；npm outdated --omit=dev 无过期直接项。

开发：esbuild 0.28.2、three 0.187.0、TypeScript 7.0.2、zod-to-json-schema 3.25.2。另有三项保留兼容边界：

- @types/node 22.20.8 匹配最低支持的 Node 22，避免类型检查放行只在更高版本存在的接口。
- mcp-sdk-upstream-test 从 1.30.0 升到 1.32.1。1.32.2 在未改动的 Jason resourceProtocol 测试中，畸形请求返回 -32603 而非预期 -32602。此别名不影响运行时 SDK。
- zod-upstream-test 3.25.76 仅供未改动的上游 Zod 3 测试使用，实际集成使用 Zod 4。

本次更新 10 个间接依赖，仅在上游声明的版本范围内更新，未强制覆盖不兼容的大版本。此轮不替换 vendor 源码快照。

## English quick start

Call `mc_quality_pass` with `optimize_geometry: true` for an opt-in preview of exact sibling cube deduplication and per-texture rectangular UV union coverage. Request `include_model: true` for a separate copy. Disable remap_uv and deduplicate to isolate geometry changes. Inspect the copy before using it; no editor project is overwritten. Update relay and plugin together.
