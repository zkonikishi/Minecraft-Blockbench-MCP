# API v2 工具目录 / Public tool catalogue

版本 3.0.0-rc.1 · 协议 2 · 57 个公开工具 · 303 个动作 · 320 个旧工具映射

> 本文件由 `node scripts/generate-api-docs.mjs` 自动生成，不要手工修改。默认入口是 `/mcp`。仅支持统一动作；表中内部实现不可作为 MCP 工具调用。

统一调用格式：`{"action":"<动作>","args":{...},"detail":"summary|minimal|full|debug","fields":["data.path"]}`。

## 状态与诊断 — Status & diagnostics

### `mc_status`

连接、工程和运行状态诊断；版本不匹配、失联和权限拒绝会返回明确代码。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `status` | read |  |
| `editor` | read | `mc_status` |
| `get_status` | read | `anim_get_status` |
| `context` | read | `mc_context` |
| `get_project_info` | read | `studio_get_project_info` |
| `get_undo_stack` | read | `studio_get_undo_stack` |

### `mc_tool_catalog`

按分类发现公开工具和动作，按需读取动作参数说明。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `list` | read |  |
| `actions` | read |  |
| `describe` | read |  |
| `coverage` | read |  |

### `mc_workflow`

制作流程、指南、Blockbench 能力和目标引擎能力资料（只读）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `get_workflow` | read | `mc_get_workflow` |
| `workflow_capabilities` | read | `mc_workflow_capabilities` |
| `visual_capabilities` | read | `mc_visual_capabilities` |
| `engine_profile` | read | `mc_engine_profile` |
| `modelengine_features` | read | `mc_modelengine_features` |
| `craftengine_profile` | read | `mc_craftengine_profile` |
| `list_export_formats` | export | `studio_list_export_formats` |
| `list_plugins` | read | `anim_list_plugins` |
| `geckolib_get_format_info` | read | `studio_geckolib_get_format_info` |
| `geckolib_list_easings` | read | `studio_geckolib_list_easings` |
| `list_molang_variables` | read | `studio_list_molang_variables` |
| `pipeline` |  |  |
| `guide` | read | `anim_get_guide`, `craft_get_guide` |
| `formats` | read | `anim_list_formats`, `craft_list_formats` |

### `mc_diagnose`

节点、动画、Blockbench 5.2 原生能力与工程健康诊断。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `inspect_nodes` | read | `mc_inspect_nodes` |
| `blockbench_52` | edit | `mc_blockbench_52` |
| `health` | read | `craft_health` |
| `animation_diagnose` | read | `mc_animation_diagnose` |

## 工程管理 — Project management

### `mc_project_create`

创建新工程；统一 create 入口，可通过 args.provider 选择 mc/anim/craft/studio 实现。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `create` | edit | `mc_create_project`, `anim_new_project`, `craft_create_project`, `studio_create_project` |

### `mc_project_open`

打开或关闭工程；不会静默覆盖当前工程。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `load_project` | edit, filesystem | `anim_load_project` |
| `close_project` | edit | `anim_close_project` |

### `mc_project_save`

保存工程、保存检查点以及撤销/重做。写文件动作需要 filesystem 权限。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `save_checkpoint` | edit, filesystem | `studio_save_checkpoint` |
| `undo` | edit | `studio_undo` |
| `redo` | edit | `studio_redo` |
| `save` | edit, filesystem | `anim_save_project`, `craft_save_project` |

### `mc_project_manage`

工程信息、元数据、集合、作用域目录和工程级配置。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `get_project_summary` | read | `craft_get_project_summary` |
| `collection` | edit | `mc_collection` |
| `propose_scoped_directory` | edit, filesystem | `craft_propose_scoped_directory` |
| `geckolib_set_project_settings` | edit | `studio_geckolib_set_project_settings` |
| `variable_placeholders` | edit | `studio_variable_placeholders` |
| `set_project_meta` | edit | `anim_set_project_meta`, `craft_set_project_meta` |

