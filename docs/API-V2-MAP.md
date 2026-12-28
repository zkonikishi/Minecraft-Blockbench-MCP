# 新旧 API 映射表 / Legacy → v2 mapping

版本 3.0.0-rc.1 · 旧公开名称 320 个全部映射到 57 个公开工具（自动生成）。

- 旧地址和旧动作别名已删除。请在 /mcp 使用右侧的工具、动作和可选 provider。
- 默认 `/mcp` 只返回 v2 公开工具；高级动作由插件清单与客户端权限共同过滤。
- `mc2_animation_optimize` / `mc2_animation_transition` 是 v2 新增内部能力，不计入 320 个旧工具。
- 未覆盖旧目录名：0。

| legacy tool | v2 tool | v2 action | args.provider |
|---|---|---|---|
| `anim_add_cube` | `mc_model_create` | `cube` | anim |
| `anim_add_cubes` | `mc_model_create` | `add_cubes` |  |
| `anim_add_cylinder` | `mc_model_create` | `cylinder` | anim |
| `anim_add_flare` | `mc_model_create` | `add_flare` |  |
| `anim_add_gear` | `mc_model_create` | `add_gear` |  |
| `anim_add_group` | `mc_model_create` | `group` | anim |
| `anim_add_groups` | `mc_model_create` | `add_groups` |  |
| `anim_add_hair` | `mc_model_create` | `add_hair` |  |
| `anim_add_hollow_volume` | `mc_model_create` | `add_hollow_volume` |  |
| `anim_add_keyframe` | `mc_animation_create` | `add_keyframe` |  |
| `anim_add_keyframes` | `mc_animation_create` | `add_keyframes` |  |
| `anim_add_mesh` | `mc_model_create` | `mesh` | anim |
| `anim_add_meshes` | `mc_model_create` | `add_meshes` |  |
| `anim_add_pipe` | `mc_model_create` | `add_pipe` |  |
| `anim_add_plane` | `mc_model_create` | `add_plane` |  |
| `anim_add_wing` | `mc_model_create` | `add_wing` |  |
| `anim_analyze_animation` | `mc_review_animation` | `analyze_animation` |  |
| `anim_animate_mechanism` | `mc_animation_generate` | `animate_mechanism` |  |
| `anim_apply_texture` | `mc_texture_apply` | `apply` | anim |
| `anim_audit_complexity` | `mc_model_optimize` | `audit_complexity` |  |
| `anim_bevel_cubes` | `mc_model_optimize` | `bevel_cubes` |  |
| `anim_check_model` | `mc_review_model` | `check` | anim |
| `anim_check_rig` | `mc_bone_query` | `check_rig` |  |
| `anim_check_sides` | `mc_bone_query` | `check_sides` |  |
| `anim_clear_references` | `mc_review_visual` | `clear_references` |  |
| `anim_close_project` | `mc_project_open` | `close_project` |  |
| `anim_compare_reference` | `mc_review_visual` | `compare_reference` |  |
| `anim_create_animation` | `mc_animation_create` | `create` | anim |
| `anim_create_rig` | `mc_bone_create` | `create_rig` |  |
| `anim_create_texture` | `mc_texture_create` | `create` | anim |
| `anim_create_textures` | `mc_texture_create` | `create_textures` |  |
| `anim_create_vfx_texture` | `mc_texture_create` | `create_vfx_texture` |  |
| `anim_delete_element` | `mc_model_edit` | `remove` | anim |
| `anim_detail_cubes` | `mc_texture_paint` | `detail_cubes` |  |
| `anim_edit_element` | `mc_model_edit` | `edit_element` |  |
| `anim_execute_script` | `mc_project_admin` | `execute_script` |  |
| `anim_export_model` | `mc_export_model` | `export` | anim |
| `anim_export_project` | `mc_export_model` | `export_project` |  |
| `anim_extrude_chain` | `mc_model_create` | `extrude_chain` |  |
| `anim_fix_z_fighting` | `mc_model_optimize` | `fix_z_fighting` |  |
| `anim_generate_animation` | `mc_animation_generate` | `generate_animation` |  |
| `anim_generate_array` | `mc_model_batch` | `generate_array` |  |
| `anim_get_element` | `mc_model_query` | `get_element` |  |
| `anim_get_guide` | `mc_workflow` | `guide` | anim |
| `anim_get_orientation` | `mc_bone_query` | `get_orientation` |  |
| `anim_get_palette` | `mc_texture_query` | `get_palette` |  |
| `anim_get_reference` | `mc_review_visual` | `get_reference` |  |
| `anim_get_rig` | `mc_bone_query` | `get_rig` |  |
| `anim_get_status` | `mc_status` | `get_status` |  |
| `anim_get_texture` | `mc_texture_query` | `get` | anim |
| `anim_import_texture` | `mc_import_asset` | `import_texture` |  |
| `anim_inspect_model` | `mc_review_model` | `inspect_model` |  |
| `anim_install_plugin` | `mc_project_admin` | `install_plugin` |  |
| `anim_list_animations` | `mc_animation_query` | `list` | anim |
| `anim_list_formats` | `mc_workflow` | `formats` | anim |
| `anim_list_outliner` | `mc_model_query` | `outline` | anim |
| `anim_list_plugins` | `mc_workflow` | `list_plugins` |  |
| `anim_list_references` | `mc_review_visual` | `list_references` |  |
| `anim_list_textures` | `mc_texture_query` | `list` | anim |
| `anim_load_project` | `mc_project_open` | `load_project` |  |
| `anim_load_reference` | `mc_review_visual` | `load_reference` |  |
| `anim_make_palette` | `mc_texture_create` | `make_palette` |  |
| `anim_measure_model` | `mc_model_measure` | `measure` | anim |
| `anim_mirror_element` | `mc_model_edit` | `mirror_element` |  |
| `anim_new_project` | `mc_project_create` | `create` | anim |
| `anim_pack_uv` | `mc_uv_optimize` | `pack_uv` |  |
| `anim_paint_face` | `mc_texture_paint` | `paint_face` |  |
| `anim_paint_faces` | `mc_texture_paint` | `paint_faces` |  |
| `anim_paint_texture` | `mc_texture_paint` | `paint_texture` |  |
| `anim_plan_model` | `mc_model_plan` | `plan_model` |  |
| `anim_preview_animation` | `mc_animation_preview` | `preview` | anim |
| `anim_remove_animation` | `mc_animation_edit` | `remove` | anim |
| `anim_resize_texture` | `mc_texture_paint` | `resize` | anim |
| `anim_save_project` | `mc_project_save` | `save` | anim |
| `anim_screenshot` | `mc_review_visual` | `screenshot` |  |
| `anim_screenshot_views` | `mc_review_visual` | `screenshot_views` |  |
| `anim_set_camera_angle` | `mc_review_visual` | `camera` | anim |
| `anim_set_cube_uv` | `mc_uv_edit` | `set_cube_uv` |  |
| `anim_set_project_meta` | `mc_project_manage` | `set_project_meta` | anim |
| `anim_set_texture_render_mode` | `mc_effect_manage` | `set_texture_render_mode` |  |
| `anim_uninstall_plugin` | `mc_project_admin` | `uninstall_plugin` |  |
| `anim_voxelize_matrix` | `mc_model_create` | `voxelize_matrix` |  |
| `anim_which_side` | `mc_bone_query` | `which_side` |  |
| `anim_zoom_reference` | `mc_review_visual` | `zoom_reference` |  |
| `craft_analyze_texture_palette` | `mc_texture_query` | `analyze_texture_palette` |  |
| `craft_analyze_view_silhouette` | `mc_review_visual` | `analyze_view_silhouette` |  |
| `craft_apply_geometry_batch` | `mc_model_batch` | `apply_geometry_batch` |  |
| `craft_array_cubes` | `mc_model_batch` | `array_cubes` |  |
| `craft_assign_texture` | `mc_texture_apply` | `apply` | craft |
| `craft_audit_material_set` | `mc_effect_manage` | `audit_material_set` |  |
| `craft_audit_symmetry` | `mc_review_model` | `audit_symmetry` |  |
| `craft_audit_texture_quality` | `mc_review_model` | `audit_texture_quality` |  |
| `craft_auto_uv_cubes` | `mc_uv_optimize` | `auto_uv_cubes` |  |
| `craft_capture_views` | `mc_review_visual` | `capture_views` |  |
| `craft_check_model` | `mc_review_model` | `check` | craft |
| `craft_copy_face_pixels` | `mc_texture_paint` | `copy_face_pixels` |  |
| `craft_create_limb` | `mc_bone_create` | `create_limb` |  |
| `craft_create_project` | `mc_project_create` | `create` | craft |
| `craft_delete_animation` | `mc_animation_edit` | `remove` | craft |
| `craft_duplicate_hierarchy` | `mc_model_batch` | `duplicate_hierarchy` |  |
| `craft_edit_texture_pixels` | `mc_texture_paint` | `edit_texture_pixels` |  |
| `craft_ensure_material_set` | `mc_effect_manage` | `ensure_material_set` |  |
| `craft_ensure_texture` | `mc_texture_create` | `ensure_texture` |  |
| `craft_export_model` | `mc_export_model` | `export` | craft |
| `craft_export_texture_png` | `mc_export_texture` | `export_texture_png` |  |
| `craft_flood_fill_texture` | `mc_texture_paint` | `flood_fill_texture` |  |
| `craft_get_elements` | `mc_model_query` | `get_elements` |  |
| `craft_get_face_grid` | `mc_texture_query` | `get_face_grid` |  |
| `craft_get_guide` | `mc_workflow` | `guide` | craft |
| `craft_get_project_summary` | `mc_project_manage` | `get_project_summary` |  |
| `craft_get_texture` | `mc_texture_query` | `get` | craft |
| `craft_get_texture_region` | `mc_texture_query` | `get_texture_region` |  |
| `craft_get_texture_revision` | `mc_texture_query` | `get_texture_revision` |  |
| `craft_get_uv_layout` | `mc_texture_query` | `get_uv_layout` |  |
| `craft_get_uv_map` | `mc_texture_query` | `get_uv_map` |  |
| `craft_health` | `mc_diagnose` | `health` |  |
| `craft_import_texture_png` | `mc_import_asset` | `import_texture_png` |  |
| `craft_inspect_animation` | `mc_review_animation` | `inspect_animation` |  |
| `craft_list_animations` | `mc_animation_query` | `list` | craft |
| `craft_list_formats` | `mc_workflow` | `formats` | craft |
| `craft_list_textures` | `mc_texture_query` | `list` | craft |
| `craft_measure_model` | `mc_model_measure` | `measure` | craft |
| `craft_mirror_elements` | `mc_model_batch` | `mirror_elements` |  |
| `craft_pack_box_uv` | `mc_uv_optimize` | `pack_box_uv` |  |
| `craft_paint_face_feature` | `mc_texture_paint` | `paint_face_feature` |  |
| `craft_paint_face_features` | `mc_texture_paint` | `paint_face_features` |  |
| `craft_paint_face_grid` | `mc_texture_paint` | `paint_face_grid` |  |
| `craft_paint_pixel_batch` | `mc_texture_paint` | `paint_pixel_batch` |  |
| `craft_propose_scoped_directory` | `mc_project_manage` | `propose_scoped_directory` |  |
| `craft_radial_array_cubes` | `mc_model_batch` | `radial_array_cubes` |  |
| `craft_replace_texture_color` | `mc_texture_paint` | `replace_texture_color` |  |
| `craft_resize_texture` | `mc_texture_paint` | `resize` | craft |
| `craft_save_project` | `mc_project_save` | `save` | craft |
| `craft_scaffold_biped` | `mc_rig_scaffold` | `scaffold_biped` |  |
| `craft_set_face_uv` | `mc_uv_edit` | `set_face_uv` |  |
| `craft_set_project_meta` | `mc_project_manage` | `set_project_meta` | craft |
| `craft_shade_model_base` | `mc_texture_paint` | `shade_model_base` |  |
| `craft_transform_animation_keys` | `mc_animation_retarget` | `transform_animation_keys` |  |
| `craft_transform_elements` | `mc_model_edit` | `transform_elements` |  |
| `craft_transform_texture_region` | `mc_uv_edit` | `transform_texture_region` |  |
| `craft_transform_uv_islands` | `mc_uv_edit` | `transform_uv_islands` |  |
| `craft_update_elements` | `mc_model_edit` | `update_elements` |  |
| `craft_upsert_animation` | `mc_animation_create` | `upsert_animation` |  |
| `mc_animation_chain` | `mc_animation_generate` | `animation_chain` |  |
| `mc_animation_codec` | `mc_export_animation` | `animation_codec` |  |
| `mc_animation_diagnose` | `mc_diagnose` | `animation_diagnose` |  |
| `mc_audit_model` | `mc_validate_project` | `audit_model` |  |
| `mc_blockbench_52` | `mc_diagnose` | `blockbench_52` |  |
| `mc_bounding_box` | `mc_model_create` | `bounding_box` |  |
| `mc_build_batch` | `mc_model_batch` | `build_batch` |  |
| `mc_collection` | `mc_project_manage` | `collection` |  |
| `mc_context` | `mc_status` | `context` |  |
| `mc_control_node` | `mc_model_create` | `control_node` |  |
| `mc_convert_hitbox` | `mc_model_create` | `convert_hitbox` |  |
| `mc_craftengine_export` | `mc_export_pack` | `craftengine_export` |  |
| `mc_craftengine_pack_plan` | `mc_export_pack` | `craftengine_pack_plan` |  |
| `mc_craftengine_profile` | `mc_workflow` | `craftengine_profile` |  |
| `mc_create_animation_set` | `mc_animation_create` | `create_animation_set` |  |
| `mc_create_project` | `mc_project_create` | `create` | mc |
| `mc_design_creature` | `mc_rig_scaffold` | `design_creature` |  |
| `mc_engine_profile` | `mc_workflow` | `engine_profile` |  |
| `mc_export_bbmodel` | `mc_export_model` | `export_bbmodel` |  |
| `mc_export_collection` | `mc_export_model` | `export_collection` |  |
| `mc_export_engine_variants` | `mc_export_model` | `export_engine_variants` |  |
| `mc_get_workflow` | `mc_workflow` | `get_workflow` |  |
| `mc_import_bbmodel` | `mc_import_model` | `import_bbmodel` |  |
| `mc_import_cem` | `mc_import_model` | `import_cem` |  |
| `mc_inspect_nodes` | `mc_diagnose` | `inspect_nodes` |  |
| `mc_make_creature` | `mc_rig_scaffold` | `make_creature` |  |
| `mc_mirror_animating` | `mc_animation_retarget` | `mirror_animating` |  |
| `mc_mirror_animation` | `mc_animation_retarget` | `mirror_animation` |  |
| `mc_modelengine_features` | `mc_workflow` | `modelengine_features` |  |
| `mc_prepare_variants` | `mc_export_pack` | `prepare_variants` |  |
| `mc_preview_animation` | `mc_animation_preview` | `preview` | mc |
| `mc_quality_pass` | `mc_validate_project` | `quality_pass` |  |
| `mc_reparent_bone` | `mc_bone_edit` | `reparent_bone` |  |
| `mc_review_batch` | `mc_validate_project` | `review_batch` |  |
| `mc_scaffold_creature` | `mc_rig_scaffold` | `scaffold_creature` |  |
| `mc_script_keyframes` | `mc_animation_create` | `script_keyframes` |  |
| `mc_server_preflight` | `mc_server_preflight` | `server_preflight` |  |
| `mc_set_bone_behavior` | `mc_bone_edit` | `set_bone_behavior` |  |
| `mc_status` | `mc_status` | `editor` |  |
| `mc_studio` | `mc_rig_scaffold` | `studio` |  |
| `mc_studio_edit` | `mc_rig_scaffold` | `studio_edit` |  |
| `mc_studio_pack` | `mc_rig_scaffold` | `studio_pack` |  |
| `mc_studio_reference` | `mc_rig_scaffold` | `studio_reference` |  |
| `mc_texture_workflow` | `mc_texture_create` | `texture_workflow` |  |
| `mc_tool_catalog` | `mc_tool_catalog` | `list` |  |
| `mc_transform_keyframes` | `mc_animation_retarget` | `transform_keyframes` |  |
| `mc_visual_animation` | `mc_animation_preview` | `visual_animation` |  |
| `mc_visual_capabilities` | `mc_workflow` | `visual_capabilities` |  |
| `mc_visual_capture` | `mc_review_visual` | `visual_capture` |  |
| `mc_visual_compare` | `mc_review_visual` | `visual_compare` |  |
| `mc_visual_detail` | `mc_review_visual` | `visual_detail` |  |
| `mc_visual_motion_review` | `mc_review_animation` | `visual_motion_review` |  |
| `mc_visual_texture` | `mc_review_visual` | `visual_texture` |  |
| `mc_workflow_capabilities` | `mc_workflow` | `workflow_capabilities` |  |
| `mc_ysm_director` | `mc_ysm_preview` | `ysm_director` |  |
| `mc_ysm_export` | `mc_ysm_convert` | `ysm_export` |  |
| `mc_ysm_fx` | `mc_ysm_preview` | `ysm_fx` |  |
| `mc_ysm_inspect` | `mc_ysm_inspect` | `ysm_inspect` |  |
| `mc_ysm_recover` | `mc_ysm_convert` | `ysm_recover` |  |
| `studio_activate_texture` | `mc_texture_apply` | `activate_texture` |  |
| `studio_add_armature` | `mc_bone_create` | `add_armature` |  |
| `studio_add_armature_bone` | `mc_bone_create` | `add_armature_bone` |  |
| `studio_add_group` | `mc_model_create` | `group` | studio |
| `studio_add_texture_group` | `mc_material_pbr` | `add_texture_group` |  |
| `studio_animation_copy_paste` | `mc_animation_edit` | `animation_copy_paste` |  |
| `studio_animation_graph_editor` | `mc_animation_edit` | `animation_graph_editor` |  |
| `studio_animation_timeline` | `mc_animation_edit` | `animation_timeline` |  |
| `studio_apply_texture` | `mc_texture_apply` | `apply` | studio |
| `studio_assign_texture_channel` | `mc_material_pbr` | `assign_texture_channel` |  |
| `studio_auto_uv_mesh` | `mc_uv_optimize` | `auto_uv_mesh` |  |
| `studio_batch_keyframe_operations` | `mc_animation_edit` | `batch_keyframe_operations` |  |
| `studio_bone_rigging` | `mc_bone_create` | `bone_rigging` |  |
| `studio_bulk_set_material_instances` | `mc_material_assign` | `bulk_set_material_instances` |  |
| `studio_capture_app_screenshot` | `mc_review_visual` | `capture_app_screenshot` |  |
| `studio_capture_screenshot` | `mc_review_visual` | `capture_screenshot` |  |
| `studio_clear_material_instances` | `mc_material_assign` | `clear_material_instances` |  |
| `studio_clear_vertex_weights` | `mc_bone_bind` | `clear_vertex_weights` |  |
| `studio_color_picker_tool` | `mc_texture_paint` | `color_picker_tool` |  |
| `studio_configure_material` | `mc_material_pbr` | `configure_material` |  |
| `studio_copy_brush_tool` | `mc_texture_paint` | `copy_brush_tool` |  |
| `studio_create_animation` | `mc_animation_create` | `create` | studio |
| `studio_create_brush_preset` | `mc_texture_paint` | `create_brush_preset` |  |
| `studio_create_cylinder` | `mc_model_create` | `cylinder` | studio |
| `studio_create_mesh_face` | `mc_model_create` | `create_mesh_face` |  |
| `studio_create_offscreen_view` | `mc_review_visual` | `create_offscreen_view` |  |
| `studio_create_pbr_material` | `mc_material_pbr` | `create_pbr_material` |  |
| `studio_create_polyhedron` | `mc_model_create` | `create_polyhedron` |  |
| `studio_create_project` | `mc_project_create` | `create` | studio |
| `studio_create_sphere` | `mc_model_create` | `create_sphere` |  |
| `studio_create_texture` | `mc_texture_create` | `create` | studio |
| `studio_delete_mesh_elements` | `mc_model_mesh` | `delete_mesh_elements` |  |
| `studio_delete_offscreen_view` | `mc_review_visual` | `delete_offscreen_view` |  |
| `studio_delete_texture` | `mc_texture_create` | `delete_texture` |  |
| `studio_draw_shape_tool` | `mc_texture_paint` | `draw_shape_tool` |  |
| `studio_duplicate_element` | `mc_model_batch` | `duplicate_element` |  |
| `studio_emulate_clicks` | `mc_project_admin` | `emulate_clicks` |  |
| `studio_enter_display_mode` | `mc_display_edit` | `enter_display_mode` |  |
| `studio_eraser_tool` | `mc_texture_paint` | `eraser_tool` |  |
| `studio_export_model` | `mc_export_model` | `export` | studio |
| `studio_extrude_mesh` | `mc_model_mesh` | `extrude_mesh` |  |
| `studio_fill_dialog` | `mc_project_admin` | `fill_dialog` |  |
| `studio_filter_by_material` | `mc_material_assign` | `filter_by_material` |  |
| `studio_find_elements_by_criteria` | `mc_model_query` | `find_elements_by_criteria` |  |
| `studio_flip_in_place` | `mc_model_edit` | `flip_in_place` |  |
| `studio_from_geo_json` | `mc_import_model` | `from_geo_json` |  |
| `studio_geckolib_export_animations` | `mc_export_animation` | `geckolib_export_animations` |  |
| `studio_geckolib_export_display` | `mc_export_model` | `geckolib_export_display` |  |
| `studio_geckolib_export_model` | `mc_export_model` | `geckolib_export_model` |  |
| `studio_geckolib_get_format_info` | `mc_workflow` | `geckolib_get_format_info` |  |
| `studio_geckolib_get_keyframe_easing` | `mc_animation_query` | `geckolib_get_keyframe_easing` |  |
| `studio_geckolib_list_easings` | `mc_workflow` | `geckolib_list_easings` |  |
| `studio_geckolib_reverse_keyframe_easing` | `mc_animation_edit` | `geckolib_reverse_keyframe_easing` |  |
| `studio_geckolib_set_keyframe_easing` | `mc_animation_edit` | `geckolib_set_keyframe_easing` |  |
| `studio_geckolib_set_project_settings` | `mc_project_manage` | `geckolib_set_project_settings` |  |
| `studio_geckolib_validate_model` | `mc_validate_project` | `geckolib_validate_model` |  |
| `studio_get_armature` | `mc_bone_query` | `get_armature` |  |
| `studio_get_armature_bone` | `mc_bone_query` | `get_armature_bone` |  |
| `studio_get_display_transform` | `mc_display_edit` | `get_display_transform` |  |
| `studio_get_face_material_instances` | `mc_material_assign` | `get_face_material_instances` |  |
| `studio_get_material_info` | `mc_material_pbr` | `get_material_info` |  |
| `studio_get_project_info` | `mc_status` | `get_project_info` |  |
| `studio_get_selection` | `mc_model_query` | `get_selection` |  |
| `studio_get_texture` | `mc_texture_query` | `get` | studio |
| `studio_get_undo_stack` | `mc_status` | `get_undo_stack` |  |
| `studio_get_vertex_weights` | `mc_bone_query` | `get_vertex_weights` |  |
| `studio_gradient_tool` | `mc_texture_paint` | `gradient_tool` |  |
| `studio_import_texture_set` | `mc_import_asset` | `import_texture_set` |  |
| `studio_knife_tool` | `mc_model_mesh` | `knife_tool` |  |
| `studio_list_armature_bones` | `mc_bone_query` | `list_armature_bones` |  |
| `studio_list_armatures` | `mc_bone_query` | `list_armatures` |  |
| `studio_list_export_formats` | `mc_workflow` | `list_export_formats` |  |
| `studio_list_material_instances` | `mc_material_assign` | `list_material_instances` |  |
| `studio_list_materials` | `mc_material_pbr` | `list_materials` |  |
| `studio_list_molang_variables` | `mc_workflow` | `list_molang_variables` |  |
| `studio_list_outline` | `mc_model_query` | `outline` | studio |
| `studio_list_textures` | `mc_texture_query` | `list` | studio |
| `studio_list_views` | `mc_review_visual` | `list_views` |  |
| `studio_load_brush_preset` | `mc_texture_paint` | `load_brush_preset` |  |
| `studio_loop_cut_mesh` | `mc_model_mesh` | `loop_cut_mesh` |  |
| `studio_manage_keyframes` | `mc_animation_create` | `manage_keyframes` |  |
| `studio_merge_mesh_vertices` | `mc_model_mesh` | `merge_mesh_vertices` |  |
| `studio_modify_cube` | `mc_model_edit` | `modify_cube` |  |
| `studio_move_mesh_vertices` | `mc_model_mesh` | `move_mesh_vertices` |  |
| `studio_paint_fill_tool` | `mc_texture_paint` | `paint_fill_tool` |  |
| `studio_paint_settings` | `mc_texture_paint` | `paint_settings` |  |
| `studio_paint_with_brush` | `mc_texture_paint` | `paint_with_brush` |  |
| `studio_place_cube` | `mc_model_create` | `cube` | studio |
| `studio_place_mesh` | `mc_model_create` | `mesh` | studio |
| `studio_redo` | `mc_project_save` | `redo` |  |
| `studio_remove_armature` | `mc_bone_edit` | `remove_armature` |  |
| `studio_remove_armature_bone` | `mc_bone_edit` | `remove_armature_bone` |  |
| `studio_remove_element` | `mc_model_edit` | `remove` | studio |
| `studio_rename_element` | `mc_model_edit` | `rename_element` |  |
| `studio_resize_offscreen_view` | `mc_review_visual` | `resize_offscreen_view` |  |
| `studio_risky_eval` | `mc_project_admin` | `risky_eval` |  |
| `studio_rotate_mesh_uv` | `mc_uv_edit` | `rotate_mesh_uv` |  |
| `studio_save_checkpoint` | `mc_project_save` | `save_checkpoint` |  |
| `studio_save_material_config` | `mc_material_pbr` | `save_material_config` |  |
| `studio_select_all_of_type` | `mc_model_mesh` | `select_all_of_type` |  |
| `studio_select_armature_bones` | `mc_bone_edit` | `select_armature_bones` |  |
| `studio_select_mesh_elements` | `mc_model_mesh` | `select_mesh_elements` |  |
| `studio_set_camera_angle` | `mc_review_visual` | `camera` | studio |
| `studio_set_display_transform` | `mc_display_edit` | `set_display_transform` |  |
| `studio_set_face_material_instance` | `mc_material_assign` | `set_face_material_instance` |  |
| `studio_set_ik_controller` | `mc_bone_bind` | `set_ik_controller` |  |
| `studio_set_mesh_uv` | `mc_uv_edit` | `set_mesh_uv` |  |
| `studio_set_vertex_weight` | `mc_bone_bind` | `set_vertex_weight` |  |
| `studio_set_vertex_weights_batch` | `mc_bone_bind` | `set_vertex_weights_batch` |  |
| `studio_subdivide_mesh` | `mc_model_mesh` | `subdivide_mesh` |  |
| `studio_texture_layer_management` | `mc_texture_paint` | `texture_layer_management` |  |
| `studio_texture_selection` | `mc_texture_paint` | `texture_selection` |  |
| `studio_trigger_action` | `mc_project_admin` | `trigger_action` |  |
| `studio_undo` | `mc_project_save` | `undo` |  |
| `studio_update_armature` | `mc_bone_edit` | `update_armature` |  |
| `studio_update_armature_bone` | `mc_bone_edit` | `update_armature_bone` |  |
| `studio_update_armature_bones_batch` | `mc_bone_edit` | `update_armature_bones_batch` |  |
| `studio_variable_placeholders` | `mc_project_manage` | `variable_placeholders` |  |
