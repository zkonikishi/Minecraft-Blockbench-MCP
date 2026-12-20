// Public v2 API: a small, stable, task-oriented surface over the existing
// editor provider inventory. Legacy tools stay available through /mcp/legacy
// and the v1 compact profiles; this module never removes their implementation.

export const API_VERSION = '2';
export const DETAIL_LEVELS = ['minimal', 'summary', 'full', 'debug'];

export const V2_CATEGORIES = [
  {id: 'status', label: '状态与诊断', title: 'Status & diagnostics', tools: ['mc_status', 'mc_tool_catalog', 'mc_workflow', 'mc_diagnose']},
  {id: 'project', label: '工程管理', title: 'Project management', tools: ['mc_project_create', 'mc_project_open', 'mc_project_save', 'mc_project_manage', 'mc_project_admin']},
  {id: 'model', label: '几何建模', title: 'Modeling & geometry', tools: ['mc_model_create', 'mc_model_edit', 'mc_model_batch', 'mc_model_query', 'mc_model_mesh', 'mc_model_optimize', 'mc_model_measure', 'mc_model_plan']},
  {id: 'texture', label: '纹理与 UV', title: 'Textures & UV', tools: ['mc_texture_create', 'mc_texture_apply', 'mc_texture_paint', 'mc_texture_query', 'mc_uv_edit', 'mc_uv_optimize']},
  {id: 'rig', label: '骨骼与绑定', title: 'Rigging & binding', tools: ['mc_bone_create', 'mc_bone_edit', 'mc_bone_bind', 'mc_bone_query', 'mc_rig_scaffold']},
  {id: 'animation', label: '动画制作', title: 'Animation', tools: ['mc_animation_create', 'mc_animation_edit', 'mc_animation_query', 'mc_animation_preview', 'mc_animation_generate', 'mc_animation_retarget', 'mc_animation_optimize', 'mc_animation_transition']},
  {id: 'material', label: '材质与特效', title: 'Materials & effects', tools: ['mc_material_pbr', 'mc_material_assign', 'mc_display_edit', 'mc_effect_manage']},
  {id: 'io', label: '导入导出', title: 'Import & export', tools: ['mc_import_model', 'mc_import_asset', 'mc_export_model', 'mc_export_animation', 'mc_export_pack', 'mc_export_texture']},
  {id: 'ysm', label: 'YSM 转换', title: 'YSM conversion', tools: ['mc_ysm_inspect', 'mc_ysm_convert', 'mc_ysm_preview']},
  {id: 'quality', label: '质量检查', title: 'Quality validation', tools: ['mc_validate_project', 'mc_review_model', 'mc_review_animation', 'mc_review_visual']},
  {id: 'server', label: 'Server MCP 联动', title: 'Server MCP link', tools: ['mc_server_preflight', 'mc_server_package', 'mc_server_validate', 'mc_server_feedback']},
];