### `mc_project_admin`

高级管理操作：脚本、UI 触发和插件管理；默认不向普通客户端开放。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `execute_script` | advanced, edit | `anim_execute_script` |
| `install_plugin` | advanced, edit | `anim_install_plugin` |
| `uninstall_plugin` | advanced, edit | `anim_uninstall_plugin` |
| `emulate_clicks` | advanced, edit | `studio_emulate_clicks` |
| `fill_dialog` | advanced, edit | `studio_fill_dialog` |
| `trigger_action` | advanced, edit | `studio_trigger_action` |
| `risky_eval` | advanced, edit | `studio_risky_eval` |

## 几何建模 — Modeling & geometry

### `mc_model_create`

创建方块、网格、基础几何体、组、绑定盒和挂点；批量创建优先用 mc_model_batch。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `add_cubes` | edit | `anim_add_cubes` |
| `add_flare` | edit | `anim_add_flare` |
| `add_gear` | edit | `anim_add_gear` |
| `add_groups` | edit | `anim_add_groups` |
| `add_hair` | edit | `anim_add_hair` |
| `add_hollow_volume` | edit | `anim_add_hollow_volume` |
| `add_meshes` | edit | `anim_add_meshes` |
| `add_pipe` | edit | `anim_add_pipe` |
| `add_plane` | edit | `anim_add_plane` |
| `add_wing` | edit | `anim_add_wing` |
| `extrude_chain` | edit | `anim_extrude_chain` |
| `voxelize_matrix` | edit | `anim_voxelize_matrix` |
| `bounding_box` | edit | `mc_bounding_box` |
| `convert_hitbox` | edit | `mc_convert_hitbox` |
| `control_node` | edit | `mc_control_node` |
| `create_mesh_face` | edit | `studio_create_mesh_face` |
| `create_polyhedron` | edit | `studio_create_polyhedron` |
| `create_sphere` | edit | `studio_create_sphere` |
| `cube` | edit | `studio_place_cube`, `anim_add_cube` |
| `group` | edit | `studio_add_group`, `anim_add_group` |
| `mesh` | edit | `studio_place_mesh`, `anim_add_mesh` |
| `cylinder` | edit | `studio_create_cylinder`, `anim_add_cylinder` |

### `mc_model_edit`

修改或删除已有几何对象，移动、旋转、缩放、重命名、镜像和翻转。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `edit_element` | edit | `anim_edit_element` |
| `mirror_element` | edit | `anim_mirror_element` |
| `transform_elements` | edit | `craft_transform_elements` |
| `update_elements` | edit | `craft_update_elements` |
| `flip_in_place` | edit | `studio_flip_in_place` |
| `modify_cube` | edit | `studio_modify_cube` |
| `rename_element` | edit | `studio_rename_element` |
| `remove` | edit | `studio_remove_element`, `anim_delete_element` |

### `mc_model_batch`

批量生成、复制、几何补丁和事务建模；mc_build_batch 默认只预检，commit:true 才写入。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `generate_array` | edit | `anim_generate_array` |
| `build_batch` | edit | `mc_build_batch` |
| `apply_geometry_batch` | edit | `craft_apply_geometry_batch` |
| `array_cubes` | edit | `craft_array_cubes` |
| `duplicate_hierarchy` | edit | `craft_duplicate_hierarchy` |
| `mirror_elements` | edit | `craft_mirror_elements` |
| `radial_array_cubes` | edit | `craft_radial_array_cubes` |
| `duplicate_element` | edit | `studio_duplicate_element` |

### `mc_model_query`

查询元素、轮廓、选择和筛选结果（只读）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `get_element` | read | `anim_get_element` |
| `get_elements` | read | `craft_get_elements` |
| `find_elements_by_criteria` | read | `studio_find_elements_by_criteria` |
| `get_selection` | read | `studio_get_selection` |
| `outline` | read | `studio_list_outline`, `anim_list_outliner` |

### `mc_model_mesh`

