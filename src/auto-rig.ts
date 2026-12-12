import {fingerprint} from './revisions.js';

type Obj=Record<string,any>;
const vector=(v:any):v is number[]=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const limb=/^(left|right)_(?:(front|back)_)?(leg|arm)$/;
const role=(name:string)=>name==='head'||limb.test(name);
const specials=/^(hitbox$|shadow$|b_|ob_)/;
const specs=[
  ['idle',2,'loop'],['walk',1,'loop'],['spawn',1,'once'],
  ['attack',.75,'once'],['hurt',.5,'once'],['death',1,'hold']
] as const;

// Bake a short, portable transition instead of relying on renderer-specific
// blend times. Never interpret expressions or extrapolate missing endpoints.
function recoveryClip(animations:Obj[],bones:Set<string>,uid:()=>string){
  const ends=new Map<string,{name:string;channels:Map<string,{start?:number[];end?:number[]}>}>();
  for(const side of ['start','end'] as const){
    const name=side==='start'?'death':'attack';
    const clip=animations.find(a=>a.name===name)!;
    if(clip.anim_time_update||clip.blend_weight||clip.start_delay||clip.loop_delay)
      throw Error('Cannot infer scripted transition: '+name);
    const time=side==='start'?clip.length:0;
    for(const [id,track] of Object.entries(clip.animators??{}) as [string,Obj][]){
      if(!track.keyframes?.length)continue;
      if(!bones.has(id)||track.type!=='bone'||track.rotation_global||track.quaternion_interpolation)
        throw Error('Recovery requires local visual bone tracks');
      if(!ends.has(id))ends.set(id,{name:track.name,channels:new Map()});
      const channels=ends.get(id)!.channels;
      for(const channel of new Set<string>(track.keyframes.map((k:Obj)=>k.channel))){
        const keys=track.keyframes.filter((k:Obj)=>k.channel===channel&&Math.abs(k.time-time)<1e-6);
        const point=keys[0]?.data_points?.[0];
        if(!['position','rotation','scale'].includes(channel)||keys.length!==1||!point||keys[0].data_points.length!==1)
          throw Error('Recovery needs explicit single-valued endpoints: '+name+'.'+channel);
        const values=['x','y','z'].map(axis=>{
          const v=point[axis];
          if((typeof v!=='number'&&!(typeof v==='string'&&v.trim()))||!Number.isFinite(Number(v)))
            throw Error('Recovery needs numeric endpoints: '+name+'.'+channel);
          return Number(v);
        });
        if(!channels.has(channel))channels.set(channel,{});
        channels.get(channel)![side]=values;
      }
    }
  }
  if(!ends.size)throw Error('No motion endpoints for recovery');
  const animators:Obj=Object.create(null);
  for(const [id,{name,channels}] of ends){
    const keyframes:Obj[]=[];
    for(const [channel,values] of channels){
      const rest=Array(3).fill(channel==='scale'?1:0);
      const a=values.start??rest,b=values.end??rest;
      if(a.every((v,i)=>v===rest[i]&&b[i]===rest[i]))continue;
      for(let i=0;i<=6;i++){
        const t=i/6,f=t*t*(3-2*t);
        const [x,y,z]=a.map((v,j)=>String(i===0?v:i===6?b[j]:+((1-f)*v+f*b[j]).toFixed(5)));
        keyframes.push({uuid:uid(),time:i/8,channel,interpolation:'linear',data_points:[{x,y,z}]});
      }
    }
    if(keyframes.length)animators[id]={name,type:'bone',rotation_global:false,keyframes};
  }
  if(!Object.keys(animators).length)throw Error('Both endpoints are already neutral');
  return {uuid:uid(),name:'recover',loop:'once',override:false,length:.75,snapping:24,animators};
}

// Resolve the existing tree, not the order of the groups array. Clone only
// containers that are changed; PNGs, visual cubes and authored clips are inputs.