// Each legacy provider tool is assigned to exactly one public tool. The
// action name is derived mechanically (strip provider prefix, resolve
// collisions with the unprefixed legacy name) unless UNIFIED overrides it.
// This makes coverage auditable and lets the legacy -> v2 map be regenerated.
const GROUPS = {
  mc_status: {
    description: '连接、工程和运行状态诊断；版本不匹配、失联和权限拒绝会返回明确代码。',
    legacy: ['mc_status', 'anim_get_status', 'mc_context', 'studio_get_project_info', 'studio_get_undo_stack'],
  },
  mc_tool_catalog: {
    description: '按分类发现公开工具和动作，按需读取动作参数说明与新旧工具映射。',
    legacy: ['mc_tool_catalog'],
  },
  mc_workflow: {
    description: '制作流程、指南、Blockbench 能力和目标引擎能力资料（只读）。',
    legacy: ['mc_get_workflow', 'anim_get_guide', 'craft_get_guide', 'mc_workflow_capabilities', 'mc_visual_capabilities',
      'mc_engine_profile', 'mc_modelengine_features', 'mc_craftengine_profile', 'anim_list_formats', 'craft_list_formats',
      'studio_list_export_formats', 'anim_list_plugins', 'studio_geckolib_get_format_info', 'studio_geckolib_list_easings',
      'studio_list_molang_variables'],
  },
  mc_diagnose: {
    description: '节点、动画、Blockbench 5.2 原生能力与工程健康诊断。',
    legacy: ['mc_inspect_nodes', 'mc_blockbench_52', 'craft_health', 'mc_animation_diagnose'],
  },

  mc_project_create: {
    description: '创建新工程；统一 create 入口，可通过 args.provider 选择 mc/anim/craft/studio 实现。',
    legacy: ['mc_create_project', 'studio_create_project', 'craft_create_project', 'anim_new_project'],
  },
  mc_project_open: {
    description: '打开或关闭工程；不会静默覆盖当前工程。',
    legacy: ['anim_load_project', 'anim_close_project'],
  },
  mc_project_save: {
    description: '保存工程、保存检查点以及撤销/重做。写文件动作需要 filesystem 权限。',
    legacy: ['anim_save_project', 'craft_save_project', 'studio_save_checkpoint', 'studio_undo', 'studio_redo'],
  },
  mc_project_manage: {
    description: '工程信息、元数据、集合、作用域目录和工程级配置。',
    legacy: ['anim_set_project_meta', 'craft_set_project_meta', 'craft_get_project_summary', 'mc_collection',
      'craft_propose_scoped_directory', 'studio_geckolib_set_project_settings', 'studio_variable_placeholders'],
  },
  mc_project_admin: {
    description: '高级管理操作：脚本、UI 触发和插件管理；默认不向普通客户端开放。',
    legacy: ['anim_execute_script', 'anim_install_plugin', 'anim_uninstall_plugin', 'studio_emulate_clicks', 'studio_fill_dialog',
      'studio_trigger_action', 'studio_risky_eval'],
  },

  mc_model_create: {
    description: '创建方块、网格、基础几何体、组、绑定盒和挂点；批量创建优先用 mc_model_batch。',
    legacy: ['anim_add_cube', 'anim_add_cubes', 'anim_add_cylinder', 'anim_add_flare', 'anim_add_gear', 'anim_add_group', 'anim_add_groups',
      'anim_add_hair', 'anim_add_hollow_volume', 'anim_add_mesh', 'anim_add_meshes', 'anim_add_pipe', 'anim_add_plane', 'anim_add_wing',
      'anim_extrude_chain', 'anim_voxelize_matrix', 'mc_bounding_box', 'mc_convert_hitbox', 'mc_control_node', 'studio_add_group',
      'studio_create_cylinder', 'studio_create_mesh_face', 'studio_create_polyhedron', 'studio_create_sphere', 'studio_place_cube',
      'studio_place_mesh'],
  },
  mc_model_edit: {
    description: '修改或删除已有几何对象，移动、旋转、缩放、重命名、镜像和翻转。',
    legacy: ['anim_delete_element', 'anim_edit_element', 'anim_mirror_element', 'craft_transform_elements', 'craft_update_elements',
      'studio_flip_in_place', 'studio_modify_cube', 'studio_remove_element', 'studio_rename_element'],
  },
  mc_model_batch: {
    description: '批量生成、复制、几何补丁和事务建模；mc_build_batch 默认只预检，commit:true 才写入。',
    legacy: ['anim_generate_array', 'mc_build_batch', 'craft_apply_geometry_batch', 'craft_array_cubes', 'craft_duplicate_hierarchy',
      'craft_mirror_elements', 'craft_radial_array_cubes', 'studio_duplicate_element'],
  },
  mc_model_query: {
    description: '查询元素、轮廓、选择和筛选结果（只读）。',
    legacy: ['anim_get_element', 'anim_list_outliner', 'craft_get_elements', 'studio_find_elements_by_criteria', 'studio_get_selection',
      'studio_list_outline'],
  },
  mc_model_mesh: {
    description: '网格专用操作：挤出、细分、切割、环切、合并顶点和面选择。',
    legacy: ['studio_delete_mesh_elements', 'studio_extrude_mesh', 'studio_knife_tool', 'studio_loop_cut_mesh', 'studio_merge_mesh_vertices',
      'studio_move_mesh_vertices', 'studio_select_all_of_type', 'studio_select_mesh_elements', 'studio_subdivide_mesh'],
  },
  mc_model_optimize: {
    description: '可逆的模型优化与修复：复杂度评估、倒角、重叠面/Z-fighting 修复。',
    legacy: ['anim_audit_complexity', 'anim_bevel_cubes', 'anim_fix_z_fighting'],
    internal: ['lod'],
  },
  mc_model_measure: {
    description: '测量模型或子树包围盒、尺寸、中心、数量和比例（只读）。',
    legacy: ['anim_measure_model', 'craft_measure_model'],
  },
  mc_model_plan: {
    description: '根据目标生成立体模型规划（只读指南性质）。',
    legacy: ['anim_plan_model'],
  },

  mc_texture_create: {
    description: '创建、调整参数、删除和生成调色板/贴图；导入素材见 mc_import_asset。',
    legacy: ['anim_create_texture', 'anim_create_textures', 'anim_create_vfx_texture', 'anim_make_palette', 'craft_ensure_texture',
      'studio_create_texture', 'studio_delete_texture', 'mc_texture_workflow'],
  },
  mc_texture_apply: {
    description: '把已有纹理应用到元素/面，或激活纹理。',
    legacy: ['anim_apply_texture', 'craft_assign_texture', 'studio_apply_texture', 'studio_activate_texture'],
  },
  mc_texture_paint: {
    description: '像素、形状、填充、渐变、画笔、图层和选区等绘制操作。',
    legacy: ['anim_detail_cubes', 'anim_paint_face', 'anim_paint_faces', 'anim_paint_texture', 'anim_resize_texture', 'craft_copy_face_pixels',
      'craft_edit_texture_pixels', 'craft_flood_fill_texture', 'craft_paint_face_feature', 'craft_paint_face_features', 'craft_paint_face_grid',
      'craft_paint_pixel_batch', 'craft_replace_texture_color', 'craft_resize_texture', 'craft_shade_model_base', 'studio_color_picker_tool',
      'studio_copy_brush_tool', 'studio_create_brush_preset', 'studio_draw_shape_tool', 'studio_eraser_tool', 'studio_gradient_tool',
      'studio_load_brush_preset', 'studio_paint_fill_tool', 'studio_paint_settings', 'studio_paint_with_brush', 'studio_texture_layer_management',
      'studio_texture_selection'],
  },
  mc_texture_query: {
    description: '查询纹理、像素区域、调色板、UV 布局和修订版本（只读）。',
    legacy: ['anim_list_textures', 'anim_get_texture', 'anim_get_palette', 'craft_analyze_texture_palette', 'craft_get_face_grid',
      'craft_get_texture', 'craft_get_texture_region', 'craft_get_texture_revision', 'craft_get_uv_layout', 'craft_get_uv_map',
      'craft_list_textures', 'studio_get_texture', 'studio_list_textures'],
  },
  mc_uv_edit: {
    description: '设置或变换面/网格 UV。',
    legacy: ['anim_set_cube_uv', 'craft_set_face_uv', 'craft_transform_texture_region', 'craft_transform_uv_islands', 'studio_rotate_mesh_uv',
      'studio_set_mesh_uv'],
  },
  mc_uv_optimize: {
    description: '自动排布、打包和修复 UV，减少重叠与浪费。',
    legacy: ['anim_pack_uv', 'craft_auto_uv_cubes', 'craft_pack_box_uv', 'studio_auto_uv_mesh'],
  },

  mc_bone_create: {
    description: '创建骨骼、骨架、肢体和骨架绑定。',
    legacy: ['anim_create_rig', 'craft_create_limb', 'studio_add_armature', 'studio_add_armature_bone', 'studio_bone_rigging'],
  },
  mc_bone_edit: {
    description: '修改、重命名、重挂父级、删除骨骼和设置骨骼行为标签。',
    legacy: ['mc_reparent_bone', 'mc_set_bone_behavior', 'studio_remove_armature', 'studio_remove_armature_bone', 'studio_select_armature_bones',
      'studio_update_armature', 'studio_update_armature_bone', 'studio_update_armature_bones_batch'],
  },
  mc_bone_bind: {
    description: '顶点权重、蒙皮、IK 控制器等骨骼绑定操作。',
    legacy: ['studio_clear_vertex_weights', 'studio_set_ik_controller', 'studio_set_vertex_weight', 'studio_set_vertex_weights_batch'],
  },
  mc_bone_query: {
    description: '查询骨架、骨骼、权重、左右侧和绑定质量（只读）。',
    legacy: ['anim_check_rig', 'anim_check_sides', 'anim_get_orientation', 'anim_get_rig', 'anim_which_side', 'studio_get_armature',
      'studio_get_armature_bone', 'studio_get_vertex_weights', 'studio_list_armature_bones', 'studio_list_armatures'],
  },
  mc_rig_scaffold: {
    description: '高层角色设计/搭骨架：mc_studio、模板生物、自定义骨架和比例生成。',
    legacy: ['craft_scaffold_biped', 'mc_design_creature', 'mc_make_creature', 'mc_scaffold_creature', 'mc_studio', 'mc_studio_edit',
      'mc_studio_pack', 'mc_studio_reference'],
  },

  mc_animation_create: {
    description: '创建动画片段和关键帧，支持批量关键帧与脚本化关键帧。',
    legacy: ['anim_add_keyframe', 'anim_add_keyframes', 'anim_create_animation', 'craft_upsert_animation', 'mc_create_animation_set',
      'mc_script_keyframes', 'studio_create_animation', 'studio_manage_keyframes'],
  },
  mc_animation_edit: {
    description: '编辑已有动画关键帧、时间轴、曲线/缓动、复制粘贴和删除。',
    legacy: ['anim_remove_animation', 'craft_delete_animation', 'studio_animation_copy_paste', 'studio_animation_graph_editor',
      'studio_animation_timeline', 'studio_batch_keyframe_operations', 'studio_geckolib_reverse_keyframe_easing',
      'studio_geckolib_set_keyframe_easing'],
  },
  mc_animation_query: {
    description: '查询动画列表、关键帧、缓动、Molang 变量和动画代码（只读）。',
    legacy: ['anim_list_animations', 'craft_list_animations', 'studio_geckolib_get_keyframe_easing'],
  },
  mc_animation_preview: {
    description: '预览/采样动画姿势，返回受控数量的视图或数值结果。',
    legacy: ['anim_preview_animation', 'mc_preview_animation', 'mc_visual_animation'],
  },
  mc_animation_generate: {
    description: '自动生成步态/机械运动、跟随运动和帧动画草稿；不自动宣称游戏内通过。',
    legacy: ['anim_animate_mechanism', 'anim_generate_animation', 'mc_animation_chain'],
  },
  mc_animation_retarget: {
    description: '关键帧整体平移/缩放/镜像和骨骼动画复制到另一侧。',
    legacy: ['mc_mirror_animating', 'mc_mirror_animation', 'mc_transform_keyframes', 'craft_transform_animation_keys'],
  },
  mc_animation_optimize: {
    description: '关键帧压缩、循环平滑和运动范围检查（新增内部能力，输出为诊断/可审阅结果）。',
    legacy: [],
    internal: ['optimize'],
  },
  mc_animation_transition: {
    description: '自动生成或检查片段间过渡，支持循环衔接和次级运动参数。',
    legacy: [],
    internal: ['transition'],
  },

  mc_material_pbr: {
    description: 'PBR 材质、通道、纹理组和材质配置管理。',
    legacy: ['studio_configure_material', 'studio_create_pbr_material', 'studio_get_material_info', 'studio_list_materials',
      'studio_save_material_config', 'studio_add_texture_group', 'studio_assign_texture_channel'],
  },
  mc_material_assign: {
    description: '材质实例分配、清理和查询。',
    legacy: ['studio_bulk_set_material_instances', 'studio_clear_material_instances', 'studio_filter_by_material',
      'studio_get_face_material_instances', 'studio_list_material_instances', 'studio_set_face_material_instance'],
  },
  mc_display_edit: {
    description: 'Java 展示设置、显示模式和渲染模式。',
    legacy: ['studio_enter_display_mode', 'studio_get_display_transform', 'studio_set_display_transform'],
  },
  mc_effect_manage: {
    description: '发光/叠加等渲染模式以及材质通道集合的创建与审计。',
    legacy: ['anim_set_texture_render_mode', 'craft_ensure_material_set', 'craft_audit_material_set'],
  },

  mc_import_model: {
    description: '导入 BBMODEL、OptiFine CEM 或 Bedrock geo JSON 为新工程/新内容。',
    legacy: ['mc_import_bbmodel', 'mc_import_cem', 'studio_from_geo_json'],
  },
  mc_import_asset: {
    description: '导入贴图或材质纹理集到当前工程；不会执行外部路径。',
    legacy: ['anim_import_texture', 'craft_import_texture_png', 'studio_import_texture_set'],
  },
  mc_export_model: {
    description: '导出 BBMODEL、引擎变体、集合、GeckoLib 模型和工程原生格式。',
    legacy: ['anim_export_model', 'anim_export_project', 'craft_export_model', 'studio_export_model', 'mc_export_bbmodel',
      'mc_export_collection', 'mc_export_engine_variants', 'studio_geckolib_export_model', 'studio_geckolib_export_display'],
  },
  mc_export_animation: {
    description: '导出 GeckoLib 动画并编译动画代码。',
    legacy: ['studio_geckolib_export_animations', 'mc_animation_codec'],
  },
  mc_export_pack: {
    description: 'CraftEngine 资源包、打包计划和引擎导出准备。',
    legacy: ['mc_craftengine_export', 'mc_craftengine_pack_plan', 'mc_prepare_variants'],
  },
  mc_export_texture: {
    description: '导出原始分辨率纹理 PNG。',
    legacy: ['craft_export_texture_png'],
  },

  mc_ysm_inspect: {
    description: '离线识别 YSM 容器/格式，不启动游戏、不修改编辑器。',
    legacy: ['mc_ysm_inspect'],
  },
  mc_ysm_convert: {
    description: '一键恢复 YSM 为 BBMODEL、导出/批量转换并返回显式损失报告；不宣称无损。',
    legacy: ['mc_ysm_recover', 'mc_ysm_export'],
  },
  mc_ysm_preview: {
    description: '离线检查 YSM 控制器、动作、特效与时序采样，不执行来源脚本。',
    legacy: ['mc_ysm_director', 'mc_ysm_fx'],
  },

  mc_validate_project: {
    description: '整模质检、兼容性审计、双引擎预检和 GeckoLib 校验；默认不返回整份模型。',
    legacy: ['mc_quality_pass', 'mc_review_batch', 'mc_audit_model', 'studio_geckolib_validate_model'],
  },
  mc_review_model: {
    description: '检查模型重叠、对称性、阶梯感、UV/贴图质量等（只读）。',
    legacy: ['anim_check_model', 'anim_inspect_model', 'craft_audit_symmetry', 'craft_audit_texture_quality', 'craft_check_model'],
  },
  mc_review_animation: {
    description: '检查关键帧、循环接缝、脚底接触/滑步、运动范围和穿模（只读）。',
    legacy: ['anim_analyze_animation', 'craft_inspect_animation', 'mc_visual_motion_review'],
  },
  mc_review_visual: {
    description: '截图、多视角对比、参考图与轮廓检查（只读；图片作为资源返回）。',
    legacy: ['anim_clear_references', 'anim_compare_reference', 'anim_get_reference', 'anim_list_references', 'anim_load_reference',
      'anim_zoom_reference', 'anim_screenshot', 'anim_screenshot_views', 'anim_set_camera_angle', 'craft_analyze_view_silhouette',
      'craft_capture_views', 'mc_visual_capture', 'mc_visual_compare', 'mc_visual_detail', 'mc_visual_texture', 'studio_capture_app_screenshot',
      'studio_capture_screenshot', 'studio_create_offscreen_view', 'studio_delete_offscreen_view', 'studio_list_views',
      'studio_resize_offscreen_view', 'studio_set_camera_angle'],
  },

  mc_server_preflight: {
    description: '离线 Server MCP 预检；仅在操作者配置 BLOCKBENCH_SERVER_MCP_ROOT 后注册。',
    legacy: ['mc_server_preflight'],
  },
  mc_server_package: {
    description: '从当前编辑器双引擎导出生成离线交接 manifest 与模型 SHA-256；不写磁盘、不登录服务器。',
    legacy: [],
  },
  mc_server_validate: {
    description: '校验调用方提供的交接 manifest 与模型哈希/非空 JSON；纯离线，不代表服务端验收。',
    legacy: [],
  },
  mc_server_feedback: {
    description: '解析调用方提供的隔离测试观察/错误并给出模型修复建议；不连接服务器，不升级验证层。',
    legacy: [],
  },
};

