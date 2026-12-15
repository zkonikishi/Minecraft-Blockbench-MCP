# YSM → BBModel · 1.58.0

只需有权使用的 `.ysm` 文件。**不必安装 Minecraft、YSM Mod，不需要游戏录像、中继、账号或令牌。** 用 Blockbench 查看转换结果。预览和完整工程是两个用途，修改请另存。

## Windows 一键转换

1. 解压到一个可写的短路径。只转模型可下载 **YSM-to-BBModel-1.58.0-Windows-x64.zip**（附 Node.js，不含 Blockbench），把文件或文件夹拖到 `一键转换.cmd`，也可双击多选文件。
2. 使用完整 MCP 包时，相同入口叫 `YSM-Drop.cmd`。这两个入口都写到工具旁的 `导出/`。单文件每次生成新目录；目录模式只扫描第一层 1–256 个文件，结果在 `导出/YSM-Batch/`。重复运行会复查已写出的文件，再复用完整结果。每个输入最大 32 MiB。
3. 如需把结果放在**输入文件旁**，完整 MCP 包还提供 `YSM-Export.cmd`（文件）和 `YSM-Batch.cmd`（文件夹）。带运行时的便携包不需要 npm；其他包需要 Node.js 22+。

| 想做什么 | 打开哪个文件 |
| --- | --- |
| 看动作 | 在 Blockbench 打开 `PLAY.bbmodel`，切到「动画」，选动作并播放。静态编辑模式可能显示全部部件。 |
| 时间轴联动 | 在 `PLAY.html` 选择「时间轴联动」→「查看联动」。同一动作可同时出现在 PLAY（原数值轨道）和 DRIVE（叠加部件开关）。取消「外部驱动」即可对照。并行读取层也会列出相应动作的链接。 |
| 自动估算工程 | 仅驱动的动作优先，剩余额度可写入含联动的动作，另生成 `DRIVE.bbmodel`（至多 128 个动作、15 万关键帧、64 MiB，且受预览总预算约束）。只收完整动作，不替换 `PLAY` 或 `OPEN`；未收录时可尝试页面单独保存。 |
| 预览驱动 | 在 `PLAY.html` 筛选「可估算驱动」，点「驱动估算」打开 `FX.html`。可保存带 `drive-estimate-` 前缀的单动作副本。示例或自定义输入按约 20 Hz 采样，最长 6 秒，之后保持末值。可关闭「外部驱动」对照。未提供的变量不会自动补零。 |
| 找事件 | 筛选「含事件」并点「事件定位」。用上一事件、下一事件查看时间与类型；不执行脚本、不播放音频。每个动作最多索引 4,096 条，总计最多 100,000 条，原记录见 `events.json`。 |
| 找某个动作 | 用浏览器离线打开 `PLAY.html`，搜动作原名、别名或 UUID，查看对应分卷、未解析通道数或未收录原因。点「预览」直接定位到 `FX.html` 中的动作。 |
| 看其他动作卷 | 在导出目录下按索引打开 `play/part-02.bbmodel` 等文件。每卷都含主模型几何和贴图，一次只开一卷。 |
| 编辑完整主模型 | `OPEN.bbmodel` 保留原动画、原件归档和可恢复的控制器。 |
| 编辑大工程 | 若有 `EDIT.bbmodel`，优先按 `edit-index.json` 逐卷编辑，跨动作控制器仅在完整主工程中。 |
| 找手臂等附属模型 | `models/` 下的独立工程；主模型动作目录不列这些工程。 |
| 单独保存动作、查看其他贴图 | 离线打开 `FX.html`，选动作、贴图，再点「保存动作副本 · bbmodel」。仅有脚本或事件时不会导出空动画。 |

## 什么被保留了

- 完整工程不为预览而改写。预览副本不含脚本、动态控制器、粒子或声音，不自动启用示例驱动；未解析通道沿用静态姿态。事件另见 `events.json`。动作数只表示有数值轨道，不等于运行时表现完整还原。
- 对会使编辑器跳帧的双数据点 Catmull–Rom 通道，保留原始关键时刻、跳变两侧和阶跃。受影响的样条段最高以 120 Hz 转为线性段，平缓区间在误差估值允许时降至 60、40 或 20 Hz，直线不插帧。不直接合并相同的双数据点：这会改变相邻切线。
- 对循环 `pre_parallel数字` 中的单个零时刻、常量三轴零缩放，预览估算隐藏。存在冲突、条件权重或显式动作缩放时不强行覆盖。
- 时间轴联动仅在默认示例模式启用。读取本动作时间轴的纯数字赋值，或唯一无权重控制器状态的入场赋值；只用从零秒开始可确定的开关。仅为循环并行层的二值缩放生成阶梯关键帧。原动作已有同骨骼缩放时跳过；同刻冲突、条件脚本、未知初始值不猜测。纯写入辅助骨骼标为「变量写入」，不把赋值右侧当成姿势。不会运行控制器状态机。
- 默认示例模式还会读取同动作零秒的简单数字赋值，以及主模型单选表单中标为「默认」或排在第一的纯数值选项；实际用到的示例值见 `recovery-report.json` 的 `physics[].drive.bindings[].examples`。不执行脚本，不推测玩家当前选择。自定义变量会停用上述推断，`variables: []` 关闭驱动。部分通道仍会缺失。
- 主模型有动作时生成 `play-index.json` 和 `PLAY.html`。优先把步行、跑步和展示动作放入首卷（目标 8 万关键帧），其余按完整动作分卷，每卷最多 128 个动作、通常不超过 14 万关键帧。单个大动作最多 15 万关键帧，可独占一卷。每次最多 16 卷，预览工程合计不超过 512 MiB。动作不会截断以填满分卷。超限、场景被截断或仅有动态脚本等情况在索引中说明；没有可用动作则不生成 `PLAY.bbmodel`。
- `recovery-report.json` 的 `playback.clips` 是所有卷的动作数，`firstClips` 是首卷数量，`partial` 是含未解析或跳过驱动轨道的已收录动作数。场景上限为 8,192 个组、30,000 个方块、1,024 个动作及 100 万个输入关键帧。超过上限的预览不能代替完整工程。
- 不要丢弃原始 `.ysm`、导出目录和 `OPEN.bbmodel`。重新保存可能丢失内嵌原件。字节校验和编辑器回读不等同于游戏实测；本版本未做 Minecraft 游戏内实测。私有素材及包含原件的模型不要公开分发。

