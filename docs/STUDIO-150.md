# 制作工作台 / Studio · 1.50.0

正式版合并交付 1.21–1.50 的工作台功能，时装工坊除外，不补发中间版本。保留 1.20.0 的工具。插件和中继一起更新；默认端点 /mcp，工作台精简端点 /mcp/compact/studio。编辑器已连接后，工具菜单 → Minecraft MCP · 制作工作台。预检不会写入当前项目。新建标签后请自行保存。

## 1.50.0 使用要点 / Upgrade

- 同时更新插件和中继并重启。提示词入口 `/mcp/compact/quick` 仅列 mc_status 和 mc_studio；后者显示 design.prompt、name、palette、版本复用、预览、打开、复查、还原、差异和导出。完整参数请用 `/mcp/compact/studio`。工具列表精简不替代鉴权。动作、自由骨架和体素代码在同一离线包内按需初始化，不会联网下载。
- 三维目标示例（配合下文 linkage 骨架的 pivot、hinge，末端 x=8）：`"ik":{"plane":"xyz","bones":["pivot","hinge"],"end":[8,8,0],"target":[4,12,3],"pole":[0,8,9]}`。pole 是控制弯曲方向的模型空间点。基于可达区间计算开放链，再转为局部 ZYX 角；25 帧往返烘焙，只保证中点位置，不限制关节角、不做动态避障。动作过渡示例：`"blend":{"first":"idle","second":"ik_reach","weight":1,"transition":"smooth"}`，第二轨权重按平滑曲线从 0 增到 weight，非循环。默认 constant 保持原有固定权重。
- 对静止方块先用 mc_studio_edit 检查 overlaps，再传 `{"separate":{"uuid":"UUID","max_shift":2},"overlaps":true,"include_model":true}`。仅在副本中沿单轴最短平移指定方块和自身轴心；保留尺寸和 UV。锁定、隐藏、旋转、膨胀及特殊骨骼等不支持的目标或超过上限时拒绝。只对参与检查的方块避让，接触不计穿模，已在地上的方块不会移到地下。单独检查动作和被排除的几何体。
- 本地工具定义 JSON 测量：studio 18,884 字节，quick 1,229 字节。比较的是序列化字节数，不是实际计费 token。测量命令：npm test，查看 Studio schema bytes。万元素分页测试输出初次和重复耗时，机器负载会影响结果。

### 外部集成验证

- 先让 CraftEngine 初始化默认资源和方块状态分配，再装入生成的 studio 资源目录，保留可用的 note_block 状态。不要覆盖已有服务器的状态映射。在隔离 Paper 26.3-271、CraftEngine 26.11、BetterModel 3.5.0 环境中，加载 forest_drake 前后物品 109→111、家具 6→7、方块 40→41，生成 ZIP 包含对应方块模型和 PNG。未初始化默认资源的空目录首次启动可能没有可分配的状态。验证不涵盖玩家放置或所有配置组合。
- 使用 GeckoLib Forge 1.20.1-4.8.6 的实际类编译生成的 registerControllers 片段，在 Java 测试实体的 AnimatableManager 中确认 attack、blended、ik_reach、death 可触发，未知名称被拒。未验证完整 Forge 客户端渲染；需在自己项目中连接事件和资源。
- 使用模型请保留工程副本；自动检查不代替发布前的游戏内目检。

## 快速上手 / Quick start

Call mc_studio with this JSON. Preview returns a revision without model data:

```json
{"design":{"prompt":"冰霜六足，翅膀，皇冠，双钳","name":"frost_bug","tail_target":[8,8]}}
```

用实际 revision 替换 REV。以下为独立调用，不会覆盖原稿：

