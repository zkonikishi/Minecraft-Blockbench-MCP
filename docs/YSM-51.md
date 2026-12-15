# 1.51.0 · YSM 一键导出与 Blockbench 5.2

1.57.0 新增 [一键转换、PLAY 数值预览、动作目录与自动分卷](FX-REFERENCE.md)，无需游戏或 Mod。下文为 1.56 的归档与编辑流程。未做 Minecraft 游戏内实测。插件与中继请一起更新，不要用新中继搭配旧插件验收。仅对有权处理的文件操作。除已选工具的本机结果外，无需把模型或大段 Base64 放进 AI 对话。

[稳定版后续能力和限制](1.51-1.56.md)优先于下方 RC 历史记录。

## 一键导出

- Windows：先完整解压发行包。x64 便携包已包含 Node.js，其他包需要本机 Node.js 22+。把一个 .ysm 拖到根目录的 **YSM-Export.cmd**，或双击后选文件。单独离线导出不需要 npm 安装、启动 Minecraft 或配置令牌。
- 命令行：`node scripts/ysm-export.mjs input.ysm [已存在的输出父目录]`。默认在输入旁边新建独立目录，不合并，不覆盖。大文件需要足够内存和磁盘。
- **1.56 起优先打开 EDIT.bbmodel，没有则打开 OPEN.bbmodel**。按 [编辑分卷说明](1.51-1.56.md) 一次只开一卷。OPEN.bbmodel 是按 main 绑定、文件名、元素数依次择优的完整主工程。其他模型位于 models；所有解析出的资源位于 assets；original.ysm 是原件副本；events.json 是逐动画事件表。浏览器离线打开 FX.html，按动画、时间和视角检查粒子发射点（上限 25 万个位置），无需加载整个 3D 场景。看到 recovery-report.json 才算写入和读回验证完成。出错留下的目录不作为成功结果。
- OPEN.bbmodel 包含原件归档字段 ysm_archive。使用 `node scripts/ysm-export.mjs --restore OPEN.bbmodel restored.ysm` 可按 SHA-256 验证并恢复原件。**编辑请另存，Blockbench 再保存可能丢弃扩展字段。不要公开传送含原件的工程。**
- 已验证归档字节一致，不表示编辑器或客户端能无损执行。报告中 lossless 和 clientVerified 保持 false。多贴图优先默认绑定，备选图、未识别结构、未绑定动画和脚本原件仍在 assets。原件不能逆推出作者未导出的工程。
- 要批量挑样本：`node scripts/ysm-rank.mjs ASSET_DIR new-report.json 4`。仅扫描正常文件，最多 4 个隔离子进程；按文件内容摘要去重解析，同时保留重复文件的条目。按总粒子引用数（含时间轴 ysm.particle 静态调用点）、种类、定义、时间轴、骨骼帧等降序排列。统计不等于真实粒子数量或运行开销；另检查 errors、unreadable。路径报告与旁边的 jsonl 进度文件仅供本地使用。

## 给 MCP 客户端的最短指令

1. 本机另建专用可写收件目录，把要处理的一个 .ysm 放进去。在中继进程配置 **BLOCKBENCH_YSM_INBOX** 为该目录的绝对路径，重启中继。只给受信客户端访问；默认未配置时不注册写盘工具。
2. 对 /mcp 或 /mcp/compact/engine 调用 **mc_ysm_export {}**。多份时指定 `{"file":"demo.ysm"}`，仅允许收件目录内实际存在的文件名，不能指定其他读取或写入路径。返回目录名、主工程、摘要和告警数量；始终检查导出报告。写盘工具不要求编辑器在线。原有 mc_ysm_recover 保持纯计算。
3. 打开主工程后，**mc_ysm_director {}** 列出控制器和事件最多的动画。传 clip 名称或 UUID、from/to 秒、offset/limit 查关键帧；传 controller 和可选 state 查状态目标与未绑定引用。只读，不运行脚本。
4. 对指定姿势先用 mc_preview_animation，再调用 **mc_ysm_fx**，例如 `{"clip":"walk","time":0.5,"trail":0.25,"view":"iso"}`。在当前姿势截图上投影时间窗内可解析的发射点，默认每单位 16 格模型坐标，可调 units。颜色是示意，未模拟游戏物理、变换、遮挡、条件和音频。capture:false 只回计数；plotOnly:true 或超过 5000 个元素时，自动跳过整场景截图，仅绘制位置图；最多 4096 个采样点，未解析的坐标、原生定位点、被截断或在画面外的点另计。不是游戏实时渲染。

