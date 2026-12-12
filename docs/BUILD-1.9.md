# 1.9.0 · 批量建模、提交与回滚 / Build batches

本地构建，未发布。解压到新目录，执行 `npm ci --omit=dev --ignore-scripts`，按 README 配置本机令牌，重启 relay 并重新加载配套的 `dist/minecraft_blockbench_mcp.js`。先连接编辑器，再刷新 MCP 客户端工具列表。不改 Blockbench 的 /bridge 地址。回退请同时使用 1.8.0 的插件与 relay。

## 选一个客户端入口

| HTTP 路径 | Web 工具数 | 工具表 Token | 用途 |
|---|---:|---:|---|
| /mcp/compact/build | 8 | 1,506 | 批量创建、局部改动、增量读取、检查和截图 |
| /mcp/compact | 19 | 4,094 | 日常建模、动画与导出 |
| /mcp/compact/context | 6 | 933 | 只查看工程变化，不包含批量写入 |
| /mcp/compact/check | 3 | 394 | 状态、目录和批量检查 |
| /mcp | 288 | 73,768 | 全部可用工具 |

新增入口示例：`http://127.0.0.1:39800/mcp/compact/build`。专用入口不含导出工具；若需导出可直接选日常入口。原有 craft_apply_geometry_batch 不变。1.9.0 日常入口比上版多 444 个工具表 Token。工具表为模拟 Web 编辑器通过 MCP SDK 返回的 tools 数组，使用 o200k_base 编码，实际客户端可能延迟加载。

## 操作示例

在 Generic/free 工程的编辑模式中，以下示例假设已有 body 骨骼和名为 rim 的立方体。先用 mc_context 或 mc_inspect_nodes 确认节点。若为空工程，可先在 ops 开头加入 `{"kind":"group","name":"body"}` 并去掉最后的 edit。

```json
{
  "tool": "mc_build_batch",
  "arguments": {
    "target": "both",
    "ops": [
      {"kind":"group","name":"lid","parent":"body","origin":[0,2,0]},
      {"kind":"cube","name":"panel","parent":"lid","from":[0,2,0],"to":[3,3,3]},
      {"kind":"edit","name":"rim","by":[0,-1,0]}
    ]
  }
}
```

- 默认预检：校验操作、父级、锁定状态、名称及坐标；返回 counts、当前工程 baseline 和短期 ticket，不写入或创建撤销项。baseline 不是对未来画面的预测，真正的写后检查发生在提交时。
- 确认时仅传 `{"ticket":"0123456789abcdef","commit":true}`，换成实际 ticket。每个连接仅保留一个待提交计划。使用一次、重新预检或重连后旧编号失效。若工程对象或不含位图的原生编译内容改变，请重新预检。不会检测单纯的位图绘制变化。
- 已确定参数时可直接把 `"commit":true` 加进原始 arguments。一次调用完成操作与质检。相对位移不是幂等操作；超时请检查当前工程，不要自动重发。
- target 为 bettermodel、modelengine 或 both（默认），仅选择检查规则。单批 1–96 项。先声明父组，再创建子组或立方体。组可省略 parent 以放到根。立方体需要 parent、from、to，默认用工程 UV 模式与默认或第一张现有贴图；可用 texture 指定已有贴图名称或 UUID。不创建新贴图。
- edit 的 name 是已有立方体唯一名称或 UUID。by 令两端和枢轴一起平移；也可单独给 from、to、origin 或 rotation。by 不能与绝对坐标混用，可同时给 rotation。同一立方体只允许编辑一次。已有 UV、绑定贴图、父级不重排；改尺寸后需复核 UV。此工具不删除、不重设父级、不修改动画。
- 成功返回 committed:true、与 ops 顺序对应的 ids、engine、shape 和 uv 摘要。通过 mc_context 查询变化或 mc_visual_capture 检查画面。一次操作仅提交一条原生撤销记录，手动撤销前请确认最后一条记录仍是 Minecraft MCP build batch。

## 失败处理

进行中的原生编辑、播放状态、名称冲突、缺失或歧义引用、锁定的祖先以及无效几何会阻止提交。写入后检查原生节点、编译出的边界及所选引擎的静态错误。按错误代码、路径和数量对照，新增错误会取消整批。原有错误仍报告，不阻止无关调整。警告、左右形态或 UV 提示不会触发自动修改或回滚。

只在仍持有同一工程、同一撤销管理器和本批编辑记录时调用 cancelEdit(true)，不会调用全局撤销去回退用户操作。取消后核对元素、组及大纲。提示 geometry restored 表示上述几何记录一致；若提示 Rollback unverified 或 ownership lost，请先检查工程，禁止盲目重试。此工具不保证恢复客户端选择、视角等 UI 状态，不提供外部文件事务。

## 验证范围

Node 24.24.0，模拟原生编辑器，47 个新立方体与 1 次相对位移。在同一版本比较 48 次单项提交与 1 次合并提交，每轮交替执行，预热 3 次，统计 10 次中位数。最终几何逐轮相等。编译 96 → 2 次，撤销记录 48 → 1 条，耗时约 67.9 → 1.8 毫秒；请求参数与文本回复合计 8,243 → 1,757 Token（约减少 79%）。合并提交只检查最终结果，不能代替需要逐步审批或中间检查的工作。测量不含网络、真实编辑器与模型推理，不代表实际计费或客户端帧率。

复测：源码执行 npm test 后运行 `node tests/bench-build.mjs .test-output/runtime.mjs <js-tiktoken目录>/dist/index.js`。分词器使用独立的 js-tiktoken 1.0.21；省略可选路径则只计字节和耗时。未在真实 Blockbench 与 Minecraft 客户端验收，建议先用工程副本验证撤销和贴图。

## English quick start

Use /mcp/compact/build in a Generic/free project. Send mc_build_batch with ops for a non-mutating preflight, then send the returned ticket and commit:true. Alternatively send ops and commit:true in one request. Successful batches produce one undo entry. New engine errors cancel the edit. If rollback cannot be verified, inspect the project before retrying.
