# Minecraft Blockbench MCP 1.13.0 · Motion / 动作过渡与接触检查

Local build, not published. See [1.12 rig and hitbox prerequisites](RIG-1.12.md).
This release adds an opt-in transition clip, **not** an engine scheduler. Play death → recover → attack explicitly. Use ground_y in motion review to separate foot contacts. AABB warnings are candidates for visual inspection, not proof of clipping.

## 导出

在 mc_export_engine_variants 传入 `{"auto_rig":true,"recovery":true,"brief":true}` 先看预检；改为 brief:false 才返回两份模型。原项目不改动，不启用 recovery 时仍按六段基础动作补缺。请在服务端或调用方等待 death 结束后播放 recover，再播放 attack。新生成的 recover 长 0.75 秒（正常 20 TPS、1 倍速下为 15 tick），不代表两端同帧显示。已有同名动作保留，按它自身的时长播放。

从 death 末帧到 attack 首帧，按局部骨骼通道烘焙 7 个线性插值关键帧，采样缓入缓出曲线。某一侧没有的通道按中性姿态处理。需要明确的单值数值端点，不推测脚本、表达式或缺帧；不支持的情况请手工制作 recover。若两端均为中性姿态，无须启用过渡。

## mc_visual_motion_review

以导入后的模型为准，同名骨骼与方块请使用各自的 UUID。时间为秒，由小到大，距离为模型世界坐标单位。示例（替换 UUID）：

```json
{"animation":"walk","times":[0,0.05,0.1,0.15,0.2],"pairs":[["LEFT_LEG_UUID","RIGHT_LEG_UUID"]],"feet":[{"node":"LEFT_LEG_UUID","start":0,"end":0.2}],"ground_y":0,"ground_tolerance":0.25,"brief":true}
```

- 先检查组包围盒，再比较组内各部件的世界轴对齐包围盒，避免把组内空隙算成重叠。旋转后的边角仍可能误报。复杂模型请减少比较对或分段采样。
- ground_y 可选；指定后，以包围盒最低点接近或低于地面为接触，抬脚后重新建立水平漂移基准。compared 为可比较的样本数；peak:null 表示数据不足，不能判为无滑步。penetration 是最大下陷深度，belowGround 标记超出容差的下陷。
- 复核时结合截图、运动速度与地面位置；此工具不模拟服务端碰撞或伤害判定。

## 验证入口

运行 npm run check、npm run test:upstream、npm run test:jason。发布包另验解压、离线安装和 MCP 调用；桌面回读、游戏端动作及碰撞箱观测记录另存于本地验收包。
