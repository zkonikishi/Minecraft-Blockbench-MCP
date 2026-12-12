# 1.3.1 · 编辑器重连与工具目录 / Reconnect and tool catalog

本地构建，尚未发布。用与 1.3.0 相同的安装步骤，更新 relay 和插件后重连。没有新增配置、工具名或调用参数。引导建模操作见 [1.3.0 指南](UPGRADE-1.3.md)。

Local build, not published. Upgrade the relay and plugin together using the [1.3.0 instructions](UPGRADE-1.3.md). No new settings or tool arguments.

## Windows / Node 24.24.0 本机对照

使用同一机器、相同输入，每个版本用独立 Node 进程交替运行 7 轮，取中位数。数字为进程内耗时，不含模块加载、网络、Blockbench GUI、游戏渲染或模型推理。

| 测量项 / measured work | 1.3.0 | 1.3.1 |
|---|---:|---:|
| 首次构建并序列化 Web 工具表 / initial registry and list | 211.59 ms | 53.86 ms |
| 首次快速指南调用 / first quickstart | 1.70 ms | 11.63 ms |
| 同一轮前两项合计的中位数 / registry + quickstart | 212.95 ms | 66.76 ms |
| 重连时重建并序列化工具表 / registry rebuild | 86.07 ms | 3.98 ms |
| 200 次目录查询 / 200 catalog lookups | 66.73 ms | 7.68 ms |

初始化不再预编译所有 `anim_*` 校验器。每个校验器在首次使用时编译，所以该次调用可能变慢。参数仍在调用前逐次验证，仓库测试会对所有工具的 JSON Schema 做完整编译检查。仅复用静态定义及校验器；工作区范围、执行队列、视图对比基线和当前模式仍按连接隔离。

The first call to an animation tool pays its validator compilation cost. Each input is still validated. Only static definitions and validators are shared, not scoped directories, queues, visual baselines or mode selection. The relay builds a sorted search index on demand and drops it when the editor disconnects; it does not cache queries or tool responses.

工具列表没有精简。Web 默认 280 项，JSON 仍为 300,778 字节，不代表上下文用量下降。四种连接模式（Web、Desktop、Web Advanced、Desktop Advanced）工具定义分别为 280、293、287、300 项，与原版相同。含中文关键词、分页、空结果在内的 1,024 组查询已对照。

## 复测 / Reproduce

从源码运行 `npm test`，再运行 `node tests/bench-runtime.mjs`。若指定了构建路径，则用 `node tests/bench-runtime.mjs PATH_TO_RUNTIME_MJS PATH_TO_TOOL_CATALOG_MJS`。每轮测 9 次重建的中位数和 5 组各 200 次查询的中位数（目录预热一组）。对照旧版时用相同脚本分别传入两版文件；同一轮的组合耗时先相加再取多轮中位数。
