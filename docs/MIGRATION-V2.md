# 从 1.58.0 迁移到 2.0.0 / Migration guide

本文对应 **`2.0.0` 桌面正式版**。请成对更新插件和 Relay；开发构建不能替代正式包。

## 1. 版本、协议、许可证

| 项目 | 1.58.0 | 2.0.0 |
|---|---|---|
| `package.json.version`（唯一版本源） | `1.58.0` | **`2.0.0`** |
| 桥接协议 | 无协议号/隐式 | `mcpProtocol = 2`（Relay 与插件 hello 协商） |
| 公开 MCP API | 320 个旧名（含本地工具） | **v2：57 个任务工具**；320 个旧工具完整映射 |
| 许可证（根项目） | GPL-3.0-only | **AGPL-3.0-only** |

- 构建时 `scripts/bundle-options.mjs` 把 `package.json` 的 `version` 和 `mcpProtocol` 注入插件；Relay 从同一 `package.json` 读取。`dist/build-info.json` 记录版本、协议和每个产物的 SHA-256。
- 同主版本且协议号相同的 minor/patch 版本兼容（如 `2.0.0` 与 `2.1.0`）。版本不匹配会收到结构化诊断：`status:"version_mismatch"`、`relayVersion`、`pluginVersion`、`compatible:false`、`suggestion`。
- 许可证变更同时覆盖 `LICENSE`（AGPL-3.0 全文）、`package.json`、`package-lock.json` 根条目、构建 banner、中英文 README 与 `THIRD_PARTY_NOTICES.md`；上游 Jason 的 GPL-3.0-only 文本仍在 `vendor/jason/LICENSE`，不得删除。AGPL 第 13 条要求向网络用户提供对应源码；分发时请同时提供源码与许可证。

## 2. 目录迁移

旧 Alpha 目录改用 Minecraft-Blockbench-MCP。安装、源码与测试目录分开，切换时同时更新 IDE、客户端及插件路径。

## 3. 端点选择

| 端点 | 用途 |
|---|---|
| **`/mcp`**（或 `/mcp/v2`） | 默认 v2 API。只有任务工具，schema 紧凑；所有工具使用 `{action,args,detail,fields,editor}`。 |
| `/mcp/legacy` | 旧工具原名、旧参数与旧 `/mcp` 行为（全量 legacy），用于旧客户端/脚本过渡。 |
| `/mcp/compact`、`/mcp/compact/*` | 保留的 v1 compact profiles；原有行为与测试保留。 |
| `/bridge` | 插件 WebSocket 内部接口，需要 token 与 Origin 校验，不支持多用户远程使用。 |
| `/health` | 无凭据的极简健康信息；不返回 token。详细状态用 MCP `mc_status`。 |
| `/relay-info` | 需客户端 token 的只读版本/协议/状态探测，供启动器复用已有 Relay。 |

> 直接升级后若旧客户端仍连 `/mcp` 并调用 `studio_*` 等旧名，需要把 URL 改为 `/mcp/legacy`，或迁移到 v2 的 `mc_*` 工具。**默认 v2 不再向 AI 暴露重复的旧工具名**，但 `/mcp/legacy` 一直保留到明确的弃用周期结束。

## 4. 调用 v2 工具

先 `listTools`（或连接后）再调用；每个工具统一结构：

```json
{
  "action": "create",
  "args": { "name": "hero" },
  "detail": "summary",
  "fields": ["name"],
  "editor": "可选，多个 Blockbench 窗口时指定"
}
```

典型示例：

```json
{"action":"status"}
```
（工具 `mc_status`）返回连接、Relay/插件版本与协议、兼容性、编辑器列表、权限、锁与状态。版本不匹配时 `data.status="version_mismatch"` 并带 `suggestion`。

```json
{"action":"create","args":{"name":"hero","format":"java_block","texture_width":64,"texture_height":64}}
```
（工具 `mc_project_create`：自动选择匹配的底层 provider；需要时可加 `args.provider:"mc"|"anim"|"craft"|"studio"`。）

发现动作与 schema（按需，不占每次 `tools/list`）：

```json
{"action":"actions","args":{"tool":"mc_model_create","query":"cube","limit":20}}
{"action":"describe","args":{"tool":"mc_project_create","action":"create"}}
{"action":"legacy","args":{"legacy":"studio_list_outline"}}
```

批量编排（一个 MCP 请求内顺序执行最多 25 步；不是跨工具事务、无自动回滚）：

```json
{"action":"pipeline","args":{"steps":[
  {"tool":"mc_project_create","action":"create","args":{"name":"hero"}},
  {"tool":"mc_model_query","action":"list_outline","args":{}},
  {"tool":"mc_validate_project","action":"quality_pass","args":{}}
],"stopOnError":true}}
```

