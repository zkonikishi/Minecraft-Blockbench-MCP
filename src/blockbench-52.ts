import {z} from './schema.js';
import {zodTool} from './registry.js';

type Obj=Record<string,any>;
const g=()=>globalThis as any;
const xyz=z.tuple([z.number().min(-4096).max(4096),z.number().min(-4096).max(4096),z.number().min(-4096).max(4096)]);
const toggles=['screen_space_brush_projection','proportional_editing','position_slider_per_element','origin_slider_direct_values'] as const;
const buttons=['create_layer_group','resolve_layer_group','keyframe_select_before_playhead','keyframe_select_after_playhead','flip_in_place_x','flip_in_place_y','flip_in_place_z'] as const;
const panels=['generate_pbr_map','create_variable_placeholder','view_built_in_variables','add_reference_image','set_vertex_weights','loop_cut','inset_mesh_selection','extrude_mesh_selection','solidify_mesh_selection'] as const;
const shapes=['icosphere','octahedron','dodecahedron'] as const;
const byte=z.number().int().min(0).max(255);
const range=z.tuple([byte,byte]).default([0,255]);
const schema=z.discriminatedUnion('op',[
 z.object({op:z.literal('coverage'),include:z.enum(['all','ready','blocked']).default('all')}).strict(),
 z.object({op:z.literal('mesh_edit'),mesh:z.string().min(1),edit:z.discriminatedUnion('kind',[
  z.object({kind:z.literal('extrude'),extend:z.number().min(-128).max(128),direction_mode:z.enum(['average','outwards','x+','y+','z+','x-','y-','z-']).optional(),even_extend:z.boolean().optional()}).strict(),
  z.object({kind:z.literal('inset'),offset:z.number().min(1).max(99)}).strict(),
  z.object({kind:z.literal('solidify'),thickness:z.number().positive().max(64)}).strict(),
  z.object({kind:z.literal('cut'),cuts:z.number().int().min(1).max(16),direction:z.number().int().min(0).max(3).optional()}).strict()
 ])}).strict(),
 z.object({op:z.literal('group'),animations:z.array(z.string().min(1)).min(1).max(64),name:z.string().max(80).regex(/^[^\x00-\x1f]*$/),apply:z.boolean().default(false)}).strict(),
 z.object({op:z.literal('retime'),animation:z.string().min(1),from:z.number().nonnegative().max(86400),to:z.number().nonnegative().max(86400),
  shift:z.number().min(-3600).max(3600).default(0),factor:z.number().min(.01).max(100).default(1),apply:z.boolean().default(false)}).strict(),
 z.object({op:z.literal('layer'),texture:z.string().min(1),layer:z.string().min(1),opacity:z.number().int().min(0).max(100)}).strict(),
 z.object({op:z.literal('list')}).strict(),
 z.object({op:z.literal('toggle'),control:z.enum(toggles),enabled:z.boolean()}).strict(),
 z.object({op:z.literal('action'),control:z.enum(buttons)}).strict(),
 z.object({op:z.literal('interactive'),control:z.enum(panels)}).strict(),
 z.object({op:z.literal('brush'),size:z.number().int().min(1).max(1024).optional(),opacity:byte.optional(),softness:z.number().min(0).max(100).optional(),aspect:z.number().min(-16).max(16).optional(),lock:z.enum(['none','element','selected_faces','face']).optional()}).strict(),
 z.object({op:z.literal('fill'),mode:z.enum(['element','face','selected_elements','selection','color_connected','color'])}).strict(),
 z.object({op:z.literal('hsv'),h:z.number().min(0).max(360),s:z.number().min(0).max(1),v:z.number().min(0).max(1)}).strict(),
 z.object({op:z.literal('ik'),node:z.string().min(1),property:z.enum(['ik_target','ik_source','ik_pole']),target:z.string().min(1).nullable()}).strict(),
 z.object({op:z.literal('mesh'),shape:z.enum(shapes),diameter:z.number().positive().max(128).default(16),detail:z.number().int().min(0).max(3).default(1)}).strict(),
 z.object({op:z.literal('preview'),model:z.enum(['minecraft_crafting_table','minecraft_player','attachable_reference_player']),enabled:z.boolean(),position:xyz.optional(),rotation:xyz.optional(),scale:xyz.optional()}).strict(),
 z.object({op:z.literal('pbr'),texture:z.string().min(1),channel:z.enum(['normal','height','metalness','emissive','roughness']),
   method:z.enum(['value','brightness','saturation','hue','red','green','blue','empty']).default('brightness'),
   invert:z.boolean().default(false),input:range,output:range,merge:z.boolean().default(false)}).strict(),
 z.object({op:z.literal('placeholder'),variable:z.string().regex(/^(v|variable)\.[a-z_]\w*(\.[a-z_]\w*)*$/i).max(96),
   type:z.enum(['value','slider','toggle','impulse']).default('value'),name:z.string().regex(/^[\w. \-\u4e00-\u9fff]{1,64}$/).optional(),
   value:z.number().min(-100000).max(100000).default(0),duration:z.number().min(.01).max(60).default(.1)}).strict(),
 z.object({op:z.literal('weights'),mesh:z.string().min(1),bone:z.string().min(1),weight:z.number().min(0).max(1),overwrite:z.boolean().default(false),all:z.boolean().default(false)}).strict(),
 z.object({op:z.literal('video'),volume:z.number().min(0).max(1).optional(),uuid:z.string().min(1),play:z.boolean().optional(),muted:z.boolean().optional(),time:z.number().nonnegative().optional()}).strict(),
 z.object({op:z.literal('plane'),texture:z.string().min(1),position:xyz,rotation:xyz,width:z.number().positive().max(512)}).strict()
]);