// Duplicate provider entry points that should share one action name. `targets`
// are tried in order; args.provider can explicitly select a provider prefix.
const UNIFIED = {
  'mc_project_create.create': ['mc_create_project', 'anim_new_project', 'craft_create_project', 'studio_create_project'],
  'mc_project_save.save': ['anim_save_project', 'craft_save_project'],
  'mc_project_manage.set_project_meta': ['anim_set_project_meta', 'craft_set_project_meta'],
};

const SOURCE_PREFIXES = ['anim_', 'craft_', 'studio_', 'mc_'];
const stripPrefix = name => {
  for (const prefix of SOURCE_PREFIXES) if (name.startsWith(prefix)) return name.slice(prefix.length);
  return name;
};

const TOOL_BY_NAME = new Map();
const LEGACY_TO_V2 = new Map();
const V2_TO_LEGACY = new Map();
const unifiedLegacy = new Set(Object.values(UNIFIED).flat());
const duplicateLegacy = [];
// Built-in relay actions are available even when no editor is connected.
const BUILTIN = {
  'mc_status': {status: '状态诊断（连接、版本、协议、编辑器和权限）'},
  'mc_workflow': {pipeline: '一次调用顺序编排多个 v2 工具步骤（每步独立鉴权；仅编排，不是跨工具事务）。'},
  'mc_tool_catalog': {list: '列出公开工具', actions: '列出某工具的动作', describe: '读取工具或动作的参数说明', legacy: '查询新旧工具映射', coverage: '覆盖统计'},
  'mc_server_package': {package: '从当前编辑器导出生成交接 manifest/SHA-256（不写文件，不连接服务器）。'},
  'mc_server_validate': {validate: '校验交接 manifest 与模型哈希/JSON（纯离线）。'},
  'mc_server_feedback': {feedback: '解析隔离观察/错误并给出修复建议（不连接服务器）。'},
};
const BUILTIN_PERMISSIONS = {
  'mc_workflow.pipeline': [],
  'mc_server_package.package': ['read', 'export'],
};
const builtinPermission = (tool, action) => BUILTIN_PERMISSIONS[`${tool}.${action}`] ?? ['read'];