- `detail` 默认 `summary`：默认对深层对象/大数组/原始模型做有损投影并省略 Base64；要精确原始结果用 `detail:"full"`，或 `fields` 选字段。
- 默认包络：`ok`、`code`、`data`、`runtimeVerified` 必须存在；零 `changes`、空 `warnings`、空 `next` 会省略（缺省即零/空）；错误响应的 `isError` 为 true。`runtimeVerified` 永远不因文件生成或编辑器调用成功而升级为 true。
- 统一错误码示例：`UNKNOWN_TOOL`、`UNKNOWN_ACTION`、`ACTION_UNAVAILABLE`、`INVALID_ARGUMENTS`、`PERMISSION_DENIED`、`EDITOR_DISCONNECTED`、`EDITOR_UNRESPONSIVE`、`EDITOR_TIMEOUT`、`EDITOR_REQUIRED`、`UNKNOWN_EDITOR`、`PROJECT_LOCKED`、`QUEUE_FULL`、`CIRCUIT_OPEN`、`CANCELLED_OUTCOME_UNKNOWN`。
- 完整公开工具目录：[TOOL-CATALOG-V2.md](TOOL-CATALOG-V2.md)；新旧映射：[API-V2-MAP.md](API-V2-MAP.md)；机器可读：[api-v2-map.json](api-v2-map.json)。

### 多窗口与按需返回（2026-12-20）

- `/mcp?editor=ID` 的工具清单和状态按窗口过滤。已有多窗口时，调用参数也可以指定 `editor`。未指定且存在多个兼容窗口时，不猜测目标。批量操作在开始前绑定编辑器实例；连接中断、超时或执行结果未知时，即使 `stopOnError:false` 也会停止后续步骤。普通的步骤参数错误仍可能出现在前面步骤已执行之后，不能把 pipeline 当作事务。
- 按需诊断：`mc_status` 发送 `{"action":"status","args":{"brief":true}}`，保留状态、版本和兼容性；排查写锁用完整状态的 `editors[].uncertainWrites`。跨窗口状态只表示全局概况，单窗口故障不影响其他窗口的定向查询。
- 工具发现：`mc_tool_catalog` 的 `actions` 在 `args.brief:true` 时只列动作名；`describe` 指定动作并传同一选项会返回各 provider 名及必填键。需要类型、枚举、默认值时去掉 brief。
- 常规编辑器结果先取 `fields` 再生成摘要。例如 `model.elements.49.uuid` 可直接取得第 50 个对象的标识，索引作为对象键返回。精确长字符串用 `detail:"full"` 与字段选择组合。默认 pipeline 成功只回计数；给指定步骤添加 `fields` 或 `detail` 可只取这些步骤的结果，`index` 从 0 起算。外层要求 `steps`、完整模式或失败时保留原顺序。

```json
{"action":"pipeline","args":{"steps":[
  {"tool":"mc_project_create","action":"create","args":{"name":"hero"}},
  {"tool":"mc_status","action":"status","fields":["status","pluginVersion"]}
]}}
```

- 超时会发送取消消息；同机插件在入队及真正执行前复查截止时间。已经执行的同步写入不能强制撤销。超时后不重放；锁持续至迟到的结果、断连或保留期到期。锁释放不证明写入未发生，重试前检查工程。
- 同版本开发构建也需配对。源码目录运行 `node scripts/build.mjs` 后运行 `node scripts/verify-build.mjs`，确认 `pairVerified:true`。旧的无指纹产物须重建。暂存前检查源码及 Relay，暂存后复查包内的 Relay、转换器和依赖清单。此校验不证明正在运行的编辑器已载入该文件，也不代替发布者签名。

### 兼容层保证

- `tests/api-v2.test.mjs` 验证旧目录 320 个工具全部一一映射，`legacyCoverage` 唯一且无未覆盖；旧 `/mcp/legacy`、v1 compact profiles 仍由原回归测试覆盖（`tests/relay.test.mjs` 等）。
- 旧 `studio_* / craft_* / anim_*` 供应商工具不默认暴露；它们仍存在于插件内部注册表中，由兼容端点/内部动作调用。
- **Server MCP 辅助工具**：`mc_server_package`（需 `export` 权限和已连接编辑器，生成交接 manifest/SHA-256，不写磁盘）、`mc_server_validate`（manifest 与模型对象/base64 的离线校验）、`mc_server_feedback`（隔离观察/错误文本的修复建议）均已实现；它们不连接服务器、不替代 `scripts/server-mcp-link.mjs` CLI 写入或服务端验收，`serverVerified/runtimeVerified` 保持 false。

## 5. 多 AI、权限与安全

- 默认只监听 `127.0.0.1`。旧单 token `MINECRAFT_BLOCKBENCH_TOKEN` 仍可用（向后兼容，权限为全量）；生产建议使用按客户端凭据（最小权限）：

```powershell
$env:MINECRAFT_BLOCKBENCH_CLIENTS = @'
[
  {"id":"reader","token":"<至少16字符随机值>","permissions":["read"]},
  {"id":"editor","token":"<不同随机值>","permissions":["read","edit"]},
  {"id":"exporter","token":"<不同随机值>","permissions":["read","export"]}
]
'@
# 也可设为 @E:\path\to\clients.json；不要把文件放进仓库或上传。
npm start
```

