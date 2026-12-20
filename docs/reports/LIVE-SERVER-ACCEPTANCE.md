# 历史开发版验证（不代表 2.0.0 正式构建）

本机路径与专用环境信息已省略。

# 隔离 Paper 26.4 + ModelEngine 真实装载与观察

日期：2026-12-16（Asia/Shanghai）
结论：**在 E 盘新建的独立 Paper 26.4 测试服上，ModelEngine R4.2.0 实际导入了由本项目生成的 `mcp_acceptance.bbmodel`，经真实测试玩家执行 `/meg summon mcp_acceptance` 后，Server MCP 3.0.0 在 64 格内观察到 `item_display` 展示实体（初始 7 个，保持 21 秒后 14 个）。**
边界：只证明了模型导入、召唤命令下发和展示实体观察；没有客户端渲染截图/贴图视觉确认，`visualVerified=false`、`runtimeVerified=false`。`serverVerified=true` 仅指这一隔离服务端装载与观察范围。


- Paper **26.4-64-main@fa1a15d**，Java **25**（OpenJDK Microsoft 25.0.5.1）
- 插件：ModelEngine **R4.2.0**、MythicMobs **5.14.1-SNAPSHOT**、ProtocolLib 5.5.0、PlaceholderAPI 2.12.4、packetevents 2.15.0

## 实际步骤与结果

1. 启动隔离 Paper，日志出现 `Loading Paper 26.4-64-main@fa1a15d`、`Initialized 5 plugins`、`ModelEngine (R4.2.0)`，约 104 s 后 `Done (104.142s)!`。
2. 第一次把运行时 fixture 导出直接放进 ModelEngine：明确报错 **`Failed parsing 'cube-id' as UUID`**（fixture 用占位 ID），修复为真实 UUID 后再次导入：明确报错 **`texture.getNamespace() is null`**。给合成 fixture 补齐真实 Blockbench 会写的 `namespace/folder/name` 后，ModelEngine 日志：
   - `Importing mcp_acceptance.bbmodel.`
   - `--Warning: Missing hitbox.`
   - `2 models loaded.`（含内部 `internal_fire`，没有 `--Error:`）
   - `Resource pack zipped.`
   - 生成的 `resource pack.zip`（42,562 字节，43 条目）含 `assets/modelengine/items/mcp_acceptance/body.json`、`assets/modelengine/models/mcp_acceptance/body.json`。
4. 该玩家发送真实命令 `/meg summon mcp_acceptance`；服务端日志出现 `McpModelProbe issued server command: /meg summon mcp_acceptance`。
5. 之后 `list-nearby-entities(type=item_display, maxDistance=64)` 观察到 **7** 个 item_display（IDs 31–36、28），保持 21 秒后再读为 **14** 个；`protocolObserved=true`、`engineImportObserved=true`、`summonCommandIssued=true`、`heldThenStillVisible=true`。

## 发现的真实问题/限制（不隐瞒）

- 合成 fixture 若没有合法 UUID / `texture.namespace` 会导致 ModelEngine 导入失败；真实 Blockbench 导出的 `.bbmodel` 通常带这些字段，但本项目测试 fixture 需补齐。已保留这条失败→修复轨迹。
- `ModelEngine` 生成的资源包 zip **没有找到 `textures/block/texture.png`**（只有模型/物品 JSON）；`meg reload` 会重建 `resource pack` 目录，手动放入的贴图会被清掉。当前无法从证据声称贴图/渲染正确，因此未置 `visualVerified`。
- 没有连接图形客户端；`get-bot-view` 是方块观察辅助，不能当作真实渲染截图。动画、旋转、碰撞箱（日志明确 `Missing hitbox`）、材质/透明度均未做视觉验收。
- **BetterModel 尚未通过真实游戏装载**：Modrinth 当前 3.9.0-SNAPSHOT-563 的 game_versions 最高到 26.3，没有 26.4 构建；另建 Paper 26.3 做了尝试，但合成 fixture 还缺 BetterModel 期望字段（见下节），需用真实 Blockbench 完整导出重试。未把 BetterModel 记作已通过。
- MythicMobs 旧配置和内部模型 `internal_fire` 在本实例中自动加载，仅用于测试 Service 环境；无生产配置/令牌/私有模型上传。
- 本证据固定于当前 E 盘隔离副本与上述日期；不代表任何共享/正式服务器。

### BetterModel 26.3 尝试（未通过，仍未验证）

- 将运行时 fixture 的 BetterModel 导出放到 `plugins/BetterModel/models/mcp_acceptance.bbmodel` 后 `bm reload`：
  1. 首次报 `ModelUV.hasTexture() ... "this.south" is null`——fixture 最初只定义了 north 面；补齐 6 面 UV 后该错误消失。
  2. 接着报 `null in BlueprintElement$Cube.centralize`；给合成 cube 补上 `origin:[0,0,0]` 后重启仍出现同类 NPE（日志在重启时被覆盖，只保留这次尝试记录），生成包中没有 `mcp_acceptance` 条目。
- 这说明当前**运行时合成 fixture 仍缺少 BetterModel 期望的 Blockbench 字段**（真实 Blockbench 导出的完整模型可能不同）；需要在隐藏后台的真实 Blockbench 中重新导出标准模型再测。**没有把 BetterModel 记作已通过。**

### 真实 Blockbench 导出的模型再试 BetterModel（仍未通过）

- 另用**隐藏后台**的隔离 Blockbench 5.2.4 Desktop profile，通过默认 v2 实际执行 6 个调用：`create_project` → `scaffold_creature(dragon)` → `create_animation_set` → `ensure_texture(32×32)` → `pack_box_uv` → `export_engine_variants`（`detail:"full"`）。两个导出文件各 14 elements / 16 bones / 6（空槽）animations / 1 texture，~36.5KB；报告 `ok=true`，但有 84 条 warnings（UV bounds、空动画等静态警告）。证据：[editor-engine-export-evidence.json](editor-engine-export-evidence.json)，脚本 `scripts/v2-editor-engine-export.mjs`。测试后窗口与 CDP 已关闭。

## 复现命令

```powershell
node scripts\live-server-acceptance.mjs `
  --server-root <server-root> `
  --server-log <isolated-paper>\server.log `
  --out <new-evidence-dir> `
```
