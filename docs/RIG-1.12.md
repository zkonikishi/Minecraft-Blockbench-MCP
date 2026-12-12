# 1.12.0 · 自动骨骼绑定、主碰撞箱和动作 / Export-time rigging

仅修改导出副本，不改当前标签页、图片或撤销记录。默认关闭。插件与 relay 同时升级，重新加载工具；回退时同时换回 1.11.0。

## 用法

在 Generic/free 工程中调用 `mc_export_engine_variants`，先预检：

```json
{"auto_rig": true, "brief": true}
```

检查返回的 rig.created（新骨骼）、bound（动作绑定）、generated（新增或填充）、preserved（保留的同名动作）、hitbox（范围及眼高，或 existing / off）。确认两个 variants 的 report.ok 后，取完整结果：

```json
{"auto_rig": true, "brief": false}
```

完整结果提供两个含内嵌 PNG 的 model 对象，按对应 filename 保存为 .bbmodel。也可以通过 mc_import_bbmodel 在新标签页打开。预检与导出各读取当时工程；编辑后需重新检查。不传 auto_rig 时保持原行为；只补碰撞箱用 auto_hitbox:true；只生成动作、不要新建碰撞箱用 auto_rig:true 和 auto_hitbox:false。两种开关都不删除已有碰撞箱。原生编辑辅助框仍会被过滤。

## 绑定规则

- 支持 4.x 嵌套树和 5.x 分离骨骼表。使用单个可见导出根组；完全散放的立方体将归入新 body。根组与散放立方体混用、多视觉根、重名骨骼和重复引用需要人工整理。
- 直接放在根下的单个立方体精确命名为 head、left_arm、right_arm、left_leg、right_leg 或 left_front_leg、right_front_leg、left_back_leg、right_back_leg，会自动提取为子骨骼。头取底面中心，四肢取顶面中心。多块组成的部位请事先创建同名组，按已有 UUID 和枢轴绑定。其他名字不会按位置猜测。只识别根组时仅做整体动作。
- 主碰撞箱按未旋转、地面 Y=0、中心 X=Z=0 的可导出立方体计算，包括正膨胀，排除特殊组。水平取包围几何的居中正方形，顶面取最高点，眼高为高度的 85%。每边最大 1024。已有根级 hitbox 保留不重算。倾斜、负膨胀、地下或偏心模型请自行设置合适的碰撞箱。没有网格绑定或动态碰撞跟随。
- 自动生成 idle、walk、spawn、attack、hurt、death 六段线性关键帧，站立和行走首尾闭合，死亡保持末帧。保留同名已编排的动作、效果轨、标记或时间表达式；空 animators 对象的普通占位可填充。hitbox 不加入新动画。动作属于起始模板，不包括游戏端 AI、伤害或技能配置。
- /mcp/compact 和 /mcp/compact/engine 均可使用。选 brief:true 不回传模型和位图；全量输出只在保存时请求。静态审计不等于游戏端验收。

## English

In a Generic/free project call mc_export_engine_variants with auto_rig:true and brief:true. Inspect the rig summary and both engine reports, then repeat with brief:false to receive editable copies. Existing authored clips and the source project are preserved. Flat cubes or a single visual root are supported. Name direct-child cubes or bones head, left_arm, right_arm, left_leg, right_leg, or use left/right front/back leg names as above. For rotated models provide your own root hitbox or set auto_hitbox:false. Use auto_hitbox:true alone for bounds only. This is a motion template, not gameplay logic.
