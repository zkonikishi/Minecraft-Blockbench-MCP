import {contactPass} from './converters/ysm/rig-check.mjs';
import {intersections} from './studio-collision.js';

type Obj=Record<string,any>;
export type Figure='classic'|'hero'|'chibi';
export type Drape='hair'|'sleeves'|'skirt';
export type Look={figure:Figure;drapes:Drape[]};

// Coordinates are authored in the canonical 32 unit rest pose. A single
// continuous map moves geometry and pivots together without opening seams.
export function dress(bones:Obj[],parts:Obj[],look:Look){
  const names=new Set(bones.map(b=>b.name)),ids=new Set(parts.map(p=>p.name));
  const joint=(name:string,parent:string,x:number,y:number,z:number)=>{
    if(names.has(name)||!names.has(parent))throw Error('Invalid wardrobe joint: '+name);
    names.add(name);bones.push({name,parent,origin:[x,y,z]});
  };
  const box=(name:string,parent:string,x:number,y:number,z:number,w:number,h:number,d:number)=>{
    if(ids.has(name)||!names.has(parent)||parts.length>=256)throw Error('Invalid wardrobe part: '+name);
    ids.add(name);parts.push({name,parent,from:[x-w/2,y,z],to:[x+w/2,y+h,z+d]});
  };
  const has=(d:Drape)=>look.drapes.includes(d);
  if(has('sleeves')&&has('skirt')){
    const crest=parts.findIndex(c=>c.name==='crest');
    if(crest!==-1)parts.splice(crest,1);
    // Narrow shoulders but leave arm joints on the attachment plane.
    for(const c of parts){
      if(/_upper_arm$|_cuff$/.test(c.name)){
        const s=c.name.startsWith('left')?1:-1;
        const half=c.name.endsWith('_cuff')?1.7:1.35;
        c.from[0]=s*5.35-half;c.to[0]=s*5.35+half;
      }
    }
    for(const b of bones)if(/^(left|right)_arm$/.test(b.name))b.origin[0]=Math.sign(b.origin[0])*5.35;
    for(const s of [-1,1])for(let i=0;i<5;i++){
      box((s<0?'r':'l')+'_collar_'+i+'_trim','body',s*(.24+.5*i),19+i,-2.25,.76,1,.25);
    }
    box('pendant_gem','body',0,17.6,-2.48,1.18,1.4,.48);
    box('necklace_trim','body',0,15,-2.2,.4,2.6,.2);
    box('sash','body',0,13.5,-2.23,8,1,4.46);
  }
  if(has('hair')){
    box('lip','head',0,25.3,-4.16,1.25,.4,.16);
    box('nose','head',0,26.25,-4.32,.75,.85,.32);
    box('locks_cap','head',0,32,-4,8.6,1,8.5);
    box('locks_back','head',0,24,4,8.6,8,.65);
    box('hairpin_gem','head',0,32.25,-4.6,1.6,1.5,.6);
    box('fringe','head',0,30,-4.45,8,2,.45);
    box('locks_bun','head',0,33,-1.7,5.5,2,4);
    box('tiara_trim','head',0,32.2,-4.35,8,.5,.35);
    box('rose','head',0,33,-3.5,2.3,1.5,2);
  }
  if(has('skirt')){
    box('waist_band','body',0,12,-2.4,8.6,1.5,4.8);
    box('belt_gem','body',0,12.1,-3,1.6,1.3,.6);
    for(const [label,z] of [['front',-2.9],['back',2.4]] as const){
      const n=label+'_hem';
      joint(n,'body',0,12,z+.25);
      const dir=label==='front'?-1:1;
      box(n+'_panel',n,0,8,z,8,4,.5);
      box(n+'_pleat',n,0,5,z+.3*dir,9,3,.5);
      box(n+'_flare',n,0,2.75,z+.6*dir,10,2.25,.5);
      box(n+'_trim',n,0,2.25,z+.6*dir,10,.5,.5);
      for(const s of [-1,1]){
        const id=n+(s===1?'_l':'_r');
        const face=dir===1?z+.5:z-.18;
        box(id+'_ribbon',n,s*2.1,8,face,.65,4,.18);
        box(id+'_thread_trim',n,s*2.4,5,face+.3*dir,.45,3,.18);
        box(id+'_star_gem',n,s*3,3.4,face+.6*dir,.85,.7,.18);
      }
    }
  }
  for(const [side,s] of [['left',1],['right',-1]] as const){
    if(has('hair')){
      box(side+'_pin_trim','head',s*3,33,-3.3,2.3,.5,2.2);
      box(side+'_pin_gem','head',s*4.25,33,-3.45,.7,1.15,1.15);
      box(side+'_cord_trim','head',s*4.55,27,-3.15,.25,6.2,.25);
      box(side+'_silk_drop','head',s*4.55,25.5,-3.35,.54,1.5,.65);
      box(side+'_cheek','head',s*2.5,27,-4.1,.9,.4,.1);
      box(side+'_pupil','head',s*1.8,28,-4.68,.95,1,.18);
      box(side+'_glint','head',s*1.95,28.55,-4.8,.38,.38,.12);
      box(side+'_ear_gem','head',s*4.45,23.5,-3.8,.6,1.5,.7);
      const n=side+'_locks';
      joint(n,'head',s*3,25,4.65);
      joint(n+'_tip',n,s*3,18,5.25);
      box(n+'_strand',n,s*3,18,4.65,2.25,7,1.2);
      box(n+'_tip_strand',n+'_tip',s*3,12,4.65,1.75,6,1.2);
      box(n+'_gem',n+'_tip',s*3,14,4.5,1.9,1,1.5);
      box(side+'_locks_bang','head',s*3.6,25,-4.75,1,6,.75);
      box(side+'_locks_temple','head',s*4.25,24,-4,.5,8,8);
    }
    if(has('sleeves')){
      const n=side+'_sleeve';
      const x=has('skirt')?5.35:6;
      joint(n,side+'_arm',s*x,14,2.5);
      box(n+'_silk',n,s*(x+.4),9,2.5,3,5,1);
      box(n+'_tail',n,s*(x+1),6.5,2.5,2.5,2.5,1);
      box(n+'_trim',n,s*(x+1),6,2.5,2.5,.5,1);
      box(side+'_shoulder_trim',side+'_arm',s*x,22,-2.15,2.7,.65,4.3);
      box(side+'_sleeve_gem',side+'_arm',s*x,21,-2.2,.85,1,.2);
    }
    if(has('skirt')){
      const n=side+'_hem';
      joint(n,'body',s*4.3,12,0);
      box(n+'_panel',n,s*4.3,8,-2.4,.6,4,4.8);
      box(n+'_pleat',n,s*4.8,5,-2.7,.6,3,5.4);
      box(n+'_flare',n,s*5.3,2.75,-3,.6,2.25,6);
      box(n+'_trim',n,s*5.3,2.25,-3,.6,.5,6);
    }
  }
  if(look.figure!=='classic'){
    const [hip,neck]=look.figure==='hero'?[15,26]:[9,21];
    const map=(y:number)=>y<=12?y*hip/12:y<=24?hip+(y-12)*(neck-hip)/12:neck+(y-24)*(32-neck)/8;
    for(const b of bones)b.origin[1]=map(b.origin[1]);
    for(const p of parts){p.from[1]=map(p.from[1]);p.to[1]=map(p.to[1]);}
  }
}

