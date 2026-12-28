import {toolSummary} from './locale.mjs';
// One canonical action table for discovery, validation and dispatch.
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

const BUILTIN = {
  'mc_status': {status: '状态诊断（连接、版本、协议、编辑器和权限）'},
  'mc_workflow': {pipeline: '一次调用顺序编排多个 v2 工具步骤（每步独立鉴权；仅编排，不是跨工具事务）。'},
  'mc_tool_catalog': {list: '列出公开工具', actions: '列出某工具的动作', describe: '读取工具或动作的参数说明', coverage: '覆盖统计'},
  'mc_server_package': {package: '从当前编辑器导出生成交接 manifest/SHA-256，可选 profile.adapt、fx 粒子与音效、combat 技能表、scene 剧情时间轴和 pack 预检（不写文件，不连接服务器）。'},
  'mc_server_validate': {validate: '校验交接 manifest、模型哈希、fx 触发时点和预算、combat、scene 与内存 pack 资源引用（纯离线）。'},
  'mc_server_feedback': {feedback: '解析隔离观察，或用 sync 比对 2–4 端；另传 reference 核原始动作（离线）。'},
};
const BUILTIN_PERMISSIONS = {
  'mc_workflow.pipeline': [],
  'mc_server_package.package': ['read', 'export'],
};
const builtinPermission = (tool, action) => BUILTIN_PERMISSIONS[`${tool}.${action}`] ?? ['read'];