### RC.5 · 多关键帧、外部输入与骨骼跟随

- 双击导出或调用 mc_ysm_export 后，physics/OPEN.animation.json 只含可按源数据采样的曲线。原动作和原表达式保留在工程里。多关键帧支持线性、阶跃、Catmull-Rom 与 pre/post；约 20 Hz 采样并保留关键时刻。每通道最多 128 个源键、24 个滤波器、6 秒，每轮每文件最多 60000 个采样键。以下 RC.4 的单键限制已更新。
- 缺少外部输入的通道另行尝试，成功时才生成 physics/OPEN.drive.animation.json。默认示例从 0 线性变化：ysm.head_yaw → 30，ysm.head_pitch → 15，q.ground_speed → 4，q.vertical_speed → 1，q.yaw_speed → 15。示例不是原作动作，不能代替游戏运行时。查看 recovery-report.json 的 driveMode、driveInputs 和 physics[].drive.bindings 对照来源。
- mc_ysm_export 可传 variables，例如 [{"name":"ysm.head_yaw","value":0,"end":30}]，自定义数组替换示例，[] 禁用。命令行：node scripts/ysm-export.mjs --inputs variables.json input.ysm，文件内容就是该数组（最多 16 KiB、32 项）。不手填 q.anim_time。
- FX.html 的「骨骼跟随」按当前动作的发射时刻估算父子骨骼变换；「检查画面」比较两个时刻，再回拖核对像素。画面相同不一定代表错误。mc_ysm_fx 使用 pivots:"event" 对当前工程采样，不移动播放头。未解析姿态不能视为精确定位；不复现完整的控制器混合、游戏变量、碰撞或粒子系统。

### RC.4 · 粒子、物理曲线和骨骼诊断