function ready(id:string){
 const host=g(),item=host.BarItems?.[id];
 try{return !!item&&(item.condition==null||host.Condition(item.condition));}catch{return false;}
}
function control(id:string){
 if(!ready(id))throw Error('Unavailable in this format, mode or selection: '+id);
 return g().BarItems[id];
}
function toggleValue(id:string){return g().BarItems?.[id]?.value;}
function confirmNative(id:string,values:Obj){
 const h=g();
 if(control(id).trigger()===false)throw Error('Native action declined');
 const dialog=h.Dialog?.open;
 if(dialog?.id!==id)throw Error('Expected native dialog '+id);
 try{
   dialog.setFormValues(values);
   const read=dialog.getFormResult();
   for(const [field,value] of Object.entries(values)){
     if(JSON.stringify(read[field])!==JSON.stringify(value))throw Error('Native form rejected '+field);
   }
   dialog.confirm();
   if(h.Dialog.open===dialog)throw Error('Native confirmation failed');
 }finally{if(h.Dialog.open===dialog)dialog.cancel();}
}
const editors={extrude:'extrude_mesh_selection',inset:'inset_mesh_selection',solidify:'solidify_mesh_selection',cut:'loop_cut'} as const;
const sliders={size:'slider_brush_size',softness:'slider_brush_softness',opacity:'slider_brush_opacity',aspect:'slider_brush_aspect_ratio'} as const;
function coverage(include:string){
 const h=g(),blocked=!h.Project||!!h.Dialog?.open;
 const rows:Obj[]=[];
 const add=(op:string,id:string,present:boolean,available:boolean,manual=false)=>{
  const ready=present&&available&&!blocked;
  rows.push({op,id,ready,status:!present?'unsupported':!ready?'blocked':manual?'interactive':'automatic'});
 };
 const item=(op:string,id:string,manual=false)=>add(op,id,!!h.BarItems?.[id],ready(id),manual);
 for(const id of toggles)item('toggle',id);
 for(const id of buttons)item('action',id);
 for(const id of Object.values(sliders))item('brush',id);
 for(const [key,id] of Object.entries(editors))item('mesh_edit.'+key,id);
 for(const id of panels)item('interactive',id,true);
 for(const [op,id] of [['mesh','add_mesh'],['pbr','generate_pbr_map'],['placeholder','create_variable_placeholder'],['weights','set_vertex_weights'],['layer','layer_opacity'],['fill','fill_mode']] as const)item(op,id);
 add('group','group_name',!!h.Animation?.properties?.group_name,!!h.Animation?.all?.length);
 add('retime','animations',!!h.Animation,!!h.Animation?.all?.length);
 add('ik','ik_pole',!!h.NullObject?.properties?.ik_pole,!!h.NullObject?.all?.length);
 add('video','reference',!!h.ReferenceImage,h.Project?.reference_images?.some((r:Obj)=>r.is_video)===true);
 add('plane','plane_position',!!h.ReferenceImage?.properties?.plane_position,!!h.Texture?.all?.length&&!h.Format?.image_editor);
 add('preview','previewModels',!!h.PreviewModel?.models,!!Object.keys(h.PreviewModel?.models??{}).length);
 add('hsv','ColorPanel',!!h.ColorPanel?.set,!!h.tinycolor);
 const controls=rows.filter(r=>include==='all'||(include==='ready'?r.ready:!r.ready));
 return {version:h.Blockbench?.version,platform:h.isApp===true?'desktop':h.isApp===false?'web':'unknown',
  mode:h.Modes?.selected?.id,format:h.Format?.id,available:rows.filter(r=>r.ready).length,total:rows.length,controls};
}

