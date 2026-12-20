# 2.2.0-dev · 可撤销修复

这是开发分支，不替换已安装的正式版。保持 57 个公开工具；新增动作 mc_model_optimize.repair，须有 edit 权限。
对当前 Generic/free 工程使用，在 Edit 模式停止播放。其它质检仍可用只读的 mc_validate_project.quality_pass。

## 第一步：预览

在 /mcp 调用 mc_model_optimize，先传：

```json
{"action":"repair","args":{"deduplicate":true},"detail":"full"}
```

uv 默认为 true，deduplicate 默认为 false。只想清除重复方块时设置 uv:false。
返回 translatedFaces、removedCubes、skipped 及各最多四条示例。有可执行修改才会返回 ticket。
同一编辑器只保留最新预览；不满意可直接放弃，不会写入。多窗口请在两次调用顶层指定同一个 editor。

## 第二步：核对后提交

```json
{"action":"repair","args":{"commit":true,"ticket":"换成刚才返回的32位票据"}}
```

票据绑定原标签页和工程快照，有效期五分钟，只能用一次。工程变化、计划改变、票据失效时重新预览。
一次提交只产生一条 Blockbench 撤销记录。用原生撤销或 mc_project_save 的 undo 和 redo 复核。
原生回读不符时尝试取消本次编辑并核对恢复；若失去编辑所有权或无法确认恢复，应人工检查，勿盲目重放。

## 边界

- UV 仅整体平移可装入纹理的矩形，保持尺寸和翻转，不会缩放图片。**采样区域会改变**；有意使用重复纹理时请禁用 uv。
- 不自动改动锁定或隐藏对象、保护骨骼、箱式 UV、动态纹理、不能安全平移的面。重复清理仅针对没有额外引用且除 UUID 外字段完全一致的同级方块；存在引擎错误时跳过清理。一次上限 4096 个面、512 个重复方块。
- 本动作不猜测悬空部件或关节意图，不自动移动骨骼。仍需检查贴图观感和动画；静态检查不代表游戏实测。

## 回归与成本

运行 node scripts/test.mjs、node scripts/benchmark-v2.mjs。相同六步模拟建模任务，o200k_base 分词，2.1.0 → 本轮：

|指标|2.1.0|2.2.0-dev|
|---|---:|---:|
|首次工具清单|10889|7081|
|清单 + 六步逐个调用|11584|7776|
|清单 + pipeline|11187|7379|

变化主要来自去掉 57 份重复的字段解释，把共用提示放在 mc_tool_catalog。字段类型、枚举、必选项和校验规则保留。
这是包含首次加载工具目录的受控回放，并非长期会话或真实计费降幅。对比文件：2.1.0 标签和当前分支的 docs/reports/token-benchmark.json。
