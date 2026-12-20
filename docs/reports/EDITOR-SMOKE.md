# 2.0.0 · Blockbench 5.2.4 Desktop 实测

2026-12-20，Windows 独立配置，临时回环端口、随机凭据与合成龙骨架。不是 Web 或模拟编辑器。测试结束后关闭本次实例。

- [编辑器结果](editor-smoke-evidence.json)：55 个可见任务工具，22 次主流程调用；另测重复转场拒绝、第二会话 25 个只读工具、拒绝创建工程、同一窗口并发查询和 busy → ready 恢复。
- 28 个部件，线性关键帧 5 → 2，撤销回 5、重做回 2；生成 walk_to_idle，撤销后重建。
- 16×16 新工程 + 128×128 贴图。修复前 77 个面越界，预览只剩单个面；修复后整模重排无 UV_BOUNDS、无需二次重映射。[768×768 预览](editor-smoke-preview.png) 有效像素约 8.9%，人工查看为完整龙形块模。
- [双格式导出](editor-engine-export-evidence.json)：另建带碰撞体的龙，检查每个面 UV 边界，BetterModel / ModelEngine 两份文件分别通过 Blockbench.read 从磁盘回读并由 Codecs.project.load 打开新标签，每份 14 个元素、6 个动画槽、1 张贴图。动画槽数不代表成品动作数。
- 复验：两个全新独立桌面配置，分别设置 BLOCKBENCH_CDP_URL、BLOCKBENCH_TEST_DIR 后运行 node scripts/v2-editor-smoke.mjs --confirm-isolated-desktop 及 node scripts/v2-editor-engine-export.mjs --confirm-isolated-desktop --cdp <临时回环地址> --out <空目录>。仅在专用测试实例临时打开调试端口。不要连接工作中的编辑器。

不覆盖全量动作、Web、目标引擎导入或 Minecraft 游戏内渲染。runtimeVerified=false。

初版 ZIP 的冷启动验收曾在两次写入时收到 EDITOR_DISCONNECTED，未重放写入，具体触发源未确定。补强相同配置重复通知及重复加载的连接保护，桌面脚本等待插件加载及首个有效心跳才发起写入。不据此承诺所有环境零断连。