网格专用操作：挤出、细分、切割、环切、合并顶点和面选择。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `delete_mesh_elements` | edit | `studio_delete_mesh_elements` |
| `extrude_mesh` | edit | `studio_extrude_mesh` |
| `knife_tool` | edit | `studio_knife_tool` |
| `loop_cut_mesh` | edit | `studio_loop_cut_mesh` |
| `merge_mesh_vertices` | edit | `studio_merge_mesh_vertices` |
| `move_mesh_vertices` | edit | `studio_move_mesh_vertices` |
| `select_all_of_type` | edit | `studio_select_all_of_type` |
| `select_mesh_elements` | edit | `studio_select_mesh_elements` |
| `subdivide_mesh` | edit | `studio_subdivide_mesh` |

### `mc_model_optimize`

模型优化与修复。repair 的 refine 可在新标签精修圆角、自动分段绑定 rig、烘焙 cloth、整理 UV、合并重复纹理并批量修复动画穿模 repairs。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `audit_complexity` | read | `anim_audit_complexity` |
| `bevel_cubes` | edit | `anim_bevel_cubes` |
| `fix_z_fighting` | edit | `anim_fix_z_fighting` |
| `lod` | edit | internal → `mc2_model_lod` |
| `repair` | edit | internal → `mc2_model_repair` |

### `mc_model_measure`

测量模型或子树包围盒、尺寸、中心、数量和比例（只读）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `measure` | read | `craft_measure_model`, `anim_measure_model` |

### `mc_model_plan`

根据目标生成立体模型规划（只读指南性质）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `plan_model` | read | `anim_plan_model` |

## 纹理与 UV — Textures & UV

### `mc_texture_create`

创建、调整参数、删除和生成调色板/贴图；导入素材见 mc_import_asset。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `create_textures` | edit | `anim_create_textures` |
| `create_vfx_texture` | edit | `anim_create_vfx_texture` |
| `make_palette` | edit | `anim_make_palette` |
| `ensure_texture` | edit | `craft_ensure_texture` |
| `delete_texture` | edit | `studio_delete_texture` |
| `texture_workflow` | edit | `mc_texture_workflow` |
| `create` | edit | `studio_create_texture`, `anim_create_texture` |

### `mc_texture_apply`

把已有纹理应用到元素/面，或激活纹理。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `activate_texture` | edit | `studio_activate_texture` |
| `apply` | edit | `studio_apply_texture`, `anim_apply_texture`, `craft_assign_texture` |

### `mc_texture_paint`

像素、形状、填充、渐变、画笔、图层和选区等绘制操作。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `detail_cubes` | edit | `anim_detail_cubes` |
| `paint_face` | edit | `anim_paint_face` |
| `paint_faces` | edit | `anim_paint_faces` |
| `paint_texture` | edit | `anim_paint_texture` |
| `copy_face_pixels` | edit | `craft_copy_face_pixels` |
| `edit_texture_pixels` | edit | `craft_edit_texture_pixels` |
| `flood_fill_texture` | edit | `craft_flood_fill_texture` |
| `paint_face_feature` | edit | `craft_paint_face_feature` |
| `paint_face_features` | edit | `craft_paint_face_features` |
| `paint_face_grid` | edit | `craft_paint_face_grid` |
| `paint_pixel_batch` | edit | `craft_paint_pixel_batch` |
| `replace_texture_color` | edit | `craft_replace_texture_color` |
| `shade_model_base` | edit | `craft_shade_model_base` |
| `color_picker_tool` | edit | `studio_color_picker_tool` |
| `copy_brush_tool` | edit | `studio_copy_brush_tool` |
| `create_brush_preset` | edit | `studio_create_brush_preset` |
| `draw_shape_tool` | edit | `studio_draw_shape_tool` |
| `eraser_tool` | edit | `studio_eraser_tool` |
| `gradient_tool` | edit | `studio_gradient_tool` |
| `load_brush_preset` | edit | `studio_load_brush_preset` |
| `paint_fill_tool` | edit | `studio_paint_fill_tool` |
| `paint_settings` | edit | `studio_paint_settings` |
| `paint_with_brush` | edit | `studio_paint_with_brush` |
| `texture_layer_management` | edit | `studio_texture_layer_management` |
| `texture_selection` | edit | `studio_texture_selection` |
| `resize` | edit | `craft_resize_texture`, `anim_resize_texture` |