// Strings are private editor operations. Multiple adapters share one public action.
export const INTERNAL_TARGETS = {molang: 'mc2_molang', optimize: 'mc2_animation_optimize', transition: 'mc2_animation_transition', lod: 'mc2_model_lod', repair: 'mc2_model_repair'};
const TASKS = {
  mc_status: {description: '连接、工程和运行状态诊断；版本不匹配、失联和权限拒绝会返回明确代码。', routes: {
    status: [],
    editor: 'mc_status',
    get_status: 'anim_get_status',
    context: 'mc_context',
    get_project_info: 'studio_get_project_info',
    get_undo_stack: 'studio_get_undo_stack',
  }},
  mc_tool_catalog: {description: '按分类发现公开工具和动作，按需读取动作参数说明。', routes: {
    list: [],
    actions: [],
    describe: [],
    coverage: [],
  }},
  mc_workflow: {description: '制作流程、指南、Blockbench 能力和目标引擎能力资料（只读）。', routes: {
    get_workflow: 'mc_get_workflow',
    workflow_capabilities: 'mc_workflow_capabilities',
    visual_capabilities: 'mc_visual_capabilities',
    engine_profile: 'mc_engine_profile',
    modelengine_features: 'mc_modelengine_features',
    craftengine_profile: 'mc_craftengine_profile',
    list_export_formats: 'studio_list_export_formats',
    list_plugins: 'anim_list_plugins',
    geckolib_get_format_info: 'studio_geckolib_get_format_info',
    geckolib_list_easings: 'studio_geckolib_list_easings',
    list_molang_variables: 'studio_list_molang_variables',
    pipeline: [],
    guide: ['anim_get_guide', 'craft_get_guide'],
    formats: ['anim_list_formats', 'craft_list_formats'],
  }},
  mc_diagnose: {description: '节点、动画、Blockbench 5.2 原生能力与工程健康诊断。', routes: {
    inspect_nodes: 'mc_inspect_nodes',
    blockbench_52: 'mc_blockbench_52',
    health: 'craft_health',
    animation_diagnose: 'mc_animation_diagnose',
  }},
  mc_project_create: {description: '创建新工程；统一 create 入口，可通过 args.provider 选择 mc/anim/craft/studio 实现。', routes: {
    create: ['mc_create_project', 'anim_new_project', 'craft_create_project', 'studio_create_project'],
  }},
  mc_project_open: {description: '打开或关闭工程；不会静默覆盖当前工程。', routes: {
    load_project: 'anim_load_project',
    close_project: 'anim_close_project',
  }},
  mc_project_save: {description: '保存工程、保存检查点以及撤销/重做。写文件动作需要 filesystem 权限。', routes: {
    save_checkpoint: 'studio_save_checkpoint',
    undo: 'studio_undo',
    redo: 'studio_redo',
    save: ['anim_save_project', 'craft_save_project'],
  }},
  mc_project_manage: {description: '工程信息、元数据、集合、作用域目录和工程级配置。', routes: {
    get_project_summary: 'craft_get_project_summary',
    collection: 'mc_collection',
    propose_scoped_directory: 'craft_propose_scoped_directory',
    geckolib_set_project_settings: 'studio_geckolib_set_project_settings',
    variable_placeholders: 'studio_variable_placeholders',
    set_project_meta: ['anim_set_project_meta', 'craft_set_project_meta'],
  }},
  mc_project_admin: {description: '高级管理操作：脚本、UI 触发和插件管理；默认不向普通客户端开放。', routes: {
    execute_script: 'anim_execute_script',
    install_plugin: 'anim_install_plugin',
    uninstall_plugin: 'anim_uninstall_plugin',
    emulate_clicks: 'studio_emulate_clicks',
    fill_dialog: 'studio_fill_dialog',
    trigger_action: 'studio_trigger_action',
    risky_eval: 'studio_risky_eval',
  }},
  mc_model_create: {description: '创建方块、网格、基础几何体、组、绑定盒和挂点；批量创建优先用 mc_model_batch。', routes: {
    add_cubes: 'anim_add_cubes',
    add_flare: 'anim_add_flare',
    add_gear: 'anim_add_gear',
    add_groups: 'anim_add_groups',
    add_hair: 'anim_add_hair',
    add_hollow_volume: 'anim_add_hollow_volume',
    add_meshes: 'anim_add_meshes',
    add_pipe: 'anim_add_pipe',
    add_plane: 'anim_add_plane',
    add_wing: 'anim_add_wing',
    extrude_chain: 'anim_extrude_chain',
    voxelize_matrix: 'anim_voxelize_matrix',
    bounding_box: 'mc_bounding_box',
    convert_hitbox: 'mc_convert_hitbox',
    control_node: 'mc_control_node',
    create_mesh_face: 'studio_create_mesh_face',
    create_polyhedron: 'studio_create_polyhedron',
    create_sphere: 'studio_create_sphere',
    cube: ['studio_place_cube', 'anim_add_cube'],
    group: ['studio_add_group', 'anim_add_group'],
    mesh: ['studio_place_mesh', 'anim_add_mesh'],
    cylinder: ['studio_create_cylinder', 'anim_add_cylinder'],
  }},
  mc_model_edit: {description: '修改或删除已有几何对象，移动、旋转、缩放、重命名、镜像和翻转。', routes: {
    edit_element: 'anim_edit_element',
    mirror_element: 'anim_mirror_element',
    transform_elements: 'craft_transform_elements',
    update_elements: 'craft_update_elements',
    flip_in_place: 'studio_flip_in_place',
    modify_cube: 'studio_modify_cube',
    rename_element: 'studio_rename_element',
    remove: ['studio_remove_element', 'anim_delete_element'],
  }},
  mc_model_batch: {description: '批量生成、复制、几何补丁和事务建模；mc_build_batch 默认只预检，commit:true 才写入。', routes: {
    generate_array: 'anim_generate_array',
    build_batch: 'mc_build_batch',
    apply_geometry_batch: 'craft_apply_geometry_batch',
    array_cubes: 'craft_array_cubes',
    duplicate_hierarchy: 'craft_duplicate_hierarchy',
    mirror_elements: 'craft_mirror_elements',
    radial_array_cubes: 'craft_radial_array_cubes',
    duplicate_element: 'studio_duplicate_element',
  }},
  mc_model_query: {description: '查询元素、轮廓、选择和筛选结果（只读）。', routes: {
    get_element: 'anim_get_element',
    get_elements: 'craft_get_elements',
    find_elements_by_criteria: 'studio_find_elements_by_criteria',
    get_selection: 'studio_get_selection',
    outline: ['studio_list_outline', 'anim_list_outliner'],
  }},
  mc_model_mesh: {description: '网格专用操作：挤出、细分、切割、环切、合并顶点和面选择。', routes: {
    delete_mesh_elements: 'studio_delete_mesh_elements',
    extrude_mesh: 'studio_extrude_mesh',
    knife_tool: 'studio_knife_tool',
    loop_cut_mesh: 'studio_loop_cut_mesh',
    merge_mesh_vertices: 'studio_merge_mesh_vertices',
    move_mesh_vertices: 'studio_move_mesh_vertices',
    select_all_of_type: 'studio_select_all_of_type',
    select_mesh_elements: 'studio_select_mesh_elements',
    subdivide_mesh: 'studio_subdivide_mesh',
  }},
  mc_model_optimize: {description: '模型优化与修复。repair 的 refine 可在新标签精修圆角、自动分段绑定 rig、烘焙 cloth、整理 UV、合并重复纹理并批量修复动画穿模 repairs。', routes: {
    audit_complexity: 'anim_audit_complexity',
    bevel_cubes: 'anim_bevel_cubes',
    fix_z_fighting: 'anim_fix_z_fighting',
    lod: {'internal': 'lod'},
    repair: {'internal': 'repair'},
  }},
  mc_model_measure: {description: '测量模型或子树包围盒、尺寸、中心、数量和比例（只读）。', routes: {
    measure: ['craft_measure_model', 'anim_measure_model'],
  }},
  mc_model_plan: {description: '根据目标生成立体模型规划（只读指南性质）。', routes: {
    plan_model: 'anim_plan_model',
  }},
  mc_texture_create: {description: '创建、调整参数、删除和生成调色板/贴图；导入素材见 mc_import_asset。', routes: {
    create_textures: 'anim_create_textures',
    create_vfx_texture: 'anim_create_vfx_texture',
    make_palette: 'anim_make_palette',
    ensure_texture: 'craft_ensure_texture',
    delete_texture: 'studio_delete_texture',
    texture_workflow: 'mc_texture_workflow',
    create: ['studio_create_texture', 'anim_create_texture'],
  }},
  mc_texture_apply: {description: '把已有纹理应用到元素/面，或激活纹理。', routes: {
    activate_texture: 'studio_activate_texture',
    apply: ['studio_apply_texture', 'anim_apply_texture', 'craft_assign_texture'],
  }},
  mc_texture_paint: {description: '像素、形状、填充、渐变、画笔、图层和选区等绘制操作。', routes: {
    detail_cubes: 'anim_detail_cubes',
    paint_face: 'anim_paint_face',
    paint_faces: 'anim_paint_faces',
    paint_texture: 'anim_paint_texture',
    copy_face_pixels: 'craft_copy_face_pixels',
    edit_texture_pixels: 'craft_edit_texture_pixels',
    flood_fill_texture: 'craft_flood_fill_texture',
    paint_face_feature: 'craft_paint_face_feature',
    paint_face_features: 'craft_paint_face_features',
    paint_face_grid: 'craft_paint_face_grid',
    paint_pixel_batch: 'craft_paint_pixel_batch',
    replace_texture_color: 'craft_replace_texture_color',
    shade_model_base: 'craft_shade_model_base',
    color_picker_tool: 'studio_color_picker_tool',
    copy_brush_tool: 'studio_copy_brush_tool',
    create_brush_preset: 'studio_create_brush_preset',
    draw_shape_tool: 'studio_draw_shape_tool',
    eraser_tool: 'studio_eraser_tool',
    gradient_tool: 'studio_gradient_tool',
    load_brush_preset: 'studio_load_brush_preset',
    paint_fill_tool: 'studio_paint_fill_tool',
    paint_settings: 'studio_paint_settings',
    paint_with_brush: 'studio_paint_with_brush',
    texture_layer_management: 'studio_texture_layer_management',
    texture_selection: 'studio_texture_selection',
    resize: ['craft_resize_texture', 'anim_resize_texture'],
  }},
  mc_texture_query: {description: '查询纹理、像素区域、调色板、UV 布局和修订版本（只读）。', routes: {
    get_palette: 'anim_get_palette',
    analyze_texture_palette: 'craft_analyze_texture_palette',
    get_face_grid: 'craft_get_face_grid',
    get_texture_region: 'craft_get_texture_region',
    get_texture_revision: 'craft_get_texture_revision',
    get_uv_layout: 'craft_get_uv_layout',
    get_uv_map: 'craft_get_uv_map',
    list: ['studio_list_textures', 'craft_list_textures', 'anim_list_textures'],
    get: ['studio_get_texture', 'craft_get_texture', 'anim_get_texture'],
  }},
  mc_uv_edit: {description: '设置或变换面/网格 UV。', routes: {
    set_cube_uv: 'anim_set_cube_uv',
    set_face_uv: 'craft_set_face_uv',
    transform_texture_region: 'craft_transform_texture_region',
    transform_uv_islands: 'craft_transform_uv_islands',
    rotate_mesh_uv: 'studio_rotate_mesh_uv',
    set_mesh_uv: 'studio_set_mesh_uv',
  }},
  mc_uv_optimize: {description: '自动排布、打包和修复 UV，减少重叠与浪费。', routes: {
    pack_uv: 'anim_pack_uv',
    auto_uv_cubes: 'craft_auto_uv_cubes',
    pack_box_uv: 'craft_pack_box_uv',
    auto_uv_mesh: 'studio_auto_uv_mesh',
  }},
  mc_bone_create: {description: '创建骨骼、骨架、肢体和骨架绑定。', routes: {
    create_rig: 'anim_create_rig',
    create_limb: 'craft_create_limb',
    add_armature: 'studio_add_armature',
    add_armature_bone: 'studio_add_armature_bone',
    bone_rigging: 'studio_bone_rigging',
  }},
  mc_bone_edit: {description: '修改、重命名、重挂父级、删除骨骼和设置骨骼行为标签。', routes: {
    reparent_bone: 'mc_reparent_bone',
    set_bone_behavior: 'mc_set_bone_behavior',
    remove_armature: 'studio_remove_armature',
    remove_armature_bone: 'studio_remove_armature_bone',
    select_armature_bones: 'studio_select_armature_bones',
    update_armature: 'studio_update_armature',
    update_armature_bone: 'studio_update_armature_bone',
    update_armature_bones_batch: 'studio_update_armature_bones_batch',
  }},
  mc_bone_bind: {description: '顶点权重、蒙皮、IK 控制器等骨骼绑定操作。', routes: {
    clear_vertex_weights: 'studio_clear_vertex_weights',
    set_ik_controller: 'studio_set_ik_controller',
    set_vertex_weight: 'studio_set_vertex_weight',
    set_vertex_weights_batch: 'studio_set_vertex_weights_batch',
  }},
  mc_bone_query: {description: '查询骨架、骨骼、权重、左右侧和绑定质量（只读）。', routes: {
    check_rig: 'anim_check_rig',
    check_sides: 'anim_check_sides',
    get_orientation: 'anim_get_orientation',
    get_rig: 'anim_get_rig',
    which_side: 'anim_which_side',
    get_armature: 'studio_get_armature',
    get_armature_bone: 'studio_get_armature_bone',
    get_vertex_weights: 'studio_get_vertex_weights',
    list_armature_bones: 'studio_list_armature_bones',
    list_armatures: 'studio_list_armatures',
  }},
  mc_rig_scaffold: {description: '高层角色设计/搭骨架：mc_studio、模板生物、自定义骨架和比例生成。', routes: {
    scaffold_biped: 'craft_scaffold_biped',
    design_creature: 'mc_design_creature',
    make_creature: 'mc_make_creature',
    scaffold_creature: 'mc_scaffold_creature',
    studio: 'mc_studio',
    studio_edit: 'mc_studio_edit',
    studio_pack: 'mc_studio_pack',
    studio_reference: 'mc_studio_reference',
  }},
  mc_animation_create: {description: '创建动画片段和关键帧，支持批量关键帧与脚本化关键帧。', routes: {
    add_keyframe: 'anim_add_keyframe',
    add_keyframes: 'anim_add_keyframes',
    upsert_animation: 'craft_upsert_animation',
    create_animation_set: 'mc_create_animation_set',
    script_keyframes: 'mc_script_keyframes',
    manage_keyframes: 'studio_manage_keyframes',
    create: ['studio_create_animation', 'anim_create_animation'],
  }},
  mc_animation_edit: {description: '编辑已有动画关键帧、时间轴、曲线/缓动、复制粘贴和删除。', routes: {
    animation_copy_paste: 'studio_animation_copy_paste',
    animation_graph_editor: 'studio_animation_graph_editor',
    animation_timeline: 'studio_animation_timeline',
    batch_keyframe_operations: 'studio_batch_keyframe_operations',
    geckolib_reverse_keyframe_easing: 'studio_geckolib_reverse_keyframe_easing',
    geckolib_set_keyframe_easing: 'studio_geckolib_set_keyframe_easing',
    remove: ['anim_remove_animation', 'craft_delete_animation'],
  }},
  mc_animation_query: {description: '查询动画列表、关键帧、缓动、Molang 变量和动画代码（只读）。', routes: {
    geckolib_get_keyframe_easing: 'studio_geckolib_get_keyframe_easing',
    list: ['craft_list_animations', 'anim_list_animations'],
  }},
  mc_animation_preview: {description: '预览/采样动画姿势，返回受控数量的视图或数值结果。', routes: {
    visual_animation: 'mc_visual_animation',
    preview: ['mc_preview_animation', 'anim_preview_animation'],
  }},
  mc_animation_generate: {description: 'MoLang 动态动画生成/模拟/烘焙（molang），自动生成步态/机械运动、跟随运动和帧动画草稿；不自动宣称游戏内通过。', routes: {
    animate_mechanism: 'anim_animate_mechanism',
    generate_animation: 'anim_generate_animation',
    animation_chain: 'mc_animation_chain',
    molang: {internal:'molang'},
  }},
  mc_animation_retarget: {description: '关键帧整体平移/缩放/镜像和骨骼动画复制到另一侧。', routes: {
    mirror_animating: 'mc_mirror_animating',
    mirror_animation: 'mc_mirror_animation',
    transform_keyframes: 'mc_transform_keyframes',
    transform_animation_keys: 'craft_transform_animation_keys',
  }},
  mc_animation_optimize: {description: '关键帧压缩、循环平滑和运动范围检查（新增内部能力，输出为诊断/可审阅结果）。', routes: {
    optimize: {'internal': 'optimize'},
  }},
  mc_animation_transition: {description: '自动生成或检查片段间过渡，支持循环衔接和次级运动参数。', routes: {
    transition: {'internal': 'transition'},
  }},
  mc_material_pbr: {description: 'PBR 材质、通道、纹理组和材质配置管理。', routes: {
    configure_material: 'studio_configure_material',
    create_pbr_material: 'studio_create_pbr_material',
    get_material_info: 'studio_get_material_info',
    list_materials: 'studio_list_materials',
    save_material_config: 'studio_save_material_config',
    add_texture_group: 'studio_add_texture_group',
    assign_texture_channel: 'studio_assign_texture_channel',
  }},
  mc_material_assign: {description: '材质实例分配、清理和查询。', routes: {
    bulk_set_material_instances: 'studio_bulk_set_material_instances',
    clear_material_instances: 'studio_clear_material_instances',
    filter_by_material: 'studio_filter_by_material',
    get_face_material_instances: 'studio_get_face_material_instances',
    list_material_instances: 'studio_list_material_instances',
    set_face_material_instance: 'studio_set_face_material_instance',
  }},
  mc_display_edit: {description: 'Java 展示设置、显示模式和渲染模式。', routes: {
    enter_display_mode: 'studio_enter_display_mode',
    get_display_transform: 'studio_get_display_transform',
    set_display_transform: 'studio_set_display_transform',
  }},
  mc_effect_manage: {description: '发光/叠加等渲染模式以及材质通道集合的创建与审计。', routes: {
    set_texture_render_mode: 'anim_set_texture_render_mode',
    ensure_material_set: 'craft_ensure_material_set',
    audit_material_set: 'craft_audit_material_set',
  }},
  mc_import_model: {description: '导入 BBMODEL、OptiFine CEM 或 Bedrock geo JSON 为新工程/新内容。', routes: {
    import_bbmodel: 'mc_import_bbmodel',
    import_cem: 'mc_import_cem',
    from_geo_json: 'studio_from_geo_json',
  }},
  mc_import_asset: {description: '导入贴图或材质纹理集到当前工程；不会执行外部路径。', routes: {
    import_texture: 'anim_import_texture',
    import_texture_png: 'craft_import_texture_png',
    import_texture_set: 'studio_import_texture_set',
  }},
  mc_export_model: {description: '导出 BBMODEL、引擎变体、集合、GeckoLib 模型和工程原生格式。', routes: {
    export_project: 'anim_export_project',
    export_bbmodel: 'mc_export_bbmodel',
    export_collection: 'mc_export_collection',
    export_engine_variants: 'mc_export_engine_variants',
    geckolib_export_model: 'studio_geckolib_export_model',
    geckolib_export_display: 'studio_geckolib_export_display',
    export: ['studio_export_model', 'craft_export_model', 'anim_export_model'],
  }},
  mc_export_animation: {description: '导出 GeckoLib 动画并编译动画代码。', routes: {
    geckolib_export_animations: 'studio_geckolib_export_animations',
    animation_codec: 'mc_animation_codec',
  }},
  mc_export_pack: {description: 'CraftEngine 资源包、打包计划和引擎导出准备；prepare_variants 可传 jobs 批量双导出。', routes: {
    craftengine_export: 'mc_craftengine_export',
    craftengine_pack_plan: 'mc_craftengine_pack_plan',
    prepare_variants: 'mc_prepare_variants',
  }},
  mc_export_texture: {description: '导出原始分辨率纹理 PNG。', routes: {
    export_texture_png: 'craft_export_texture_png',
  }},
  mc_ysm_inspect: {description: '离线识别 YSM 容器/格式，不启动游戏、不修改编辑器。', routes: {
    ysm_inspect: 'mc_ysm_inspect',
  }},
  mc_ysm_convert: {description: '一键恢复 YSM 为 BBMODEL、导出/批量转换并返回显式损失报告；不宣称无损。', routes: {
    ysm_recover: 'mc_ysm_recover',
    ysm_export: 'mc_ysm_export',
  }},
  mc_ysm_preview: {description: '离线检查 YSM 控制器、动作、特效与时序采样，不执行来源脚本。', routes: {
    ysm_director: 'mc_ysm_director',
    ysm_fx: 'mc_ysm_fx',
  }},
  mc_validate_project: {description: '整模质检、兼容性审计、双引擎预检和 GeckoLib 校验；默认不返回整份模型。', routes: {
    quality_pass: 'mc_quality_pass',
    review_batch: 'mc_review_batch',
    audit_model: 'mc_audit_model',
    geckolib_validate_model: 'studio_geckolib_validate_model',
  }},
  mc_review_model: {description: '检查模型重叠、对称性、阶梯感、UV/贴图质量等（只读）。', routes: {
    inspect_model: 'anim_inspect_model',
    audit_symmetry: 'craft_audit_symmetry',
    audit_texture_quality: 'craft_audit_texture_quality',
    check: ['craft_check_model', 'anim_check_model'],
  }},
  mc_review_animation: {description: '检查关键帧、循环接缝、脚底接触/滑步、运动范围和穿模（只读）。', routes: {
    analyze_animation: 'anim_analyze_animation',
    inspect_animation: 'craft_inspect_animation',
    visual_motion_review: 'mc_visual_motion_review',
  }},
  mc_review_visual: {description: '截图、多视角对比、参考图与轮廓检查（只读；图片作为资源返回）。', routes: {
    clear_references: 'anim_clear_references',
    compare_reference: 'anim_compare_reference',
    get_reference: 'anim_get_reference',
    list_references: 'anim_list_references',
    load_reference: 'anim_load_reference',
    zoom_reference: 'anim_zoom_reference',
    screenshot: 'anim_screenshot',
    screenshot_views: 'anim_screenshot_views',
    analyze_view_silhouette: 'craft_analyze_view_silhouette',
    capture_views: 'craft_capture_views',
    visual_capture: 'mc_visual_capture',
    visual_compare: 'mc_visual_compare',
    visual_detail: 'mc_visual_detail',
    visual_texture: 'mc_visual_texture',
    capture_app_screenshot: 'studio_capture_app_screenshot',
    capture_screenshot: 'studio_capture_screenshot',
    create_offscreen_view: 'studio_create_offscreen_view',
    delete_offscreen_view: 'studio_delete_offscreen_view',
    list_views: 'studio_list_views',
    resize_offscreen_view: 'studio_resize_offscreen_view',
    camera: ['studio_set_camera_angle', 'anim_set_camera_angle'],
  }},
  mc_server_preflight: {description: '离线 Server MCP 预检；仅在操作者配置 BLOCKBENCH_SERVER_MCP_ROOT 后注册。', routes: {
    server_preflight: 'mc_server_preflight',
  }},
  mc_server_package: {description: '从当前编辑器双引擎导出生成离线交接 manifest 与模型 SHA-256，可带 profile.adapt、fx 粒子与音效、combat、scene（多演员、Cinematics、Typewriter 原生页面）与 cast 配角交接、pack；detail:full 返回配置；不写磁盘、不登录服务器。', routes: {
    package: [],
  }},
  mc_server_validate: {description: '校验调用方提供的交接 manifest 与模型哈希、fx 触发时点和预算、combat、scene 多演员时间轴、cast 配角交接或 pack.files 资源链；纯离线，不代表服务端验收。', routes: {
    validate: [],
  }},
  mc_server_feedback: {description: '解析 receipt 给出修复建议，或用 sync 比对 2–4 端的骨骼、技能坐标和时序；另传 reference:{model,animation} 核原始动作。不连接服务器。', routes: {
    feedback: [],
  }},
};
const TOOL_ORDER = V2_CATEGORIES.flatMap(c => c.tools);
const TOOL_BY_NAME = new Map();
for (const [name, {description, routes}] of Object.entries(TASKS)) {
  const actions = new Map();
  for (const [key, route] of Object.entries(routes)) {
    const targets = typeof route === 'string' ? [route] : Array.isArray(route) ? route : [];
    const action = {name: key, targets};
    if (route.internal) {
      action.internal = route.internal;
      targets.push(INTERNAL_TARGETS[route.internal]);
    }
    else if (targets.length > 1) action.unified = true;
    else if (!targets.length) {
      if (!BUILTIN[name]?.[key]) throw Error('Missing handler: ' + name + '.' + key);
      action.builtin = true;
    }
    actions.set(key, action);
  }
  TOOL_BY_NAME.set(name, {name, description, actions});
}
export const PUBLIC_TOOL_NAMES = [...TOOL_BY_NAME.keys()];

