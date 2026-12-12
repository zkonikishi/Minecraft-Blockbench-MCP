import {scalar} from './expressions.mjs';

// Match the editor's outgoing-state fade convention without invoking the
// controller, changing the timeline or evaluating on_entry/on_exit scripts.
export function blendAt(state,elapsed){
 const duration=Number(state.blend_transition??0);
 if(!Number.isFinite(duration)||duration<0)return null;
 const t=duration?Math.min(1,Math.max(0,elapsed/duration)):1;
 const keys=Object.entries(state.blend_transition_curve??{}).map(([k,v])=>[Number(k),v]).sort((a,b)=>a[0]-b[0]);
 if(keys.length<2)return t;
 if(keys.some(([k,v])=>!Number.isFinite(k)||!Number.isFinite(v)))return null;
 const hi=keys.findIndex(([k])=>k>=t);
 if(hi<0)return 1-keys.at(-1)[1];
 if(!hi)return 1-keys[0][1];
 const [a,x]=keys[hi-1],[b,y]=keys[hi];
 return 1-(x+(y-x)*(t-a)/(b-a));
}

export function sampleController(controller,source,clips,{elapsed=0,variables=[]}={}){
 const vars=new Map(variables.map(({name,value})=>[name.toLowerCase(),value]));
 const known=new Set(clips.map(c=>c.uuid));
 let target=null,blocked=null;
 const transitions=source.transitions??[];
 for(let i=0;i<transitions.length;i++){
  const tr=transitions[i],value=scalar(tr.condition,vars);
  if(value===null){blocked={index:i,reason:'unknown_condition'};break;}
  if(!value)continue;
  target=controller.states.find(s=>s.uuid===tr.target);
  if(!target)blocked={index:i,reason:'missing_target'};
  break;
 }
 const fraction=blocked?null:target?blendAt(source,elapsed):0;
 if(fraction===null&&!blocked)blocked={reason:'invalid_blend'};
 const rows=[];
 let scriptsSkipped=false;
 function include(state,share){
  for(const item of state.animations??[]){
   const weight=String(item.blend_value??'').trim() ? scalar(item.blend_value,vars):1;
   rows.push({state:state.name,clip:item.key,uuid:item.animation,bound:!!item.animation&&known.has(item.animation),
    weight:weight===null||share===null?null:weight*share});
  }
 }
 include(source,fraction===null?null:1-fraction);
 if(target){
  scriptsSkipped=!!(source.on_exit||target.on_entry);
  include(target,fraction);
 }
 return {controller:controller.name,source:source.name,target:target?.name??null,elapsed,
  fraction,blocked,scriptsSkipped,approximate:true,runtimeVerified:false,rows};
}