### `mc_texture_query`

查询纹理、像素区域、调色板、UV 布局和修订版本（只读）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `get_palette` | read | `anim_get_palette` |
| `analyze_texture_palette` | read | `craft_analyze_texture_palette` |
| `get_face_grid` | read | `craft_get_face_grid` |
| `get_texture_region` | read | `craft_get_texture_region` |
| `get_texture_revision` | read | `craft_get_texture_revision` |
| `get_uv_layout` | read | `craft_get_uv_layout` |
| `get_uv_map` | read | `craft_get_uv_map` |
| `list` | read | `studio_list_textures`, `craft_list_textures`, `anim_list_textures` |
| `get` | read | `studio_get_texture`, `craft_get_texture`, `anim_get_texture` |

### `mc_uv_edit`

设置或变换面/网格 UV。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `set_cube_uv` | edit | `anim_set_cube_uv` |
| `set_face_uv` | edit | `craft_set_face_uv` |
| `transform_texture_region` | edit | `craft_transform_texture_region` |
| `transform_uv_islands` | edit | `craft_transform_uv_islands` |
| `rotate_mesh_uv` | edit | `studio_rotate_mesh_uv` |
| `set_mesh_uv` | edit | `studio_set_mesh_uv` |

### `mc_uv_optimize`

自动排布、打包和修复 UV，减少重叠与浪费。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `pack_uv` | edit | `anim_pack_uv` |
| `auto_uv_cubes` | edit | `craft_auto_uv_cubes` |
| `pack_box_uv` | edit | `craft_pack_box_uv` |
| `auto_uv_mesh` | edit | `studio_auto_uv_mesh` |

## 骨骼与绑定 — Rigging & binding

### `mc_bone_create`

创建骨骼、骨架、肢体和骨架绑定。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `create_rig` | edit | `anim_create_rig` |
| `create_limb` | edit | `craft_create_limb` |
| `add_armature` | edit | `studio_add_armature` |
| `add_armature_bone` | edit | `studio_add_armature_bone` |
| `bone_rigging` | edit | `studio_bone_rigging` |

### `mc_bone_edit`

修改、重命名、重挂父级、删除骨骼和设置骨骼行为标签。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `reparent_bone` | edit | `mc_reparent_bone` |
| `set_bone_behavior` | edit | `mc_set_bone_behavior` |
| `remove_armature` | edit | `studio_remove_armature` |
| `remove_armature_bone` | edit | `studio_remove_armature_bone` |
| `select_armature_bones` | edit | `studio_select_armature_bones` |
| `update_armature` | edit | `studio_update_armature` |
| `update_armature_bone` | edit | `studio_update_armature_bone` |
| `update_armature_bones_batch` | edit | `studio_update_armature_bones_batch` |

### `mc_bone_bind`

顶点权重、蒙皮、IK 控制器等骨骼绑定操作。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `clear_vertex_weights` | edit | `studio_clear_vertex_weights` |
| `set_ik_controller` | edit | `studio_set_ik_controller` |
| `set_vertex_weight` | edit | `studio_set_vertex_weight` |
| `set_vertex_weights_batch` | edit | `studio_set_vertex_weights_batch` |

### `mc_bone_query`

查询骨架、骨骼、权重、左右侧和绑定质量（只读）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `check_rig` | read | `anim_check_rig` |
| `check_sides` | read | `anim_check_sides` |
| `get_orientation` | read | `anim_get_orientation` |
| `get_rig` | read | `anim_get_rig` |
| `which_side` | read | `anim_which_side` |
| `get_armature` | read | `studio_get_armature` |
| `get_armature_bone` | read | `studio_get_armature_bone` |
| `get_vertex_weights` | read | `studio_get_vertex_weights` |
| `list_armature_bones` | read | `studio_list_armature_bones` |
| `list_armatures` | read | `studio_list_armatures` |

