import {assetJson} from './json.mjs';
import {pngDimensions} from './bindings.mjs';

// Only a spec-2 player's main model can inherit the player presentation.
// A missing, ambiguous or dynamic setting must not change other rigs.
export function presentationFor(model,assets,ids){
 const empty={preview:null,hidden:[],labels:new Map(),variants:[]};
 const configs=assets.filter(a=>/(^|\/)ysm\.json$/i.test(a.path));
 if(configs.length!==1||!model.ysm_recovery?.source)return empty;
 const [file]=configs;
 let config;
 try{config=assetJson(file.data);}catch{return empty;}
 const player=config?.files?.player,props=config?.properties;
 if(player?.model?.main!==model.ysm_recovery.source)return empty;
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
