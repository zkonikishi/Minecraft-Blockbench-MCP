// Stable primary task for each tool; prefixes indicate provenance, not purpose.
const sections = {
  project: {label:'工程与管理', title:'Project & administration', picks:'mc_status mc_get_workflow mc_create_project', names:`
    anim_close_project anim_execute_script anim_get_guide anim_get_status
    anim_install_plugin anim_list_formats anim_list_plugins anim_load_project
    anim_new_project anim_save_project anim_set_project_meta anim_uninstall_plugin
    craft_create_project craft_get_guide craft_get_project_summary craft_health
    craft_list_formats craft_propose_scoped_directory craft_save_project craft_set_project_meta
    mc_collection mc_context mc_create_project mc_get_workflow mc_status
    mc_tool_catalog mc_blockbench_52 mc_workflow_capabilities studio_create_project studio_emulate_clicks
    studio_fill_dialog studio_get_project_info studio_get_undo_stack studio_redo
    studio_risky_eval studio_save_checkpoint studio_trigger_action studio_undo
  `},
  model: {label:'建模与几何', title:'Modeling & geometry', picks:'anim_plan_model craft_apply_geometry_batch anim_add_meshes studio_extrude_mesh', names:`
    anim_plan_model anim_bevel_cubes anim_add_cube anim_add_cubes anim_add_cylinder anim_add_flare mc2_model_lod
    mc_build_batch anim_add_gear anim_add_group anim_add_groups anim_add_hair
    anim_add_hollow_volume anim_add_mesh anim_add_meshes anim_add_pipe
    anim_add_plane anim_add_wing anim_delete_element anim_detail_cubes
    anim_edit_element anim_extrude_chain anim_fix_z_fighting anim_generate_array
    anim_get_element anim_list_outliner anim_mirror_element anim_voxelize_matrix
    craft_apply_geometry_batch craft_array_cubes craft_duplicate_hierarchy craft_get_elements
    craft_mirror_elements craft_radial_array_cubes craft_transform_elements craft_update_elements
    mc_bounding_box mc_convert_hitbox studio_add_group studio_create_cylinder
    studio_create_mesh_face studio_create_polyhedron studio_create_sphere studio_delete_mesh_elements
    studio_duplicate_element studio_extrude_mesh studio_find_elements_by_criteria studio_flip_in_place
    studio_get_selection studio_knife_tool studio_list_outline studio_loop_cut_mesh
    studio_merge_mesh_vertices studio_modify_cube studio_move_mesh_vertices studio_place_cube
    studio_place_mesh studio_remove_element studio_rename_element studio_select_all_of_type
    studio_select_mesh_elements studio_subdivide_mesh
  `},
  animation: {label:'骨骼与动画', title:'Rigging & animation', picks:'mc_scaffold_creature mc_create_animation_set mc_transform_keyframes', names:`
    anim_add_keyframe anim_add_keyframes anim_animate_mechanism anim_create_animation
    mc2_animation_optimize mc2_animation_transition
    anim_create_rig anim_generate_animation anim_get_rig anim_list_animations
    anim_remove_animation craft_create_limb craft_delete_animation craft_list_animations
    craft_scaffold_biped craft_transform_animation_keys craft_upsert_animation mc_animation_chain
    mc_animation_codec mc_control_node mc_create_animation_set mc_mirror_animating
    mc_mirror_animation mc_reparent_bone mc_studio mc_studio_reference mc_studio_pack mc_studio_edit mc_make_creature mc_design_creature mc_scaffold_creature mc_script_keyframes
    mc_set_bone_behavior mc_transform_keyframes studio_add_armature studio_add_armature_bone
    studio_animation_copy_paste studio_animation_graph_editor studio_animation_timeline studio_batch_keyframe_operations
    studio_bone_rigging studio_clear_vertex_weights studio_create_animation studio_geckolib_get_keyframe_easing
    studio_geckolib_list_easings studio_geckolib_reverse_keyframe_easing studio_geckolib_set_keyframe_easing studio_get_armature
    studio_get_armature_bone studio_get_vertex_weights studio_list_armature_bones studio_list_armatures
    studio_list_molang_variables studio_manage_keyframes studio_remove_armature studio_remove_armature_bone
    studio_select_armature_bones studio_set_ik_controller studio_set_vertex_weight studio_set_vertex_weights_batch
    studio_update_armature studio_update_armature_bone studio_update_armature_bones_batch studio_variable_placeholders
  `},
  texture: {label:'贴图与 UV', title:'Textures & UV', picks:'craft_ensure_texture craft_get_uv_layout craft_set_face_uv', names:`
    anim_apply_texture anim_create_texture anim_create_textures anim_create_vfx_texture
    anim_get_palette anim_get_texture anim_import_texture anim_list_textures
    anim_make_palette anim_pack_uv anim_paint_face anim_paint_faces
    anim_paint_texture anim_resize_texture anim_set_cube_uv anim_set_texture_render_mode
    craft_analyze_texture_palette craft_assign_texture craft_auto_uv_cubes craft_copy_face_pixels
    craft_edit_texture_pixels craft_ensure_material_set craft_ensure_texture craft_export_texture_png
    craft_flood_fill_texture craft_get_face_grid craft_get_texture craft_get_texture_region
    craft_get_texture_revision craft_get_uv_layout craft_get_uv_map craft_import_texture_png
    craft_list_textures craft_pack_box_uv craft_paint_face_feature craft_paint_face_features
    craft_paint_face_grid craft_paint_pixel_batch craft_replace_texture_color craft_resize_texture
    craft_set_face_uv craft_shade_model_base craft_transform_texture_region craft_transform_uv_islands
    mc_texture_workflow studio_activate_texture studio_add_texture_group studio_apply_texture
    studio_assign_texture_channel studio_auto_uv_mesh studio_bulk_set_material_instances studio_clear_material_instances
    studio_color_picker_tool studio_configure_material studio_copy_brush_tool studio_create_brush_preset
    studio_create_pbr_material studio_create_texture studio_delete_texture studio_draw_shape_tool
    studio_eraser_tool studio_filter_by_material studio_get_face_material_instances studio_get_material_info
    studio_get_texture studio_gradient_tool studio_import_texture_set studio_list_material_instances
    studio_list_materials studio_list_textures studio_load_brush_preset studio_paint_fill_tool
    studio_paint_settings studio_paint_with_brush studio_rotate_mesh_uv studio_save_material_config
    studio_set_face_material_instance studio_set_mesh_uv studio_texture_layer_management studio_texture_selection
  `},
  review: {label:'预览与检查', title:'Preview & diagnostics', picks:'mc_quality_pass mc_audit_model mc_visual_capture mc_animation_diagnose', names:`
    anim_analyze_animation anim_audit_complexity anim_check_model anim_check_rig
    anim_check_sides anim_clear_references anim_compare_reference anim_get_orientation
    anim_get_reference anim_inspect_model anim_list_references anim_load_reference
    anim_measure_model anim_preview_animation anim_screenshot anim_screenshot_views
    anim_set_camera_angle anim_which_side anim_zoom_reference craft_analyze_view_silhouette
    craft_audit_material_set craft_audit_symmetry craft_audit_texture_quality craft_capture_views
    craft_check_model craft_inspect_animation craft_measure_model mc_animation_diagnose
    mc_review_batch mc_quality_pass mc_audit_model mc_inspect_nodes mc_preview_animation mc_visual_animation
    mc_visual_capabilities mc_visual_capture mc_visual_compare mc_visual_detail
    mc_visual_motion_review mc_visual_texture studio_capture_app_screenshot studio_capture_screenshot studio_create_offscreen_view
    studio_delete_offscreen_view studio_enter_display_mode studio_get_display_transform studio_list_views
    studio_resize_offscreen_view studio_set_camera_angle studio_set_display_transform
  `},
  engine: {label:'引擎与导入导出', title:'Engines & import/export', picks:'mc_engine_profile mc_export_engine_variants mc_ysm_inspect', names:`
    anim_export_model anim_export_project craft_export_model mc_craftengine_export
    mc_craftengine_pack_plan mc_craftengine_profile mc_engine_profile mc_export_bbmodel
    mc_export_collection mc_prepare_variants mc_export_engine_variants mc_import_bbmodel mc_import_cem
    mc_modelengine_features mc_server_preflight mc_ysm_inspect mc_ysm_recover mc_ysm_export mc_ysm_director mc_ysm_fx studio_export_model
    studio_from_geo_json studio_geckolib_export_animations studio_geckolib_export_display studio_geckolib_export_model
    studio_geckolib_get_format_info studio_geckolib_set_project_settings studio_geckolib_validate_model studio_list_export_formats
  `},
  other: {label:'其他', title:'Other', picks:'', names:`
  `},
};
const byName=new Map();
for(const [category,section] of Object.entries(sections)){
  for(const name of section.names.trim().split(/\s+/).filter(Boolean)){
    if(byName.has(name))throw new Error('Duplicate catalog entry: '+name);
    byName.set(name,category);
  }
}
export const ALL_TOOL_NAMES=[...byName.keys()];
export const catalogTool={
  name:'mc_tool_catalog',description:'Find active tools by task. With no arguments, returns six task groups and suggested starting tools. Pass a category or keyword for tool names and descriptions. 任务目录：工程、建模、骨骼动画、贴图 UV、预览检查、引擎与导出。',
  annotations:{readOnlyHint:true},
  inputSchema:{type:'object',additionalProperties:false,properties:{
    brief:{type:'boolean',default:false},category:{type:'string',enum:Object.keys(sections)},query:{type:'string',minLength:1,maxLength:100},
    offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:100}
  }}
};
const keyword={批量建模:'build_batch',批建:'build_batch',局部修改:'build_batch',增量:'mc_context',变化:'mc_context',上下文:'mc_context',批检:'review_batch',摘要:'review_batch',精简:'quality_pass',冗余:'quality_pass',利用率:'quality_pass',穿模:'visual_motion_review',滑步:'visual_motion_review',滑动:'visual_motion_review',对比:'visual_compare',差分:'visual_compare',质检:'quality_pass',比例:'quality_pass',枢轴:'quality_pass',规划:'plan_model',倒角:'bevel_cubes',网格:'mesh',立方体:'cube',骨骼:'bone',动画:'animation',关键帧:'keyframe',贴图:'texture',纹理:'texture',截图:'capture screenshot',导出:'export',导入:'import'};
// A relay owns one snapshot per accepted editor catalogue. Build search rows
// only on the first filtered lookup. Never cache user queries or tool results.
export function createCatalog(tools){
  let summary,rows;
  return function lookup(args){
    const {category,query,offset=0,limit=25,brief=false}=args??{};
    if(typeof brief!=='boolean'||(category!==undefined&&!Object.hasOwn(sections,category))||
      (query!==undefined&&(typeof query!=='string'||!query.trim()||query.length>100))||
      !Number.isSafeInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>100||
      Object.keys(args??{}).some(k=>!Object.hasOwn(catalogTool.inputSchema.properties,k)))throw Error('Invalid catalog filter, offset or limit');
    if(category===undefined&&query===undefined){
      if(!summary){
        const counts=new Map(),available=new Set();
        for(const {name} of tools){
          available.add(name);
          const id=byName.get(name)??'other';
          counts.set(id,(counts.get(id)??0)+1);
        }
        summary={total:tools.length,categories:Object.entries(sections).filter(([id])=>id!=='other'||counts.has(id)).map(([id,s])=>({
          id,label:s.label,title:s.title,count:counts.get(id)??0,recommended:s.picks.split(' ').filter(n=>available.has(n))
        }))};
      }
      return brief?{total:summary.total,counts:Object.fromEntries(summary.categories.map(c=>[c.id,c.count]))}:summary;
    }
    rows??=tools.map(({name,description=''})=>{
      const id=byName.get(name)??'other',s=sections[id];
      return {tool:{name,category:id,description},text:[name,description,s.label,s.title].join(' ').toLowerCase()};
    }).sort((a,b)=>a.tool.name.localeCompare(b.tool.name,'en'));
    const q=query?.trim().toLowerCase();
    const words=q?[q,...(Object.hasOwn(keyword,q)?keyword[q].split(' '):[])]:[];
    const page=[];
    let total=0;
    for(const {tool,text} of rows){
      if(category&&tool.category!==category)continue;
      if(q&&!words.some(word=>text.includes(word)))continue;
      if(total>=offset&&page.length<limit)page.push(brief?tool.name:tool);
      total++;
    }
    return {total,offset,nextOffset:offset+limit<total?offset+limit:null,tools:page};
  };
}

