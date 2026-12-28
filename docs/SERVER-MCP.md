# Blockbench MCP ↔ Minecraft Server MCP

[dev.8 多演员交接](V3.0.md)：scene 可选 --server-mcp、--version、--pages；combat --scene 会独立校验演员清单，不改变原战斗波次。

[3.0 开发版](V3.0.md)：export --profile、check-pack 以及 combat（静态目录校验、双文件核对、离线技能包导出）。combat 不调用下文的 observe。

本项目通过本地脚本连接两个 MCP：制作端使用已有 relay 的 HTTP MCP；观察端启动用户指定的 Minecraft Server MCP（stdio）。两端用同一份模型的 SHA-256 对照，不新增常驻服务、运行依赖或游戏管理员权限。脚本不安装插件、不改服务端配置、不签发认证令牌。

## 无游戏联动预检（1.59 开发版）

两个项目不必互相安装依赖。下面的操作在 Blockbench MCP 目录执行，Server MCP 目录应包含已构建的 `dist/main.js`。只选用你信任的本地构建，路径由操作者指定，不接受模型、聊天或工具参数传入的启动命令。

```powershell
$env:BLOCKBENCH_SERVER_MCP_ROOT = 'E:\path\to\Minecraft Server MCP'
node scripts/server-mcp-link.mjs preflight --version 26.4
node scripts/server-mcp-link.mjs preflight --version 26.4.1
# 可选：按 handoff.json 核对同目录两份导出，或用 --bettermodel / --modelengine 指定副本
node scripts/server-mcp-link.mjs preflight --version 26.3 --manifest handoff/handoff.json
```

也可单次传入 `--server-mcp SERVER_MCP_ROOT`。预检只打印 JSON，不创建交接文件。退出码 0 表示工具和客户端配置兼容，2 表示缺少观察工具，1 表示配置、握手、协议或文件校验失败。

**从 AI 发起**：在 relay 的环境变量或本地 `.env` 配置上述目录，重启 relay 并刷新 MCP 工具列表。2.0.0 的默认 `/mcp` 是 v2 入口，调用格式为 `action + args`：

```json
{"name":"mc_server_preflight","arguments":{"action":"server_preflight","args":{"version":"26.4","project":true}}}
```

旧 `/mcp/legacy` 或 `/mcp/compact/engine` 中仍可直接用旧格式：

```json
{"name":"mc_server_preflight","arguments":{"version":"26.4","project":true}}
```

- 原生版本支持 26.3（默认，协议 777）、26.4（协议 778）和 26.4.1（协议 779，需要对应 Server MCP 原生支持，不回退到 778）。未设置目录时不注册工具。每次临时启动 Server MCP，通过 stdio 读取工具列表、`get-capabilities` 和 `get-connection-status`，随后关闭。Server MCP 的启动连接由独占的本地临时端点直接断开，不访问真实游戏服，不需要游戏账号。
- `project:true` 要求已连接支持简报的编辑器；`false` 跳过模型；省略时有简报能力才检查。通过 `mc_export_engine_variants` 的 `brief:true` 只获取 BetterModel / ModelEngine 的审核结果、错误和警告计数、换算面数。不会把模型或贴图传给 Server MCP。
- 分开判断 `compatible`（客户端能力）与 `project.status`（`passed`、`needs-fixes`、`unavailable` 或 `skipped`）。`gameConnected`、`pluginsVerified`、`visualVerified` 均为 false。协议来自本地配置，**不证明目标服安装了引擎，也不证明画面正常**。
- 可选开发验收：用 `BLOCKBENCH_TEST_SERVER_MCP_ROOT` 指定同一可信目录，运行 `npm test`，会额外用合成编辑器工程、真实 relay 与本机 Server MCP 检查两个原生版本。不启用真实服务器观察。

> 2.0.0 保留 `mc_server_preflight` 与下述 CLI；v2 另外提供三个离线辅助：`mc_server_package`（经已连接编辑器生成交接 manifest 与模型 SHA-256，不写磁盘、需 `export` 权限）、`mc_server_validate`（校验 manifest/模型对象或 base64 字节）、`mc_server_feedback`（从提供的隔离观察/错误文本给修复建议）。它们都不连接 Minecraft 服务器，也不会替代服务端实装验收或升级 `serverVerified/runtimeVerified`。

## 导出与独立测试服观察

以下是另外的显式操作。只有 `observe` 会以普通测试玩家登录游戏服；与预检不同，登录可能触发 Server MCP 自身的玩家行为。可在 observe 命令追加 `--version 26.4`，默认 26.3。

1. **导出。** 在已连接编辑器打开需要的模型，设置 `MINECRAFT_BLOCKBENCH_TOKEN` 和可选的 `MINECRAFT_BLOCKBENCH_URL`，然后运行：

       node scripts/server-mcp-link.mjs export --out handoff

   实际调用 `mc_export_engine_variants`，自动换算 BetterModel 的逐面 UV，保留 ModelEngine 坐标；两个引擎的审计都通过才写出两个模型和 handoff.json。也可用 `from-files --bettermodel FILE --modelengine FILE --out handoff` 重用已有导出；此时回执明确标记为 existing-export，不代表一次新的编辑器导出。输出目录必须不存在。
2. **装载。** 测试服维护者将两份导出装入隔离 Paper 的相应引擎并召唤模型。脚本不对生产服写入，也不自动给玩家 OP。
3. **观察。** 准备已构建的 Minecraft Server MCP（仓库内有 dist/main.js）。把下例中的路径和端口换成实际路径、隔离服端口；两个模型路径必须指向引擎实际加载的文件：

       node scripts/server-mcp-link.mjs observe --server-mcp SERVER_MCP_ROOT --port PORT --username McpModelProbe --auth offline --manifest handoff/handoff.json --bettermodel BM_LOADED_FILE --modelengine ME_LOADED_FILE --out observed

   仅连 127.0.0.1。offline 仅用于专用离线测试夹具；正版测试服使用 microsoft 和该 MCP 自己的授权，不读取 HMCL 凭据。先校验两份文件，再以普通玩家行为模式读取 get-player-state、list-nearby-entities，在受限权限、禁重连条件下验证连接；首次观测后每隔 7 秒采样，共 4 次，要求始终存在相同的 item_display ID。不能据此确定具体模型；不写入账号或坐标。输出 observed/server-receipt.json。不同引擎的包、样本和相机需另行验收。
4. **判读。** 近处出现展示实体不等于两个引擎的模型都正确，更不是贴图与骨骼的最终画面。用独立世界里的引擎日志、同一时段在线人数及动作名交叉核对。Minecraft Server MCP 的 get-bot-view 是方块碰撞预览，不用它冒充资源包渲染截图。