- mc_studio {"revision":"REV","action":"review"}：在新标签生成，检查四个视角的空白和边缘接触。截图失败时保留已打开标签，并返回 check.error。查看图片另调 mc_visual_capture。
- mc_studio {"revision":"REV","action":"diff","design":{"palette":"moss"}}：返回新修订号与差异。以修订号为基准，仅替换所传字段；数组整体替换，不做深层合并。
- mc_studio {"revision":"REV","action":"batch","variants":[{"name":"forest","palette":"moss"},{"name":"snow","palette":"frost"}]}：一次 1–4 份，顺序处理。未变轮询传 revision 和同值 since。
- mc_studio {"revision":"REV","action":"recipe"}：获取可保存配方。restore 只在新标签重建缓存的版本，不替换正在编辑的项目。每实例保留最近 6 个生成版本，断线重建、插件重载、淘汰后须重新提交配方或使用已保存槽位。修订号为配方摘要，并非最终模型文件哈希。
- mc_studio {"revision":"REV","action":"export","target":"bettermodel"}：返回 .bbmodel 数据；target 可选 modelengine、both。
- mc_studio_pack {"revision":"REV","targets":["modelengine","craftengine","geckolib"],"mount":[0,19,3],"track_head":true}：先看清单；include_files:true 才返回新文件内容。existing 数组传 path 与 SHA-256 小写十六进制 sha256，按相对路径忽略大小写比较；命中冲突则整批不返回内容，不写磁盘。CraftEngine 家具依赖 BetterModel，自动附上模型，仍要部署并合并资源包。GeckoLib 为生成模型的实验性转换，检查骨骼、方块、UV 边界及关键帧，不保证朝向、UV、控制器或客户端播放。
- mc_studio_edit {"edits":[{"uuid":"UUID","from":[-4,12,-3],"to":[4,24,3]}],"include_model":true}：对传入 model 或当前项目的副本进行有界修改。保留原 UV，尺寸改变后须检查拉伸与碰撞箱。display 数组逐项提供 slot、rotation、translation、scale；不保证所有项目格式读取显示位。

### 自动重新取景 / Automatic reframing

- `mc_studio {"action":"review_current"}` 检查当前标签，不创建或保存项目。对新模型用 `action:"review"`。两者均可加 `"review_frame":{"center":[0,16,0],"span":36}` 指定首轮取景。坐标为渲染世界坐标，span 是正交视野宽度。
- 第一轮检查 north、east、south、iso 四个 192×192 透明背景视图。alpha > 15 为可见像素。空帧（empty）等待 350 ms 再试，触边（edge）按当前可见几何的世界包围盒重新居中并增加 25% 余量。只重拍异常视图，每个最多一次。超时不再重试。
- check.metrics 是各视角的最终选用结果。仅当重拍非空且不触边（clear）才替换原测量。check.refit.attempts 保留前后数据，accepted 为 true 时该视角用 check.refit.frame；其余用 check.frame。可将对应 frame、views、max_edge:192、render:"textured" 传给 mc_visual_capture 看原尺寸图。默认不回传 PNG。
- needsReview 仅标记未解决的空帧、触边或捕获失败；它不能判断穿模、部件完全出画、贴图美观或动作质量。重拍不修改模型、贴图、关键帧或用户主视口。取景使用整个可见包围盒的半对角线，稀疏模型的留白可能较旧版本多。
- English: review_current inspects the active tab without importing. Only blank or edge-touching views get one additional capture. The output contains measurements and reusable frames, not images or model edits.

## 参数及限制

- prompt 是中英文关键词识别（机器人/双足、四足、六足、龙；铜、森林、冰霜；大型、迷你、快步、慢步），不调用外部 AI。无 prompt 时默认机器人。配色可传 colors 四个 #RRGGBB，依次对应主体、装饰、亮部和暗部。share 默认按材质、方向、整数面尺寸共用 UV，右侧水平翻转；手绘独立细节请设 false。gradient 控制纵向明暗。
- stretch 为 XYZ 比例 0.5–2。mc_studio_reference 读取透明背景同尺寸正方形 PNG data URL（size 8–512，front 必填，side/back 可选），返回 design 中的低分辨率遮罩与主色，需将其合并到请求。没有显式 stretch 才按轮廓宽高比近似拟合，不会重建拓扑或消除背景。
- accessories 数组覆盖提示词：crown、pack（双足）、tail、wings、pincers、middle_legs（四足或龙）。自定义 parts 在预设缩放前的模型坐标系下定义，单件示例：
  {"name":"horn","parent":"head","from":[2,32,-2],"to":[3,33,-1],"mirror":true,"curve":{"via":[0,3,0],"end":[2,4,1],"steps":6}}。
  curve 用相对控制点和终点沿二次曲线放置方块，不会自动补缝。最多 24 项，扩展后含基础骨架至多 256 个方块（不含后续预设装饰与碰撞箱）。不要给步态腿挂额外方块。