export function toolSpec(tool) {
  return TOOL_BY_NAME.get(tool) ?? null;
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
const EXPORT = new Set(['mc_export_bbmodel', 'mc_export_engine_variants', 'mc_export_collection', 'mc_craftengine_export',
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

export function handlerPermissions(name, spec) {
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
  for (const target of action.targets) for (const p of handlerPermissions(target)) needs.add(p);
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
      action: {type: 'string'},
      args: {type: 'object'},
      detail: {type: 'string', enum: DETAIL_LEVELS, default: 'summary'},
      fields: {type: 'array', items: {type: 'string'}},
      editor: {type: 'string'},
    },
    required: ['action'],
    additionalProperties: false,
  };
}
const COMMON_SCHEMA = minimalSchema();

export function buildV2Tools(handlers, permissions = ['read'], lang='zh') {
  const available = new Set((handlers ?? []).map(t => t.name));
  const tools = [];
  for (const [tool, entry] of TOOL_BY_NAME) {
    const actions = availableActions(tool, available, permissions);
    if (!actions.length) continue;
    const readOnly = actions.every(a => a.permission.length === 1 && a.permission[0] === 'read');
    tools.push({
      name: tool,
      description: toolSummary(tool,entry.description,actions.length,lang),
      inputSchema: COMMON_SCHEMA,
      annotations: {readOnlyHint: readOnly},
    });
  }
  tools.sort((a,b) => TOOL_ORDER.indexOf(a.name) - TOOL_ORDER.indexOf(b.name));
  return tools;
}

// Return the action metadata available to a caller. No handler schemas are
// embedded here; `describe` adds one schema at a time on demand.
export function availableActions(tool, handlers, permissions = ['read']) {
  const entry = TOOL_BY_NAME.get(tool);
  if (!entry) return [];
  const available = handlers instanceof Set ? handlers : new Set((handlers ?? []).map(t => t.name));
  const out = [];
  for (const action of entry.actions.values()) {
    if (BUILTIN[tool]?.[action.name]) {
      const permission = builtinPermission(tool, action.name);
      if (hasPermissions(permissions, ['read']) && hasPermissions(permissions, permission))
        out.push({name: action.name, description: BUILTIN[tool][action.name], permission, builtin: true});
      continue;
    }
    if (!action.targets?.some(t => available.has(t))) continue;
    const permission = permissionsForAction(action);
    if (!hasPermissions(permissions, permission)) continue;
    out.push({name: action.name, description: action.unified ? 'Unified entry point; args.provider selects the implementation.' : '',
      permission, targets: action.targets});
  }
  return out;
}

// Resolve before dispatch, in declared order. Explicit providers never fall back.
export function chooseTarget(action, args, handlers, matches = () => true) {
  const available = new Map((handlers ?? []).map(t => [t.name, t]));
  const candidates = action.targets ?? [];
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  const provider = args?.provider;
  if (provider !== undefined && (typeof provider!=='string'||!['mc','anim','studio','craft'].includes(provider.toLowerCase()))) return null;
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
    return matches(t,a);
  };
  return list.find(fits) ?? null;
}