for (const category of V2_CATEGORIES) {
  for (const tool of category.tools) {
    const spec = GROUPS[tool];
    if (!spec) continue;
    const entry = {name: tool, description: spec.description, actions: new Map(), legacy: new Set()};
    TOOL_BY_NAME.set(tool, entry);
    const legacyNames = (spec.legacy ?? []).filter(name => {
      if (LEGACY_TO_V2.has(name) && !unifiedLegacy.has(name)) { duplicateLegacy.push(name); return false; }
      return true;
    });
    // Pre-compute collisions: if two provider tools in one group reduce to the
    // same verb, both keep their provider-qualified legacy name as the action.
    const stripped = legacyNames.map(stripPrefix);
    const counts = new Map();
    for (const name of stripped) counts.set(name, (counts.get(name) ?? 0) + 1);
    for (let i = 0; i < legacyNames.length; i++) {
      const legacy = legacyNames[i];
      entry.legacy.add(legacy);
      if (unifiedLegacy.has(legacy)) continue;
      let action = counts.get(stripped[i]) > 1 ? legacy : stripped[i];
      if (tool === 'mc_tool_catalog' && legacy === 'mc_tool_catalog') action = 'list';
      if (entry.actions.has(action)) throw new Error(`Action collision in ${tool}: ${action}`);
      entry.actions.set(action, {name: action, targets: [legacy]});
      LEGACY_TO_V2.set(legacy, {tool, action});
    }
    for (const internal of spec.internal ?? []) {
      entry.actions.set(internal, {name: internal, targets: [], internal});
    }
  }
}
if (duplicateLegacy.length) throw new Error(`Legacy tools mapped twice: ${[...new Set(duplicateLegacy)].join(', ')}`);

// Apply unified actions after automatic names have been built.
for (const [key, targets] of Object.entries(UNIFIED)) {
  const [tool, action] = key.split('.');
  const entry = TOOL_BY_NAME.get(tool);
  if (!entry) throw new Error(`Unknown unified tool: ${tool}`);
  // Remove the automatically generated actions that are fully subsumed by
  // this unified entry. A unified action never hides an unrelated legacy tool.
  for (const legacy of targets) {
    const old = LEGACY_TO_V2.get(legacy);
    if (!old || old.tool !== tool) continue;
    const oldAction = entry.actions.get(old.action);
    if (oldAction && oldAction.targets.every(t => targets.includes(t))) entry.actions.delete(old.action);
  }
  entry.actions.set(action, {name: action, targets: [...new Set(targets)], unified: true});
  for (const target of targets) LEGACY_TO_V2.set(target, {tool, action});
}

for (const [tool, actions] of Object.entries(BUILTIN)) {
  const entry = TOOL_BY_NAME.get(tool);
  if (!entry) continue;
  for (const name of Object.keys(actions)) if (!entry.actions.has(name)) entry.actions.set(name, {name, targets: [], builtin: true});
}

for (const entry of TOOL_BY_NAME.values()) {
  for (const action of entry.actions.values()) {
    V2_TO_LEGACY.set(`${entry.name}.${action.name}`, action.targets);
  }
}

export const PUBLIC_TOOL_NAMES = [...TOOL_BY_NAME.keys()];
export const LEGACY_COVERAGE = [...LEGACY_TO_V2.entries()].map(([legacy, target]) => ({legacy, ...target}));