// One-shot API for callers whose tool array can change between calls.
export function catalog(args,tools){return createCatalog(tools)(args);}

// A profile is a fixed, bounded projection of the authenticated editor inventory.
// Keep the original tool identity (including permission annotations).
const common=new Set(['mc_tool_catalog','mc_status','mc_review_batch']);
const context=new Set([...common,'mc_context','mc_inspect_nodes','mc_visual_capture']);
const build=new Set([...context,'mc_build_batch','mc_create_project']);
const studio=new Set(['mc_status','mc_studio','mc_studio_reference','mc_studio_pack','mc_studio_edit','mc_visual_capture']);
const design=new Set(['mc_status','mc_make_creature','mc_design_creature','mc_import_bbmodel']);
const core=new Set([...build,'mc_scaffold_creature',
  'craft_apply_geometry_batch','craft_ensure_texture','craft_pack_box_uv','craft_set_face_uv',
  'craft_upsert_animation','mc_visual_motion_review','mc_quality_pass',
  'mc_audit_model','mc_export_bbmodel','mc_export_engine_variants']);
const briefs=new Set(['mc_tool_catalog','mc_status','mc_visual_motion_review','mc_quality_pass',
  'mc_audit_model','mc_export_bbmodel','mc_export_engine_variants']);

export function profileForPath(url){
  if(url==='/mcp')return 'full';
  if(url==='/mcp/compact')return 'compact';
  const category=/^\/mcp\/compact\/(check|context|quick|studio|design|build|project|model|animation|texture|review|engine)$/.exec(url)?.[1];
  return category??null;
}