- [YSM MoLang 参数表](https://ysm.cfpa.team/wiki/molang/ref/) 定义了两类粒子函数。现在 inventory.scriptParticles 含 ysm.particle 和 ysm.abs_particle，后者另计入 absoluteParticles。旧排名没有统计后者，请勿直接比较，重排请另选报告文件名。库存数为静态调用点，不是游戏里实际出现的数量。
- **FX.html** 按跟随朝向和固定朝向分开列出动作；取消“运动估算”即可对照发射位置。方向模式（count=0）按方向量 × 速度推进；散布模式采用可重复的伪随机样本，最多 8 点/次、4096 点/帧。假定 20 步/秒，life_time 为正时最多推演 5 秒，非正寿命或参数不完整时显示 1 秒。未模拟粒子类型特有的重力、阻力、碰撞、玩家转动和生成条件。motion.parsed 表示可读取运动参数，不表示每一条都有位移。
- **mc_ysm_fx**：`{"clip":"idle","time":0.5,"space":"absolute","motion":true,"eventTime":true,"trail":0.5}`。space 默认 relative；absolute 只绘制独立坐标图，防止误投影。motion 默认关闭，开启后只采样 trail 时间窗内事件，expired 是超过寿命的事件数，markers 是绘制样本数。
- 如存在可估算的物理通道，一键导出另外写入 **physics/OPEN.animation.json** 供导入主工程副本，其他模型用独立文件。通过 recovery-report.json → physics → bindings 的 name 查找原 clip。曲线是独立预览，不要和原动作同时叠加或作为完整动作替换。只烘焙含 first_order 或 second_order、零时刻一个关键帧、单数据点且三轴可算的通道。每段最长 6 秒，约 20 Hz，每工程最多 6 万个向量帧。时间常数平滑与带阻尼弹簧均为本地近似，每条表达式独立初始化，不等同于游戏共享状态；跳过的多帧、外部依赖及超限项见 multiKey、unresolved、capped。没有可用通道时不生成空动画包。
- **mc_ysm_director**：`{"clip":"run","physics":{"duration":2,"variables":[{"name":"ysm.head_yaw","value":0,"end":30}]}}`。从当前编辑器动作读取，输入变量可指定起止值做线性变化；q.anim_time 由采样时钟驱动。只返回分通道首、中、尾三个采样值和统计，不写回工程。与实时游戏骨骼姿势不是一回事。
- repair.diagnostics：caseOnly 同工程大小写差异、otherRig 仅其他模型同名、ambiguous 多候选、absent 没有目标。按引用次数计。候选明细在 repair.remainingByFile[].bones，不擅自改名或跨模型强绑。

### RC.3 · 跨骨架轨道与混合检查

- 一键导出时，如果 ysm.json 显式给出了 player.model.main、player.model.arm 和独立的 player.animation.arm，并且两个模型都只有一套几何，提取只在主骨架上有同名目标的手臂文件轨道。主工程已声明同名动作时不覆盖，手臂骨架也包含目标时不跨绑。只匹配完整名称和大小写，不对投射物或其他外部模型进行猜测。补入的动作可以编辑，原文件和原手臂工程已有轨道不变。事件仍留在来源工程一次；这是编辑器层的恢复，不证明游戏实际路由。
- 短报表 bindingRepair 给出跨绑轨道数、关键帧数、补充动作数和保留的空动作数。recovery-report.json 的 repair.supplementalClips 带来源路径、动作 UUID 和控制器引用标记，remainingByFile 按文件和骨名列出未绑定次数。仅保留控制器确实引用且源文件明确定义的空动作，不凭空生成骨骼。
- 支持动画时间更新、权重、启动和循环延迟的标量或表达式原文，保留原生控制器的秒数混合曲线。只对可信工程在编辑器内预览。转换器不执行模型脚本。
- MCP 只读示例（先打开对应工程），调用 mc_ysm_director：
```json
{"controller":"player.parallel_7","state":"attack1","sample":{"elapsed":0.05,"variables":[{"name":"v.swing_sword","value":1},{"name":"v.attack","value":1},{"name":"v.roaming.a","value":0},{"name":"v.roaming.b","value":0},{"name":"v.roaming.c","value":0}]}}
```
  按顺序检查一次状态跳转，elapsed 是假设切换后经过的秒数，优先采用退出状态的曲线。fraction 是目标态占比；rows 仅为控制器层的动作权重，不含动作自身权重和骨骼叠加。缺少输入时 blocked 或 weight:null 表示无法确定，不用默认零冒充。不会修改当前姿势，也不执行进出状态脚本、随机函数或音频，scriptsSkipped 提醒存在跳过的进出脚本。
- mc_ysm_fx 可选 eventTime:true 将每个事件的时间作为 q.anim_time，不能同时手填同名变量。支持有限的比较、逻辑、角度制 math.sin / math.cos、math.abs、math.mod；不模拟整个游戏时钟（RC.4 可单独估算粒子轨迹）。

### RC.2 · 位置预览的证据等级

- 离线导出的 recovery-report.json 和短摘要新增 preview。literal 表示字面位置，computed 为同一段内的数值赋值和四则运算，context 为同一模型跨帧提取的常量假设，pivot 为按静态骨骼轴心估算（可能同时使用常量）。后两类用空心圆，取消 FX.html 的“包含估算”可排除。unknown 无法解析，capped 超出上限；conditional 是单独的可能受条件限制计数，不能重复相加。统计的是导出事件里的脚本调用，不是运行中出现的粒子数。
- 示例：`mc_ysm_fx {"clip":"extrap0","time":0.2,"pivots":"current","variables":[{"name":"v.ps","value":0.043}],"plotOnly":true}`。数值只是示范，请按模型提供。live 默认 pivots:off，不自动接受跨帧常量；rest 使用编辑器静态轴心，current 读取当前姿势而不是每个历史帧的姿势。变量限 64 个 v.* 或 q.* 数字。sources 分项统计，context 在实时查询中指显式参数。模型旋转和坐标系、速度、混合及游戏条件不保证一致。
- 只解析有限数字、括号、四则运算、局部赋值、ysm.bone_pivot_abs 的单轴读取和以上 RC.3 的有限运算；除零、超限、未知语法、歧义骨骼不补零。未执行模型脚本，不是通用 MoLang 解释器。

## 坐标与控制器

- 输出 4.10 bbmodel 时不再预先翻转动画旋转 X/Y 和位移 X。Blockbench 5.2.4 加载旧工程时会自动处理。静态方块、轴心和静态旋转仍按几何规范变换。**旧文件请用 .ysm 原件重新转换**，不要对已经人工改过的关键帧重复取反。
- 在绑定的主工程生成 Blockbench 控制器记录，包括状态、跳转、引用、权重、进出脚本及声效/粒子引用。无法唯一匹配的动画不猜测绑定，原 JSON 保留。controllersConverted 表示生成了记录，不保证运行时一致。控制器中的 YSM 专属变量、混合曲线、渲染层、运行条件、粒子和外部音频仍须在游戏内验证。

## mc_blockbench_52 · 新功能入口

依据 [5.2 功能说明](https://github.com/JannisX11/blockbench/releases/tag/v5.2.0) 和 [5.2.4 补丁](https://github.com/JannisX11/blockbench/releases/tag/v5.2.4)。使用完整端点，先调用 `{"op":"list"}`。present 表示编辑器已注册，ready 还需满足工程、模式和选区条件。未开放任意动作或脚本入口。

| 操作 | 参数与边界 |
|---|---|
|mesh|在支持网格的编辑模式传 shape 为 icosphere、octahedron、dodecahedron，另传 diameter 和 detail 0–3。调用原生对话框并确认生成。|
|brush / fill / hsv|画笔模式 aspect、lock；油漆桶 mode；颜色 h 为 0–360，s、v 为 0–1。|
|toggle|control 为 screen_space_brush_projection、position_slider_per_element、origin_slider_direct_values、proportional_editing，另传 enabled。|
|action|图层组 create_layer_group、resolve_layer_group；选取播放头前后关键帧 keyframe_select_before_playhead、keyframe_select_after_playhead；flip_in_place_x/y/z。|
|ik|用 node 指定 Null Object UUID，property 为 ik_source、ik_target 或 ik_pole，target 为引用 UUID 或 null 清除。写入可撤销，不代替动画测试。|
|plane / video|plane 通过现有 texture UUID、position、rotation、width 新建 3D 参考面；video 使用已有视频参考 UUID 控制 time、play、muted、volume (0–1)。|
|preview|内建预览模型，例如 minecraft_crafting_table，enabled、position、rotation、scale。变换为临时预览，不写全局偏好。|
|pbr|先选中材质组中的 color 纹理。传 texture UUID、channel (height/normal/roughness/metalness/emissive)、method（默认 brightness）、invert、input 和 output（默认 [0,255]）。同尺寸 MER 叠加需显式 merge:true，已有 height/normal 拒绝覆盖。|
|placeholder|动画模式传 variable 如 v.speed、type (value/slider/toggle/impulse)、value、可选 name、脉冲 duration。不覆盖已存在变量。|
|weights|编辑模式仅选中目标骨架网格。传 mesh 和 bone 的 UUID、weight (0–1)，按选区写入。对象模式必须显式 all:true；overwrite:true 会清除受影响顶点上其他骨骼的权重。|
|interactive|只触发指定原生交互：generate_pbr_map、create_variable_placeholder、view_built_in_variables、add_reference_image、set_vertex_weights、loop_cut、inset_mesh_selection、extrude_mesh_selection、solidify_mesh_selection。可能需要用户在编辑器内确认。|

pbr、placeholder、weights 会自动填写并确认原生表单，interactive 仍保留手动入口。若原生操作执行后读回失败，请先检查编辑器状态，必要时撤销，不要自动重复写入。

并非整个 5.2 UI 的自动化替身。视频全屏、拖动动画组、部分画笔 / 网格对话框参数、实验设置、插件安装更新、窗口管理和状态机全量游戏语义不在无人值守验收范围。原生修复如 IK 抖动依赖实际安装的编辑器版本。