export function legacyTargets(tool, action) {
  return V2_TO_LEGACY.get(`${tool}.${action}`) ?? [];
}

export function legacyLookup(legacy) {
  return LEGACY_TO_V2.get(legacy) ?? null;
}

export function toolSpec(tool) {
  return TOOL_BY_NAME.get(tool) ?? null;
}

export function isInternalAction(tool, action) {
  return TOOL_BY_NAME.get(tool)?.actions.get(action)?.internal ?? null;
}

export const INTERNAL_TARGETS = {optimize: 'mc2_animation_optimize', transition: 'mc2_animation_transition', lod: 'mc2_model_lod'};
export function internalTarget(action) {
  return action?.internal ? (INTERNAL_TARGETS[action.internal] ?? null) : null;
}

export function categoryForTool(tool) {
  for (const item of V2_CATEGORIES) if (item.tools.includes(tool)) return item;
  return null;
}

const READ_ACTION_PATTERN = /^(get|list|find|filter|query|inspect|audit|check|analyze|measure|compare|preview|status|context|read|show|report|coverage|workflow|health|export|describe|guide|plan)/;
const ALWAYS_READ = new Set(['mc_tool_catalog', 'mc_workflow', 'mc_context', 'mc_quality_pass', 'mc_review_batch', 'mc_audit_model', 'mc_visual_capabilities']);
const ADVANCED = new Set(['anim_execute_script', 'anim_install_plugin', 'anim_uninstall_plugin', 'studio_risky_eval', 'studio_emulate_clicks', 'studio_fill_dialog', 'studio_trigger_action']);
const FILESYSTEM = new Set(['anim_load_project', 'anim_save_project', 'anim_export_model', 'anim_export_project', 'anim_import_texture', 'craft_save_project',
  'craft_export_model', 'craft_import_texture_png', 'craft_export_texture_png', 'craft_propose_scoped_directory', 'studio_export_model',
  'studio_capture_app_screenshot', 'studio_save_checkpoint', 'mc_ysm_recover', 'mc_ysm_export']);
const EXPORT = new Set(['mc_export_bbmodel', 'mc_export_engine_variants', 'mc_export_collection', 'mc_export_collection', 'mc_craftengine_export',
  'mc_prepare_variants', 'mc_animation_codec', 'anim_export_model', 'anim_export_project', 'craft_export_model', 'craft_export_texture_png',
  'studio_export_model', 'studio_geckolib_export_model', 'studio_geckolib_export_animations', 'studio_geckolib_export_display', 'mc_ysm_export']);
const READ_PREFIX = /^(anim_get_|anim_list_|anim_measure_|anim_check_|anim_analyze_|anim_compare_|anim_audit_|anim_plan_|anim_preview_|anim_which_side|anim_get_orientation|craft_get_|craft_list_|craft_measure_|craft_check_|craft_audit_|craft_analyze_|studio_get_|studio_list_|studio_find_|studio_filter_|studio_geckolib_get_|studio_geckolib_list_|studio_geckolib_validate_model|mc_visual_|mc_inspect_nodes|mc_animation_diagnose|mc_status|mc_context|mc_tool_catalog|mc_get_workflow|mc_workflow_capabilities|mc_engine_profile|mc_modelengine_features|mc_craftengine_profile|mc_quality_pass|mc_review_batch|mc_audit_model)/;
const READ_EXACT = new Set();
for (const name of ['anim_clear_references', 'anim_load_reference', 'anim_zoom_reference', 'anim_get_reference', 'anim_list_references',
  'anim_screenshot', 'anim_screenshot_views', 'anim_set_camera_angle', 'craft_analyze_view_silhouette', 'craft_capture_views',
  'studio_capture_app_screenshot', 'studio_capture_screenshot', 'studio_create_offscreen_view', 'studio_delete_offscreen_view',
  'studio_list_views', 'studio_resize_offscreen_view', 'studio_set_camera_angle', 'studio_animation_timeline', 'studio_list_molang_variables',
  'studio_list_export_formats', 'studio_geckolib_get_format_info', 'studio_geckolib_list_easings', 'studio_geckolib_get_keyframe_easing',
  'studio_geckolib_validate_model', 'studio_list_armatures', 'studio_list_armature_bones', 'studio_get_armature', 'studio_get_armature_bone',
  'studio_get_vertex_weights', 'studio_get_display_transform', 'studio_list_textures', 'studio_get_texture', 'studio_list_materials',
  'studio_get_material_info', 'studio_list_material_instances', 'studio_get_face_material_instances', 'studio_filter_by_material',
  'studio_get_project_info', 'studio_get_selection', 'studio_get_undo_stack', 'studio_find_elements_by_criteria', 'studio_list_outline',
  'studio_list_materials', 'mc_animation_codec', 'mc_preview_animation', 'mc_animation_diagnose', 'mc_visual_capabilities',
  'mc_visual_animation', 'mc_visual_capture', 'mc_visual_compare', 'mc_visual_detail', 'mc_visual_motion_review', 'mc_visual_texture',
  'mc_inspect_nodes', 'mc_get_workflow', 'mc_workflow_capabilities', 'mc_engine_profile', 'mc_modelengine_features', 'mc_craftengine_profile',
  'mc_ysm_inspect', 'mc_ysm_director', 'mc_ysm_fx', 'mc_server_preflight', 'mc_quality_pass', 'mc_review_batch', 'mc_audit_model',
  'anim_plan_model', 'anim_measure_model', 'craft_measure_model', 'anim_check_model', 'anim_check_rig', 'anim_check_sides',
  'anim_audit_complexity', 'anim_analyze_animation', 'anim_compare_reference', 'anim_preview_animation', 'anim_list_animations',
  'anim_list_outliner', 'anim_get_element', 'anim_get_rig', 'anim_list_textures', 'anim_get_texture', 'anim_get_palette',
  'anim_get_guide', 'craft_get_guide', 'anim_get_status', 'anim_get_guide', 'craft_get_guide', 'anim_list_formats', 'anim_list_plugins',
  'craft_list_formats', 'craft_list_animations', 'craft_list_textures', 'craft_list_animations', 'craft_get_guide', 'craft_health',
  'craft_audit_symmetry', 'craft_audit_texture_quality', 'craft_audit_material_set', 'craft_check_model', 'craft_get_project_summary',
  'craft_measure_model', 'anim_measure_model', 'anim_detail_cubes']) {
  if (name !== 'anim_detail_cubes') READ_EXACT.add(name);
}