- 权限等级：`read`、`edit`、`export`、`filesystem`、`advanced`、`admin`。`admin` 为超级权限；插件内 Advanced 设置仍默认关闭，高级动作要由插件清单+客户端权限同时允许。
- 每个 MCP 会话独立（Streamable HTTP `Mcp-Session-Id`），不同客户端/会话可并行读取；写操作按编辑器工程串行并持锁，多个编辑器必须用 `editor` 指定，不猜测。
- token 不写入日志、状态或 MCP 返回；Relay 只在内存保存 SHA-256 摘要；轮换时更新客户端配置并重启 Relay。
- 正常启动不启用 CDP/远程调试，也不自动打开额外调试端口。

## 6. 构建、安装、升级、修复、回滚

```powershell
# 构建：先构建到临时目录、校验 build-info 与 SHA256、再原子替换 dist/
node scripts/build.mjs
node scripts/verify-build.mjs

# 运行工具文档/基准（均为可复现脚本）
node scripts/generate-api-docs.mjs
node scripts/benchmark-v2.mjs
node scripts/benchmark-performance.mjs
```

管理器（正式产品目录请使用发行包中的脚本）：

```powershell
node scripts/manage.mjs install  E:\MCP-HOME
node scripts/manage.mjs upgrade  E:\MCP-HOME
node scripts/manage.mjs repair   E:\MCP-HOME
node scripts/manage.mjs rollback E:\MCP-HOME
node scripts/manage.mjs status   E:\MCP-HOME
```

- 每次安装/升级/修复创建新的 `versions/build-<uuid>`，逐文件校验 manifest；只有验证通过后才切换 `active.json`。失败不切换活动版本。
- 升级失败活动版本不变；修复用新的已验证副本替换活动版本并保留原回滚点；回滚只切换指针，不删除旧版本。`Blockbench-Manager.cmd` 菜单含 Repair。
- 启动 Relay：`npm start`（或 `node relay/cli.mjs`）。端口已有兼容 Relay 且 token 匹配时会复用并退出 0；端口被未知服务/不兼容 Relay/不同 token 占用时明确报 `PORT_IN_USE`、`RELAY_VERSION_CONFLICT`、`RELAY_AUTH_MISMATCH`，**不会终止任何进程，不会另起重复实例**。

## 7. 已知差异与验收状态

- 详细功能覆盖、未实现项与验证层级见 [V2-FEATURE-MATRIX.md](V2-FEATURE-MATRIX.md)；Token/性能见 [reports/](reports/)。
- 本版已在离线自动测试（356 项）、真实 Relay loopback/MCP SDK、暂存发行包的离线校验中验证，并在隔离 profile 的 Blockbench 5.2.4 Desktop 上完成有限 v2 冒烟（22 个调用，含动画压缩 apply/Undo/Redo 与过渡创建/Undo，见 [EDITOR-SMOKE.md](reports/EDITOR-SMOKE.md)）。另做了隔离 Paper 26.4 + ModelEngine 有限实装观察（`serverVerified=true` 仅此服务端范围）；**没有做 Blockbench Web、完整旧工作流、真实图形客户端渲染或正式服的 2.0 实机回归**；`visualVerified=false`、`runtimeVerified=false` 如实保留。
- 时装工坊 `.armour/.awskin` 未开发；私有 YSM 样本未上传。

## Windows: protected Relay client list / 用户加密配置

替代明文 Relay 配置：在 Windows PowerShell 中输入与上文相同的单行客户端 JSON（不要把内容放在命令行）。创建文件前请准备好本用户专属、仓库外的目录。按权限分开配置；列表第一项用于管理器诊断和端口复用探测。以下命令不改已有文件。

```powershell
$path = 'E:\private\blockbench-clients.dpapi'
if (Test-Path -LiteralPath $path) { throw 'Choose a new private file' }
Read-Host 'Clients JSON' -AsSecureString | ConvertFrom-SecureString | Set-Content -LiteralPath $path -Encoding ascii
$env:MINECRAFT_BLOCKBENCH_CLIENTS_DPAPI = $path
node relay/cli.mjs
```

只设 MINECRAFT_BLOCKBENCH_CLIENTS_DPAPI，取消 MINECRAFT_BLOCKBENCH_TOKEN 和 MINECRAFT_BLOCKBENCH_CLIENTS（包括 .env）。冲突、错账户或配置无效时拒绝启动。DPAPI 仅保护此 Windows 用户的 Relay 配置落盘，不改变编辑器和 AI 客户端自己的凭据存储，不能隔离同用户进程。其他平台保留环境变量与私有 @file 方案。

## 2.0.0 桌面注意事项

Generic 单贴图工程对全部方块自动扩图打包时，按实际贴图尺寸与工程尺寸中的较大值排布，同时更新纹理 UV 单位。局部选择、混合网格、多贴图和关闭自动扩图时不强制改写整张贴图。扩图不会替你绘制空白像素，导出前仍应检查预览。
