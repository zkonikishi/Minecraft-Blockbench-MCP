# 1.11.0 · 程序化像素材质 / Procedural pixel materials

本地构建，未发布。在 [批量 UV 排布](ATLAS-1.10.md) 基础上，`mc_build_batch` 支持可选的 `atlas.paint`。省略 paint 时只设置 UV 和绑定纹理，保持 1.10 的行为。解压到新目录，按 README 安装依赖，更新插件和 relay 后重启并刷新 MCP 客户端工具表；回退时两者一起换回 1.10.0。建议先用工程副本。

## 一次生成木纹

在 Generic/free 编辑模式下，先准备一张名为 skin.png、32 × 32 的透明内嵌纹理，工程和纹理 UV 均为 32 × 32，关闭 Box UV。示例使用 /mcp/compact/build 或 /mcp/compact。请换成未使用的节点名。

```json
{
  "tool": "mc_build_batch",
  "arguments": {
    "atlas": {
      "texture": "skin.png",
      "padding": 1,
      "reuse": true,
      "paint": {"material": "wood", "color": "#A56B43", "seed": 38}
    },
    "ops": [
      {"kind":"group","name":"wood_trim"},
      {"kind":"cube","name":"left_post","parent":"wood_trim","from":[-5,0,0],"to":[-2,8,3]},
      {"kind":"cube","name":"right_post","parent":"wood_trim","from":[2,0,0],"to":[5,8,3]}
    ]
  }
}
```

默认预检不修改工程。若纹理全透明，预期 12 个面、6 个槽位、114 个待绘像素。确认时只传 `{"ticket":"预检返回的16位十六进制字符串","commit":true}`。也可以直接在原请求中加入 commit:true。成功提交生成一条撤销记录；返回 paint.material、paint.painted、paint.preserved，不回传 PNG 或逐像素列表。需要查看效果时再截图。用户决定何时保存工程及导出图片。

| 参数 | 作用 |
|---|---|
| material | 必填。wood 木纹、stone 石粒、metal 金属亮带、cloth 交错织纹 |
| color | 可选 #RRGGBB 基色；未指定时沿用各材质默认色 |
| seed | 可选 0–2147483647 的整数，默认 0。布局、材质和参数相同则图案可复现 |

每个方向使用固定明暗偏移，叠加边缘高光、阴影及纹理细节。明暗按立方体局部面方向计算，不是场景光照，也不烘焙环境遮蔽。reuse:true 只画一次重复槽；不同位置的槽可能有不同纹理。已有立方体需要显式 edit + map:true 才会重排 UV，原图案显示位置可能变化。

## 保护与限制

- 只填槽内 Alpha 为零的像素，写入后不透明；半透明或不透明像素、留白和未映射区域不绘制。完全透明的镂空也会填实，保留镂空时不要启用 paint。所有目标像素都已有内容时整批拒绝，不能强制覆盖。
- 仅支持加载完成、未锁定、无图层、静态的内部位图，不处理外链文件。实际像素宽高相对 UV 宽高必须各为正整数倍，每边最多 2048 像素，所有新槽的外接矩形最多 1,048,576 像素。大图请分批或缩小范围。
- 预检记录绘制区域的像素快照。确认时区域变化需重新预检；如果编辑器图片与绘图画布不一致，先刷新纹理。程序不自动覆盖冲突。提交先验收几何和 UV，再写位图。若取消后无法核对恢复结果，停止重试并检查副本。
- 模拟基准：`node tests/bench-build.mjs .test-output/runtime.mjs <js-tiktoken/dist/index.js> --paint`。Web 兼容测试：`node tests/web-atlas.mjs .test-output/runtime.mjs <playwright-core/index.mjs>`。先执行 npm test。后者使用临时无头 Edge 和全新 Web 工程，不需要现有工程或客户端令牌。

## English

Use the existing build or daily compact endpoint. The optional atlas.paint block fills only fully transparent pixels of newly mapped slots on a loaded, internal, unlayered static bitmap. Omit it to keep UV-only behavior. Choose wood, stone, metal or cloth, with optional hex color and integer seed. Shading uses local face directions, not scene lighting. Transparent cutouts will also be filled. Preview first, then submit only ticket and commit:true. No new MCP tool, dependency or automatic file save is required.