// Each operation invokes one allow-listed native action. Amend the resulting
// history entry, never an existing user entry. A mismatched form is a failure.
function editMesh(uuid:string,edit:Obj){
 const h=g(),mesh=h.Mesh?.selected?.[0],undo=h.Undo;
 if(!mesh||mesh.uuid!==uuid||mesh.locked||h.Mesh.selected.length!==1)throw Error('Select just the requested unlocked mesh');
 const faces=mesh.getSelectedFaces();
 if(!faces.length||faces.length>1024||h.BarItems.selection_mode?.value!=='face')throw Error('Select 1–1024 mesh faces in face mode');
 if(faces.some((id:string)=>!mesh.faces[id]||mesh.faces[id].vertices.length<3||
    mesh.faces[id].vertices.some((v:string)=>!mesh.vertices[v]||!mesh.faces[id].uv[v])))throw Error('Selected faces need valid vertices and UVs');
 if(edit.kind==='extrude'&&edit.extend===0)throw Error('Zero extrusion');
 const {kind,...formValues}=edit;
 const item=control(editors[kind as keyof typeof editors]);
 if(!undo||undo.current_save||typeof undo.closeAmendEditMenu!=='function')throw Error('Native edit unavailable');
 const snapshot=()=>({vertices:Object.keys(mesh.vertices).length,faces:Object.keys(mesh.faces).length});
 const before=snapshot();
 if(before.faces>50000||before.vertices>100000)throw Error('Mesh exceeds the interactive edit budget');
 const head=()=>undo.history[undo.index-1];
 const previous=head();
 let entry;
 try{
  const result=item.trigger();entry=head();
  if(result===false||!entry||entry===previous)throw Error('Native action did not create a new edit');
  const form=undo.amend_edit_menu?.form;
  if(!form||!Object.keys(formValues).every(k=>Object.hasOwn(form.form_config,k)))throw Error('This editor does not expose the requested native parameters');
  form.setValues(formValues);entry=head();
  const read=form.getResult();
  if(!entry||entry===previous||!Object.keys(formValues).every(k=>read[k]===formValues[k]))throw Error('Native mesh parameters rejected');
  const after=snapshot();
  if(after.vertices<=before.vertices||after.faces<=before.faces||
   Object.values(mesh.vertices).some(v=>!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite)))throw Error('Geometry readback failed');
  undo.closeAmendEditMenu();
  return {mesh:uuid,kind,before,after,parameters:read,undoSteps:1};
 }catch(err){
  if(undo.current_save)undo.cancelEdit();
  if(head()&&head()!==previous){
   undo.closeAmendEditMenu();undo.undo();
  }
  throw err;
 }
}
function animateEdit(a:Extract<z.infer<typeof schema>,{op:'group'|'retime'}>){
 const h=g(),ids=a.op==='group'?a.animations:[a.animation];
 if(new Set(ids).size!==ids.length)throw Error('Duplicate animation');
 const chosen=ids.map(id=>{
  const clip=h.Animation?.all.find((c:Obj)=>c.uuid===id);
  if(!clip||clip.locked)throw Error('Missing or locked animation');
  return clip;
 });
 const moves:{key:Obj;time:number}[]=[];
 let count=chosen.length;
 if(a.op==='group'){
  if(!h.Animation?.properties?.group_name)throw Error('This build does not support animation groups');
  count=chosen.filter(c=>c.group_name!==a.name).length;
 }else{
  if(a.to<a.from)throw Error('Invalid time range');
  const clip=chosen[0];
  for(const track of Object.values(clip.animators) as Obj[]){
   const times=new Map<string,{time:number;changed:boolean}[]>();
   for(const key of track.keyframes as Obj[]){
    const selected=key.time>=a.from&&key.time<=a.to;
    const t=selected?a.from+(key.time-a.from)*a.factor+a.shift:key.time;
    const changed=t!==key.time;
    if(!Number.isFinite(t)||t<0||t>86400||(changed&&clip.length>0&&t>clip.length+1e-7))throw Error('Shift would move a key outside the animation');
    if(changed){
     if(track.locked||key.locked||moves.length>=8192)throw Error('Locked track/key or more than 8192 keys');
     moves.push({key,time:t});
    }
    if(!times.has(key.channel))times.set(key.channel,[]);
    times.get(key.channel)!.push({time:t,changed});
   }
   for(const list of times.values()){
    list.sort((a,b)=>a.time-b.time);
    for(let i=1;i<list.length;i++)if((list[i].changed||list[i-1].changed)&&list[i].time-list[i-1].time<1/1200)
     throw Error('Keyframe collision on a channel');
   }
  }
  count=moves.length;
 }
 if(!a.apply||!count)return {applied:false,count,preview:true};
 if(!h.Undo||h.Undo.current_save)throw Error('Finish current edit first');
 h.Undo.initEdit({animations:chosen});
 try{
  if(a.op==='group')for(const clip of chosen){clip.group_name=a.name;if(clip.group_name!==a.name)throw Error('Group assignment failed');}
  else for(const m of moves){m.key.time=m.time;if(Math.abs(m.key.time-m.time)>1e-7)throw Error('Time readback failed');}
  h.Undo.finishEdit(a.op==='group'?'Organize animations':'Retime animation keys');
 }catch(err){h.Undo.cancelEdit();throw err;}
 h.Timeline?.vue?.$forceUpdate?.();
 return {applied:true,count,undoSteps:1};
}
async function native(a:z.infer<typeof schema>){
 const h=g();
 if(a.op==='coverage')return coverage(a.include);
 if(a.op==='list'){
   const ids=[...toggles,...buttons,...panels,'brush_lock_mode','slider_brush_aspect_ratio','fill_mode','add_mesh','set_ik_pole'];
   return {version:h.Blockbench?.version,mode:h.Modes?.selected?.id,
     controls:ids.map(id=>({id,present:!!h.BarItems?.[id],ready:ready(id),value:toggleValue(id)})),
     previewModels:Object.keys(h.PreviewModel?.models??{}),referencePlane:!!h.ReferenceImage?.properties?.plane_position,
     references:(h.Project?.reference_images??[]).map((r:Obj)=>({uuid:r.uuid,video:!!r.is_video,mode:r.view_mode})),
     settings:Object.fromEntries(['opacity_range','native_window_frame','new_project_dialog','automatic_plugin_updates'].map(id=>[id,h.settings?.[id]?.value]))};
 }
 if(!h.Project||h.Dialog?.open)throw Error('Open a project and close modal dialogs first');
 switch(a.op){
  case 'toggle':{
    const item=control(a.control);item.set(a.enabled);
    if(item.value!==a.enabled)throw Error('Toggle not applied');
    return {control:a.control,value:item.value};
  }
  case 'action':case 'interactive':{
    const item=control(a.control);
    if(item.trigger()===false)throw Error('Native action declined');
    return {triggered:a.control,dialog:h.Dialog?.open?.id,checkEditor:a.op==='interactive'};
  }
  case 'group':case 'retime':return animateEdit(a);
  case 'mesh_edit':return editMesh(a.mesh,a.edit);
  case 'layer':{
    control('layer_opacity');
    const tex=h.Texture?.selected,l=tex?.selected_layer;
    if(!l||l.uuid!==a.layer||tex.uuid!==a.texture||tex.locked||l.locked||l.in_limbo||!tex.layers.includes(l))throw Error('Select the requested unlocked layer');
    if(h.Undo.current_save)throw Error('Finish current edit first');
    const old=l.opacity;if(old===a.opacity)return {changed:false,opacity:old};
    h.Undo.initEdit({textures:[tex],bitmap:true});
    try{
     l.opacity=a.opacity;tex.updateLayerChanges(true);
     if(l.opacity!==a.opacity)throw Error('Opacity rejected');
     h.Undo.finishEdit('Change texture layer opacity');
    }catch(err){l.opacity=old;h.Undo.cancelEdit();throw err;}
    return {layer:l.uuid,opacity:l.opacity,previous:old,undoSteps:1};
  }
  case 'brush':{
    const updates=Object.entries(sliders).flatMap(([k,id])=>{
     const value=a[k as keyof typeof sliders];if(value===undefined)return [];
     const item=control(id);
     return [{item,value,old:Number(item.value),key:k,id}];
    });
    const lock=a.lock?control('brush_lock_mode'):null,oldLock=lock?.value;
    if(!updates.length&&!lock)throw Error('Provide brush settings');
    const set=(item:Obj,value:number)=>{item.setValue(value);item.onChange?.(value);};
    try{
     for(const {item,value,key} of updates){
      set(item,value);if(Number(item.value)!==value)throw Error('Brush readback failed: '+key);
     }
     if(lock){lock.set(a.lock);if(lock.value!==a.lock)throw Error('Brush lock unavailable');}
    }catch(err){
     for(const {item,old} of updates)if(Number.isFinite(old))set(item,old);
     if(lock)lock.set(oldLock);
     throw err;
    }
    return {...Object.fromEntries(Object.entries(sliders).map(([k,id])=>[k,Number(toggleValue(id))])),lock:toggleValue('brush_lock_mode')};
  }
  case 'fill':{
    const item=control('fill_mode');item.set(a.mode);return {mode:item.value};
  }
  case 'hsv':{
    const color=h.tinycolor({h:a.h,s:a.s,v:a.v}).toHexString();
    h.ColorPanel.set(color,false);return {color};
  }
  case 'mesh':{
    const before=new Set(h.Mesh.all);
    control('add_mesh').trigger();
    const d=h.Dialog.open;
    if(d?.id!=='add_primitive')throw Error('Expected the native primitive dialog');
    try{
      if(!Object.hasOwn(d.form.form_config.shape.options,a.shape))throw Error('Shape unavailable');
      d.setFormValues({shape:a.shape,diameter:a.diameter,detail:a.detail});
      if(d.getFormResult().shape!==a.shape)throw Error('Shape selection failed');
      d.confirm();
    }finally{if(h.Dialog.open===d)d.cancel();}
    const added=h.Mesh.all.find((m:Obj)=>!before.has(m));
    if(!added)throw Error('No new mesh');
    return {uuid:added.uuid,shape:a.shape,vertices:Object.keys(added.vertices).length,faces:Object.keys(added.faces).length};
  }
  case 'ik':{
    const node=h.NullObject?.all.find((n:Obj)=>n.uuid===a.node);
    if(!node||node.locked||!h.NullObject.properties[a.property])throw Error('Missing/locked IK null or unsupported property');
    if(a.target!==null){
      const choices=[...h.Group.all,...(h.ArmatureBone?.all??[])];
      if(a.property!=='ik_source')choices.push(...h.Locator.all);
      if(a.property==='ik_pole')choices.push(...h.NullObject.all);
      const target=choices.find((e:Obj)=>e.uuid===a.target);
      if(!target||node===target)throw Error('Invalid IK reference');
      for(let p=target.parent;p&&typeof p==='object';p=p.parent)if(p===node)throw Error('Cyclic IK reference');
    }
    const old=node[a.property];
    h.Undo.initEdit({elements:[node]});
    try{node[a.property]=a.target??undefined;h.Undo.finishEdit('Set '+a.property);}
    catch(err){node[a.property]=old;h.Undo.cancelEdit();throw err;}
    return {node:node.uuid,property:a.property,previous:old??null,value:node[a.property]??null};
  }
  case 'preview':{
    const model=h.PreviewModel?.models?.[a.model];
    if(!model||a.scale?.some(n=>n<=0||n>32))throw Error('Invalid preview model or scale');
    if(a.enabled){
      if(model.condition&&!h.Condition(model.condition))throw Error('Preview model unavailable here');
      model.enable();
      const m=model.model_3d;
      if(a.position)m.position.fromArray(a.position);
      if(a.rotation)m.rotation.set(...a.rotation.map(n=>n*Math.PI/180));
      if(a.scale)m.scale.fromArray(a.scale);
      m.updateMatrixWorld(true);
    }else model.disable();
    return {enabled:model.enabled,position:model.model_3d.position.toArray(),temporary:true};
  }
  case 'pbr':{
    const source=h.Texture?.selected;
    if(!source||source.uuid!==a.texture||source.pbr_channel!=='color')throw Error('Select the requested color texture first');
    const group=source.getGroup();
    if(!group?.is_material||!source.width||!source.height||source.error)throw Error('Need a loaded material color texture');
    if(a.input[0]>=a.input[1]||a.output[0]>a.output[1])throw Error('Invalid PBR ranges');
    const channel=a.channel==='normal'||a.channel==='height'?a.channel:'mer';
    const textures=group.getTextures(),previous=textures.find((t:Obj)=>t.pbr_channel===channel);
    if(previous&&(channel!=='mer'||!a.merge||previous.locked||previous.width!==source.width||previous.height!==source.height))
      throw Error('Existing map: only same-size MER layers can be added with merge:true');
    const layers=new Set(previous?.layers??[]);
    confirmNative('generate_pbr_map',{channel:a.channel,method:a.method,invert:a.invert,in_range:a.input,out_range:a.output});
    const map=previous??group.getTextures().find((t:Obj)=>!textures.includes(t)&&t.pbr_channel===channel);
    const layer=previous?.layers?.find((l:Obj)=>!layers.has(l)&&l.name===a.channel);
    if(!map||(previous&&!layer))throw Error('Native map was not created; inspect the material');
    return {source:source.uuid,texture:map.uuid,channel,layer:layer?.uuid,merged:!!previous};
  }
  case 'placeholder':{
    const panel=h.Panels?.variable_placeholders?.inside_vue;
    if(typeof panel?.text!=='string')throw Error('Open the animation variable panel');
    const variable=a.variable.toLowerCase().replace(/^v\./,'variable.');
    if(panel.text.split(/\r?\n/).some((line:string)=>line.split('=')[0].trim().toLowerCase().replace(/^v\./,'variable.')===variable))
      throw Error('Variable already present');
    const name=a.name??variable;
    if(a.type!=='value'&&panel.buttons?.some((b:Obj)=>b.id===name))throw Error('Duplicate placeholder label');
    const previous=panel.text;
    const values:Obj={variable,type:a.type,value:a.value};
    if(a.type!=='value')values.name=name;
    if(a.type==='impulse')values.duration=a.duration;
    confirmNative('create_variable_placeholder',values);
    const line=panel.text.trimEnd().split('\n').pop();
    if(panel.text===previous||!line?.startsWith(variable+' = '))throw Error('Placeholder not appended');
    h.Project.saved=false;
    return {variable,type:a.type,line};
  }
  case 'weights':{
    const meshes=h.Mesh?.selected;
    if(meshes?.length!==1||meshes[0].locked||meshes[0].uuid!==a.mesh)throw Error('Select only the requested unlocked mesh');
    const mesh=meshes[0],bone=mesh.getArmature()?.getAllBones().find((b:Obj)=>b.uuid===a.bone);
    if(!bone||bone.locked)throw Error('Missing or locked armature bone');
    const all=h.BarItems.selection_mode.value==='object';
    if(all&&!a.all)throw Error('Object mode requires all:true');
    const vertices=all?Object.keys(mesh.vertices):mesh.getSelectedVertices().slice();
    if(!vertices.length)throw Error('No selected vertices');
    confirmNative('set_vertex_weights',{bone:a.bone,weight:a.weight,overwrite:a.overwrite});
    if(vertices.some((v:string)=>Math.abs((bone.getVertexWeight(mesh,v)??0)-a.weight)>1e-5))throw Error('Weight readback failed');
    return {mesh:a.mesh,bone:a.bone,vertices:vertices.length,weight:a.weight,overwrite:a.overwrite};
  }
  case 'video':{
    const ref=h.Project.reference_images?.find((r:Obj)=>r.uuid===a.uuid&&r.is_video);
    if(!ref?.video)throw Error('Select a loaded video reference by UUID');
    const video=ref.video;
    if(a.time!==undefined){
      if(!Number.isFinite(video.duration)||a.time>video.duration)throw Error('Video not loaded or seek out of range');
      video.currentTime=a.time;
    }
    if(a.volume!==undefined)video.volume=a.volume;
    if(a.muted!==undefined)video.muted=a.muted;
    if(a.play===false)video.pause();
    if(a.play===true)await video.play();
    return {time:video.currentTime,volume:video.volume,muted:video.muted,playing:!video.paused};
  }
  case 'plane':{
    const tex=h.Texture?.all.find((v:Obj)=>v.uuid===a.texture);
    if(!tex?.canvas?.width||!h.ReferenceImage?.properties?.plane_position||h.Format?.image_editor)throw Error('Need a loaded texture and 3D editor');
    const ref=new h.ReferenceImage({name:'MCP plane',source:tex.canvas.toDataURL('image/png'),view_mode:'plane',plane_position:a.position,
      plane_rotation:a.rotation,size:[a.width,a.width*tex.canvas.height/tex.canvas.width],scope:'project'});
    ref.addAsReference();
    h.Project.saved=false;
    return {uuid:ref.uuid,mode:ref.view_mode,position:ref.plane_position};
  }
 }
}

export function blockbench52(){
 const tool=zodTool('mc_blockbench_52','Blockbench 5.2 controls. Start with op:coverage or list. mesh_edit uses selected faces, layer opacity 0-100, brush opacity 0-255; group/retime preview unless apply:true. Requires matching mode and selection. pbr, placeholder and weights confirm native forms; interactive opens UI; mesh creates a primitive; plane uses a project texture UUID. Preview transforms are temporary.',schema,raw=>native(raw as z.infer<typeof schema>));
 // MCP requires an object root even for a discriminated union.
 tool.inputSchema={type:"object",...tool.inputSchema};
 return tool;
}
