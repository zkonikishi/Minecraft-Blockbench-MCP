import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compileMotion,verifyEditorFrames} from '../relay/motion-reference.mjs';
import {randomUUID as uuid} from 'node:crypto';
import assert from 'node:assert/strict';

const id='bb300d11_probe';
export function sheet(){
  const c=document.createElement('canvas');c.width=c.height=64;
  const d=c.getContext('2d');
  ['#142137','#1c626b','#22a49b','#d48c3f','#ffdb86','#bc3d41','#99fff5','#29334c'].forEach((color,i)=>{
    const x=i*8;
    d.fillStyle=color;d.fillRect(x,0,8,8);
    for(let j=0;j<8;j++){
      d.fillStyle='rgba(0,0,0,.14)';d.fillRect(x,j,1,1);d.fillRect(x,7,8,1);
      d.fillStyle='rgba(255,255,255,.11)';d.fillRect(x+j,0,1,1);d.fillRect(x+(j*3)%8,j,1,1);
    }
    if(i===2){d.fillStyle='#f3ba68';d.fillRect(x,6,8,1);d.fillRect(x+3,1,2,2);d.fillRect(x+2,2,4,1)}
  });
  return c.toDataURL();
}
export function fixture(source){
  const m={name:id,model_identifier:id,meta:{format_version:'5.0',model_format:'free',box_uv:false},
    resolution:{width:64,height:64},groups:[],elements:[],outliner:[],textures:[{name:'jade_d11',id:'0',uuid:uuid(),source,internal:true,width:64,height:64,uv_width:64,uv_height:64}],animations:[]};
  const animators={};
  function bone(name,origin){
    const group={name,uuid:uuid(),origin,children:[]},node={uuid:group.uuid,children:[]};
    m.groups.push(group);m.outliner.push(node);
    function box(name,from,to,n){
      const k=uuid();node.children.push(k);
      m.elements.push({name,uuid:k,type:'cube',from,to,origin,box_uv:false,autouv:0,
        faces:Object.fromEntries(['north','east','south','west','up','down'].map(side=>[side,{texture:0,uv:[8*n,0,8*n+8,8]}]))});
    }
    box.track=(channel,axis,values)=>{
      const a=animators[group.uuid]??={name,type:'bone',keyframes:[]};
      values.forEach((v,i)=>a.keyframes.push({uuid:uuid(),time:2*i/(values.length-1),channel,interpolation:'linear',
        data_points:[{x:'0',y:'0',z:'0',[axis]:String(v)}]}));
    };
    return box;
  }
  bone('hitbox',[0,21,0])('bounds',[-5,0,-5],[5,26,5],0);
  const b=bone('body',[0,9,0]);
  b('torso_shape',[-4,8,-2.5],[4,18,2.5],1);b('belt',[-4.1,10,-2.6],[4.1,11.5,2.6],0);
  b('buckle',[-1,9.8,-3],[1,11.7,-2.6],3);b('collar',[-4.15,16,-2.7],[4.15,18,2.7],5);
  b('mantle_cape',[-5,3,3.25],[5,17,4.25],2);
  const h=bone('helm',[0,18,0]);
  h('mask',[-4,18,-3.5],[4,25,3.5],0);h('visor',[-3.4,20,-3.7],[3.4,22.5,-3.5],7);
  h('hat',[-5,23,-4],[5,24,4],3);h('crown',[-3,25,-2.5],[3,26,2.5],2);
  h('crest',[-.6,21,-4.1],[.6,25,-3.7],4);h.track('rotation','y',[0,-22,12,8,0]);
  for(const s of [-1,1]){
    const side=s>0?'east':'west',x=6*s;
    h('eye_'+side,[s*1.85-.8,20.8,-3.85],[s*1.85+.8,21.8,-3.7],6);
    h('fin_'+side,[s*4.4-.5,23,-.6],[s*4.4+.5,27,.6],4);
    const a=bone(side,[x,16,0]);
    a('sleeve_'+side,[x-1.45,9,-2],[x+1.45,17,2],2);
    a('cuff_'+side,[x-1.48,9,-2.1],[x+1.48,10,2.1],4);
    a('hand_'+side,[x-1.2,7.5,-1.5],[x+1.2,9,1.5],0);
    a.track('position','x',[0,-s*1.9,-s*.8,0,0]);
    a.track('rotation','x',[0,18,70,32,0]);
    b('leg_'+side,[s*2-.0-1.65,1,-1.8],[s*2+1.65,8,1.8],7);
    b('boot_'+side,[s*2-1.8,0,-2.3],[s*2+1.8,2,1.9],0);
  }
  m.animations.push({uuid:uuid(),name:'salute',loop:'once',length:2,snapping:20,override:false,animators});
  return m;
}
export async function exerciseDev9({evaluate,record,byId,out,client,stage}){
  const save=(name,obj)=>writeFileSync(join(out,name),JSON.stringify(obj,null,2));
  const model=fixture(await evaluate('('+sheet.toString()+')()'));
  await byId('mc_import_bbmodel',{model,name:id},{detail:'full'});
  const settle=()=>evaluate(`(async()=>{Modes.options.edit.select();await new Promise(r=>setTimeout(r,320));return {id:Project.uuid,bones:Group.all.length,cubes:Cube.all.length,err:Texture.all[0].error}})()`);
  const start=await settle();
  async function apply(refine){
    const repair=async args=>(await record('mc_model_optimize',{action:'repair',args,detail:'full'})).data;
    const plan=await repair({refine});assert(plan.ticket,JSON.stringify(plan).slice(0,650));
    const result=await repair({commit:true,ticket:plan.ticket});
    assert(result.editorVerified);return result;
  }
  const spec={round:[{cube:'mask',axis:'z',radius:1.5,steps:3}],
    rig:[{cube:'mantle_cape',prefix:'silk',taper:.18,bend:1,segments:4}],
    cloth:[{prefix:'silk',animation:'salute',driver:'east',wind:12,limit:18,smoothing:.9,settle_ticks:3,release_angle:.24}]};
  const pass1=await apply(spec),mid=await settle();assert.equal(mid.bones,start.bones+4);
  const repairs=['east','west'].map(moving=>({animation:'salute',moving,against:['torso_shape'],axis:'x',fps:20,max_shift:3}));
  const pass2=await apply({repairs}),end=await settle();
  assert(pass2.repairs.every(r=>r.collidingSamples>0)&&pass2.verifiedRepairs.every(r=>!r.collidingSamples));
  assert.equal(new Set([start.id,mid.id,end.id]).size,3);
  const report={start,mid,end,pass1,pass2};
  save('rig.json',report);
  const profile={usage:'mob',skills:['BB11Pulse'],adapt:{model_id:id,align_ticks:true,callbacks:[{clip:'salute',tick:6,skill:'BB11Pulse'}]}};
  save('probe-profile.json',profile);
  const manifest=await stage({profile:join(out,'probe-profile.json'),out:join(out,id)});
  const me=JSON.parse(readFileSync(join(out,id,'modelengine.bbmodel'),'utf8'));
  const tracks=Object.values(me.animations.find(a=>a.name==='salute').animators);
  assert.equal(tracks.filter(a=>a.name?.startsWith('silk_')&&a.keyframes.length===41).length,4);
  const fx={id:'BB11Pulse',model:id,clip:'salute',tick:6,layers:[
    {id:'tails',shape:'comet',easing:'smooth',spread:.68,turns:.84,angle:16,tilt:9,
     particle:'end_rod',height:1.12,rise:1.92,radius:1.26,start:0,end:12,every:3,count:6},
    {id:'bloom',shape:'lotus',particle:'soul_fire_flame',petals:4,height:1.63,rise:-1.15,
     easing:'out',spread:.16,turns:-.16,angle:45,radius:1.86,start:6,end:18,every:3,count:8}
  ],sound:{id:'block.amethyst_block.chime'}};
  const packed=(await record('mc_server_package',{action:'package',args:{profile,fx},detail:'full'})).data;
  assert.equal(packed.fx.points,70);assert.deepEqual(manifest,packed.manifest);
  const filesBase64=Object.fromEntries(['modelengine','bettermodel'].map(n=>[n,readFileSync(join(out,id,n+'.bbmodel')).toString('base64')]));
  const checked=(await record('mc_server_validate',{action:'validate',args:{manifest,filesBase64,fx},detail:'full'})).data;
  assert.deepEqual(checked.fx,packed.fx);
  save('pulse.json',fx);save('pulse-check.json',checked.fx);report.effects=checked.fx.points;
  await evaluate(`(()=>{Cube.all.find(c=>c.name==='bounds').visibility=false;Canvas.updateVisibility();Modes.options.animate.select();Animation.all.find(a=>a.name==='salute').select();Timeline.setTime(.5);Animator.preview();Modes.options.edit.select();return true})()`);
  // Read the real editor's evaluated poses before taking the two view strips.
  // These are editor observations, not game packets.
  const live=await evaluate(`(()=>{
    const frames=[];
    Modes.options.animate.select();
    const clip=Animation.all.find(a=>a.name==='salute');clip.select();
    try{
      for(let tick=0;tick<=40;tick++){
        Timeline.setTime(tick/20);Animator.preview();
        const groups=Group.all.map(g=>{
          const mesh=g.mesh;
          mesh.updateWorldMatrix(true,false);
          const p=mesh.getWorldPosition(new THREE.Vector3());
          const q=mesh.getWorldQuaternion(new THREE.Quaternion());
          return {name:g.name,p:p.toArray(),q:q.toArray()};
        });
        frames.push({tick,time:Timeline.time,groups});
      }
    }finally{Modes.options.edit.select()}
    return frames;
  })()`);
  save('editor-poses.json',live);
  report.originalMotion=verifyEditorFrames(compileMotion({
    model:readFileSync(join(out,id,'modelengine.bbmodel'),'utf8'),
    animation:'salute',sha256:manifest.models.modelengine
  }),live);
  save('motion-check.json',report.originalMotion);
  const frames=await client.callTool({name:'mc_animation_preview',arguments:{action:'visual_animation',args:{animation:'salute',times:[0,.5,1],views:['iso'],max_edge:512},detail:'full'}});
  const images=frames.content.filter(c=>c.type==='image');
  assert.equal(images.length,3,String(frames.content[0]?.text).slice(0,480));
  assert.equal(new Set(images.map(i=>i.data)).size,3);
  images.forEach((img,i)=>writeFileSync(join(out,'jade-'+i+'.png'),Buffer.from(img.data,'base64')));
  const front=await client.callTool({name:'mc_animation_preview',arguments:{action:'visual_animation',args:{animation:'salute',times:[0,.5,1],views:['north'],max_edge:512},detail:'full'}});
  const shots=front.content.filter(c=>c.type==='image');
  assert.equal(shots.length,3,String(front.content[0]?.text).slice(0,400));
  shots.forEach((img,i)=>writeFileSync(join(out,'front-'+i+'.png'),Buffer.from(img.data,'base64')));
  return {manifest,frames:images.length+shots.length,...report};
}
