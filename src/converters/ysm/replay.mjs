import {blendAt} from './blend.mjs';
import {scalar} from './expressions.mjs';
import {inputAt,validateInputs} from './physics.mjs';

// Deterministic replay from the initial state, not a mutable player. Transition
// tests are in source order. Unknown higher-priority states stop the trace.
export function replay(controller,initial,clips,options={}){
 const {seconds=2,hz=20,variables=[]}=options;
 if(!(Number.isFinite(seconds)&&seconds>=.05&&seconds<=30&&Number.isInteger(hz)&&hz>0&&hz<=60))throw Error('Invalid replay window');
 validateInputs(variables);
 const states=new Map(controller.states.map(s=>[s.uuid,s])),known=new Map(clips.map(c=>[c.uuid,c]));
 if(states.size!==controller.states.length||!initial||!states.has(initial.uuid))throw Error('Ambiguous controller states');
 let current=initial,previous=null,entered=0,oldEntered=0,blocked=null;
 const changes=[],frames=[],vars=new Map();
 let scriptsSkipped=!!initial.on_entry,budget=100000;
 function layers(state,start,t,share){
  const items=[];
  for(const a of state.animations??[]){
   if(--budget<0)throw Error('Controller replay budget exceeded');
   const clip=known.get(a.animation),elapsed=t-start;
   const time=clip?.length>0?(clip.loop==='loop'?elapsed%clip.length:Math.min(elapsed,clip.length)):elapsed;
   const weight=String(a.blend_value??'').trim()?scalar(a.blend_value,vars):1;
   items.push({clip:a.key,uuid:a.animation,bound:!!clip,time,state:state.name,weight:weight===null?null:share*weight});
  }
  return items;
 }
 const end=Math.ceil(seconds*hz);
 for(let i=0;i<=end;i++){
  const t=Math.min(i/hz,seconds);
  for(const v of variables)vars.set(v.name.toLowerCase(),inputAt(v,t,seconds));
  const clock=()=>{vars.set('q.anim_time',t-entered);vars.set('q.state_time',t-entered);};
  clock();
  // Do not guess when an external signal (including completion) is missing.
  const transitions=current.transitions??[];
  for(let j=0;j<transitions.length;j++){
   if(--budget<0)throw Error('Controller replay budget exceeded');
   const tr=transitions[j],value=scalar(tr.condition,vars);
   if(value===null){blocked={time:t,state:current.name,index:j,reason:'unknown_condition'};break;}
   if(!value)continue;
   const next=states.get(tr.target);
   if(!next){blocked={time:t,state:current.name,index:j,reason:'missing_target'};break;}
   scriptsSkipped||=!!(current.on_exit||next.on_entry);
   changes.push({time:t,from:current.name,to:next.name,index:j,interrupted:!!previous});
   previous=current;oldEntered=entered;current=next;entered=t;clock();
   break;
  }
  if(blocked)break;
  const incoming=previous?blendAt(previous,t-entered):1;
  if(!Number.isFinite(incoming)){blocked={time:t,state:current.name,reason:'invalid_blend'};break;}
  const w=Math.max(0,Math.min(1,incoming));
  const active=previous&&w<1?layers(previous,oldEntered,t,1-w):[];
  if(w>=1)previous=null;
  active.push(...layers(current,entered,t,w));
  frames.push({time:t,state:current.name,incoming:w,layers:active});
 }
 return {controller:controller.name,approximate:true,runtimeVerified:false,scriptsSkipped,blocked,changes,frames};
}