### `mc_rig_scaffold`

高层角色设计/搭骨架：mc_studio、模板生物、自定义骨架和比例生成。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `scaffold_biped` | edit | `craft_scaffold_biped` |
| `design_creature` | edit | `mc_design_creature` |
| `make_creature` | edit | `mc_make_creature` |
| `scaffold_creature` | edit | `mc_scaffold_creature` |
| `studio` | edit | `mc_studio` |
| `studio_edit` | edit | `mc_studio_edit` |
| `studio_pack` | edit | `mc_studio_pack` |
| `studio_reference` | edit | `mc_studio_reference` |

## 动画制作 — Animation

### `mc_animation_create`

创建动画片段和关键帧，支持批量关键帧与脚本化关键帧。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `add_keyframe` | edit | `anim_add_keyframe` |
| `add_keyframes` | edit | `anim_add_keyframes` |
| `upsert_animation` | edit | `craft_upsert_animation` |
| `create_animation_set` | edit | `mc_create_animation_set` |
| `script_keyframes` | edit | `mc_script_keyframes` |
| `manage_keyframes` | edit | `studio_manage_keyframes` |
| `create` | edit | `studio_create_animation`, `anim_create_animation` |

### `mc_animation_edit`

编辑已有动画关键帧、时间轴、曲线/缓动、复制粘贴和删除。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `animation_copy_paste` | edit | `studio_animation_copy_paste` |
| `animation_graph_editor` | edit | `studio_animation_graph_editor` |
| `animation_timeline` | edit | `studio_animation_timeline` |
| `batch_keyframe_operations` | edit | `studio_batch_keyframe_operations` |
| `geckolib_reverse_keyframe_easing` | edit | `studio_geckolib_reverse_keyframe_easing` |
| `geckolib_set_keyframe_easing` | edit | `studio_geckolib_set_keyframe_easing` |
| `remove` | edit | `anim_remove_animation`, `craft_delete_animation` |

### `mc_animation_query`

查询动画列表、关键帧、缓动、Molang 变量和动画代码（只读）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `geckolib_get_keyframe_easing` | read | `studio_geckolib_get_keyframe_easing` |
| `list` | read | `craft_list_animations`, `anim_list_animations` |

### `mc_animation_preview`

预览/采样动画姿势，返回受控数量的视图或数值结果。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `visual_animation` | read | `mc_visual_animation` |
| `preview` | read | `mc_preview_animation`, `anim_preview_animation` |

### `mc_animation_generate`

MoLang 动态动画生成/模拟/烘焙（molang），自动生成步态/机械运动、跟随运动和帧动画草稿；不自动宣称游戏内通过。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `animate_mechanism` | edit | `anim_animate_mechanism` |
| `generate_animation` | edit | `anim_generate_animation` |
| `animation_chain` | edit | `mc_animation_chain` |
| `molang` | edit | internal → `mc2_molang` |

### `mc_animation_retarget`

关键帧整体平移/缩放/镜像和骨骼动画复制到另一侧。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `mirror_animating` | edit | `mc_mirror_animating` |
| `mirror_animation` | edit | `mc_mirror_animation` |
| `transform_keyframes` | edit | `mc_transform_keyframes` |
| `transform_animation_keys` | edit | `craft_transform_animation_keys` |

### `mc_animation_optimize`

关键帧压缩、循环平滑和运动范围检查（新增内部能力，输出为诊断/可审阅结果）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `optimize` | edit | internal → `mc2_animation_optimize` |

### `mc_animation_transition`

自动生成或检查片段间过渡，支持循环衔接和次级运动参数。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `transition` | edit | internal → `mc2_animation_transition` |

## 材质与特效 — Materials & effects

### `mc_material_pbr`