// Keep the editor's validation and permission hints. This is a smaller
// advertised schema for prompt workflows, not a new permission boundary.
function quickTool(t){
  const p=t.inputSchema.properties,d=p?.design?.properties;
  if(!d?.prompt||!p.action?.enum)return t;
  const {prompt,name,palette}=d;
  const design={...p.design,properties:{prompt,name,palette}};
  const action={...p.action,enum:p.action.enum.filter(v=>
    ['preview','open','review','restore','diff','export'].includes(v))};
  return {...t,description:'Design a creature by prompt. Preview first, then reuse revision. Open/review create a tab. Export returns models.',
    inputSchema:{...t.inputSchema,properties:{action,design,revision:p.revision,since:p.since,target:p.target}}};
}

export function buildProfile(active,profile){
  const enabled=new Set();
  const tools=profile==='full'?active:active.filter(t=>profile==='compact'?core.has(t.name)
    :profile==='context'?context.has(t.name)
    :profile==='quick'?t.name==='mc_status'||t.name==='mc_studio'
    :profile==='studio'?studio.has(t.name)
    :profile==='design'?design.has(t.name)
    :profile==='build'?build.has(t.name)
    :common.has(t.name)||(profile!=='check'&&byName.get(t.name)===profile)).map(t=>{
    if(profile==='quick'&&t.name==='mc_studio')return quickTool(t);
    const p=t.inputSchema.properties;
    // Older editor builds may not understand the new brief flag.
    if(!briefs.has(t.name)||p?.brief?.type!=='boolean')return t;
    enabled.add(t.name);
    const brief={...p.brief,default:true,description:'Summary by default. Pass false for full output.'};
    return {...t,inputSchema:{...t.inputSchema,properties:{...p,brief}}};
  });
  const names=new Set(tools.map(t=>t.name));
  return {tools,lookup:createCatalog(tools),names,defaults(name,args){
    if(!enabled.has(name)||args?.brief!==undefined)return args;
    return {...args,brief:!(name==='mc_export_bbmodel'&&args?.download===true||
      name==='mc_quality_pass'&&args?.include_model===true)};
  }};
}
