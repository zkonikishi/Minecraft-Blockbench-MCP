// Invoked only by the isolated desktop QA harness. This synthetic project
// contains two embedded PNGs, a mirrored UV and an intentional mid-clip hit.
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID as uuid} from 'node:crypto';
import assert from 'node:assert/strict';
export async function refineDesktop({evaluate,record,fromOperation,output,client}){
  const source=await evaluate(`(()=>{
    const c=document.createElement('canvas'); c.width=c.height=64;
    const ctx=c.getContext('2d');
    for(let x=0;x<8;x++)for(let y=0;y<8;y++){
      ctx.fillStyle='rgb('+(60+x*20)+','+(45+y*20)+','+((x+y)%2?105:150)+')';
      ctx.fillRect(8+x,8+y,1,1);
    }
    return c.toDataURL('image/png');
  })()`);
  const groups=['base','cap'].map(name=>({uuid:uuid(),name,origin:[0,0,0],children:[]}));
  const elements=groups.map(({name},i)=>({
    type:'cube',uuid:uuid(),name:name+'_shape',box_uv:false,autouv:0,origin:[0,0,0],
    from:i?[-1,8,-1]:[-3,0,-1],to:i?[1,10,1]:[3,7,1],
    faces:Object.fromEntries(['north','east','south','west','up','down'].map(side=>
      [side,{texture:i,uv:side==='north'?[16,8,8,16]:[8,8,16,16],rotation:side==='east'?90:0}]))
  }));
  const model={name:'refinement',meta:{format_version:'5.0',model_format:'free',box_uv:false},
    resolution:{width:64,height:64},groups,elements,
    outliner:groups.map((g,i)=>({uuid:g.uuid,children:[elements[i].uuid]})),
    textures:['fabric','fabric_copy'].map((name,i)=>({name,id:String(i),uuid:uuid(),source,internal:true,width:64,height:64,uv_width:64,uv_height:64})),
    animations:[{uuid:uuid(),name:'dip',length:1,snapping:40,loop:'loop',override:false,
      animators:{[groups[1].uuid]:{name:'cap',type:'bone',keyframes:[0,-3,0].map((y,i)=>({
        uuid:uuid(),time:i/2,channel:'position',interpolation:'linear',data_points:[{x:'0',y:String(y),z:'0'}]
      }))}}}]};
  await fromOperation('mc_import_bbmodel',{model,name:model.name},{detail:'full'});
  const settle=async()=>await evaluate(`(async()=>{
    Modes.options.edit.select();
    for(let i=0;i<60&&Texture.all.some(t=>t.error||!t.canvas.width||!t.img.complete);i++)await new Promise(r=>setTimeout(r,50));
    await new Promise(r=>setTimeout(r,200));
    return {uuid:Project.uuid,cubes:Cube.all.length,textures:Texture.all.length,
      sheets:Texture.all.map(t=>({frameCount:t.frameCount,error:t.error,w:t.canvas.width})),
      uv:Cube.all.find(c=>c.name==='base_shape').faces.north.uv.slice()};
  })()`);
  const before=await settle();
  const faceMapping=await evaluate(`(()=>{
    const mesh=Cube.all[0].mesh;
    const {position:p,uv:u,normal:n}=mesh.geometry.attributes;
    return Array.from({length:p.count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i),n.getX(i),n.getY(i),n.getZ(i),Math.round(u.getX(i)*64),Math.round((1-u.getY(i))*64)]);
  })()`);
  // Native 5.2 face orientation: the top starts at (-X,-Z), bottom at (-X,+Z).
  for(const [x,y,z,nx,ny,nz,u,v] of faceMapping){
    if(ny)assert.deepEqual([u,v],[x<0?8:16,z*ny<0?8:16]);
    if(nx===1)assert.deepEqual([u,v],[y===7?8:16,z<0?8:16]);
  }
  const frame=async(name)=>{
    await fromOperation('mc_preview_animation',{animation:'dip',time:.5});
    const gap=await evaluate(`(()=>{
      const bounds=c=>new THREE.Box3().setFromObject(c.mesh);
      return bounds(Cube.all.find(c=>c.name==='cap_shape')).min.y-bounds(Cube.all.find(c=>c.name==='base_shape')).max.y;
    })()`);
    const shot=await fromOperation('mc_visual_capture',{views:['north'],frame:{center:[0,5,0],span:13},max_edge:512},{expectImage:true});
    writeFileSync(resolve(output,'refine-'+name+'.png'),Buffer.from(shot.images[0].data,'base64'));
    await fromOperation('mc_preview_animation',{mode:'edit'});
    return gap;
  };
  const beforeGap=await frame('before');
  const repair=async args=>(await record('mc_model_optimize',{action:'repair',args,detail:'full'})).env.data;
  const refine={round:[{cube:'base_shape',radius:1.5,steps:3}],dedup_textures:true,auto_uv:true,
    motion:{animation:'dip',moving:'cap',against:['base'],axis:'y',max_shift:3}};
  const plan=await repair({refine});
  if(!plan.ticket||plan.geometry.added!==6||plan.atlas.removedTextures!==1||plan.atlas.packedTextures!==1||
     !plan.motion.collidingSamples)throw Error('Unexpected refinement preview '+JSON.stringify({before,plan:{...plan,ticket:undefined}}).slice(0,1100));
  assert.deepEqual(await settle(),before);
  const confirm={commit:true,ticket:plan.ticket};
  const done=await repair(confirm);
  const after=await settle();
  assert.notEqual(after.uuid,before.uuid);
  assert.equal(after.cubes,8);assert.equal(after.textures,1);assert.equal(after.sheets[0].w,16);
  assert(after.uv[0]>after.uv[2]);assert.equal(done.verified.collidingSamples,0);
  const afterGap=await frame('after');
  assert(beforeGap< -1.9&&afterGap>=.039,'independent native depth '+JSON.stringify({beforeGap,afterGap}));
  const intact=await evaluate(`(()=>{const p=ModelProject.all.find(p=>p.uuid===${JSON.stringify(before.uuid)});return p?.elements?.length===2&&p.textures.length===2})()`);
  assert(intact,'original tab was modified');
  const replay=await client.callTool({name:'mc_model_optimize',arguments:{action:'repair',args:confirm}});
  assert.equal(replay.isError,true);
  const exported=(await fromOperation('mc_export_engine_variants',{},{detail:'full'})).env.data.variants;
  for(const v of exported){
    assert(v.report.ok);assert.equal(v.model.textures.length,1);
    assert.equal(v.model.elements.length,8);
    assert(v.model.elements.every(c=>Object.values(c.faces).every(f=>f.texture===null||f.texture===0)));
    writeFileSync(resolve(output,'refined-'+v.target+'.bbmodel'),JSON.stringify(v.model));
  }
  const file=resolve(output,'refined-modelengine.bbmodel');
  await evaluate(`(async()=>{const file=${JSON.stringify(file)},old=Project.uuid;
    const files=await new Promise(r=>Blockbench.read([file],{readtype:'text'},r));
    await Codecs.project.load(JSON.parse(files[0].content),{path:file});
    if(Project.uuid===old)throw Error('new tab missing');return true})()`);
  const reopened=await settle();
  assert.equal(reopened.cubes,8);assert.equal(reopened.textures,1);
  assert.deepEqual(reopened.uv,after.uv);
  assert(Math.abs((await frame('reopen'))-afterGap)<.0001);
  // A rotated group with a side collision. Moving out along the wrong
  // local X sign would drive the cap deeper into the body.
  const sideways=structuredClone(model);
  const b=sideways.groups[1];
  b.origin=[3.5,3,0];b.rotation=[0,0,12];
  sideways.elements[1].from=[2.5,2,-.6];sideways.elements[1].to=[4.5,4,.6];
  sideways.animations[0].animators[b.uuid].keyframes.forEach((k,i)=>{
    k.channel='rotation';k.data_points[0]={x:'0',y:'0',z:String(i===1?9:0)};
  });
  await fromOperation('mc_import_bbmodel',{model:sideways,name:'lateral'},{detail:'full'});
  await settle();
  const motion={...refine.motion,axis:'x',max_shift:1.4};
  const snapshot=()=>evaluate('JSON.stringify(Codecs.project.compile({raw:true,bitmaps:true,absolute_paths:false}))');
  const start=await snapshot();
  const blocked=await repair({refine:{motion:{...motion,max_shift:.01}}});
  assert(start===await snapshot(),'Preview changed the authored project');
  assert(blocked.motion.blocked&&!blocked.ticket);
  const sidePlan=await repair({refine:{motion}});
  assert(sidePlan.ticket);
  const side=await repair({commit:true,ticket:sidePlan.ticket});
  assert.equal(side.verified.collidingSamples,0);
  assert.equal(side.verified.samples,81);assert.equal(done.verified.samples,81);
  assert(done.motion.newKeys<12,'Redundant position keys retained');
  return {lateralBefore:side.motion,lateral:side.verified,before,after,geometry:done.geometry,atlas:done.atlas,motion:done.motion,verified:done.verified,
    beforeGap,afterGap,sourceIntact:intact,replayRejected:true,exported:exported.map(v=>v.target),reopened};
}