// Only target joints we just generated. Never replace imported animation.
export function drapeMotion(model:Obj,look:Look,weight:number){
  const owned=new Set<string>();
  for(const s of ['left','right']){
    if(look.drapes.includes('hair')){owned.add(s+'_locks');owned.add(s+'_locks_tip');}
    if(look.drapes.includes('sleeves'))owned.add(s+'_sleeve');
    if(look.drapes.includes('skirt'))owned.add(s+'_hem');
  }
  if(look.drapes.includes('skirt')){owned.add('front_hem');owned.add('back_hem');}
  let serial=0;
  if(weight)for(const clip of model.animations){
    if(!['walk','idle','attack'].includes(clip.name))continue;
    for(const b of model.groups){
      const n=b.name;
      if(!owned.has(n)||clip.animators[b.uuid])continue;
      const side=n.startsWith('right')?-1:1;
      const tip=n.endsWith('_tip'),hair=n.includes('locks'),sleeve=n.endsWith('_sleeve');
      const lateral=n.endsWith('_hem')&&/^(left|right)/.test(n);
      const lag=Math.PI/6*(tip?3:hair?1:sleeve?2:lateral?1:2);
      const amplitude=tip?9:hair?5:sleeve?13:lateral?4:8;
      const sign=lateral?side:n==='front_hem'?-1:sleeve?side:1;
      const keyframes=Array.from({length:13},(_,i)=>{
        const f=i/12,phase=Math.PI*2*(i===12?0:f);
        const wave=clip.name==='attack'?(Math.cos(lag)-Math.cos(phase-lag))*.6:
          (clip.name==='idle'?.28:1)*Math.sin(phase-lag);
        const angle=weight*sign*amplitude*(hair||sleeve?wave:1+.65*wave);
        const point={x:'0',y:'0',z:'0',[lateral?'z':'x']:String(+angle.toFixed(4))};
        return {uuid:b.uuid.slice(0,14)+'7'+b.uuid.slice(15,24)+(++serial).toString(16).padStart(12,'0'),
          time:f*clip.length,channel:'rotation',interpolation:'linear',data_points:[point]};
      });
      clip.animators[b.uuid]={name:n,type:'bone',rotation_global:false,keyframes};
    }
  }
  return [...owned];
}

// Measure the known support intervals on generated rigs, not arbitrary clips.
export function stanceReport(model:Obj){
  const walk=model.animations.find((a:Obj)=>a.name==='walk');
  const legs=model.groups.filter((b:Obj)=>/^(left|right)_(front_|middle_|back_)?leg$/.test(b.name));
  const feet=legs.map((b:Obj)=>{
    const second=b.name.startsWith('left')!==/_(back|middle)_/.test(b.name);
    return {bone:b.name,point:[b.origin[0],0,b.origin[2]],start:second?walk.length/2:0,end:second?walk.length:walk.length/2};
  });
  const samples=contactPass(model,{animation:'walk',feet,hz:30,forward:'-z'}).feet;
  const slip=Math.max(...samples.map(f=>f.after.slip)),drift=Math.max(...samples.map(f=>f.after.heightDrift));
  return {feet:feet.length,slip,drift,stable:slip<1e-4&&drift<1e-4,scope:'in-place support intervals at 30 Hz'};
}

export function figureReport(model:Obj,look:Look,joints:string[]){
  const overlap=intersections(model);
  const hip=model.groups.find((b:Obj)=>b.name==='left_leg').origin[1];
  const neck=model.groups.find((b:Obj)=>b.name==='head').origin[1];
  return {figure:look.figure,hip,neck,joints,restIntersections:overlap.count,limited:overlap.truncated};
}
