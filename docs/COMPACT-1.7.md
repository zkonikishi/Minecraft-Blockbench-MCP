> 历史资料。2.1 起请使用 [统一目录](TOOL-CATALOG-V2.md)，本页旧工具、旧地址不再有效。

# 1.7.0 · 低 Token 模式与批量检查 / Compact MCP

本地构建，未发布。**默认 /mcp 保留全部工具，不会自动切换。** 解压到新目录，执行 `npm ci --omit=dev --ignore-scripts`，按 README 配置本机令牌，重启 relay，重新加载配套的 `dist/minecraft_blockbench_mcp.js`。先连接编辑器，再刷新 MCP 客户端工具列表。

## 只改客户端的 HTTP 地址

保留原端口和认证头，选一个入口。不要同时注册所有入口，否则会重复装载工具。Blockbench 的 WebSocket 地址仍为 `ws://127.0.0.1:39800/bridge`。恢复全量只需改回 /mcp；回退版本请配套使用 1.6.0 的插件和 relay。

| 用途 | 地址（默认端口） | 1.7.0 Web 工具数 |
|---|---|---:|
| 日常建模、动画、检查、导出 | `http://127.0.0.1:39800/mcp/compact` | 17 |
| 仅状态、目录和批量检查 | `http://127.0.0.1:39800/mcp/compact/check` | 3 |
| 专项作业 | `http://127.0.0.1:39800/mcp/compact/model` 等 | 按分类 |
| 完整功能 | `http://127.0.0.1:39800/mcp` | 286 |

专项后缀可选 project、model、animation、texture、review、engine。每组额外保留三个检查入口。每个地址只能调用该入口实际列出的工具，使用原工具名、参数校验与权限提示。工具范围取决于当前插件、平台和本地设置。切换工程不会复用模型报告；编辑器重连会清空所有目录索引。插件未连接时精简入口只有目录。旧插件不一定支持 brief，请同步更新。

## 少传模型，按需看详情

1. 先用 `mc_review_batch`，参数 `{}`。只读取当前工程一次，不请求内嵌位图。返回质检摘要和两个引擎的导出预检，没有模型正文。可用 `{"limit":0}` 省去导出问题样例（默认 2，最多 10），计数仍完整。target 只选质检目标；双版本预检始终检查两个目标，基于同一个原始快照，不套用质检建议的关键帧修改。
2. 精简入口默认给 `mc_tool_catalog`、`mc_status`、`mc_quality_pass`、`mc_audit_model`、`mc_visual_motion_review`、`mc_export_bbmodel`、`mc_export_engine_variants` 启用 `brief:true`。目录筛选只返回名称，动画保留峰值和复查参数，质检 after 为 unchanged 表示各问题代码的计数相同，非模型相同。完整入口在这些工具上可手动传 `brief:true`。
3. **精简导出默认只是预检，不会保存文件。** 需要下载时用 `mc_export_bbmodel` 的 `{"download":true,"brief":false}`；需要传回完整版本时用 `{"brief":false}`。质检要取副本用 `{"include_model":true,"brief":false}`。这两项显式请求未传 brief 时自动关闭摘要；显式冲突会报错。其他截图、导入、厂商工具仍可能有大结果，不做任意截断。
4. 只用到某类功能时，优先选择相应入口，避免每次都查询全目录。插件自身的 JSON 对象返回使用紧凑序列化；客户端按 JSON 解析，不依赖空格或缩进。原始文本、图片内容块及完整模型字段保持可用。

## 本机基准

使用真实 HTTP MCP SDK 和 WebSocket 桥，模拟编辑器和示例模型。以 js-tiktoken 1.0.21 的 o200k_base 编码计算 `JSON.stringify(list.tools)` 或单次文本返回，不按字节推算。分词器只在测试目录使用，未加入产品依赖。

| 内容 | 1.6.0 全量 | 1.7.0 全量 | 1.7.0 日常 | 1.7.0 检查 |
|---|---:|---:|---:|---:|
| 工具列表 | 72,879 | 73,103 | 3,450 | 394 |
| 状态 | 763 | 492 | 63 | 63 |
| 目录概览 | 260 | 260 | 31 | 31 |
| 质检 | 827 | 556 | 116 | — |
| 双版本导出或预检 | 1,401 | 866 | 248 | — |
| 合并质检与双版本预检 | — | 364 | 364 | 364 |

完整工具表新增了批检和选项，略大于旧版。日常入口比旧版减少约 95.3%，检查入口减少约 99.5%。摘要与完整结果用途不同：模拟纹理内含 1 MiB Base64 字符时，全量双版本桥接响应为 2,100,829 字节，预检为 1,187 字节，后者不传回模型。不能将此视为无损压缩率。实际计费还取决于模型、客户端工具延迟加载、缓存和对话包装；并非每轮必省这些 Token。

源码复测：先 `npm test`，再运行 `node --expose-gc tests/bench-transport.mjs .test-output/runtime.mjs <js-tiktoken目录>/dist/index.js 50`。只比字节可省略分词器和轮数。测旧版时将 BASELINE_RELAY 环境变量设为旧版的 relay/server.mjs，并传旧版 runtime.mjs。压力测试首轮和每次重连后各发 100 次请求，10 路并发，逐轮断言挂起请求和 HTTP 传输对象归零。有限压力测试不能证明长期无内存泄漏或真实编辑器帧率提升。

## English quick start

Switch only the MCP client HTTP URL to `/mcp/compact` for everyday use or `/mcp/compact/check` for read-only status and batch reviews. Keep the existing authorization and WebSocket settings. Refresh the tool list after connecting. Run `mc_review_batch` with `{}` first. Compact export calls preview by default: explicitly pass `brief:false` for full models or use `download:true` for a local download. The original `/mcp` remains available.
