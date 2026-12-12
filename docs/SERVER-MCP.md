# Blockbench MCP ↔ Minecraft Server MCP

本项目通过本地脚本连接两个 MCP：制作端使用已有 relay 的 HTTP MCP；观察端启动用户指定的 Minecraft Server MCP（stdio）。两端用同一份模型的 SHA-256 对照，不新增常驻服务、运行依赖或游戏管理员权限。脚本不安装插件、不改服务端配置、不签发认证令牌。

1. **导出。** 在已连接编辑器打开需要的模型，设置 `MINECRAFT_BLOCKBENCH_TOKEN` 和可选的 `MINECRAFT_BLOCKBENCH_URL`，然后运行：

       node scripts/server-mcp-link.mjs export --out handoff

   实际调用 `mc_export_engine_variants`，自动换算 BetterModel 的逐面 UV，保留 ModelEngine 坐标；两个引擎的审计都通过才写出两个模型和 handoff.json。也可用 `from-files --bettermodel FILE --modelengine FILE --out handoff` 重用已有导出；此时回执明确标记为 existing-export，不代表一次新的编辑器导出。输出目录必须不存在。
2. **装载。** 测试服维护者将两份导出装入隔离 Paper 的相应引擎并召唤模型。脚本不对生产服写入，也不自动给玩家 OP。
3. **观察。** 准备已构建的 Minecraft Server MCP（仓库内有 dist/main.js）。把下例中的路径和端口换成实际路径、隔离服端口；两个模型路径必须指向引擎实际加载的文件：

       node scripts/server-mcp-link.mjs observe --server-mcp SERVER_MCP_ROOT --port PORT --username McpModelProbe --auth offline --manifest handoff/handoff.json --bettermodel BM_LOADED_FILE --modelengine ME_LOADED_FILE --out observed

   仅连 127.0.0.1。offline 仅用于专用离线测试夹具；正版测试服使用 microsoft 和该 MCP 自己的授权，不读取 HMCL 凭据。先校验两份文件，再以普通玩家行为模式读取 get-player-state、list-nearby-entities，等待模型附近出现 item_display，保留观察者 21 秒。输出 observed/server-receipt.json。不同引擎的包、样本和相机需另行验收。
4. **判读。** 近处出现展示实体不等于两个引擎的模型都正确，更不是贴图与骨骼的最终画面。用独立世界里的引擎日志、同一时段在线人数及动作名交叉核对。Minecraft Server MCP 的 get-bot-view 是方块碰撞预览，不用它冒充资源包渲染截图。
