# 1.4.0 · 整模质检和副本修正 / Model quality pass

未发布的本地构建。插件和 relay 一起更新。将运行包解压到新目录，执行 `npm ci --omit=dev --ignore-scripts`，在本机配置令牌，重启 relay 并重新加载 `dist/minecraft_blockbench_mcp.js`。回退时使用 1.3.1 对应的 relay 和插件。

1.6.0 另提供可选的[同级重复立方体精简与 UV 覆盖率报告](OPTIMIZATION-1.6.md)，默认关闭。

## 从建模到复验

1. 用 [引导建模](UPGRADE-1.3.md) 制作模型。完成一轮建模或动画后调用 `mc_quality_pass`，参数为 `{}`。默认检查打开的工程。也可传入解析后的 `model` 对象；仍需已连接的编辑器。
2. 查看 `before.engine` 与 `after.engine` 的错误和警告、`before.motion` 与 `after.motion` 的轨道诊断、`geometry` 的尺寸和贴图记录。默认仅给报告，不传回模型或 PNG。`next` 建议下一步检查。每类问题默认返回 12 条样例，`limit` 范围 1–100；`counts` 含完整计数，`omitted` 说明省略数量。
3. 要拿到修正版，再次调用该工具，参数示例：

```json
{
  "target": "bettermodel",
  "include_model": true,
  "remap_uv": true,
  "deduplicate": true,
  "close_small_loops": false,
  "mirror_x": 0,
  "tolerance": 0.25
}
```

4. 检查 `changes`。把结果中的 `model` 作为 `mc_import_bbmodel` 的 `model` 参数，在**新标签**检查，再导出。直接从旧标签导出不会包含副本上的动画改动。工具不改当前工程、不保存文件、不触发 Undo。引擎审计仍有错误时，副本仅供诊断。两种引擎需要不同 UV 时从原工程分别生成副本。

## 自动处理范围

- 默认对 bettermodel 或 both 按 [逐面 UV 规则](WORKFLOW-TOOLS.md#automatic-uv-export) 换算，不改 PNG。ModelEngine 单独处理时不换算。
- 默认移除同一骨骼、通道、时间上除 UUID 外完全一致的重复关键帧，保留首个。仅处理显式线性、单数据点、纯数值的位移、旋转和缩放。同一时间出现冲突则整组保留。
- 只有主动设置 `close_small_loops:true` 才会闭合微小旋转接缝。要求循环、至少三个不同时间、显式零点与终点、无冲突、非四元数插值。首尾欧拉角向量距离必须大于 0.01° 且不超过 0.5°，仅将末帧 XYZ 对齐到首帧。不会补帧、平滑整段、取模完整旋转，或改写表达式、曲线、pre/post、效果轨。
- 只检查不修正：同时设置 `remap_uv:false`、`deduplicate:false`、`close_small_loops:false`。

## 应当人工检查什么

- `PAIR_SIZE`、`PAIR_CENTER`、`PAIR_PIVOT`：具有唯一 left/right 名段的成对骨骼，如 left_leg 和 right_leg。按 X 镜像平面、逐轴容差（模型单位），对比未旋转静止姿态的直接子方块范围和枢轴。`PIVOT_DISTANT` 指枢轴到该范围的距离超过半条包围盒对角线且超过容差。使用 `mc_visual_detail` 看关节，非对称造型和外置枢轴可能是刻意设计。
- 兼容内联组及独立 groups 表。不比较旋转几何、隐藏用途的 hitbox / shadow / b_ / ob_ 组和网格。几何尺寸不代表最终世界空间范围。检查 `measuredCubes`、`skippedRotated`、`pairedBones`；零对不代表对称。
- `UV_COLLAPSED`、`UV_SUBPIXEL`、`UV_STRETCH`：零面积、任一边不足一像素、两轴像素密度相差超过两倍。考虑面旋转、镜像及贴图尺寸，跳过尺寸未知或疑似纵向多帧表的密度判断。使用 `mc_visual_texture` 复查。不会改绘图风格、修补图像或判断美术质量。
- 动画诊断按关键帧数值估计，跳变和停顿可能合理。通过 `mc_visual_animation` 和实际客户端复查接地、遮挡、速度、节奏和穿模。静态通过不代表实机通过。

## English quick start

Run `mc_quality_pass` with `{}` after a build. It compares the source with a separate candidate and returns a bounded report by default. Use the JSON above for a copy. Pass the returned model to `mc_import_bbmodel` in a new tab before exporting it. No project or file is overwritten. This is a static heuristic review, not a rendering verdict.

UV remapping and exact numeric linear key deduplication default on. Tiny Euler loop closure is opt-in (endpoint distance over 0.01° and at most 0.5°). Asymmetry, unusual pivots, collapsed or stretched faces and motion issues are review hints only. Update the relay and plugin together.
