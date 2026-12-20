# 后续开发计划

**正式版：[2.9.0](V2.9.md)** · 一键生产、批量交付与增量输出

[2.8.0](V2.8.md) · 多格式资源与离线交接

[2.7.0](V2.7.md) · 动作事件与特效演出

[2.6.0](V2.6.md) · 组合动作与阻尼跟随

[2.5.0](V2.5.md) · 像素材质与贴图输出

[2.4.0](V2.4.md) · 图片建模与面部轮廓

[2.3.0](V2.3.md)，加入原版规划、服饰联动和实机步态复核。

[2.2.0](V2.2.md)，新增可撤销修复、分组批建与服饰动画。上一版见 [2.1.0](V2.1.md)。下方为历史基线。

**历史桌面版本：2.0.0**。见 [迁移指南](MIGRATION-V2.md)、[功能覆盖与验证矩阵](V2-FEATURE-MATRIX.md)、[Token 报告](reports/TOKEN-OPTIMIZATION.md)、[性能报告](reports/PERFORMANCE.md) 与 [CHANGELOG](../CHANGELOG.md)。旧版本线：1.58.0 [基岩动画导出、YSMWriter 与参考项目同步](UPSTREAM-SYNC.md)、[YSM 一键转换、动作目录与数值分卷](FX-REFERENCE.md)、[1.51–1.56 功能范围](1.51-1.56.md)。

2.0.0 已完成 v2 公开工具与兼容层、协议/版本、单实例复用、多客户端/多编辑器 Relay、锁/取消/心跳/熔断、构建与安装修复回滚、动画压缩/过渡、体积阈值多级 LOD 副本、Server package/validate/feedback 离线辅助与 AGPL-3.0-only 切换；并在 Blockbench 5.2.4 Desktop 完成有限 v2 真实编辑器冒烟（[EDITOR-SMOKE.md](reports/EDITOR-SMOKE.md)）、真实编辑器重连/PNG 解码补测，以及隔离 Paper 26.4 + ModelEngine 的模型导入与召唤观察（[LIVE-SERVER-ACCEPTANCE.md](reports/LIVE-SERVER-ACCEPTANCE.md)）。**尚未完成** Blockbench Web/完整旧工作流、BetterModel 实机、图形客户端渲染验收、最新 Blockbench 官方 API 在线核对、完整 LOD rig/动画重定向、专用面部/服装/握持求解与通用原生控制器，详见功能矩阵。时装工坊暂缓。

## 历史计划（非当前状态）

[1.50.0 正式版与逐项范围](STUDIO-150.md)；1.20.0 的历史验收不适用于新增功能。

## YSM／时装工坊模型离线恢复

登记日期：2026-09-09。

**状态：YSM 已进入 Alpha 10 离线恢复实现，三个容器族代表样本已验证；时装工坊仍未实现。详见 [YSM 使用说明](YSM.md)。**

目标：将 Yes Steve Model（YSM）及 Armourer's Workshop（时装工坊，AM/AW）模型文件离线转换为 `.bbmodel`，恢复能够可靠解释的几何、骨骼、贴图与动画，并提供逐项恢复报告。不承诺重建原始工程或无损恢复。

### 拟定结构

- 独立转换核心：`src/converters/ysm/`、`src/converters/armourers-workshop/`，处理输入字节及格式数据，不依赖游戏或编辑器全局对象。
- 独立离线 CLI：已实现 `scripts/convert-model.mjs`（识别与转换，见 [YSM 使用说明](YSM.md)）。纯转换无需启动 Minecraft、Mod 或 Blockbench。
- MCP 薄封装：提供格式识别、转换和恢复报告；具体工具名、参数在样本验证后确定。
- 可选编辑器导入：复用 `mc_import_bbmodel`，在已连接的 Blockbench 中新建标签并保留旧工程。只有此步骤需要运行 Blockbench。

### 开发前置条件与待办

- [ ] 收集各目标格式及版本的可授权使用样本，记录精确 Mod 版本和加载器。
- [ ] 每个版本至少准备最小模型，另准备含骨骼、动画及贴图的样本；尽可能提供对应原始 `.bbmodel` 用于比对。
- [ ] 核实 YSM 旧格式与新格式差异、压缩／加密容器及解码所需的官方接口或材料，不预先假定格式兼容。
- [ ] 核实时装工坊的格式与版本差异，评估其许可和本项目代码复用边界；不直接搬运带 NC 限制的代码。
- [ ] 分别验证几何、层级、变换、UV、贴图、关键帧与动画语义的恢复范围。
- [ ] 为每个已验证版本建立兼容性与数据损失清单，区分完整恢复、近似转换、遗漏和不支持。
- [ ] 以原始工程或已知预期验证转换结果；无法恢复的内容必须在报告中显式说明。

YSM 的目录、CLI 与两个 relay 接口已实现；以上未勾选项仍需扩展验证，时装工坊全部仍为规划。