## 离线预览与自动化

主模型只使用配置中唯一匹配的展示动作。大模型可先在目录里点「单动作预览」，避免立即加载整卷。在预览页输入动作名、展示别名或 UUID，回车定位，再次回车切到下一个匹配项。大场景默认不做额外的像素回读，需要时点「检查画面」。可切换正视、背视、贴图和「应用前置隐藏」。只读取包内声明的主模型 UV 图，含工程图最多 8 张，追加图片合计不超过 12 MiB（Base64）。取景按动作采样，小于等于 419 万像素的贴图会用透明度排除不可见辅助面。远端发射点会把人物缩至三分之一以下时自动聚焦人物，可切换「包含全部特效」。选择贴图和驱动只影响预览及手动下载的副本。

```text
node scripts/ysm-export.mjs demo.ysm
node scripts/ysm-export.mjs --verify EXISTING_EXPORT_DIRECTORY
node scripts/ysm-export.mjs --restore OPEN.bbmodel NEW.ysm
node scripts/ysm-export.mjs --edit OPEN.bbmodel CLIP_NAME_OR_UUID NEW.bbmodel
```

`--edit` 提取原始动作，不是数值预览。便携版可将 `node` 替换为 `.\runtime\node.exe`。完整 MCP 的 `mc_ysm_export` 默认只返回简短结果。在已配置的收件箱中导出单文件后，用返回的 `output` 查找预览分卷，不重复转换：

```json
{"page":{"output":"demo.ysm-export-ABC123","section":"play","clip":"walk","limit":5}}
```

`section:"play"` 按原名、展示别名或 UUID 精确筛选，返回所在预览文件或未收录原因；省略 `clip` 则按原顺序分页。`section:"clips"` 查大工程的编辑分卷。两类目录使用前均会核对清单校验值。

## 1.58 可选导出

在独立包目录运行，示例文件名请换成实际路径。完整 MCP 便携包的第一条命令用 `dist/bedrock-animation.mjs`；没有内置运行时则使用本机 `node`。

```bat
runtime\node.exe scripts/bedrock-animation.mjs PLAY.bbmodel new.animation.json
runtime\node.exe scripts/ysm-export.mjs --repack v2 input.ysm new.ysm
```

- 第一条导出该卷的骨骼变换，命令末尾可追加动作名或 UUID。整卷导出时同名动作自动加后缀，见返回的 `renamed`。不导出音效、粒子、控制器或全局旋转标记。要保留原始资源请保留完整工程。
- 第二条只转换 YSM 容器，可选 v1、v2、v3。重新解析后若已提取资源的路径或字节变化则拒绝输出。这不是把 BBModel 修改写回 YSM，也不保证游戏内效果。两条命令都不覆盖已有文件。

## English

The optional commands above export bone transforms or repack a YSM container, respectively. Use `dist/bedrock-animation.mjs` in the full package. Repacking is experimental and refuses changed asset paths or bytes. It does not apply BBModel edits. Neither command overwrites an existing file.

Extract the standalone Windows x64 converter and drop files or a folder onto its single `.cmd` launcher. In the full MCP package use `YSM-Drop.cmd` for the same workflow. Both write under `导出/` beside the launcher. No game, mod, footage, relay, or token is needed. For output beside the input, use `YSM-Export.cmd` or `YSM-Batch.cmd` in the full package.

Time-linked clips can appear in both PLAY (numeric source) and DRIVE (estimated step visibility). The offline catalogue links these clips to the corresponding parallel layers. No game scripts run. Drive-only actions may be exported automatically to `DRIVE.bbmodel`. These are estimates, not the original motion. Use the drive link for a separate numeric estimate (up to 6 seconds, then held). Event links seek by timestamp and category only. Neither changes the source project or playback volumes.

Open `PLAY.html` offline to locate a main-model animation by name, label or UUID. Load `PLAY.bbmodel` or the listed `play/part-XX.bbmodel` in Blockbench's Animate mode, one volume at a time. Whole clips are packed into up to 16 numeric volumes (512 MiB total, up to 128 clips and 150,000 keys per volume). The index explains exclusions. Partial previews can omit unresolved tracks. Affected split-key splines use up to 120 Hz sampling. Scripts, controllers, events and runtime behavior are not reproduced. Use `FX.html` to preview a texture or save a single numeric animation.

Keep `OPEN.bbmodel`, the original YSM and the export directory. Use `EDIT.bbmodel` and the edit index for large projects. Save edits separately. Not tested in Minecraft; a byte-exact archive does not imply runtime fidelity.