- motion 0–1 控制附加摆动；tail_target 为四足或龙尾根局部 XZ 平面目标，在 tail_reach 片段中点到达，超出两节总长度拒绝。只验证数学求解，非通用实时 IK。
- 静态评分 = max(0,100 − 25×错误 − 3×警告 − 2×动作问题 − 几何问题 − UV 问题)。ok 仅代表静态引擎检查。人工确认外观、导入后的动作、挂点和游戏表现。
- 所有工具只在本机工作，不自动加载游戏、不上传、不发布。中继仍应使用独立私密令牌。

## 制作与编辑

### 自由骨架、体素轮廓、IK 和动作混合

下列都是 mc_studio 参数。animation 名称为 ik_reach 和 blended。IK 为 2–16 个相邻关节，xy / yz / zx 为有序坐标平面。end 是静止末端，target 为目标，两者取缩放后模型坐标，不是相对位移。只烘焙中点解，单个片段 1 秒；角度按本地关节分解。不可达、退化或不收敛时拒绝。blend 按归一化时间采样两条数值轨道，25 个采样点，未设置的通道按零处理，不保留事件和表达式。

```json
{"action":"preview","design":{"geometry":"free","name":"linkage","joints":[{"name":"pivot","parent":"body","origin":[0,8,0]},{"name":"hinge","parent":"pivot","origin":[4,8,0]}],"parts":[{"name":"stem","parent":"body","from":[-1,0,-1],"to":[1,8,1]},{"name":"bar","parent":"pivot","from":[0,7,-1],"to":[4,9,1]},{"name":"tip","parent":"hinge","from":[4,7,-1],"to":[8,9,1]}],"ik":{"bones":["pivot","hinge"],"plane":"xy","end":[8,8],"target":[4,12]},"blend":{"first":"ik_reach","second":"idle","weight":0.25}}}
```

```json
{"action":"preview","design":{"geometry":"hull","reference":{"front":[".00.","0110","0220","3..3"],"side":["11","11","11","11"]}}}
```

hull：每行从上到下，点号表示空白，0–3 为四色索引。侧视从前到后，背视左右反转后相交，各图像高度必须一致。面向像素画的近似体素重建，正面决定颜色；单图厚度为 1。返回体素数、合并后箱数及不一致的投影像素数。不重建隐藏结构。free 与 hull 共用 body_root 和 body 基骨；可扩展 joints 和 parts，不可加预设 accessories。

比例返工：`{"action":"refine","design":{"prompt":"机器人","stretch":[1,1,1],"reference":{"front":["000","000","000","000"],"side":["00","00","00","00"]}}}`。最多打开两份新草稿；读取正面和侧面可见宽高比，按目标比例调一次 X/Z 并重新生成和拍摄，以两个方向对数比例误差绝对值之和判断是否进步。无改善则切回第一份，不删除或覆盖任何标签。不适用于 hull。不是全图相似度判定。

### 配方库、部件和检查

- mc_studio 使用 action:save + slot + revision 显式保存轻量配方。存至当前 Blockbench 应用配置或浏览器源的 localStorage，不存整个模型；最多 32 个槽位，每个序列化值不超过 65536 字符。请勿在提示中放敏感信息。更换设备、清空数据前用 recipe 外部备份。与同一配置连接的客户端可共享这些配方。
- action:slots 列出名称。resume + slot 恢复，可另带 design 补丁。覆盖必须传 since 为旧修订号。remove + slot + since 仅删指定配方。history 返回最近 24 条步骤，不记录提示和模型；工具菜单另有「制作记录」。
- `{"action":"graft","revision":"DEST","transfer":{"slot":"hat","parts":["crown_band"],"parent":"head","prefix":"new"}}` 从已保存的含王冠配方向 DEST 复制部件。以原父轴和目标父轴换算位置，使用目标主题重新绘制；不会复制动画或者任意外部模型。
- mc_studio_edit 传 overlaps:true 检查未旋转、未膨胀方块的静止姿态交叠，排除特殊骨骼。截断上限 20 万对；交叠本身不代表错误。repair:true 启动保守质量修正，处理同父重复方块、UV 空间、重复关键帧和小幅循环接缝。include_model:true 才返回副本，不自动挪动关节或删除正常重叠。

### 导出与恢复