PBR 材质、通道、纹理组和材质配置管理。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `configure_material` | edit | `studio_configure_material` |
| `create_pbr_material` | edit | `studio_create_pbr_material` |
| `get_material_info` | read | `studio_get_material_info` |
| `list_materials` | read | `studio_list_materials` |
| `save_material_config` | edit | `studio_save_material_config` |
| `add_texture_group` | edit | `studio_add_texture_group` |
| `assign_texture_channel` | edit | `studio_assign_texture_channel` |

### `mc_material_assign`

材质实例分配、清理和查询。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `bulk_set_material_instances` | edit | `studio_bulk_set_material_instances` |
| `clear_material_instances` | edit | `studio_clear_material_instances` |
| `filter_by_material` | read | `studio_filter_by_material` |
| `get_face_material_instances` | read | `studio_get_face_material_instances` |
| `list_material_instances` | read | `studio_list_material_instances` |
| `set_face_material_instance` | edit | `studio_set_face_material_instance` |

### `mc_display_edit`

Java 展示设置、显示模式和渲染模式。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `enter_display_mode` | edit | `studio_enter_display_mode` |
| `get_display_transform` | read | `studio_get_display_transform` |
| `set_display_transform` | edit | `studio_set_display_transform` |

### `mc_effect_manage`

发光/叠加等渲染模式以及材质通道集合的创建与审计。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `set_texture_render_mode` | edit | `anim_set_texture_render_mode` |
| `ensure_material_set` | edit | `craft_ensure_material_set` |
| `audit_material_set` | read | `craft_audit_material_set` |

## 导入导出 — Import & export

### `mc_import_model`

导入 BBMODEL、OptiFine CEM 或 Bedrock geo JSON 为新工程/新内容。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `import_bbmodel` | edit | `mc_import_bbmodel` |
| `import_cem` | edit | `mc_import_cem` |
| `from_geo_json` | edit | `studio_from_geo_json` |

### `mc_import_asset`

导入贴图或材质纹理集到当前工程；不会执行外部路径。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `import_texture` | edit, filesystem | `anim_import_texture` |
| `import_texture_png` | edit, filesystem | `craft_import_texture_png` |
| `import_texture_set` | edit | `studio_import_texture_set` |

### `mc_export_model`

导出 BBMODEL、引擎变体、集合、GeckoLib 模型和工程原生格式。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `export_project` | export, filesystem | `anim_export_project` |
| `export_bbmodel` | export | `mc_export_bbmodel` |
| `export_collection` | export | `mc_export_collection` |
| `export_engine_variants` | export | `mc_export_engine_variants` |
| `geckolib_export_model` | export | `studio_geckolib_export_model` |
| `geckolib_export_display` | export | `studio_geckolib_export_display` |
| `export` | export, filesystem | `studio_export_model`, `craft_export_model`, `anim_export_model` |

### `mc_export_animation`

导出 GeckoLib 动画并编译动画代码。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `geckolib_export_animations` | export | `studio_geckolib_export_animations` |
| `animation_codec` | export | `mc_animation_codec` |

### `mc_export_pack`

CraftEngine 资源包、打包计划和引擎导出准备；prepare_variants 可传 jobs 批量双导出。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `craftengine_export` | export | `mc_craftengine_export` |
| `craftengine_pack_plan` | edit | `mc_craftengine_pack_plan` |
| `prepare_variants` | export | `mc_prepare_variants` |

### `mc_export_texture`

导出原始分辨率纹理 PNG。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `export_texture_png` | export, filesystem | `craft_export_texture_png` |

## YSM 转换 — YSM conversion

### `mc_ysm_inspect`

离线识别 YSM 容器/格式，不启动游戏、不修改编辑器。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `ysm_inspect` | read | `mc_ysm_inspect` |

### `mc_ysm_convert`

一键恢复 YSM 为 BBMODEL、导出/批量转换并返回显式损失报告；不宣称无损。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `ysm_recover` | export, filesystem | `mc_ysm_recover` |
| `ysm_export` | export, filesystem | `mc_ysm_export` |