export function permissionsForLegacy(name, spec) {
  const need = new Set();
  if (ADVANCED.has(name)) need.add('advanced');
  const exportish = EXPORT.has(name) || /(?:^|_)export_/.test(name) || name === 'mc_ysm_recover';
  let readOnly = spec?.annotations?.readOnlyHint === true || ALWAYS_READ.has(name) || READ_EXACT.has(name) || READ_PREFIX.test(name) ||
    (name.startsWith('anim_') && name.includes('_guide')) || (name.startsWith('craft_') && name.includes('_guide'));
  // A handful of names match read prefixes but perform edits or access OS state.
  if (['mc_blockbench_52', 'studio_paint_settings', 'studio_texture_selection', 'studio_texture_layer_management', 'studio_animation_timeline'].includes(name)) readOnly = false;
  if (exportish) {
    if (!readOnly) need.add('export');
    else need.add('export');
    if (!readOnly && FILESYSTEM.has(name)) need.add('filesystem');
    if (name === 'mc_ysm_recover') need.add('filesystem');
    if (need.size) return [...need];
  }
  if (ADVANCED.has(name)) {
    need.add('edit');
    return [...need];
  }
  if (readOnly) {
    need.add('read');
    if (FILESYSTEM.has(name) || name === 'craft_propose_scoped_directory') need.add('filesystem');
    return [...need];
  }
  need.add('edit');
  if (FILESYSTEM.has(name)) need.add('filesystem');
  return [...need];
}

function permissionsForAction(action) {
  if (action.internal) return ['edit'];
  if (!action.targets?.length) return ['read'];
  const needs = new Set();
  for (const target of action.targets) for (const p of permissionsForLegacy(target)) needs.add(p);
  return [...needs];
}

export function hasPermissions(granted, needed) {
  const set = new Set(granted ?? []);
  if (set.has('admin')) return true;
  return needed.every(p => set.has(p));
}

function minimalSchema() {
  return {
    type: 'object',
    properties: {
      action: {type: 'string', description: 'Action name. Discover with mc_tool_catalog(action="actions").'},
      args: {type: 'object', description: 'Action-specific arguments; validated by the selected action.'},
      detail: {type: 'string', enum: DETAIL_LEVELS, default: 'summary', description: 'Response detail: minimal | summary | full | debug.'},
      fields: {type: 'array', items: {type: 'string'}, description: 'Optional fields of data to keep (dot paths).'},
      editor: {type: 'string', description: 'Target editor id when several editors are connected.'},
    },
    required: ['action'],
    additionalProperties: false,
  };
}
const COMMON_SCHEMA = minimalSchema();

// Build the v2 tools/list inventory. `legacyTools` is the authenticated editor
// inventory plus local relay tools. Actions unavailable in this inventory are
// not advertised; this keeps a disconnected or read-only client honest.
export function buildV2Tools(legacyTools, permissions = ['read']) {
  const available = new Map((legacyTools ?? []).map(t => [t.name, t]));
  const builtinAllowed = hasPermissions(permissions, ['read']);
  const tools = [];
  for (const [tool, entry] of TOOL_BY_NAME) {
    const actions = [];
    for (const action of entry.actions.values()) {
      if (BUILTIN[tool]?.[action.name]) {
        if (!builtinAllowed) continue;
        const permission = builtinPermission(tool, action.name);
        if (!hasPermissions(permissions, permission)) continue;
        actions.push({name: action.name, description: BUILTIN[tool][action.name], permission, builtin: true});
        continue;
      }
      if (action.internal) {
        if (!available.has(INTERNAL_TARGETS[action.internal])) continue;
        if (!hasPermissions(permissions, ['edit'])) continue;
        actions.push({name: action.name, description: 'Internal v2 capability.', permission: ['edit'], internal: action.internal});
        continue;
      }
      if (!action.targets?.some(t => available.has(t))) continue;
      if (!hasPermissions(permissions, permissionsForAction(action))) continue;
      actions.push({name: action.name, description: action.unified ? 'Unified entry point; optional args.provider selects provider.' : '',
        permission: permissionsForAction(action)});
    }
    if (!actions.length) continue;
    const readOnly = actions.every(a => a.permission.length === 1 && a.permission[0] === 'read');
    tools.push({
      name: tool,
      description: `${entry.description} (${actions.length} actions; use mc_tool_catalog to list them)`,
      inputSchema: COMMON_SCHEMA,
      annotations: {readOnlyHint: readOnly},
    });
  }
  tools.sort((a, b) => {
    const order = V2_CATEGORIES.flatMap(c => c.tools);
    return order.indexOf(a.name) - order.indexOf(b.name);
  });
  return tools;
}

// Return the action metadata available to a caller. No legacy schemas are
// embedded here; `describe` adds one schema at a time on demand.
export function availableActions(tool, legacyTools, permissions = ['read']) {
  const entry = TOOL_BY_NAME.get(tool);
  if (!entry) return [];
  const available = new Set((legacyTools ?? []).map(t => t.name));
  const out = [];
  for (const action of entry.actions.values()) {
    if (BUILTIN[tool]?.[action.name]) {
      const permission = builtinPermission(tool, action.name);
      if (hasPermissions(permissions, ['read']) && hasPermissions(permissions, permission))
        out.push({name: action.name, description: BUILTIN[tool][action.name], permission, builtin: true});
      continue;
    }
    if (action.internal) {
      if (!available.has(INTERNAL_TARGETS[action.internal])) continue;
      if (hasPermissions(permissions, ['edit'])) out.push({name: action.name, description: 'Internal v2 capability.', permission: ['edit'], internal: action.internal});
      continue;
    }
    if (!action.targets?.some(t => available.has(t))) continue;
    if (!hasPermissions(permissions, permissionsForAction(action))) continue;
    out.push({name: action.name, description: action.unified ? 'Unified entry point; args.provider selects the implementation.' : '',
      permission: permissionsForAction(action), targets: action.targets});
  }
  return out;
}

// Choose the legacy target for an action. A unified action must match exactly
// one target's schema; args.provider short-circuits the selection.
export function chooseTarget(action, args, legacyTools) {
  const available = new Map((legacyTools ?? []).map(t => [t.name, t]));
  const candidates = action.targets ?? [];
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  const provider = args?.provider;
  let list = candidates;
  if (typeof provider === 'string' && provider) {
    const wanted = provider.toLowerCase();
    const prefix = {mc: 'mc_', anim: 'anim_', craft: 'craft_', studio: 'studio_'}[wanted] ?? `${wanted}_`;
    list = candidates.filter(t => t.startsWith(prefix));
    if (!list.length) return null;
  }
  const fits = name => {
    const t = available.get(name);
    if (!t) return false;
    const schema = t.inputSchema ?? {};
    const props = schema.properties ?? {};
    const a = {...(args ?? {})};
    delete a.provider;
    if (schema.additionalProperties === false) for (const key of Object.keys(a)) if (!Object.hasOwn(props, key)) return false;
    for (const key of schema.required ?? []) if (!Object.hasOwn(a, key)) return false;
    return true;
  };
  const matched = list.find(fits) ?? list.find(name => available.has(name));
  if (!matched) return null;
  if (!fits(matched)) return null;
  return matched;
}

