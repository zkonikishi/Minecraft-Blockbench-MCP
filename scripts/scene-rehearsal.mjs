// Make a separate editor-only stage, NOT a deployable mob. No source paths,
// variables, event scripts or arbitrary project metadata are copied.
import {createHash} from 'node:crypto';
const uid=s=>createHash('sha256').update(s).digest('hex').replace(
  /^(........)(....).(...).(...)(............).*$/,'$1-$2-5$3-a$4-$5');
const fail=code=>{throw Error('REHEARSAL_'+code)};
const vec=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)?v:fail('VECTOR');

export function rehearsal(t,models){
  const clip={uuid:uid(t.id),name:'rehearsal',loop:'once',length:t.duration/20,snapping:20,animators:{}};
  const out={meta:{format_version:'5.0',model_format:'free',box_uv:false},
    name:t.id+'_review',groups:[],elements:[],textures:[],outliner:[],animations:[clip]};
  const textures=new Map();
  let keyCount=0;
  for(const actor of t.actors){
    const m=models.get(actor.model);
    if(!m?.groups?.length||!m.outliner?.length||!m.textures?.length)fail('BLOCKBENCH_5_CUBES_ONLY');
    out.resolution??=m.resolution;
    if(!out.resolution?.width||!out.resolution.height||out.resolution.width!==m.resolution?.width||
      out.resolution.height!==m.resolution.height)fail('MIXED_UV_SIZE');
    if(m.elements.length+out.elements.length>20000)fail('SIZE');
    const remap=id=>uid(actor.id+':'+id);
    const offset=v=>vec(v).map((x,i)=>x+actor.position[i]*16);
    if(!textures.has(actor.model)){
      textures.set(actor.model,out.textures.length);
      for(const tx of m.textures){
        if(!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(tx.source))fail('EMBEDDED_PNG_REQUIRED');
        const index=out.textures.length;
        out.textures.push({name:actor.model+'_'+index,id:String(index),uuid:uid('texture:'+index),
          source:tx.source,internal:true,width:tx.width,height:tx.height,uv_width:tx.uv_width,uv_height:tx.uv_height});
      }
    }
    const groups=new Map(),used=new Set(),known=new Set();
    const label=name=>actor.id+'_'+String(name).replace(/[^a-z0-9_]/gi,'_');
    for(const g of m.groups){
      if(!g.uuid||known.has(g.uuid))fail('DUPLICATE_ID');
      known.add(g.uuid);groups.set(g.uuid,label(g.name));
      out.groups.push({uuid:remap(g.uuid),name:label(g.name),origin:offset(g.origin),rotation:vec(g.rotation??[0,0,0]),
        visibility:g.visibility!==false&&g.name!=='hitbox'});
    }
    for(const e of m.elements){
      if(!e.uuid||known.has(e.uuid)||!e.faces||e.type&&e.type!=='cube')fail('CUBE');
      known.add(e.uuid);
      const faces={};
      for(const [side,f] of Object.entries(e.faces)){
        if(!['up','down','north','south','east','west'].includes(side))fail('FACE');
        const n=f.texture;
        if(n!=null&&(!Number.isInteger(n)||!m.textures[n]))fail('TEXTURE');
        faces[side]={uv:f.uv,rotation:f.rotation,texture:n==null?null:n+textures.get(actor.model)};
      }
      out.elements.push({uuid:remap(e.uuid),name:label(e.name),type:'cube',box_uv:false,faces,
        from:offset(e.from),to:offset(e.to),origin:offset(e.origin??[0,0,0]),rotation:vec(e.rotation??[0,0,0]),
        inflate:e.inflate,visibility:e.visibility!==false&&e.name!=='hitbox_shape'});
    }
    function branch(node,depth=0){
      const k=typeof node==='string'?node:node.uuid;
      if(!known.has(k)||used.has(k)||depth>128)fail('TREE');
      used.add(k);
      if(typeof node==='string')return remap(k);
      return {uuid:remap(k),isOpen:false,children:node.children.map(c=>branch(c,depth+1))};
    }
    const root=uid('cast_root:'+actor.id);
    out.groups.push({name:actor.id,uuid:root,origin:offset([0,0,0])});
    out.outliner.push({uuid:root,isOpen:false,children:m.outliner.map(c=>branch(c))});
    if(known.size!==used.size)fail('ORPHAN');
    const channels=new Map();
    for(const cue of t.tracks.filter(c=>c.actor===actor.id&&c.kind==='clip')){
      const anim=m.animations.find(a=>a.name===cue.clip);
      for(const [bone,b] of Object.entries(anim.animators)){
        if(bone==='effects'||b.type==='effect'||!b.keyframes?.length)continue;
        if(!groups.has(bone)||b.rotation_global||b.quaternion_interpolation)fail('BONE');
        const uuid=remap(bone);
        const a=clip.animators[uuid]??={type:'bone',name:groups.get(bone),keyframes:[]};
        for(const channel of new Set(b.keyframes.map(k=>k.channel))){
          if(!['position','rotation','scale'].includes(channel))fail('CHANNEL');
          const key=uuid+':'+channel;
          const frames=channels.get(key)??new Map();channels.set(key,frames);
          const base=channel==='scale'?'1':'0';
          function put(time,d,interpolation,onlyMissing=false){
            time=Math.round(time*1e6)/1e6;
            if(time<0||time>clip.length||onlyMissing&&frames.has(time))return;
            if(++keyCount>100000)fail('KEY_LIMIT');
            const point={};
            for(const axis of ['x','y','z']){
              const v=d?.[axis]??base;
              if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(String(v))||!Number.isFinite(Number(v)))fail('DYNAMIC_AXIS');
              point[axis]=String(v);
            }
            frames.set(time,{uuid:uid(key+':'+time),time,channel,interpolation,data_points:[point]});
          }
          put((cue.tick-1)/20,null,'step',true);
          for(const k of b.keyframes.filter(k=>k.channel===channel)){
            if(!['linear','step','catmullrom'].includes(k.interpolation)||k.data_points?.length!==1)fail('INTERPOLATION');
            put(cue.tick/20+k.time,k.data_points[0],k.interpolation);
          }
          put(cue.end/20,null,'step',true);
          a.keyframes=[...a.keyframes.filter(k=>k.channel!==channel),...frames.values()].sort((x,y)=>x.time-y.time);
        }
      }
    }
  }
  if(!keyCount)fail('NO_SKELETAL_ANIMATION');
  return out;
}
