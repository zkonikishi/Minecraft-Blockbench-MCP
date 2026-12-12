# 1.10.0 · 批量 UV 与纹理复用 / Atlas mapping

在 [1.9 批量建模](BUILD-1.9.md) 的 `mc_build_batch` 上新增可选 `atlas`，不新增工具。不传 atlas 时沿用原行为。解压到新目录，按 README 安装依赖、配置本机令牌，同时更新 relay 与插件，重启并刷新客户端工具列表。可配套退回 1.9.0。未发布。

## 快速开始

先在 Generic/free 编辑模式创建或选择一张静态纹理（例：skin.png），选择逐面 UV，工程和纹理 UV 尺寸一致（例：32 × 32）。在工程副本上试用。以下例子假定这些节点名未被使用：

```json
{
  "tool": "mc_build_batch",
  "arguments": {
    "atlas": {"texture":"skin.png", "density":1, "padding":1, "reuse":true},
    "ops": [
      {"kind":"group", "name":"trim"},
      {"kind":"cube", "name":"left", "parent":"trim", "from":[-4,0,0], "to":[-1,2,3]},
      {"kind":"cube", "name":"right", "parent":"trim", "from":[1,0,0], "to":[4,2,3]}
    ]
  }
}
```

默认只预检。预期 atlas 摘要为 12 个面、6 个槽位、6 次复用。确认后传 `{"ticket":"预检返回的16位十六进制字符串","commit":true}`，不要再传 atlas 或 ops。也可在原参数中直接加 `"commit":true`。工程变化后重新预检。成功只产生一条撤销记录。

- `texture`：已加载纹理的唯一名称或 UUID；不要同时传单个 cube 的 texture。自动绑定已有纹理并写 UV，不创建、绘制、搬移或覆盖 PNG 像素。排布只识别已被面引用的 UV，不判断空白处有没有画稿。
- `density`：每模型单位对应的 UV 单位，默认 1，范围 0.0625–64；每边向上取整。UV 单位不一定等于实际 PNG 像素。
- `padding`：每个新槽四边留白，默认 0，整数 0–32。已有面的留白和过去批次的间距不另行记录。
- `reuse`：默认 false；开启后本批方向和取整宽高相同的面共享纹理区域。共享后绘制会同时影响多个面，独立花纹请关闭。
- 新立方体自动排布。已有立方体仅在 edit 显式指定 `"map":true` 时重新绑定所有启用面，例如 `{"kind":"edit","name":"left","map":true}`。保留禁用面、翻转方向及直角旋转。重排可能改变原来显示的图案。
- 保守地按列避开同纹理已占用区域，不回填下方空洞。容量不足可减小密度、启用复用或换用另一张纹理。要求实体立方体、1–4096 的整数 UV 尺寸；不支持 Box UV、动画纹理、重复采样和共享网格 UV。不会自动改工程分辨率。
- 实际提交后核对编辑器 UUID 和工程保存槽位，若写入丢失或新增引擎错误，尝试取消本次编辑并核对恢复结果。若报告回滚未验证，先检查工程再操作。

## 验证

在 Web 5.2.4 临时工程中验证测试版运行时、纹理绑定、撤销/重做及 HITBOX_SIZE 错误回滚；不代表桌面版或游戏客户端验收。可在项目源码下执行 npm test 后用 `node tests/web-atlas.mjs .test-output/runtime.mjs <playwright-core/index.mjs>` 重跑，默认需要 Edge 和联网，启动隔离的无头浏览器，不使用现有工程或客户端令牌。

模拟环境中 40 个单位立方体（240 面），相同几何和 UV，逐次与批量参数及文本返回 Token 为 7,920 / 1,524，使用 o200k_base，不含推理、消息包装和工具表。复测：`node tests/bench-build.mjs .test-output/runtime.mjs <js-tiktoken/dist/index.js> --atlas`。Web 工具表：/mcp/compact/build 8 项 1,604 Token，/mcp/compact 19 项 4,192 Token，均比 1.9.0 增加 98 Token。

## English

Use the build or daily compact endpoint. Supply an existing static texture by name or UUID. New cubes are mapped automatically; only edits with map:true replace enabled faces. Density and padding use UV units. Reuse is opt-in and shares equal-size tiles facing the same direction within this batch. No image pixels are painted or moved. Use per-face UV with matching project and texture UV dimensions. The skyline reserves occupied columns and may reject fragmented space. Preview first, then send only ticket and commit:true. Upgrade or roll back relay and plugin together.
