// Only display strings change; canonical identifiers and diagnostics stay stable.
export function language(value) {
  const code=String(value??'').toLowerCase().split(/[-_.]/)[0];
  return ['zh','ja','en'].includes(code)?code:'en';
}

const labels = new Map(`status|Relay and editor status|リレーとエディターの状態|连接
tool_catalog|Find actions and provider schemas|操作と引数を検索|工具目录
workflow|Plan or run a sequence of operations|作業手順の計画と実行|流程
diagnose|Inspect editor health and model nodes|エディターとノードの診断|诊断
project_create|Create a project|プロジェクトを作成|新建
project_open|Open or close a project|プロジェクトを開く・閉じる|打开关闭
project_save|Save, undo or redo|保存・元に戻す・やり直し|保存撤销
project_manage|Project metadata and collections|プロジェクトとコレクションの管理|工程
project_admin|Advanced plugin and UI operations|プラグインと高度な操作|高级
model_create|Create cubes, groups and meshes|キューブ・グループ・メッシュを作成|创建
model_edit|Edit or remove geometry|形状を編集・削除|修改
model_batch|Batch geometry operations|形状の一括操作|批量建模
model_query|Read the outline, elements and selection|階層・要素・選択を取得|查询
model_mesh|Edit mesh vertices and faces|メッシュの頂点・面を編集|网格
model_optimize|Optimize geometry and generate LOD|形状を最適化・LOD 作成|修复优化
model_measure|Measure geometry|モデルの計測|测量
model_plan|Plan a model|モデルを設計|规划
texture_create|Create and manage textures|テクスチャを作成・管理|新贴图
texture_apply|Assign textures|テクスチャを適用|贴图应用
texture_paint|Paint or resize textures|テクスチャの描画・サイズ変更|绘制
texture_query|Read textures, palettes and UV|テクスチャ・パレット・UV を取得|查贴图
uv_edit|Edit UV mapping|UV を編集|编辑UV
uv_optimize|Pack UV islands|UV を配置|打包UV
bone_create|Create bones and rigs|ボーンとリグを作成|建骨骼
bone_edit|Edit bones and hierarchy|ボーン階層を編集|改骨骼
bone_bind|Set skin weights and IK|ウェイト・IK を設定|绑定
bone_query|Inspect bones and rigging|ボーンとリグを検査|查骨骼
rig_scaffold|Build a creature scaffold|生物の骨格を生成|角色生成
animation_create|Create clips and keyframes|アニメーション・キーフレーム作成|新动画
animation_edit|Edit animation tracks and timing|アニメーションを編集|改动画
animation_query|Read animations and easing|アニメーションを取得|查动画
animation_preview|Preview animation|アニメーションをプレビュー|预览
animation_generate|Generate motion|モーションを生成|动作生成
animation_retarget|Transform keyframes|キーフレーム変換|关键帧
animation_optimize|Simplify animation curves|アニメーションを最適化|曲线
animation_transition|Create a transition clip|遷移アニメーション作成|过渡
material_pbr|Configure PBR materials|PBR マテリアルを設定|PBR材质
material_assign|Assign material instances|マテリアルを適用|材质
display_edit|Edit display transforms|表示位置を編集|显示变换
effect_manage|Render modes and material sets|描画モードと材質|渲染效果
import_model|Import model files|モデルをインポート|模型导入
import_asset|Import textures|テクスチャをインポート|贴图导入
export_model|Export model variants|モデルを書き出す|模型导出
export_animation|Export animation|アニメーションを書き出す|动画导出
export_pack|Plan and export resource packs|リソースパック生成|导出资源包
export_texture|Export PNG textures|テクスチャを書き出す|导出PNG
ysm_inspect|Inspect YSM metadata|YSM の情報を確認|检查YSM
ysm_convert|Convert YSM assets|YSM を変換|转换YSM
ysm_preview|Preview YSM actions and effects|YSM をプレビュー|预览YSM
validate_project|Check UV and engine compatibility|UV と互換性を検査|工程校验
review_model|Inspect model quality|モデルの品質検査|模型质检
review_animation|Review animation quality|アニメーションの品質検査|动作质检
review_visual|Capture views and compare references|画像を撮影・比較|截图对比
server_preflight|Check server integration offline|サーバー連携をオフライン検査|服务端预检
server_package|Prepare engine handoff|引き渡しデータ作成|引擎交付
server_validate|Validate handoff files|引き渡しファイル検査|交付校验
server_feedback|Interpret runtime feedback|実行結果を分析|运行反馈`.split('\n').map(line=>{
  const [key,en,ja,short]=line.split('|'); return ['mc_'+key,{en,ja,short}];
}));
export function descriptionFor(name,zh,lang) {
  return labels.get(name)?.[language(lang)] ?? zh;
}
export function toolSummary(name,zh,count,lang) {
  const title=descriptionFor(name,zh,lang);
  if(name==='mc_tool_catalog'){
    const hint=lang==='zh'?'用 actions 查动作，describe 查参数。fields 支持点路径，editor 指定窗口。':
      lang==='ja'?'actions で操作、describe で引数を検索。fields はドット区切り、editor は対象ウィンドウ。':
      'Use actions for discovery, describe for args. fields uses dot paths; editor selects a window.';
    return lang==='zh'?hint:title+' '+hint;
  }
  return lang==='zh'?labels.get(name)?.short??title:title;
}

