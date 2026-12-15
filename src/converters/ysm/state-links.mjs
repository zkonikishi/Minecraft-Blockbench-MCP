import {literalWrites,scalar} from './expressions.mjs';

// Read one instantaneous, local scale expression from an always-running
// layer. The original clip remains intact. Never replay arbitrary scripts.
const variable=/\b(?:variable|v)\.[a-z_][\w.]*/gi;
const canonical=s=>s.toLowerCase().replace(/^variable\./,'v.');
function readers(model,groups,controlled){
 const byGroup=new Map();
 for(const clip of model.animations){
  if(!/^(?:pre_)?parallel\d+$/i.test(clip.name)||clip.loop!=='loop'||controlled.has(clip.uuid)||
     ['blend_weight','start_delay','loop_delay','anim_time_update'].some(k=>clip[k]!==undefined))continue;
  for(const [id,track] of Object.entries(clip.animators)){
   const g=groups.get(id);
   if(g===undefined||track.type!=='bone'||track.rotation_global)continue;
   const keys=track.keyframes.filter(k=>k.channel==='scale');
   if(!keys.length)continue;
   // More than one layer owns this transform: composition is unknown.
   if(byGroup.has(g)){byGroup.set(g,null);continue;}
   byGroup.set(g,null);
   const [key]=keys;
   if(keys.length!==1||key.time!==0||key.data_points.length!==1)continue;
   const {x,y,z}=key.data_points[0],axes=[x,y,z],names=new Set();
   for(const a of axes)if(typeof a==='string'&&a.length<=256)
    for(const id of a.match(variable)??[])names.add(canonical(id));
   if(names.size!==1||axes.some(a=>typeof a==='string'&&(a.length>256||/;[\s\S]*\S/.test(a))))continue;
   const [name]=names;
   byGroup.set(g,{id,g,name,axes,layer:clip.uuid});
  }
 }
 return [...byGroup.values()].filter(Boolean);
}

// A controller entry value is usable only for a single unweighted
// reference. Do not select a transition, infer a previous state or blend.
function entries(model){
 const out=new Map();
 for(const controller of model.animation_controllers??[])for(const state of controller.states){
  for(const ref of state.animations){
   const id=ref.animation;
   if(!id)continue;
   out.set(id,out.has(id)||ref.blend_value&&ref.blend_value!=='1'?null:state.on_entry??'');
  }
 }
 return out;
}

function sequence(clip,entry){
 if(entry===null)return;
 const table=new Map();
 let budget=65536;
 function add(text,t){
  if(!text)return true;
  if(typeof text!=='string'||(budget-=text.length)<0||!Number.isFinite(t)||t<0||t>clip.length)return false;
  const values=literalWrites(text);
  if(!values)return false;
  for(const [id,n] of values){
   if(!table.has(id))table.set(id,new Map());
   const series=table.get(id);
   if(series.has(t)&&series.get(t)!==n||series.size>=256)return false;
   series.set(t,n);
  }
  return true;
 }
 if(!add(entry,0))return;
 for(const key of clip.animators.effects?.keyframes??[]){
  if(key.channel!=='timeline')continue;
  for(const point of key.data_points)if(!add(point.script,key.time))return;
 }
 // A competing bone write is not a reliable timeline source.
 if(!table.size)return;
 for(const [id,track] of Object.entries(clip.animators))if(id!=='effects'){
  for(const key of track.keyframes)for(const p of key.data_points)for(const v of [p.x,p.y,p.z]){
   if(typeof v!=='string'||!v.includes('='))continue;
   for(const hit of v.matchAll(/\b((?:v|variable)\.[a-z_][\w.]*)\s*[-+*/]?=(?!=)/gi))table.delete(canonical(hit[1]));
  }
 }
 return table;
}

// Compact [time,x,y,z,1] denotes STEP. A late first write must not be
// extrapolated backwards to zero, and unrelated clips never share state.
export function linkStates(model,scene){
 const groups=new Map(scene.groups.map((g,i)=>[g[3],i]));
 const controlled=entries(model),layers=readers(model,groups,controlled);
 if(!layers.length)return;
 const byId=new Map(model.animations.map(c=>[c.uuid,c]));
 let left=1000000,evaluations=60000;
 for(const c of scene.clips)for(const t of c.tracks)left-=t[2].length;
 for(const c of scene.clips){
  const a=byId.get(c.id);
  if(!a||!c.length||c.limited||!c.tracks.some(t=>!t[3]))continue;
  if(!controlled.get(c.id)&&!a.animators.effects)continue;
  const writes=sequence(a,controlled.get(c.id));
  if(!writes?.size)continue;
  const occupied=new Set(c.tracks.filter(t=>t[1]===2).map(t=>t[0]));
  const candidates=[],changing=new Set();
  for(const {g,id,name,axes,layer} of layers){
   const series=writes.get(name);
   if(!series?.has(0)||layer===c.id||
      a.animators[id]?.keyframes.some(k=>k.channel==='scale')||
      occupied.has(g))continue;
   if((evaluations-=series.size)<0||candidates.length>=128)return;
   const rows=[];
   for(const [t,n] of [...series].sort((a,b)=>a[0]-b[0])){
    const vars=new Map([[name,n]]),v=axes.map(x=>scalar(x,vars));
    if(v.some(x=>x!==0&&x!==1)){rows.length=0;break;}
    if(!rows.length||v.some((x,i)=>x!==rows.at(-1)[i+1]))rows.push([t,...v,1]);
   }
   if(!rows.length)continue;
   if(rows.length>1)changing.add(layer);
   candidates.push({g,id,layer,rows});
  }
  // Keep constant sibling switches too (a model may have a third
  // variant that must stay hidden for the entire transition).
  const selected=candidates.filter(t=>changing.has(t.layer));
  const needed=selected.reduce((n,x)=>n+x.rows.length,0);
  if(needed>left)continue;
  left-=needed;
  for(const {g,id,layer,rows} of selected){
   c.tracks.push([g,2,rows,true]);c.driven++;
   (c.stateLinks??=[]).push({layer,group:id,times:rows.map(row=>row[0])});
  }
 }
}