export function actionMeta(tool, action) {
  return TOOL_BY_NAME.get(tool)?.actions.get(action) ?? null;
}

export function builtinTicket(tool, action) {
  return Boolean(BUILTIN[tool]?.[action]);
}

export function isReadOnlyAction(action) {
  const p = permissionsForAction(action);
  return p.length === 1 && p[0] === 'read';
}

// ---- Response envelope ---------------------------------------------------

const ZERO_CHANGES = () => ({created: 0, updated: 0, deleted: 0});
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const num = v => Number.isFinite(v) ? v : 0;

export function extractChanges(data) {
  const c = ZERO_CHANGES();
  if (!isObj(data)) return c;
  const source = isObj(data.changes) ? data.changes : isObj(data.stats) ? data.stats : data;
  c.created = Math.max(0, num(source.created ?? source.added ?? source.counts?.created));
  c.updated = Math.max(0, num(source.updated ?? source.changed ?? source.counts?.updated));
  c.deleted = Math.max(0, num(source.deleted ?? source.removed ?? source.counts?.deleted));
  return c;
}

export function pruneResourceStrings(value, depth = 0) {
  if (depth > 12) return value;
  if (typeof value === 'string') {
    if (value.length > 2048 && value.startsWith('data:')) {
      const comma = value.indexOf(',');
      return {_resource: true, mime: value.slice(5, Math.max(5, comma)).split(';')[0] || 'application/octet-stream', chars: value.length};
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(v => pruneResourceStrings(v, depth + 1));
  if (isObj(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = pruneResourceStrings(v, depth + 1);
    return out;
  }
  return value;
}

const RAW_MODEL_KEYS = new Set(['model', 'raw_model', 'elements', 'outliner', 'animations']);
function shortString(value) { return value.length > 220 ? value.slice(0, 217) + '...' : value; }

// Summary is deliberately a lossy projection: primitives, ids and counters
// survive, while deep detail, long arrays and raw model trees become compact
// omitted markers. Callers request detail:"full" or fields when they need the
// original values. This is the main response-token saving for normal calls.
function summarizeValue(value, depth = 0, key = '') {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.startsWith('data:') && value.length > 2048 ? pruneResourceStrings(value) : shortString(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return [];
    if (value.length <= 3) return value.map(item => summarizeValue(item, depth + 1));
    if (value.length <= 6 && value.every(item => item === null || typeof item !== 'object')) return value.map(item => summarizeValue(item, depth + 1));
    return {_omitted: true, type: 'array', length: value.length, sample: value.slice(0, 1).map(item => summarizeValue(item, depth + 1)), hint: 'detail:"full" for all rows'};
  }
  if (!isObj(value)) return value;
  const entries = Object.entries(value);
  if (RAW_MODEL_KEYS.has(key) && (Array.isArray(value) ? value.length : entries.length) > 3) {
    return {_omitted: true, type: 'project_payload', keys: entries.length, hint: 'detail:"full" or include_model:true'};
  }
  const budget = depth === 0 ? 24 : depth === 1 ? 12 : 6;
  const out = {};
  let kept = 0;
  for (const [childKey, child] of entries) {
    if (kept >= budget) break;
    if (depth >= 2) {
      if (child === null || typeof child !== 'object') { out[childKey] = summarizeValue(child, depth + 1); kept++; continue; }
      if (Array.isArray(child) && child.length <= 4 && child.every(v => v === null || typeof v !== 'object')) { out[childKey] = child.map(v => summarizeValue(v, depth + 1)); kept++; continue; }
      if (isObj(child)) {
        const scalars = {};
        for (const [k, v] of Object.entries(child)) {
          if (v === null || typeof v !== 'object') scalars[k] = summarizeValue(v, depth + 1);
          if (Object.keys(scalars).length >= 4) break;
        }
        if (!Object.keys(child).length || Object.keys(scalars).length) { out[childKey] = scalars; kept++; }
      }
      continue;
    }
    if (Array.isArray(child) && child.length > 6) {
      out[childKey] = {_omitted: true, type: 'array', length: child.length, sample: child.slice(0, 1).map(item => summarizeValue(item, depth + 1)), hint: 'detail:"full"'};
    } else out[childKey] = summarizeValue(child, depth + 1, childKey);
    kept++;
  }
  if (kept < entries.length) out._omitted = entries.length - kept;
  return out;
}

function minimizeData(data) {
  if (!isObj(data)) return typeof data === 'string' ? data.slice(0, 300) : data;
  const out = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === null || typeof value === 'number' || typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'string' && value.length <= 300) out[key] = value;
    else if (Array.isArray(value) && value.length <= 20 && value.every(v => v === null || ['string', 'number', 'boolean'].includes(typeof v))) out[key] = value;
    else if (isObj(value) && ['counts', 'summary', 'status', 'changes', 'verification'].includes(key)) out[key] = value;
  }
  return out;
}

export function selectFields(data, fields) {
  if (!Array.isArray(fields) || !fields.length || !isObj(data)) return data;
  const out = {};
  const readPath = (obj, parts) => {
    let cur = obj;
    for (const part of parts) {
      if (cur == null || typeof cur !== 'object' || !Object.hasOwn(cur, part)) return {found: false};
      cur = cur[part];
    }
    return {found: true, value: cur};
  };
  // Ancestor requests subsume descendants, independent of input order.
  const requested = new Set(fields);
  for (const field of requested) {
    if (typeof field !== 'string' || !field || field.length > 160) continue;
    const parts = field.split('.');
    if (parts.some((part, i) => !part || ['__proto__', 'constructor', 'prototype'].includes(part) ||
      (i > 0 && requested.has(parts.slice(0, i).join('.'))))) continue;
    const hit = readPath(data, parts);
    if (!hit.found) continue;
    let cur = out;
    for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]] ??= {};
    cur[parts.at(-1)] = hit.value;
  }
  return out;
}

