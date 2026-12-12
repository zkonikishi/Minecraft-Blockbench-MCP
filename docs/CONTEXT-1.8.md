# 1.8.0 · 增量工程上下文 / Incremental project context

本地构建，未发布。解压到新目录，执行 `npm ci --omit=dev --ignore-scripts`，按 README 配置本地令牌，重启 relay 并重新加载 `dist/minecraft_blockbench_mcp.js`。更新客户端的 HTTP 地址后刷新工具列表。不改变 Blockbench 的 /bridge 地址。回退时同时换回 1.7.0 的插件和 relay。

| MCP 路径 | 用途 | Web 工具数 | 工具表 Token |
| --- | --- | ---: | ---: |
| /mcp/compact/context | 连续查看变化、按需检查节点、截图 | 6 | 933 |
| /mcp/compact | 日常编辑、建模与增量读取 | 18 | 3,650 |
| /mcp/compact/check | 状态、目录、批检，不含增量读取 | 3 | 394 |
| /mcp | 全部功能 | 287 | 73,324 |

只选一个入口。/mcp/compact/context 仅列出 mc_tool_catalog、mc_status、mc_context、mc_inspect_nodes、mc_visual_capture、mc_review_batch。普通精简入口比 1.7.0 多 200 个工具表 Token；若不编辑，优先用 context 或 check。原有[摘要返回和导出选项](COMPACT-1.7.md)仍可用。

## 模型：第一次读摘要，之后只取变化

1. 客户端连到 `http://127.0.0.1:39800/mcp/compact/context`，工程打开后调用：
   ```json
   {"tool":"mc_context","arguments":{"limit":0}}
   ```
   保存返回的 revision。limit 为 0 时只读计数，不列明细；也可省略 limit 获取前 10 条，最多 50 条。
2. 编辑后用上次实际返回的 revision 替换示例 ID：
   ```json
   {"tool":"mc_context","arguments":{"since":"0123456789abcdef","limit":10}}
   ```
   没变时只返回 revision 与 changes:0。变动项用 added、changed、removed 标识。记录是定位摘要，不是可应用的补丁；面 UV 或关键帧变化即使不展示原数值也会标注相应元素或动画。按需用 mc_inspect_nodes 读取具体节点。项目设置、列表顺序及层级变化可能额外产生 project 记录。
3. nextOffset 非空时，保留旧 since，传入此次结果的 revision 作为 at，并用 nextOffset 传 offset。翻页仅读取已固定的摘要，不重新访问工程；读完才把此次 revision 作为下一轮 since。初始列表翻页省略 since。
4. 默认编译不请求位图。要检测仅绘制贴图的变化，首次加 `pixels:true`，后续自动继承。仅检测编译器返回的内嵌纹理数据，不监测外部文件；不返回 PNG 或 Base64。中途切模式须重新开始。

按 UUID 匹配，旧格式无 UUID 的贴图和动画使用位置，重排可能表现为多项改变。比较的是原生编译器序列化结果，非视觉或语义等价：字段顺序、选中状态等也可能触发变化。每轮仍需读取模型，按 32 条记录分块做 SHA-256，未变化的块复用指纹。单次上限 12,000 条记录（含工程项）。只保留最近使用的三个版本的短摘要和指纹，不持久化模型、贴图或整份序列化内容。

## 截图：只返回变化的方向

```json
{"tool":"mc_visual_capture","arguments":{"economy":true,"views":["north","east"]}}
```

下次重用相同视角、渲染模式、边长与取景框，在参数中加 `since`（使用上次**截图**返回的 revision，不是工程 revision）。边长最多 256，先捕获再比较同方向 PNG 的编码内容。sent 按返回图片顺序列方向，空数组表示无新图；更换机位请重新建基线。调用方应保留之前的画面；如果没有旧画面，省略 since 重新取全。自动取景会随模型改变，严格比对请固定 frame。

完整或 review 入口的 mc_visual_animation 可传 `economy:true`，首次返回所有方向，之后只返回相对前一采样时刻有变化的方向，始终保留时刻标记。动画不跨请求保留图像。此功能节省传输，不跳过渲染，也不会把近似图当作同图；默认行为不变。

模型与截图分别缓存最近 3 个版本，按当前插件连接和工程对象隔离。工程切换、版本被淘汰、插件重载或断线重连后如提示版本不可用，请去掉 since 和 at 重新读取。增量功能需要 Web Crypto。

## 基准与边界

Node 24.24.0，模拟 1,500 个立方体，预热 3 次、计时 15 次取中位数。按 o200k_base 编码结果文本，初始计数约 50 Token、无变化约 18、修改一个立方体约 72。完整模型导出约 86,842 Token，包含不同内容，不能用摘要代替完整导出。上述三次摘要操作分别约 25.5、7.3、7.6 毫秒。实际客户端计费受模型、缓存与消息包装影响，耗时不含真实编辑器编译、渲染和网络。

复现：源码 `npm test` 后运行 `node tests/bench-context.mjs .test-output/runtime.mjs <js-tiktoken目录>/dist/index.js`。分词器使用独立的 js-tiktoken 1.0.21；省略可选路径可仅测字节和时间。工具表测量采用 tests/bench-transport.mjs 的 SDK HTTP + WebSocket 方式。模拟编辑器不代表实机验收。

## English quick start

Use /mcp/compact/context for inspection, or /mcp/compact for editing. Call mc_context with limit:0, then pass its revision as since. For stable pages keep the old since and add at (new revision) and offset (nextOffset). Start with pixels:true to include embedded bitmap changes. For smaller PNGs use economy:true on mc_visual_capture and repeat settings with its separate revision as since. Rebaseline after reconnect. Full exports remain available on /mcp.
