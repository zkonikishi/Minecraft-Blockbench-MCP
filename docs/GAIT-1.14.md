# Minecraft Blockbench MCP 1.14.0 · Planted walk and engine timing

Local build, not published. The new export options are disabled by default. They generate an in-place walk for simple paired legs and shift the generated recovery clip by up to three server ticks. This is not automatic latency detection. See [1.13 motion checks](MOTION-1.13.md).

## 快速使用

先用 mc_export_engine_variants 预检，不返回模型正文：

```json
{"auto_rig":true,"planted":true,"recovery":true,"brief":true}
```

确定目标环境存在稳定的起身相位差后再设置偏移。下例假设 BetterModel 早了约 1 tick；若未测量，建议保持 0。改成 brief:false 导出两份文件，按 target 分发，不能混用。

```json
{"auto_rig":true,"planted":true,"recovery":true,"recovery_offset_ticks":1,"brief":false}
```

## 步态

- planted 默认为 false。启用时生成一秒原地踏步。左右腿或对角腿交替承重；支撑腿抵消根骨上下起伏，摆动腿先垂直抬起再转动，落地前回正。抬升量考虑方块厚度和旋转边角。
- 只处理直立根骨下的成对 left_leg / right_leg，或 left_front_leg / right_front_leg、left_back_leg / right_back_leg。每条腿须为单个无旋转、无膨胀的方块，从 Y=0 起，高度至少 2，深度不超过高度，转轴在顶部且 Z 居中。可使用自动拆分的同名方块。已有自定义 walk 不会被替换，冲突时请关闭 planted。
- 这是原地踏步，不含移动速度匹配、斜坡 IK 或物理碰撞。导入后用 mc_visual_motion_review 复核：0–1 秒等距取 21 帧，ground_y=0、ground_tolerance=0.25、slide_tolerance=0.1，feet 用骨骼 UUID，start=0、end=1。不要把 peak:null 当作通过。

## 双引擎过渡校准

- recovery_offset_ticks 为 -3 到 +3 的整数，0 与旧版一致。非零时要求 auto_rig、recovery 开启，且 recover 为本次生成。对已经编写的 recover 拒绝自动改时。
- 正数让 BetterModel 在首姿态等待，负数让 ModelEngine 等待；另一侧在尾姿态等待同样时间。中间曲线完整保留。两份 recover 时长均为 (15 + |偏移|) / 20 秒。非零时返回 rig.recoveryTicks。以 +1 为例，20 TPS、1 倍速下先播放 death，结束后播放 recover，16 tick 后切换 attack。
- 建议在同一机位反复记录两侧经过半程姿态的时间。若 BetterModel 始终早约 50 毫秒，试 +1；反之试 -1。复测未改善就恢复 0。不要同时叠加服务端延迟。此参数不作用于其他动作，不保证逐帧同步。

## 回归检查

npm run check、npm run test:upstream、npm run test:jason；再用解压包验证双端导出、桌面回读与游戏播放。回滚时同步还原插件、relay、模型文件和动作调度时长。