export async function refineFigure({evaluate,record,fromOperation,output}){
  await fromOperation('mc_preview_animation',{mode:'edit'});
  const info=()=>evaluate('({uuid:Project.uuid,cubes:Cube.all.length,bones:Group.all.length,clips:Animation.all.length})');
  const before=await info();
  const sizes=await evaluate('Object.fromEntries(Cube.all.map(c=>[c.name,c.to.map((x,i)=>x-c.from[i])]))');
  const refine={round:[['locks_bun','y',1.6],['locks_cap','y',1.4],['face_jaw','y',1.1],
      ['face_chin','y',1.1],['rose','z',.65],['fan_gem','z',.8],['bell_gem','z',.46],
      ['left_sleeve_tail','z',.55],['right_sleeve_tail','z',.55],['belt_gem','z',.5]]
    .map(([cube,axis,radius])=>({cube,axis,steps:3,
      radius:Math.min(radius,.43*Math.min(...sizes[cube].filter((_,i)=>'xyz'[i]!==axis)))}))};
  const call=async args=>(await record('mc_model_optimize',{action:'repair',args,detail:'full'})).env.data;
  const plan=await call({refine});assert(plan.ticket);
  const done=await call({ticket:plan.ticket,commit:true});
  const after=await info();
  assert.notEqual(after.uuid,before.uuid);assert.equal(after.bones,before.bones);
  assert.equal(after.clips,before.clips);assert.equal(after.cubes,before.cubes+60);
  assert.equal(done.staticPassed,true);
  const shot=await fromOperation('craft_capture_views',{views:['north','iso'],max_edge:720,format:'png'},{expectImage:true});
  shot.images.forEach((img,i)=>writeFileSync(resolve(output,'figure-refined-'+i+'.png'),Buffer.from(img.data,'base64')));
  const preview=await fromOperation('mc_export_engine_variants',{brief:true},{detail:'full'});
  assert(preview.env.data.variants.every(v=>v.report.ok));
  return {before,after,geometry:done.geometry,dualPreview:true};
}
