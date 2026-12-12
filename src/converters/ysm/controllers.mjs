// Build Blockbench controller records without evaluating any source scripts.
// Bind only unambiguous references. Keep even unsupported fields in raw assets.
const list=v=>v==null?[]:Array.isArray(v)?v:[v];
const script=v=>list(v).filter(x=>typeof x==='string').join('\n');
function pairs(value){
  return list(value).flatMap(row=>typeof row==='string'?[[row,'']]:
    row&&typeof row==='object'?Object.entries(row):[]);
}
function definitions(jsons,source,binding,issues){
  if(binding&&binding.role!=='main')return [];
  if(!binding&&/(^|\/)(arm|arrow|projectile)(\.geo)?\.json$/i.test(source))return [];
  const cfg=jsons.find(j=>/(^|\/)ysm\.json$/i.test(j.path))?.json?.files?.player;
  const refs=cfg?.animation_controllers;
  const paths=typeof refs==='string'?[refs]:Object.values(refs??{}).flat().filter(s=>typeof s==='string');
  for(const path of paths)if(!jsons.some(f=>f.path===path))issues.push('Missing controller asset: '+path);
  return jsons.filter(f=>!paths.length||paths.includes(f.path))
    .flatMap(f=>Object.entries(f.json.animation_controllers??{}).map(([name,def])=>({name,def,file:f.path})));
}

export function controllerKeys(jsons,source,binding){
 const keys=new Set();
 for(const {def} of definitions(jsons,source,binding,[]))
  for(const state of Object.values(def?.states??{}))
   for(const [k] of pairs(state?.animations))keys.add(k);
 return keys;
}

// Bedrock keys are times in seconds; the editor stores normalized times.
function transition(raw){
 if(raw===undefined)return {duration:0,curve:{}};
 if(Number.isFinite(raw)&&raw>=0)return {duration:raw,curve:{}};
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const rows=Object.entries(raw).map(([t,v])=>[t.trim()?Number(t):NaN,v]).sort((a,b)=>a[0]-b[0]);
 if(rows.length<2||rows.some(([t,v],i)=>!Number.isFinite(t)||t<0||!Number.isFinite(v)||v<0||v>1||(i>0&&t===rows[i-1][0])))return null;
 const duration=rows.at(-1)[0];
 return {duration,curve:Object.fromEntries(rows.map(([t,v])=>[String(t/duration),v]))};
}
export function controllers(jsons,source,binding,clips,id,issues){
  const defs=definitions(jsons,source,binding,issues);
  const ids=new Map();
  for(const clip of clips)ids.set(clip.name,ids.has(clip.name)?'':clip.uuid);
  const result=[];
  for(const {name,def,file} of defs){
    const states=Object.entries(def?.states??{});
    if(!states.length){issues.push('Empty controller: '+name);continue;}
    const uid=k=>id(JSON.stringify([file,name,k]));
    const stateIds=new Map(states.map(([key],i)=>[key,uid('state:'+i)]));
    const first=def.initial_state??(stateIds.has('default')?'default':states[0][0]);
    if(!stateIds.has(first))issues.push(name+': missing initial state '+first);
    const rows=states.map(([label,s],index)=>{
      s=s??{};
      const ref=(type,i)=>uid(index+':'+type+':'+i);
      const animations=pairs(s.animations).map(([key,value],i)=>{
        const animation=ids.get(key)??'';
        if(!animation)issues.push(name+'/'+label+': missing or ambiguous animation '+key);
        return {uuid:ref('clip',i),key,animation,blend_value:String(value)};
      });
      const transitions=pairs(s.transitions).map(([key,condition],i)=>{
        const target=stateIds.get(key);
        if(!target)issues.push(name+'/'+label+': missing transition target '+key);
        return {uuid:ref('transition',i),target,condition:String(condition)};
      }).filter(t=>t.target);
      const fx=(values,type)=>list(values).map((raw,i)=>{
        const e=typeof raw==='string'?{effect:raw}:raw??{};
        return {uuid:ref(type,i),effect:String(e.effect??''),file:'',...(type==='particle'?{
          locator:String(e.locator??''),bind_to_actor:e.bind_to_actor!==false,pre_effect_script:script(e.pre_effect_script)}:{})};
      });
      const blend=transition(s.blend_transition);
      if(s.blend_transitions||s.variables||!blend)
        issues.push(name+'/'+label+': custom blend or variable data retained in original controller asset');
      return {uuid:stateIds.get(label),name:label,animations,transitions,
        sounds:fx(s.sound_effects,'sound'),particles:fx(s.particle_effects,'particle'),
        on_entry:script(s.on_entry),on_exit:script(s.on_exit),
        blend_transition:blend?.duration??0,blend_transition_curve:blend?.curve??{},
        blend_via_shortest_path:!!s.blend_via_shortest_path};
    });
    result.push({uuid:uid('controller'),type:'animation_controller',name,path:'',saved:true,
      selected:false,selected_state:null,initial_state:stateIds.get(first)??rows[0].uuid,states:rows});
  }
  return result;
}
