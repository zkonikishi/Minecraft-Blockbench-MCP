# 2.0.0 桌面正式版验收 · 2026-12-20

Windows · Node 24.24.0 · Blockbench Desktop 5.2.4 · 协议 2。可用源码根目录复现：

| 检查 | 本地结果 |
|---|---|
| TypeScript --noEmit，node scripts/test.mjs | 374/374 |
| node scripts/upstream-tests.mjs | 228/228 |
| node scripts/jason-tests.mjs（Bun） | 1057/1057 |
| node scripts/build.mjs，node scripts/verify-build.mjs | 108 文件，pairVerified=true |
| node scripts/generate-api-docs.mjs | 57 工具，326 动作，320 个旧名映射，无遗漏 |
| Windows 用户级 DPAPI | 使用无令牌的合成 JSON 往返；冲突、读取失败及错误脱敏回归 |
| [真实桌面验收](EDITOR-SMOKE.md) | 两会话权限、编辑器写入、UV、动画、预览、双引擎导出重开 |
| [Token 基准](TOKEN-OPTIMIZATION.md) | 相同回放，整任务批处理 −87.04%，拆分调用返回仍增加 19.89% |

安装包另用 node scripts/verify-release.mjs <目录> 校验清单、安装依赖、离线初始化、合成 YSM 恢复与封装、Bedrock 导出。工具里的 editorVerified:false 表示该脚本**本身**未测试编辑器；桌面实测证据单独列出。

旧开发版的服务端、性能及互操作记录仅为历史背景。此次未开展 Web / Minecraft 服务器或客户端验收，不将导出成功等同于引擎运行。CI 以对应提交的 Actions 记录为准。
