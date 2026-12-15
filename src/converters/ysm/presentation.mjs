import {literalWrites} from './expressions.mjs';
import {assetJson} from './json.mjs';
import {pngDimensions} from './bindings.mjs';

// Read the declared default radio option or, for demonstration only, its
// first option. Never mix forms from a different rig or run label actions.
export function formExamples(model,assets){
 const result=new Map(),conflicts=new Set();
 const config=playerConfig(model,assets);
 if(config?.spec!==2)return result;
 const buttons=config.properties?.extra_animation_buttons;
 if(!buttons||typeof buttons!=='object')return result;
 for(const button of Object.values(buttons).slice(0,64)){
  if(!Array.isArray(button?.config_forms))continue;
  for(const field of button.config_forms.slice(0,64)){
   if(field?.type!=='radio'||!field.labels||typeof field.labels!=='object'||Array.isArray(field.labels)||
      typeof field.value!=='string'||!/^v\.roaming\.[a-z_][\w.]{0,86}$/i.test(field.value))continue;
   const labels=Object.entries(field.labels);
   const option=labels.find(([k])=>/^(默认|default)$/i.test(k.trim()))??labels[0];
   const writes=literalWrites(option?.[1]);
   if(!writes?.has(field.value.toLowerCase())||[...writes.keys()].some(k=>!k.startsWith('v.roaming.')))continue;
   for(const [name,value] of writes){
    if(result.has(name)&&result.get(name)!==value)conflicts.add(name);
    if(result.size<64)result.set(name,value);
   }
  }
 }
 for(const name of conflicts)result.delete(name);
 return result;
}

function playerConfig(model,assets){
 const configs=assets.filter(a=>/(^|\/)ysm\.json$/i.test(a.path));
 if(configs.length!==1||!model.ysm_recovery?.source)return;
 let config;
 try{config=assetJson(configs[0].data);}catch{return;}
 if(config?.files?.player?.model?.main===model.ysm_recovery.source)return config;
}

// Only a spec-2 player's main model can inherit the player presentation.
// A missing, ambiguous or dynamic setting must not change other rigs.
export function presentationFor(model,assets,ids){
 const empty={preview:null,hidden:[],labels:new Map(),variants:[]};
 const config=playerConfig(model,assets);
 if(!config)return empty;
 const player=config.files.player,props=config.properties;
 const labels=new Map(),matches=[];
 for(const clip of model.animations){
  if(clip.name&&clip.name===props?.preview_animation)matches.push(clip.uuid);
  if(!/^extra\d+$/.test(clip.name))continue;
  const label=props?.extra_animation?.[clip.name];
  if(typeof label==='string'&&label.trim())labels.set(clip.uuid,label.replace(/[\x00-\x1f]/g,' ').trim().slice(0,60));
 }
 // Estimate only unconditional, time-zero, all-axis hides. Any conflicting
 // scale in another pre-layer invalidates the inference for that bone.
 const defaults=new Map();
 const timed=['blend_weight','start_delay','loop_delay','anim_time_update'];
 for(const clip of model.animations){
  if(!/^pre_parallel\d+$/.test(clip.name))continue;
  for(const [key,track] of Object.entries(clip.animators)){
   const id=ids.get(key);
   if(id===undefined)continue;
   const keys=track.keyframes.filter(k=>k.channel==='scale');
   if(!keys.length)continue;
   const k=keys[0],points=k.data_points,p=points?.[0];
   const zero=clip.loop==='loop'&&!timed.some(key=>clip[key]!==undefined)&&
    !track.rotation_global&&keys.length===1&&k.time===0&&
    points?.length===1&&p?.x===0&&p.y===0&&p.z===0;
   defaults.set(id,zero&&defaults.get(id)!==false);
  }
 }
 const hidden=[...defaults].filter(([,zero])=>zero).map(([id])=>id);
 const variants=[],base=model.textures?.[0]?.source,seen=new Set([base]);
 if(Array.isArray(player.texture)){
  const images=new Map(assets.filter(a=>a.path.endsWith('.png')).map(a=>[a.path,a]));
  let budget=12*1024*1024;
  function png(file){
   if(typeof file?.data!=='string'||file.data.length+22>budget||!/^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(file.data))return null;
   const size=pngDimensions(file);
   if(!size||size.width>8192||size.height>8192||size.width*size.height>16777216)return null;
   return 'data:image/png;base64,'+file.data;
  }
  const visited=new Set();
  for(const item of player.texture){
   if(variants.length>=7)break;
   const path=item?.uv;
   if(!images.has(path)||visited.has(path))continue;
   visited.add(path);
   const texture=png(images.get(path));
   if(!texture||seen.has(texture))continue;
   seen.add(texture);budget-=texture.length;
   const name=path.slice(0,-4);
   const glow=png(images.get(name+'_e.png')??images.get(name+'_emissive.png'));
   if(glow)budget-=glow.length;
   variants.push({texture,glow});
  }
 }
 return {preview:matches.length===1?matches[0]:null,hidden,labels,variants};
}
