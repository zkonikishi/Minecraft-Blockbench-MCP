# Token 优化报告 / Token optimization report

版本：`2.1.0` · 测量时间：2026-12-20（Asia/Shanghai）
机器可读结果：[token-benchmark.json](token-benchmark.json)
复现命令：`node scripts/benchmark-v2.mjs`

## 方法与统计口径

- 分词器：`gpt-tokenizer@4.1.2` 默认 `o200k_base`（真实 BPE 计数，不是字符数除以四）。
- 基线：`v1.58.0` 标签（提交 `04877b841cafc4e08daf9f01986ff548b33eb0cf`）捕获的 315 个编辑器工具清单，加上同一环境的 4 个本地工具（`mc_tool_catalog`、两个 YSM 工具、`mc_server_preflight`），共 **319** 个旧工具。清单哈希：`95413b10abd0b10f755d74e9f38e5001dc7b4550e27a59385d8b2d14873922b1`，保存在 [baseline-v1.58.0-editor-tools.json](baseline-v1.58.0-editor-tools.json)。
- 相同任务：固定 6 步典型建模流程——创建双引擎工程、`mc_build_batch` 提交 2 个方块、创建 64×64 皮肤、应用纹理、`mc_quality_pass` 简报、`mc_export_engine_variants` 简报。编辑器为回放的 mock，本次只运行统一入口，旧端点已移除，沿用 2.0.0 对同一组固定回复的[历史读数](baseline-metrics.json)；测量对象是真实 Relay、真实 MCP SDK HTTP 会话、真实 v2 转换层。
- `Schema Token`：完整 `tools/list` JSON（`{"tools":[...]}`）的分词数，包含描述与全部输入 schema。
- `普通操作返回 Token`：完整 `CallToolResult` JSON 的分词数（包含 `content[].text` 文本外壳）。
- `完整建模任务 Token`：初始 `tools/list` 的 token + 流程中每一次请求和响应 token。
- 没有调用真实 LLM，也没有把这组 mock 回放当作 Blockbench 编辑器或游戏内实测。结果只比较协议层/返回层的可控差异。

## 实测结果

| 验收指标 | v1.58.0 基线 | v2.1.0 | 变化 | 目标 | 结论 |
|---|---:|---:|---:|---:|---|
| 默认公开工具数量 | 319 | 57 | **−82.13%** | 约 −80% | 达到 |
| 工具 Schema Token | 86,981 | 10,889 | **−87.48%** | ≥65% | 达到 |
| 普通操作返回 Token（逐个调用） | 367 | 440 | +19.89% | ≥60% | 未达到 |
| 普通操作返回 Token（`mc_workflow.pipeline` 聚合） | 367 | 60 | **−83.65%** | ≥60% | 达到（需用批量编排） |
| 典型建模流程调用次数（逐个调用） | 6 | 6 | 0% | ≥50% | 未达到 |
| 典型建模流程调用次数（pipeline） | 6 | 1 | **−83.33%** | ≥50% | 达到（需用批量编排） |
| 完整建模任务 Token（逐个调用） | 87,525 | 11,584 | **−86.76%** | ≥50% | 达到 |
| 完整建模任务 Token（pipeline） | 87,525 | 11,187 | **−87.22%** | ≥50% | 达到 |

相对 2.0.0 同一脚本场景：默认中文目录 11,055 → 10,889；完整批处理 11,345 → 11,187。2.1 回放显式选择原 provider，避免合并入口后测试落到不同实现。

### 同一 v2 会话的按需查询

另测 `args.brief:true`，只比较所需信息一致的查询，未计入上面 6 步。脚本核对状态与版本、动作名、各 provider 的必填键；精简版不带完整 schema。用量是一次固定回放，状态中的运行时标识、时间等会让实际数字小幅变化。

| 查询 | 普通回复 | brief 回复 |
|---|---:|---:|
| mc_status.status | 310 | 73 |
| mc_tool_catalog.actions / mc_model_create | 460 | 131 |
| mc_tool_catalog.describe / mc_project_create.create | 620 | 107 |

### 如何解读“返回 Token”

- **直接逐个调用时，小型写操作的返回 token 反而增加 19.89%**：统一包络的 `ok/code/runtimeVerified` 等字段对 27–44 token 的旧回复是固定开销，摘要裁剪不足以抵消。报告不把这个结果说成“普通返回全部下降”。如果以 v2 推荐的 `mc_workflow.pipeline` 批量编排执行同一任务，单次返回 60 token，相对 367 token 下降 **83.65%**；请求次数从 6 降到 1。直接把每个步骤拆开调用不满足 ≥60% 返回与 ≥50% 调用次数目标。
- 完整任务 token 的大幅下降**主要来自工具清单从 319 缩到 57**（86,981 → 10,889 token）；不能把该比例当成单独某次响应节省的比例。
- 结果全部由 `scripts/benchmark-v2.mjs` 产生，原始逐步骤计数在 `token-benchmark.json` 的 `details` 和 `responseTokens` 中。

## 已实现的机制

- 默认 `/mcp` 只暴露按任务组织的 v2 工具；供应商旧工具端点与别名均已删除。
- 工具的顶层 schema 统一为 `action`、`args`、`detail`、`fields`、`editor`；动作与参数 schema 只在 `mc_tool_catalog` 中按需读取，不塞入每次 `tools/list`。
- `detail` 默认 `summary`；`minimal`、`full`、`debug` 可选。summary 会把深层对象、长数组和原始模型投影为紧凑省略标记，并移除与包络重复的 `ok/runtimeVerified/warnings/next`；完整内容用 `full` 或 `fields` 获取。
- 空 `changes`/`warnings` 默认省略（缺省即零/空）；非空时保留统一字段。成功响应省略重复的 `isError: false`。
- `fields` 支持 dot path 选字段；工程增量沿用已有的 `mc_context`；大资源引用/Base64 在 summary 中默认替换为 `_resource` 或省略标记。
- `mc_workflow action="pipeline"` 一次调用编排最多 25 个 v2 步骤，每步单独鉴权、执行前预检形状/权限/动作；`stopOnError` 默认 true，失败返回 `failedAt`。**它是编排，不是跨工具事务，也没有自动回滚**；需要原子几何事务时仍用 `mc_model_batch.build_batch` 的既有预检/ticket/commit 流程。

## 未覆盖与限制

- 上述数字没有覆盖全部 320 个旧能力，也不代表真实 LLM 账单；只选了一个可复现的典型任务。
- 默认 `summary` 为有损投影；需要精确原始字段请用 `detail:"full"` 或 `fields`。
- 未做与某个具体 AI 客户端的端到端上下文缓存/压缩对比；也未做包含真实图片资源的 token 测试。
- 本基准自身是受控 mock 回放，不进入真实 Blockbench 或游戏；独立的真实 Blockbench 5.2.4 Desktop v2 冒烟见 [EDITOR-SMOKE.md](EDITOR-SMOKE.md)，游戏运行时验证仍为 false。