const terms={
  'mc_rig_scaffold.studio':'vanilla outfit plan studio finish 原版风格 嫁衣 团扇 角色生成 自动验收 バニラ 衣装',
  'mc_model_optimize.repair':'repair model fix uv bounds deduplicate 修复模型 自动修复 UV越界 修复UV 重复方块 モデル修復 重複削除',
  'mc_model_create.cube':'new cube add cube 新建方块 创建方块 添加方块 创建立方体 キューブを作成',
  'mc_model_create.group':'new group 创建组 新建分组 グループを作成',
  'mc_model_query.outline':'list cubes list groups 查看模型 大纲 层级 階層',
  'mc_texture_create.create':'new texture 创建贴图 创建纹理 テクスチャを作成',
  'mc_texture_apply.apply':'apply texture 应用贴图 贴材质 テクスチャを適用',
  'mc_texture_query.list':'list textures 贴图列表 テクスチャ一覧',
  'mc_animation_create.create':'create animation 新建动画 创建动画 アニメーション作成',
  'mc_animation_preview.preview':'preview animation 动画预览 アニメーション再生',
  'mc_export_model.export':'export model 导出模型 モデルを書き出す',
  'mc_export_model.export_engine_variants':'dual export 双引擎导出 双格式导出 両形式',
  'mc_validate_project.quality_pass':'quality check check uv 检查uv 质量检查 UVチェック',
  'mc_validate_project.audit_model':'validate file 校验模型 检查模型 互換性検査',
  'mc_uv_optimize.pack_box_uv':'pack uv 自动uv 排布uv UV配置',
  'mc_review_visual.capture_views':'capture views screenshot 多视角 截图 撮影',
};
const keyword={批量建模:'build_batch',批建:'build_batch',局部修改:'build_batch',增量:'mc_context',变化:'mc_context',上下文:'mc_context',批检:'review_batch',摘要:'review_batch',精简:'quality_pass',冗余:'quality_pass',利用率:'quality_pass',穿模:'visual_motion_review',滑步:'visual_motion_review',滑动:'visual_motion_review',对比:'visual_compare',差分:'visual_compare',质检:'quality_pass',比例:'quality_pass',枢轴:'quality_pass',规划:'plan_model',倒角:'bevel_cubes',网格:'mesh',立方体:'cube',骨骼:'bone',动画:'animation',关键帧:'keyframe',贴图:'texture',纹理:'texture',截图:'capture screenshot',导出:'export',导入:'import'};
export function searchRank(tool,action,providers,query) {
  const key=tool+'.'+action;
  if([action,key,...providers].includes(query))return 3;
  if(terms[key]?.toLowerCase().includes(query))return 2;
  if(Object.hasOwn(keyword,query) && keyword[query].split(" ").some(word=>[key,...providers].some(text=>text.includes(word))))return 2;
  return [key,...providers].some(text=>text.includes(query.replaceAll(' ','_')))?1:0;
}

const japaneseCategories={status:'接続状態と診断',project:'プロジェクト管理',model:'モデリング',texture:'テクスチャと UV',
  rig:'リグとウェイト',animation:'アニメーション',material:'材質と効果',io:'入出力',ysm:'YSM 変換',quality:'品質検査',server:'サーバー連携'};
export function categoryLabel(cat,locale) {
  const lang=language(locale);
  return lang==='zh'?cat.label:lang==='ja'?japaneseCategories[cat.id]??cat.title:cat.title;
}
