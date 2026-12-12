import {assetJson} from './json.mjs';
import {particleCalls} from './particles.mjs';
// Inventory referenced effects rather than guessing complexity from file size.
// A reference can occur many times and several references may share one key.
export function inventory(files){
  const result={absoluteParticles:0,literalPositions:0,scriptParticles:0,particles:0,particleTypes:0,definitions:0,sounds:0,timeline:0,controllers:0,animations:0,keys:0,cubes:0,unreadable:0};
  const types=new Set();
  function record(kind,value){
    for(const item of Array.isArray(value)?value:[value]){
      if(item==null)continue;
      result[kind]++;
      if(kind==='timeline')for(const call of particleCalls(item)){
        result.scriptParticles++;
        if(call.absolute)result.absoluteParticles++;
        if(call.position)result.literalPositions++;
        if(call.effect)types.add(call.effect);
      }
      const name=typeof item==='string'?item:item.effect;
      if(kind==='particles'&&typeof name==='string'&&name.trim())types.add(name);
    }
  }
  function events(a,state=false){
    for(const [key,kind] of [['particle_effects','particles'],['sound_effects','sounds'],['timeline','timeline']]){
      const track=a?.[key];
      if(!track)continue;
      if(state)record(kind,track);
      else for(const v of Object.values(track))record(kind,v);
    }
  }
  for(const file of files){
    if(!/\.json$/i.test(file.path))continue;
    let doc;
    try{doc=Object.hasOwn(file,'json')?file.json:assetJson(file.data);}
    catch{result.unreadable++;continue;}
    if(doc?.particle_effect)result.definitions++;
    for(const g of doc?.['minecraft:geometry']??[])for(const b of g.bones??[])result.cubes+=b.cubes?.length??0;
    for(const controller of Object.values(doc?.animation_controllers??{})){
      result.controllers++;
      for(const state of Object.values(controller?.states??{}))events(state,true);
    }
    for(const clip of Object.values(doc?.animations??{})){
      result.animations++;events(clip);
      for(const b of Object.values(clip?.bones??{}))for(const channel of ['position','rotation','scale']){
        const track=b?.[channel];
        if(track!=null)result.keys+=typeof track!=='object'||Array.isArray(track)||'pre' in track||'post' in track?1:Object.keys(track).length;
      }
    }
  }
  result.particleTypes=types.size;
  result.totalParticles=result.particles+result.scriptParticles;
  return result;
}
export function byEffects(a,b){
  for(const k of ['totalParticles','particleTypes','definitions','timeline','keys','animations','cubes']){
    const delta=b[k]-a[k];
    if(delta)return delta;
  }
  return a.file.localeCompare(b.file);
}
