import {sceneLink} from './scene-export.mjs';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

export async function exerciseDirector({record,byId,out,client,evaluate,dragon,stage}){
  const save=(name,item)=>{const path=join(out,name+'.json');writeFileSync(path,JSON.stringify(item,null,2));return path;};
  const id='gate_warden';
  await record('mc_project_create',{action:'create',args:{name:id,target:'both',texture_size:16}});
  await byId('mc_scaffold_creature',{archetype:'biped',hitbox:true});
  await byId('mc_create_animation_set',{});
  for(const [animation,node,angles] of [['attack','right_arm',[0,74,0]],['hurt','head',[0,28,0]],
      ['idle','head',[0,5,0]],['walk','left_leg',[-15,15,-15]],['spawn','body',[10,5,0]],['death','body',[0,14,60]]]){
    await byId('mc_transform_keyframes',{animation,node,replace:true,keys:angles.map((angle,i)=>({
      time:i/2,channel:'rotation',value:[angle,0,0]}))});
  }
  await byId('craft_ensure_texture',{name:'warden_skin',width:128,height:128,fill:'#306982'});
  await byId('craft_pack_box_uv',{mode:'face',auto_resize:true});
  const profile={usage:'mob',adapt:{model_id:id,align_ticks:true}};
  const manifest=await stage({profile:save('warden-profile',profile),out:join(out,id)});
  const models=Object.fromEntries((await byId('mc_export_engine_variants',{profile},{detail:'full'})).data.variants.map(v=>[v.target,v.model]));
  const combat={id:'beacon',model:id,plugins:['MythicMobs','MythicDungeons','ModelEngine'],skills:['BenchWindup'],
    animations:{attack:{clip:'attack'},damaged:{clip:'hurt'}}};
  save('director-combat',combat);
  const cast={mcp_editor_export:dragon};
  const scene={id:'beacon',world:'stage',origin:[0,64,0],model:id,owner:'typewriter',
    typewriter:{speaker:'守灯人'},
    actors:[{id:'warden',model:id,position:[0,0,0]},{id:'dragon',model:'mcp_editor_export',position:[5,0,-3],eye:2.4}],
    skills:combat.skills,points:[
      {tick:0,position:[-4,67,7],focus:'warden'},{tick:38,position:[-1.4,65.7,3],focus:'warden',easing:'STEP'},
      {tick:52,position:[4,65.2,2],focus:'dragon'},{tick:100,position:[9,66,-1],focus:'dragon'},
      {tick:148,position:[4,66,4],focus:'warden'},{tick:210,position:[2,67,8],focus:'dragon',easing:'STEP'},
      {tick:220,position:[2,67,8],focus:'dragon'}],
    cues:[{kind:'dialogue',tick:2,end:47,title:'渡口 · 最后一盏灯',text:'风停了，灯怎么还在晃？'},
      {kind:'clip',tick:12,actor:'warden',clip:'attack'},{kind:'clip',tick:12,actor:'dragon',clip:'spawn'},
      {kind:'sound',tick:34,end:74,sound:'minecraft:block.bell.use',volume:.55,pitch:.82},
      {kind:'dialogue',tick:52,end:96,text:'别敲第二声。'},
      {kind:'clip',tick:64,actor:'dragon',clip:'attack'},{kind:'clip',tick:68,actor:'warden',clip:'hurt'},
      {kind:'dialogue',tick:102,end:159,text:'它不是来袭城的。你看它的翅膀。'},
      {kind:'clip',tick:123,actor:'dragon',clip:'hurt'},{kind:'dialogue',tick:164,end:220,text:'替我举着灯。我要过去。'}],
    story:{start:'cross',entries:['cross','stay','go'],nodes:[
      {entry:'cross',text:'你要跟我一起去吗？',choices:[{label:'我来举灯。',to:'go'},{label:'我守着渡口。',to:'stay'}]},
      {entry:'stay',text:'好。听见两声钟就关门。'},{entry:'go',text:'慢些，别让影子压到它的伤口。'}]}};
  const proofs={};
  for(const kind of ['native','hybrid']){
    const recipe=structuredClone(scene);
    if(kind==='hybrid'){
      recipe.id='beacon_mm';recipe.owner='mythicmobs';
      delete recipe.origin;recipe.world='~';
      recipe.points=recipe.points.map(p=>({...p,position:p.position.map((x,i)=>x-scene.origin[i])}));
    }
    save('director-'+kind,recipe);
    const pack=async detail=>(await record('mc_server_package',{action:'package',args:{profile,cast,scene:recipe},detail})).data;
    const full=await pack('full'),summary=await pack('minimal');
    const validation=(await record('mc_server_validate',{action:'validate',args:{manifest,models,cast,scene:recipe},detail:'full'})).data;
    assert.deepEqual(manifest,full.manifest);
    assert.deepEqual(validation.scene.hashes,full.scene.hashes);
    assert.deepEqual(summary.scene.hashes,full.scene.hashes);assert(!summary.scene.files);
    assert.equal(full.scene.callbacks,1);assert.equal(full.scene.nativePages,3);
    const {files,...receipt}=full.scene;
    proofs[kind]={...receipt,summaryBytes:Buffer.byteLength(JSON.stringify(summary)),fullBytes:Buffer.byteLength(JSON.stringify(full))};
  }
  const bad=structuredClone(cast);bad.mcp_editor_export.models.modelengine.name='wrong';
  const rejected=await client.callTool({name:'mc_server_package',arguments:{action:'package',args:{profile,cast:bad,scene}}});
  const denial=JSON.parse(rejected.content[0].text);
  assert.equal(denial.code,'SCENE_REJECTED');
  assert.match(denial.data.message,/SCENE_CAST_HASH/);
  const actorPose=await evaluate('(()=>{const box=Cube.all.find(c=>c.name==="hitbox_shape");if(box){box.visibility=false;Canvas.updateVisibility();}Modes.options.animate.select();Animation.all.find(a=>a.name==="attack").select();return [0,.5].map(t=>{Timeline.setTime(t);Animator.preview();return Math.round(Group.all.find(b=>b.name==="right_arm").mesh.rotation.x*180/Math.PI);});})()');
  assert.equal(Math.abs(actorPose[1]-actorPose[0]),74);
  await evaluate('Modes.options.edit.select();true');
  const pose=await client.callTool({name:'mc_animation_preview',arguments:{action:'visual_animation',args:{
    animation:'attack',times:[0,.5],views:['iso'],max_edge:420},detail:'full'}});
  const images=pose.content.filter(c=>c.type==='image');
  assert.equal(images.length,2,String(pose.content[0]?.text).slice(0,400));assert.notEqual(images[0].data,images[1].data);
  images.forEach((img,i)=>writeFileSync(join(out,'warden-'+i+'.png'),Buffer.from(img.data,'base64')));
  const joint=await sceneLink({recipe:join(out,'director-native.json'),manifest:join(out,id,'handoff.json'),out:join(out,'stage')});
  assert.deepEqual(joint.hashes,proofs.native.hashes);assert(joint.stage?.generated,joint.stage?.reason);
  const stagePath=join(out,'stage',joint.stage.file);
  const playback=await evaluate('(async()=>{const path='+JSON.stringify(stagePath)+';const files=await new Promise(r=>Blockbench.read([path],{readtype:"text"},r));const old=Project.uuid;await Codecs.project.load(JSON.parse(files[0].content),{path});Modes.options.animate.select();const clip=Animation.all.find(a=>a.name==="rehearsal");clip.select();const poses=[.6,1.1,3.9].map(time=>{Timeline.setTime(time);Animator.preview();return ["warden_right_arm","dragon_neck","warden_head","dragon_jaw"].map(name=>Math.round(Group.all.find(g=>g.name===name).mesh.rotation.x*180/Math.PI));});return {fresh:old!==Project.uuid,poses,length:clip.length,textures:Texture.all.length,cubes:Cube.all.length};})()');
  assert(playback.fresh&&playback.textures===2&&playback.length===11,JSON.stringify(playback));
  assert.deepEqual(playback.poses[1].slice(0,2).map(Math.abs),[74,8],JSON.stringify(playback));
  assert.equal(Math.abs(playback.poses[2][2]),28);
  assert(Math.abs(playback.poses[2][3])>=20);
  await evaluate('Modes.options.edit.select();true');
  const capture=await client.callTool({name:'mc_animation_preview',arguments:{action:'visual_animation',args:{
    animation:'rehearsal',times:[.6,1.1,3.9],views:['iso'],max_edge:512},detail:'full'}});
  const frames=capture.content.filter(c=>c.type==='image');
  assert.equal(frames.length,3,String(capture.content[0]?.text).slice(0,300));
  assert.equal(new Set(frames.map(a=>a.data)).size,3);
  frames.forEach((img,i)=>writeFileSync(join(out,'rehearsal-'+i+'.png'),Buffer.from(img.data,'base64')));
  return {...proofs,manifest,rejectedTamper:true,desktopFrames:images.length+frames.length,actorPose,playback,stage:joint.stage};
}