- mc_studio_pack：better_head 选择 head 或 inherited_head；track_head 仅影响 ModelEngine。player:true 按双足映射六个空玩家骨，把几何移入可见子骨。sockets 示例 [{"type":"ghost","name":"spark","parent":"body","origin":[0,18,0]}]，只创建挂点，不创建粒子脚本。支持 item_head、item_right、item_left、ghost、nametag、leash、seat。
- block:true 为 CraftEngine 家具包另附方块和物品配置、基于当前配色的 16×16 独立纹理。controller:true 为 GeckoLib 附 Java 方法片段，需合入实体类、导入依赖并自行连接触发事件。与具体插件/模组版本有关，未宣称可直接运行。参考：[CE 方块](https://xiao-momi.github.io/craft-engine-wiki/configuration/block/)、[GeckoLib 4 控制器](https://github.com/bernie-g/geckolib/wiki/The-Animation-Controller-%28Geckolib4%29)、[BetterModel 标签](https://github.com/toxicity188/bettermodel/wiki/create-your-own-model-using-blockbench)。
- 相同 SHA-256 的不同路径标 duplicateOf；include_files:true 且 deduplicate:true 时可返回 copyFrom，不重复传内容。写包时应在自己的输出根目录内按清单顺序复制，并复核摘要。冲突仍阻断整包。
- `node scripts/convert-model.mjs --assets ASSET_DIRECTORY NEW_OUTPUT_DIRECTORY [texture/path.png]`：离线转换自己已解出的 YSM 资产目录，保留原文件并记录逐文件 SHA-256。限 32 MiB、2048 条目、12 层；不跟随链接。只用专用资产目录，目录内的非模型文件也将保留。不包含未支持的新容器解码。

## 1.21–1.50 功能核对（合并实现，不是历史发行版）

| 版本 | 代码或验收入口 | 范围与限制 |
|---|---|---|
|1.21|geometry:free|自定义方块、骨架与比例，非任意网格|
|1.22|parts.curve|二次曲线离散为方块|
|1.23|mc_studio_reference + hull|正侧背轮廓、四色与体素交集|
|1.24|gradient、colors|渐变和材质像素绘制|
|1.25|share、atlas|镜像复用、扩边及利用率，接缝需目检|
|1.26|joints、accessories|自定义关节、六足、翼、尾|
|1.27|ik、blend|平面 FABRIK、三维 IK 烘焙、常量混合和缓入缓出过渡|
|1.28|review_current、refine|取景重拍与一次比例返工|
|1.29|mc_context、compact/studio|块指纹并发、quick 精简接口、按需初始化动作和体素模块|
|1.30|mc_studio|预检、分支、复查和导出|
|1.31|better_head|头部跟随标签、独立导出|
|1.32|sockets、track_head、mount|挂点、碰撞箱和动画；非完整特效系统|
|1.33|block、mc_craftengine_export|家具、物品与方块配置，实服加载及资源包生成|
|1.34|controller、geckolib|资源和 Java 片段，已编译并验证触发器；未验客户端渲染|
|1.35|convert-model --assets|已提取目录恢复与清单；容器识别范围未扩大|
|1.36|AM/AW|按用户要求搁置，未实现|
|1.37|player|双足装备骨和配件，未验证玩家运行效果|
|1.38|display|物品变换副本|
|1.39|existing、deduplicate|路径冲突和跨路径复用|
|1.40|mc_studio_pack|分目标清单，非自动部署|
|1.41|mc_studio_edit|静态审计与交叠检查|
|1.42|edits、repair、separate|按 UUID 修形、保守修复及静态分离|
|1.43|palette、colors|主题变体|
|1.44|graft|具名部件跨配方挂接|
|1.45|batch|一次最多 4 份|
|1.46|save、resume、diff|配方持久化，不是未保存工程的全量备份|
|1.47|制作工作台、制作记录|中文对话框和步骤记录，非停靠面板|
|1.48|tests/context.test.mjs|1 万元素分页与变化回归|
|1.49|issues、score、keys、atlas|启发式评分和资源计数，不代表 GPU 帧率|
|1.50|preview、review、refine|关键词工作流和有界改进，不是无监督任意需求建模|

English: 1.50.0 combines the Studio milestones in one release, excluding Armourer’s Workshop. 3D IK is baked, not a runtime solver. CraftEngine resource generation and GeckoLib controller triggers were checked separately; neither proves client rendering.