export function actionMeta(tool, action) {
  return TOOL_BY_NAME.get(tool)?.actions.get(action) ?? null;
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

// Convert an editor MCP ToolResult into the v2 envelope. `applyDetail` is
// applied before conversion; image/other content is preserved after the text
// envelope when present.
export function handlerToEnvelope(result, {tool, action, detail = 'summary', fields, durationMs, target, extraWarnings = []} = {}) {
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
  const handlerWarnings = isObj(parsed) && Array.isArray(parsed.warnings) ? parsed.warnings.slice(0, 8) : [];
  const handlerNext = isObj(parsed)
    ? (Array.isArray(parsed.next) ? parsed.next : Array.isArray(parsed.nextSteps) ? parsed.nextSteps : [])
      .filter(item => typeof item === 'string').slice(0, 4) : [];
  if (isObj(data)) {
    // Avoid repeating envelope fields on both the outer and inner object.
    // Transport success is not a passing audit. A warning histogram is data,
    // not the list of messages lifted to the outer envelope.
    if(target==='mc_audit_model'&&typeof data.ok==='boolean')data.passed=data.ok;
    if(Array.isArray(data.warnings))delete data.warnings;
    delete data.ok; delete data.runtimeVerified; delete data.next; delete data.nextSteps;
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
  const warnings = [...extraWarnings, ...handlerWarnings];
  if (warnings.length) env.warnings = warnings;
  env.runtimeVerified = false;
  const next = [...new Set([...nextSuggestions(tool, true), ...handlerNext])].slice(0, 4);
  if (next.length && detail !== 'minimal') {
    const suggestions = fields?.length && detail === 'summary' ? handlerNext : next;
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
        targets: action.internal ? [] : action.targets, internal: action.internal ?? null,
        permissions: BUILTIN[tool]?.[action.name] ? builtinPermission(tool, action.name) : permissionsForAction(action)});
    }
  }
  return rows;
}

export const V2_INPUT_SCHEMA = COMMON_SCHEMA;