// The planted preset only solves upright, rigid, direct children. It does
// not infer joints, solve IK, or move authored walk tracks.
function strideLift(nodes:any[],legs:Obj[],cubes:Map<string,Obj>,root:Obj){
  const rotated=(n:Obj)=>n.rotation!=null&&(!vector(n.rotation)||n.rotation.some(v=>v!==0));
  const names=new Set(legs.map(b=>b.name));
  if(rotated(root)||!legs.length||legs.some(b=>!names.has(b.name.replace(/^(left|right)/,(s:string)=>s==='left'?'right':'left'))))
    throw Error('Planted walk needs paired legs under an upright root');
  const children=new Map(nodes.filter(n=>typeof n==='object').map(n=>[n.uuid,n.children]));
  let lift=.5;
  for(const b of legs){
    const parts=children.get(b.uuid),c=parts?.length===1?cubes.get(parts[0]):undefined;
    if(!c||rotated(c)||rotated(b)||!vector(b.origin)||c.inflate||c.from[1]!==0||
       b.origin[1]!==c.to[1]||Math.abs(b.origin[2]-(c.from[2]+c.to[2])/2)>1e-5)
      throw Error('Planted walk needs a direct, grounded single cube with a centered top pivot: '+b.name);
    const height=c.to[1],radius=(c.to[2]-c.from[2])/2;
    if(height<2||radius<=0||radius>height/2)throw Error('Unsupported planted leg proportions: '+b.name);
    // Maximum corner drop under X rotation: hypot(height,radius)-height.
    lift=Math.max(lift,Math.hypot(height,radius)-height+.5);
  }
  return Math.ceil(lift*1000)/1000;
}

// Hold the faster renderer at the first pose and the other at the last.
// Both files keep the full curve, end on the same tick and use a grid
// that represents both 1/8 s curve steps and 1/20 s server ticks exactly.
function padRecovery(clip:Obj,ticks:number,uid:()=>string){
  const delay=Math.abs(ticks)*2,length=(30+delay)/40;
  const leading:Obj=Object.create(null),trailing:Obj=Object.create(null);
  for(const [id,track] of Object.entries(clip.animators) as [string,Obj][]){
    const keys:Obj[]=track.keyframes;
    const first=keys.filter(k=>k.time===0).map(k=>({...k,uuid:uid()}));
    const last=keys.filter(k=>k.time===clip.length).map(k=>({...k,uuid:uid(),time:length}));
    leading[id]={...track,keyframes:[...first,...keys.map(k=>({...k,time:(k.time*40+delay)/40}))]};
    trailing[id]={...track,keyframes:[...keys,...last]};
  }
  const copy=(animators:Obj)=>({...clip,length,snapping:40,animators});
  return {bettermodel:copy(ticks>0?leading:trailing),modelengine:copy(ticks>0?trailing:leading)};
}


// One continuous clip avoids the engine stop/restart between authored
// states. Only combine tracks generated by this invocation.
function continuousClip(clips:Obj[],uid:()=>string){
  const animators:Obj=Object.create(null);
  let start=0;
  for(const clip of clips){
    for(const [id,track] of Object.entries(clip.animators) as [string,Obj][]){
      const dst=animators[id]??={...track,keyframes:[]};
      for(const key of track.keyframes){
        const time=start+key.time;
        if(dst.keyframes.at(-1)?.time===time)continue; // shared endpoint
        // A limb first used by attack stays neutral through the fall.
        if(!dst.keyframes.length&&time>0)dst.keyframes.push({...key,time:0,uuid:uid()});
        dst.keyframes.push({...key,time,uuid:uid()});
      }
    }
    start+=clip.length;
  }
  return {name:'fall_rise',length:start,loop:'once',uuid:uid(),snapping:24,override:false,animators};
}

