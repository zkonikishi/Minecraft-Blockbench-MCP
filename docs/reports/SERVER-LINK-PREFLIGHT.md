# 历史开发版验证（不代表 2.0.0 正式构建）

本机路径与专用环境信息已省略。

# Server MCP 3.0.0 离线预检证据

时间：2026-12-16（Asia/Shanghai）
被测 Server MCP：本地副本，版本 **3.0.0**，许可证 **AGPL-3.0-only**
范围：**仅离线 stdio preflight，不登录游戏、不连接任何 Minecraft 服务器、不安装插件、不修改服务端配置。**

## 1. 被测来源与隔离

- `node_modules` 以 Junction 复用其已安装依赖；**没有写入、切分支、构建或运行原始共享 `Minecraft Server MCP` 检出**，只在这个副本上启动临时 stdio 子进程。

## 2. 直接预检（`relay/server-link.mjs probeServer`）

| 原生版本 | 协议 | Server MCP | 结果 | gameConnected | pluginsVerified | visualVerified |
|---|---:|---:|---|---|---|---|
| 26.3 | 777 | 3.0.0 | **compatible=true**，missing=[] | false | false | false |
| 26.4 | 778 | 3.0.0 | **compatible=true**，missing=[] | false | false | false |

## 3. 真实 Relay + MCP SDK v2 调用

启动 `startRelay({serverMcpRoot: 副本路径})`，客户端连接默认 `/mcp`（v2），调用：

```json
{"name":"mc_server_preflight","arguments":{"action":"server_preflight","args":{"version":"26.4","project":false}}}
```

结果：`mc_server_preflight` 出现在 v2 工具清单；26.3 与 26.4 都返回 `ok:true`/`code:"OK"`，`data.serverMcp="3.0.0"`、`data.compatible=true`、对应 `clientProtocol` 777/778，`runtimeVerified=false`。机器可读输出：[server-link-preflight-evidence.json](server-link-preflight-evidence.json)。

> 这次 `/mcp` 测试未连接编辑器，所以 `publicToolCount=9` 是当时的离线 v2 工具数（预检证据生成于 Server 辅助工具实现之前）；编辑器连接后才会出现完整的 50+ 工具。预检中的 `project:false` 明确跳过编辑器工程。后续已实现 `mc_server_package` / `mc_server_validate` / `mc_server_feedback` 三个离线辅助，详见功能矩阵。

## 4. 带合成双引擎工程的完整 Relay 测试

设置 `BLOCKBENCH_TEST_SERVER_MCP_ROOT` 指向上述复制目录后运行：

```powershell
node --test tests/relay.test.mjs
```

结果：**15 / 15 通过**（原 14 项 + 可选的 `linked native Server MCP preflight with a brief dual-engine editor project`）。该测试使用真实 relay + 合成编辑器工程 + 真实 Server MCP stdio，检查双方协议 777/778、工程 brief 预检 `project.status=passed`、BetterModel/ModelEngine 报告映射，并确认没有把编辑器 model 传给 Server MCP。

发现/修复的测试噪声：旧 mock editor 不回复 Relay 的新应用层心跳，在真实 Server MCP 预检耗时超过默认 pong 超时后会被判 unresponsive；已让测试 mock 自动回 pong，真实插件本来就会回 pong。这是测试夹具修正，不改变生产协议。

## 5. 未验证 / 保持 false

- `serverVerified=false`：没有连接、启动或操作任何隔离/正式 Minecraft 服务器，也没有加载 ModelEngine/BetterModel/MythicMobs/ItemsAdder/Oraxen/原版资源包到游戏内验证。
- `mc_server_package` / `mc_server_validate` / `mc_server_feedback` 当时仍是预留；后续已实现为离线辅助（manifest、哈希校验、反馈分类），仍不连接服务器，不改变 `serverVerified=false`。
- 真实 Server MCP 会话仍在工作树中继续开发（有未提交改动）；本证据绑定复制时的副本，不应被当作该会话最终交付或任何生产服务器的认证。

## 6. 后续：三个 Server 离线辅助已实现（同日）

- `mc_server_package`：需要 `read+export` 权限与已连接编辑器；调用编辑器 `mc_export_engine_variants`（`brief:false`）后在内存中生成 schema 1 manifest 与双引擎模型 SHA-256（与 CLI 的 2 空格 pretty JSON 字节口径一致）；**不写文件**。
- `mc_server_validate`：接收 manifest 与模型对象或 base64 原始字节，检查 schema、哈希、JSON 解析与非空 elements；失败返回 `VALIDATION_FAILED`。
- `mc_server_feedback`：接收观察/错误文本，输出状态、检查项、按 bones/animation/texture/hitbox/spawn/dependencies/export 分类的修复建议；不连接服务器。
- 纯函数/离线权限测试在 `tests/server-tools.test.mjs` 与 `tests/v2-relay.test.mjs`；当时全量测试 353 / 353 通过。该离线报告自身不代表后面 LOD/Editor/ModelEngine 新测试；最新全量测试见 TEST-REPORT。离线预检不升级 `runtimeVerified/visualVerified`。