### `mc_ysm_preview`

离线检查 YSM 控制器、动作、特效与时序采样，不执行来源脚本。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `ysm_director` | read | `mc_ysm_director` |
| `ysm_fx` | read | `mc_ysm_fx` |

## 质量检查 — Quality validation

### `mc_validate_project`

整模质检、兼容性审计、双引擎预检和 GeckoLib 校验；默认不返回整份模型。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `quality_pass` | read | `mc_quality_pass` |
| `review_batch` | read | `mc_review_batch` |
| `audit_model` | read | `mc_audit_model` |
| `geckolib_validate_model` | read | `studio_geckolib_validate_model` |

### `mc_review_model`

检查模型重叠、对称性、阶梯感、UV/贴图质量等（只读）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `inspect_model` | edit | `anim_inspect_model` |
| `audit_symmetry` | read | `craft_audit_symmetry` |
| `audit_texture_quality` | read | `craft_audit_texture_quality` |
| `check` | read | `craft_check_model`, `anim_check_model` |

### `mc_review_animation`

检查关键帧、循环接缝、脚底接触/滑步、运动范围和穿模（只读）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `analyze_animation` | read | `anim_analyze_animation` |
| `inspect_animation` | edit | `craft_inspect_animation` |
| `visual_motion_review` | read | `mc_visual_motion_review` |

### `mc_review_visual`

截图、多视角对比、参考图与轮廓检查（只读；图片作为资源返回）。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `clear_references` | read | `anim_clear_references` |
| `compare_reference` | read | `anim_compare_reference` |
| `get_reference` | read | `anim_get_reference` |
| `list_references` | read | `anim_list_references` |
| `load_reference` | read | `anim_load_reference` |
| `zoom_reference` | read | `anim_zoom_reference` |
| `screenshot` | read | `anim_screenshot` |
| `screenshot_views` | read | `anim_screenshot_views` |
| `analyze_view_silhouette` | read | `craft_analyze_view_silhouette` |
| `capture_views` | read | `craft_capture_views` |
| `visual_capture` | read | `mc_visual_capture` |
| `visual_compare` | read | `mc_visual_compare` |
| `visual_detail` | read | `mc_visual_detail` |
| `visual_texture` | read | `mc_visual_texture` |
| `capture_app_screenshot` | read, filesystem | `studio_capture_app_screenshot` |
| `capture_screenshot` | read | `studio_capture_screenshot` |
| `create_offscreen_view` | read | `studio_create_offscreen_view` |
| `delete_offscreen_view` | read | `studio_delete_offscreen_view` |
| `list_views` | read | `studio_list_views` |
| `resize_offscreen_view` | read | `studio_resize_offscreen_view` |
| `camera` | read | `studio_set_camera_angle`, `anim_set_camera_angle` |

## Server MCP 联动 — Server MCP link

### `mc_server_preflight`

离线 Server MCP 预检；仅在操作者配置 BLOCKBENCH_SERVER_MCP_ROOT 后注册。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `server_preflight` | read | `mc_server_preflight` |

### `mc_server_package`

从当前编辑器双引擎导出生成离线交接 manifest 与模型 SHA-256，可带 profile.adapt、fx 粒子与音效、combat、scene（多演员、Cinematics、Typewriter 原生页面）与 cast 配角交接、pack；detail:full 返回配置；不写磁盘、不登录服务器。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `package` | read, export |  |

### `mc_server_validate`

校验调用方提供的交接 manifest 与模型哈希、fx 触发时点和预算、combat、scene 多演员时间轴、cast 配角交接或 pack.files 资源链；纯离线，不代表服务端验收。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `validate` | read |  |

### `mc_server_feedback`

解析 receipt 给出修复建议，或用 sync 比对 2–4 端的骨骼、技能坐标和时序；另传 reference:{model,animation} 核原始动作。不连接服务器。

| action | permissions | private handler (not an MCP tool) |
|---|---|---|
| `feedback` | read |  |