export async function rigCopy(base:Obj,animate:boolean,fit:boolean,recovery=false,planted=false,offset=0,continuous=false,walkTicks=20){
  let alternate:Obj|undefined;
  if(base.meta?.model_format!=='free')throw Error('Auto rig requires a Generic/free model');
  const groups:Obj[]=[...(base.groups??[])],elements:Obj[]=[...base.elements];
  const separate=Array.isArray(base.groups)||parseInt(base.meta.format_version)>=5;
  const byId=new Map<string,Obj>(),byName=new Map<string,Obj>(),used=new Set<string>();
  const cubes=new Map<string,Obj>(),meshes=new Set<string>();
  for(const item of [...elements,...groups]){
    if(!item.uuid||used.has(item.uuid))throw Error('Missing or duplicate node UUID');
    used.add(item.uuid);
  }
  for(const group of groups)byId.set(group.uuid,group);
  for(const e of elements){if((e.type??'cube')==='cube')cubes.set(e.uuid,e);else if(e.type==='mesh')meshes.add(e.uuid);}
  const primary=(base.outliner??[]).find((n:any)=>n&&typeof n==='object'&&(byId.get(n.uuid)??n).name==='hitbox');
  if(primary)fit=false;
  const visited=new Set<string>(),visual:Obj[]=[],roots:Obj[]=[],movable=new Map<string,Obj>();
  const animations:Obj[]=[...(base.animations??[])];
  for(const a of animations){
    used.add(a.uuid);
    for(const track of Object.values(a.animators??{}) as Obj[])
      for(const k of track.keyframes??[])used.add(k.uuid);
  }
  function visit(nodes:any[],depth=0,skip=false,rotated=false):any[]{
    if(depth>128||!Array.isArray(nodes))throw Error('Invalid rig hierarchy');
    return nodes.map(node=>{
      const id=typeof node==='string'?node:node?.uuid;
      if(!id||visited.has(id))throw Error('Repeated or invalid outliner node');
      visited.add(id);
      if(typeof node==='string'){
        const e=cubes.get(id);
        if(!e){
          if(!skip&&meshes.has(id))throw Error('Auto rig needs cube geometry, not meshes');
          return node;
        }
        if(skip||e.export===false)return node;
        if(!vector(e.from)||!vector(e.to)||e.to.some((n,i)=>n<e.from[i]))throw Error('Invalid cube bounds');
        if(fit&&(rotated||hasRotation(e)))throw Error('Rotated geometry: supply a primary hitbox or use auto_hitbox:false');
        visual.push(e);return node;
      }
      const bone=byId.get(id)??node;
      if(!bone.name||byName.has(bone.name))throw Error('Missing or ambiguous bone name: '+bone.name);
      byName.set(bone.name,bone);used.add(id);
      const excluded=skip||bone.export===false||specials.test(bone.name);
      const count=visual.length;
      const children=visit(node.children??[],depth+1,excluded,rotated||hasRotation(bone));
      const copy={...node,children};
      if(visual.length>count){
        movable.set(bone.name,bone);
        if(!depth)roots.push(copy);
      }
      return copy;
    });
  }
  function hasRotation(node:Obj){
    return node.rotation!=null&&(!vector(node.rotation)||node.rotation.some(n=>n!==0));
  }
  const outliner=visit(base.outliner);
  if(byName.has('hitbox')&&!primary)throw Error('Move the primary hitbox to the project root');
  if(!visual.length)throw Error('No exported visual cubes');
  if(groups.some(g=>!visited.has(g.uuid))||[...cubes.keys()].some(id=>!visited.has(id)))
    throw Error('Orphan groups or cubes; repair the outliner first');
  const seed=await fingerprint('mc-rig-v1:'+visual.map(c=>c.uuid).join('|'));
  let serial=0;
  function uid(){
    let id:string;
    do{
      id=seed.slice(0,8)+'-'+seed.slice(8,12)+'-8'+seed.slice(12,15)+'-a'+seed.slice(15,18)+'-'+(++serial).toString(16).padStart(12,'0');
    }while(used.has(id));
    used.add(id);return id;
  }
  const created:string[]=[],bound:string[]=[],preserved:string[]=[],generated:string[]=[];
  function group(name:string,origin:number[],children:any[]){
    if(byName.has(name))throw Error('Ambiguous auto-binding: '+name);
    const bone={name,uuid:uid(),origin,rotation:[0,0,0],export:true};
    byName.set(name,bone);created.push(name);
    if(separate)groups.push({...bone,children:[]});
    return separate?{uuid:bone.uuid,children}:{...bone,children};
  }
  let hitbox:Obj|undefined;
  if(fit){
    let half=0,height=0;
    for(const cube of visual){
      const pad=cube.inflate??0;
      if(!Number.isFinite(pad)||pad<0||cube.from[1]-pad< -1e-5)
        throw Error('Auto hitbox needs grounded cubes with nonnegative inflation');
      for(const i of [0,2])half=Math.max(half,Math.abs(cube.from[i])+pad,Math.abs(cube.to[i])+pad);
      height=Math.max(height,cube.to[1]+pad);
    }
    if(!(half>0&&height>0&&half<=512&&height<=1024))throw Error('Invalid auto hitbox dimensions (maximum 1024)');
    const from=[-half,0,-half],to=[half,height,half],eyeHeight=height*.85,id=uid();
    elements.push({type:'cube',uuid:id,name:'hitbox_shape',from,to,origin:[0,0,0],box_uv:false,
      faces:Object.fromEntries(['north','south','east','west','up','down'].map(dir=>[dir,{uv:[0,0,1,1],texture:null}]))});
    outliner.push(group('hitbox',[0,eyeHeight,0],[id]));
    hitbox={from,to,eyeHeight};
  }
  if(animate){
    if(roots.length>1)throw Error('Use one visual root bone before auto-binding');
    const visible=new Set(visual.map(c=>c.uuid));
    const loose=outliner.filter(id=>typeof id==='string'&&visible.has(id));
    if(roots.length&&loose.length)throw Error('Group loose cubes under the visual root first');
    let rootNode=roots[0];
    if(!rootNode){
      rootNode=group('body',[0,0,0],loose);
      outliner.splice(0,outliner.length,...outliner.filter(id=>!visible.has(id)),rootNode);
      movable.set('body',byName.get('body')!);
    }
    const root=[...movable.values()].find(b=>b.uuid===rootNode.uuid)!;
    // Only split explicitly named direct children. Never guess from position
    // or move a cube out of a pre-existing articulated child.
    rootNode.children=rootNode.children.map((id:any)=>{
      const cube=typeof id==='string'&&visible.has(id)?cubes.get(id):undefined;
      if(!cube||!role(cube.name))return id;
      const origin=cube.from.map((n:number,i:number)=>i===1?(cube.name==='head'?n:cube.to[i]):(n+cube.to[i])/2);
      const node=group(cube.name,origin,[id]);
      movable.set(cube.name,byName.get(cube.name)!);
      return node;
    });
    const bones=[root,...[...movable.values()].filter(b=>b!==root&&role(b.name))];
    bound.push(...bones.map(b=>b.name));
    for(const [name,length,loop] of specs){
      const existing=animations.filter(a=>a.name===name);
      if(existing.length>1)throw Error('Ambiguous animation: '+name);
      const slot=existing[0];
      // Fill only bare placeholders, not effect tracks, timelines or scripts.
      if(slot&&(!slot.animators||Object.keys(slot.animators).length||slot.markers?.length||
          slot.anim_time_update||slot.blend_weight||slot.start_delay||slot.loop_delay)){
        if(planted&&name==='walk')throw Error('Planted walk cannot replace an authored walk');
        preserved.push(name);continue;
      }
      const animators:Obj=Object.create(null);
      function track(bone:Obj,channel:string,axis:number,values:number[],frames?:number[]){
        const keys=values.map((n,i)=>{
          const xyz=['0','0','0'];xyz[axis]=String(n);
          return {uuid:uid(),channel,time:frames?frames[i]/24:i*length/(values.length-1),interpolation:'linear',
            data_points:[{x:xyz[0],y:xyz[1],z:xyz[2]}]};
        });
        const animator=animators[bone.uuid]??={type:'bone',name:bone.name,rotation_global:false,keyframes:[]};
        animator.keyframes.push(...keys);
      }
      const lift=name==='walk'&&planted
        ?strideLift(rootNode.children,bones.slice(1).filter(b=>b.name.endsWith('_leg')),cubes,root):0;
      switch(name){
        case 'idle':track(root,'position',1,[0,.65,0]);break;
        case 'walk':track(root,'position',1,lift?[0,lift,0,lift,0]:[0,1.2,0,1.2,0]);break;
        case 'spawn':track(root,'position',1,[-7,2,0]);break;
        case 'attack':track(root,'rotation',0,[0,18,-16,0]);break;
        case 'hurt':track(root,'rotation',2,[0,14,0]);break;
        case 'death':track(root,'rotation',2,[0,24,85]);break;
      }
      for(const b of bones.slice(1)){
        if(b.name==='head'){
          if(name==='idle')track(b,'rotation',1,[0,9,0,-9,0]);
          if(name==='attack')track(b,'rotation',0,[0,-10,22,0]);
          continue;
        }
        const [,side,part,type]=limb.exec(b.name)!;
        const sign=(side==='left'?1:-1)*(part==='back'||type==='arm'?-1:1);
        if(lift&&type==='leg'){
          // Cancel root bob during stance. Lift straight before rotating
          // and straighten before landing, including across the loop seam.
          const start=sign===1?0:12;
          const frames=start===0?[0,2,6,10,12,18,24]:[0,6,12,14,18,22,24];
          const heights=frames.map(f=>{
            const bob=1-Math.abs(f%12-6)/6;
            return +(((f>start&&f<start+12?1:0)-bob)*lift).toFixed(6);
          });
          track(b,'position',1,heights,frames);
          const turns=[0,start+2,start+4,start+8,start+10,24];
          track(b,'rotation',0,turns.map(f=>f===start+4?20:f===start+8?-20:0),turns);
        }else if(lift&&type==='arm'){
          track(b,'rotation',0,[0,sign*22,0,-sign*22,0]);
        }else if(name==='walk')track(b,'rotation',0,[sign*28,-sign*28,sign*28]);
        if(name==='attack'&&type==='arm')track(b,'rotation',0,[0,-70,18,0]);
      }
      if(slot)animations[animations.indexOf(slot)]={...slot,length,loop,animators};
      else animations.push({uuid:uid(),name,length,loop,override:false,snapping:24,animators});
      generated.push(name);
    }
    if(walkTicks!==20){
      if(!generated.includes('walk'))throw Error('Cannot retime an authored walk');
      const walk=animations.find(a=>a.name==='walk')!;
      walk.length=walkTicks/20;
      walk.snapping=480/walkTicks;
      for(const track of Object.values(walk.animators) as Obj[])
        for(const key of track.keyframes)key.time*=walk.length;
    }
    if(recovery){
      const found=animations.filter(a=>a.name==='recover');
      if(found.length>1)throw Error('Ambiguous animation: recover');
      if(found.length&&offset)throw Error('Cannot offset an authored recover');
      if(found.length)preserved.push('recover');
      else{
        const ids=new Set([...movable.values()].map(b=>b.uuid));
        const clip=recoveryClip(animations,ids,uid);
        if(offset){
          const padded=padRecovery(clip,offset,uid);
          animations.push(padded.bettermodel);
          alternate=padded.modelengine;
        }else animations.push(clip);
        generated.push('recover');
      }
    }
    if(continuous){
      const chain=['death','recover','attack'];
      if(offset||!chain.every(n=>generated.includes(n))||animations.some(a=>a.name==='fall_rise'))
        throw Error('continuous needs generated death/recover/attack, no offset or existing fall_rise');
      animations.push(continuousClip(chain.map(n=>animations.find(a=>a.name===n)!),uid));
      generated.push('fall_rise');
    }
  }
  return {model:{...base,elements,outliner,animations,...(separate?{groups}:{})},alternate,
    rig:{created,bound,generated,preserved,...(planted?{planted:true}:{}),
      ...(offset?{recoveryOffsetTicks:offset,recoveryTicks:15+Math.abs(offset)}:{}),hitbox:hitbox??(byName.has('hitbox')?'existing':'off')}};
}