const NEXT = {
  'mc_project_create': ['mc_model_create', 'mc_project_save'],
  'mc_model_create': ['mc_validate_project', 'mc_project_save'],
  'mc_model_edit': ['mc_validate_project'],
  'mc_model_batch': ['mc_validate_project'],
  'mc_bone_create': ['mc_animation_create', 'mc_validate_project'],
  'mc_animation_create': ['mc_animation_preview', 'mc_review_animation'],
  'mc_animation_generate': ['mc_animation_preview', 'mc_review_animation'],
  'mc_quality_pass': ['mc_model_optimize'],
  'mc_validate_project': ['mc_model_optimize', 'mc_export_model'],
};

export function nextSuggestions(tool, ok = true) {
  if (!ok) return [];
  return NEXT[tool] ?? [];
}

function resultErrorCode(text) {
  if (/queue full/i.test(text)) return 'QUEUE_FULL';
  if (/timed out|timeout|request expired before execution/i.test(text)) return 'EDITOR_TIMEOUT';
  if (/unresponsive/i.test(text)) return 'EDITOR_UNRESPONSIVE';
  if (/disconnected|not connected/i.test(text)) return 'EDITOR_DISCONNECTED';
  if (/permission|denied|forbidden/i.test(text)) return 'PERMISSION_DENIED';
  if (/version mismatch|incompatible/i.test(text)) return 'VERSION_MISMATCH';
  if (/unknown tool/i.test(text)) return 'ACTION_UNAVAILABLE';
  if (/cancel/i.test(text)) return 'CANCELLED';
  return 'ACTION_FAILED';
}

// Convert a legacy MCP ToolResult into the v2 envelope. `applyDetail` is
// applied before conversion; image/other content is preserved after the text
// envelope when present.
export function legacyToEnvelope(result, {tool, action, detail = 'summary', fields, durationMs, target, extraWarnings = []} = {}) {
  if (!result || !Array.isArray(result.content)) {
    return {ok: false, code: 'INVALID_EDITOR_RESPONSE', data: null, runtimeVerified: false};
  }
  const textPart = result.content.find(c => c.type === 'text');
  let parsed;
  if (textPart) {
    try { parsed = JSON.parse(textPart.text); } catch { parsed = textPart.text; }
  } else parsed = null;
  const isError = result.isError === true;
  const message = typeof parsed === 'string' ? parsed : parsed?.message ?? parsed?.error ?? textPart?.text ?? 'Editor call failed';
  if (isError) {
    const env = {ok: false, code: result.code ?? resultErrorCode(String(message)),
      data: typeof parsed === 'object' && parsed !== null ? parsed : {message: String(message)}, runtimeVerified: false};
    if (extraWarnings.length) env.warnings = [...extraWarnings];
    if (durationMs !== undefined && detail === 'debug') env.debug = {tool, action, target, durationMs};
    return env;
  }
  let data = parsed ?? null;
  // parsed is private to this response; lift metadata without serializing
  // the entire model a second time. Nested values are treated as immutable.
  if (isObj(data)) data = {...data};
  const legacyWarnings = isObj(parsed) && Array.isArray(parsed.warnings) ? parsed.warnings.slice(0, 8) : [];
  const legacyNext = isObj(parsed)
    ? (Array.isArray(parsed.next) ? parsed.next : Array.isArray(parsed.nextSteps) ? parsed.nextSteps : [])
      .filter(item => typeof item === 'string').slice(0, 4) : [];
  if (isObj(data)) {
    // Avoid repeating envelope fields on both the outer and inner object.
    delete data.ok; delete data.runtimeVerified; delete data.warnings; delete data.next; delete data.nextSteps;
  }
  // Project before truncation so e.g. elements.4095.uuid is still visible.
  // Summarize only the returned sample, not every cube/texture being omitted.
  // A successful brief quality audit can contain many repeated empty counters.
  // Collapse only known empty metric buckets. Never hide a finding or affect full/fields.
  if (detail === 'summary' && !fields?.length && target === 'mc_quality_pass' && data?.brief === true) {
    const clean = value => isObj(value) && value.total === 0 && isObj(value.counts) &&
      !Object.keys(value.counts).length && Object.keys(value).length === 2;
    for (const section of [data.geometry, data.after?.engine]) {
      if (!isObj(section)) continue;
      for (const key of ['errors', 'warnings', 'shape', 'uv']) {
        if (clean(section[key])) section[key] = {total:0};
      }
    }
    if (isObj(data.after?.motion) && isObj(data.after.motion.counts) && !Object.keys(data.after.motion.counts).length)
      delete data.after.motion.counts;
  }
  if (fields?.length) data = selectFields(data, fields);
  if (detail === 'summary' || detail === 'debug') data = summarizeValue(data, 0);
  else if (detail === 'minimal') data = pruneResourceStrings(
    fields?.length || Array.isArray(data) ? summarizeValue(data, 0) : minimizeData(data));
  const env = {ok: true, code: 'OK', data};
  const changes = extractChanges(parsed);
  if (changes.created || changes.updated || changes.deleted) env.changes = changes;
  const warnings = [...extraWarnings, ...legacyWarnings];
  if (warnings.length) env.warnings = warnings;
  env.runtimeVerified = false;
  const next = [...new Set([...nextSuggestions(tool, true), ...legacyNext])].slice(0, 4);
  if (next.length && detail !== 'minimal') {
    const suggestions = fields?.length && detail === 'summary' ? legacyNext : next;
    if (suggestions.length) env.next = suggestions;
  }
  if (detail === 'full' || detail === 'debug') {
    if (isObj(parsed) && parsed.verification && isObj(parsed.verification)) env.verification = parsed.verification;
  }
  if (detail === 'debug') env.debug = {tool, action, target, durationMs, apiVersion: API_VERSION};
  return env;
}

export function failureEnvelope(code, message, {data = null, warnings = [], tool, action, detail = 'summary'} = {}) {
  const env = {ok: false, code, data: data ?? {message}, runtimeVerified: false};
  if (warnings.length) env.warnings = warnings;
  return env;
}

export function mcpResult(env, extraContent = []) {
  return env.ok === false
    ? {isError: true, content: [{type: 'text', text: JSON.stringify(env)}, ...extraContent]}
    : {content: [{type: 'text', text: JSON.stringify(env)}, ...extraContent]};
}

// Export internals for coverage tests and the generated mapping document.
export function v2MapRows() {
  const rows = [];
  for (const [tool, entry] of TOOL_BY_NAME) {
    for (const action of entry.actions.values()) {
      rows.push({tool, action: action.name, category: categoryForTool(tool)?.id ?? null,
        legacy: action.targets ?? [], internal: action.internal ?? null,
        permissions: BUILTIN[tool]?.[action.name] ? builtinPermission(tool, action.name) : permissionsForAction(action)});
    }
  }
  return rows;
}

export const V2_INPUT_SCHEMA = COMMON_SCHEMA;
