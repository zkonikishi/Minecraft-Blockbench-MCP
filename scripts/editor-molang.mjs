import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

// Isolated desktop fixture, invoked by v2-editor-engine-export.mjs.
export async function exerciseMotion({evaluate,record,byId,out,client}){
  const motion=async args=>(await record('mc_animation_generate',{action:'molang',args:{dry_run:false,...args},detail:'full'})).data;
  await record('mc_project_create',{action:'create',args:{name:'bb300d6_probe',target:'both',texture_size:16}});
  await byId('mc_scaffold_creature',{archetype:'biped',hitbox:true});
  await byId('craft_ensure_texture',{name:'probe_skin',width:128,height:128,fill:'#309885'});
  await byId('craft_pack_box_uv',{mode:'face',auto_resize:true});
  const idle=await motion({name:'idle',mode:'generate',tracks:[
    {bone:'left_arm',preset:'breath',amplitude:28},{bone:'right_arm',preset:'mythic',amplitude:42,variable:'bb_probe'}]});
  const profile={usage:'mob',molang_extension:'present',molang:{java:21,entity:'mob',variables:idle.bindings},adapt:{model_id:'bb300d6_probe'}};
  const exportProbe=async()=> (await byId('mc_export_engine_variants',{profile},{detail:'full'})).data.variants.find(v=>v.target==='modelengine');
  const probe=await exportProbe();
  assert(probe.report.ok,JSON.stringify(probe.report.findings).slice(0,600));
  assert.equal(probe.report.compatibility.axes.expressions,2);
  const file=resolve(out,'bb300d6_probe.bbmodel');
  writeFileSync(file,JSON.stringify(probe.model,null,2));
  const preview=await motion({mode:'preview',name:'sample',animation:'idle',frames:[
    {tick:0,values:{'mythic.var.bb_probe':0}},{tick:5,values:{'mythic.var.bb_probe':1}},{tick:10,values:{'mythic.var.bb_probe':-1}}]});
  assert.equal(preview.keys,42);
  const breath=await motion({mode:'generate',name:'breath',tracks:[{bone:'body',preset:'breath',amplitude:3}]});
  const bake=await motion({mode:'bake',name:'breath_baked',animation:'breath'});
  assert.equal(bake.keys,21);
  const tracks=[{bone:'left_leg',preset:'walk'},{bone:'right_leg',preset:'walk',phase:180},
    {bone:'head',preset:'hit'},{bone:'body',preset:'inertia',axis:'z'}];
  const walk=await motion({mode:'generate',name:'walk',tracks});
  const sim=await motion({mode:'preview',name:'walk_demo',animation:'walk',frames:[{tick:0,values:{
    'q.modified_distance_moved':0,'q.modified_move_speed':1,'q.invulnerable_ticks':10,'q.ground_speed':4.3}}]});
  assert.equal(sim.keys,84);
  // Only in the disposable review project. A solid hitbox otherwise occludes
  // the arms in the viewport. The server probe above keeps its original box.
  assert(await evaluate('(()=>{const box=Cube.all.find(c=>c.name==="hitbox_shape");if(!box)return false;box.visibility=false;Canvas.updateVisibility();return box.export!==false;})()'));
  const full=await exportProbe();
  assert.equal(full.report.ok,true);
  const at=(clip,name,time,axis='x')=>{
    const a=full.model.animations.find(c=>c.name===clip);
    const b=Object.values(a.animators).find(b=>b.name===name);
    return Number(b.keyframes.find(k=>Math.abs(k.time-time)<.00001).data_points[0][axis]);
  };
  const values=[at('sample','left_arm',.25),at('sample','right_arm',.25),at('sample','right_arm',.5),at('breath_baked','body',.25),
    at('walk_demo','left_leg',0),at('walk_demo','right_leg',0),at('walk_demo','head',0),at('walk_demo','body',.25,'z')];
  assert.deepEqual(values,[28,42,-42,3,32,-32,12,6]);
  writeFileSync(resolve(out,'motion-review.bbmodel'),JSON.stringify(full.model,null,2));
  // Read the framebuffer through the actual public preview action, not the serialized keys.
  const times=[0,.25,.5,.75];
  const capture=await client.callTool({name:'mc_animation_preview',arguments:{action:'visual_animation',
    args:{animation:'sample',times,views:['iso'],max_edge:420},detail:'full'}});
  const images=capture.content.filter(c=>c.type==='image'&&c.mimeType==='image/png');
  assert.equal(images.length,times.length,String(capture.content[0]?.text).slice(0,300));
  assert(new Set(images.map(i=>i.data)).size>=3,'Preview frames do not change');
  for(const [index,image] of images.entries())writeFileSync(resolve(out,'pose-'+index+'.png'),Buffer.from(image.data,'base64'));
  const nativeAngles=await evaluate('(()=>{Modes.options.animate.select();Animation.all.find(a=>a.name==="sample").select();return [.25,.5].map(time=>{Timeline.setTime(time);Animator.preview();return ["left_arm","right_arm"].map(name=>Math.round(Group.all.find(b=>b.name===name).mesh.rotation.x*180/Math.PI));});})()');
  assert.equal(Math.abs(nativeAngles[0][0]),28);
  assert.equal(Math.abs(nativeAngles[0][1]),42);
  assert.equal(nativeAngles[0][1],-nativeAngles[1][1]);
  await evaluate('Modes.options.edit.select();true');
  const bm=await motion({mode:'generate',name:'bm_walk',engine:'bettermodel',tracks});
  assert.equal(bm.keys,84);
  const reopened=await evaluate('(async()=>{const path='+JSON.stringify(file)+';const files=await new Promise(r=>Blockbench.read([path],{readtype:"text"},r));const old=Project.uuid;await Codecs.project.load(JSON.parse(files[0].content),{path});return {fresh:Project.uuid!==old,arms:Object.values(Project.animations.find(a=>a.name==="idle").animators).flatMap(b=>b.keyframes.map(k=>k.data_points[0].x))};})()');
  assert(reopened.fresh&&reopened.arms.some(x=>String(x).includes('q.anim_time'))&&reopened.arms.some(x=>String(x).includes('mythic.var.bb_probe')));
  return {values,reopened,profile,previewTimes:times,nativeAngles,keys:[idle,preview,breath,bake,walk,sim,bm].map(x=>x.keys),runtimeVerified:false};
}
