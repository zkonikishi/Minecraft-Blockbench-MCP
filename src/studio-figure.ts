import {contactPass} from './converters/ysm/rig-check.mjs';
import {intersections} from './studio-collision.js';

type Obj=Record<string,any>;
export type Figure='classic'|'hero'|'chibi';
export type Drape='hair'|'sleeves'|'skirt';
export type Prop='fan'|'bell'|'blade'|'cape';
export type Look={figure:Figure;drapes:Drape[];props:Prop[];fine:boolean;tapered:boolean;clearance:boolean};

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
    if(look.tapered){
      const skull=parts.find(p=>p.name==='skull')!;
      skull.from[1]=27;
      box('face_jaw','head',0,25,-4,7,2,7.8);
      box('face_chin','head',0,24,-3.85,5.6,1,7.5);
      for(const side of [-1,1]){
        const n=side===1?'left':'right';
        box(n+'_locks_side','head',side*3.75,25,-3.8,.5,2,7.6);
        box(n+'_locks_taper','head',side*3.45,24,-3.2,1.3,1,6.8);
      }
    }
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
  if(look.fine&&has('hair')){
    for(const [label,s] of [['left',1],['right',-1]] as const){
      box(label+'_locks_wisp','head',s*2.95,26.1,-4.87,.48,4.8,.38);
      box(label+'_locks_fringe','head',s*2.5,29.55,-4.71,1.2,.7,.27);
      box(label+'_lash','head',s*1.9,28.86,-4.78,1.9,.24,.16);
      box(label+'_lip_gem','head',s*.45,25.52,-4.23,.38,.16,.1);
    }
    box('locks_part','head',.45,29.45,-4.62,.65,1.25,.2);
    box('lip_shade','head',0,25.13,-4.13,.9,.17,.13);
  }
  if(look.fine&&has('skirt')){
    for(const c of parts){
      if(c.name==='sash'||c.name==='waist_band'){
        c.from[0]+=.3;c.to[0]-=.3;
      }
      if(c.name.endsWith('_upper_arm')){
        c.to[1]-=.4;
      }
    }
  }
  const x=has('skirt')&&has('sleeves')?5.35:6;
  if(look.props.includes('cape')){
    joint('cape','body',0,23,3.1);
    joint('cape_tip','cape',0,15,3.45);
    box('cape_back','cape',0,15,3.1,9,8,.7);
    box('cape_end','cape_tip',0,6,3.1,10,9,.7);
    box('cape_trim','cape_tip',0,5.5,3.1,10,.5,.7);
  }
  if(look.props.includes('bell')){
    joint('wrist_bell','left_arm',x+1.75,14,-.5);
    box('bell_loop_trim','wrist_bell',x+1.75,12.8,-.75,.4,1.2,.5);
    box('bell_gem','wrist_bell',x+1.75,11.7,-1.08,1.1,1.1,1.1);
    box('bell_drop','wrist_bell',x+1.75,10.25,-.75,.47,1.45,.47);
  }
  if(look.props.includes('fan')){
    joint('fan','right_arm',-x,13,-2.7);
    box('fan_trim','fan',-x,12,-3,.5,5,.5);
    for(let i=-3;i<=3;i++){
      const h=[7,7,5,3][Math.abs(i)];
      box('fan_leaf_'+(i+3),'fan',-x+i,20-h/2,-3,1,h,.45);
    }
    box('fan_gem','fan',-x,19,-3.25,2,2,.25);
  }
  if(look.props.includes('blade')){
    joint('blade','right_arm',-x,13,-3);
    box('hilt','blade',-x,11,-3.5,1,5,1);
    box('guard_trim','blade',-x,16,-3.6,4,1,1.2);
    box('blade_edge','blade',-x,17,-3.5,1.4,11,1);
    box('blade_tip','blade',-x,28,-3.5,.75,1,1);
  }
  if(look.clearance){
    // Shorter grip keeps the fan out of the face through the arm swing.
    // Increase depth evenly so the side panels, belt and skirt still meet.
    if(has('skirt')){
      for(const b of bones)if(b.name==='front_hem'||b.name==='back_hem')
        b.origin[2]+=b.name==='front_hem'?-1.6:1.6;
    }
    for(const p of parts){
      if(p.parent==='front_hem'||p.parent==='back_hem'){
        const shift=p.parent==='front_hem'?-1.6:1.6;
        p.from[2]+=shift;p.to[2]+=shift;
      }
      if(/^(left|right)_hem$/.test(p.parent)||p.name==='waist_band'){
        p.from[2]-=1.6;p.to[2]+=1.6;
      }
      if(p.name==='belt_gem'){p.from[2]-=1.6;p.to[2]-=1.6;}
      if(p.parent==='fan'){
        const grip=p.name==='fan_trim';
        if(!grip)p.from[1]-=2.6;
        p.to[1]-=2.6;
      }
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
  if(look.clearance&&look.drapes.includes('skirt')){
    // Restrict only the swing rotations, never touch vertical support keys.
    const walk=model.animations.find((c:Obj)=>c.name==='walk');
    for(const b of model.groups)if(/^(left|right)_leg$/.test(b.name)){
      for(const k of walk.animators[b.uuid].keyframes)if(k.channel==='rotation')
        for(const point of k.data_points)point.x=String(+point.x*.38);
    }
  }
  const owned=new Set<string>();
  for(const s of ['left','right']){
    if(look.drapes.includes('hair')){owned.add(s+'_locks');owned.add(s+'_locks_tip');}
    if(look.drapes.includes('sleeves'))owned.add(s+'_sleeve');
    if(look.drapes.includes('skirt'))owned.add(s+'_hem');
  }
  if(look.drapes.includes('skirt')){owned.add('front_hem');owned.add('back_hem');}
  for(const prop of look.props){
    owned.add(prop==='bell'?'wrist_bell':prop);
    if(prop==='cape')owned.add('cape_tip');
  }
  let serial=0;
  if(weight)for(const clip of model.animations){
    if(!['walk','idle','attack','hurt','death'].includes(clip.name))continue;
    for(const b of model.groups){
      const n=b.name;
      if(!owned.has(n)||clip.animators[b.uuid])continue;
      const side=n.startsWith('right')?-1:1;
      const tip=n.endsWith('_tip'),hair=n.includes('locks'),sleeve=n.endsWith('_sleeve');
      const lateral=n.endsWith('_hem')&&/^(left|right)/.test(n);
      const lag=Math.PI/6*(tip?3:hair?1:sleeve?2:lateral?1:2);
      const prop=({wrist_bell:18,blade:12,fan:24,cape:7,cape_tip:11} as Record<string,number>)[n];
      const amplitude=prop??(tip?9:hair?5:sleeve?13:lateral?4:8);
      const sign=lateral?side:n==='front_hem'?-1:sleeve?side:1;
      const keyframes=Array.from({length:13},(_,i)=>{
        const f=i/12,phase=Math.PI*2*(i===12?0:f);
        const wave=clip.name==='death'?-.6*(1-Math.cos(Math.PI*f)):
          clip.name==='hurt'?Math.sin(Math.PI*f)**2*Math.cos(phase-lag):clip.name==='attack'?(Math.cos(lag)-Math.cos(phase-lag))*.6:
          (clip.name==='idle'?.28:1)*Math.sin(phase-lag);
        const panel=n==='front_hem'||n==='back_hem';
        const angle=look.clearance&&panel?weight*sign*(2+1.5*wave):
          weight*sign*amplitude*(hair||sleeve||prop?wave:1+.65*wave);
        const point={x:'0',y:'0',z:'0',[lateral||n==='fan'?'z':'x']:String(+angle.toFixed(4))};
        return {uuid:b.uuid.slice(0,14)+'7'+b.uuid.slice(15,24)+(++serial).toString(16).padStart(12,'0'),
          time:f*clip.length,channel:'rotation',interpolation:'linear',data_points:[point]};
      });
      clip.animators[b.uuid]={name:n,type:'bone',rotation_global:false,keyframes};
    }
  }
  return [...owned];
}

// Measure the known support intervals on generated rigs, not arbitrary clips.
export function stanceReport(model:Obj,animation='walk'){
  const walk=model.animations.find((a:Obj)=>a.name===animation);
  const legs=model.groups.filter((b:Obj)=>/^(left|right)_(front_|middle_|back_)?leg$/.test(b.name));
  const feet=legs.map((b:Obj)=>{
    const second=b.name.startsWith('left')!==/_(back|middle)_/.test(b.name);
    return {bone:b.name,point:[b.origin[0],0,b.origin[2]],start:second?walk.length/2:0,end:second?walk.length:walk.length/2};
  });
  const samples=contactPass(model,{animation,feet,hz:30,forward:'-z'}).feet;
  const slip=Math.max(...samples.map(f=>f.after.slip)),drift=Math.max(...samples.map(f=>f.after.heightDrift));
  return {feet:feet.length,slip,drift,stable:slip<1e-4&&drift<1e-4,scope:'in-place support intervals at 30 Hz'};
}

export function figureReport(model:Obj,look:Look,joints:string[]){
  const overlap=intersections(model);
  const hip=model.groups.find((b:Obj)=>b.name==='left_leg').origin[1];
  const neck=model.groups.find((b:Obj)=>b.name==='head').origin[1];
  return {figure:look.figure,hip,neck,joints,restIntersections:overlap.count,limited:overlap.truncated};
}

// Re-time *all* channels together. Independent interpolation of foot and
// root positions would reintroduce sliding during the support intervals.
export function performanceClips(model:Obj){
  let serial=0;
  const used=new Set<string>();
  for(const a of model.animations){
    used.add(a.uuid);
    for(const t of Object.values(a.animators) as Obj[])for(const k of t.keyframes)used.add(k.uuid);
  }
  const uid=(s:string)=>{
    let id:string;
    do{id=s.slice(0,14)+'4'+s.slice(15,24)+'ee'+(++serial).toString(16).padStart(10,'0');}while(used.has(id));
    used.add(id);return id;
  };
  const walk=model.animations.find((a:Obj)=>a.name==='walk');
  const run=structuredClone(walk);
  run.name='run';run.uuid=uid(run.uuid);run.length*=.625;
  for(const track of Object.values(run.animators) as Obj[])for(const k of track.keyframes){
    k.time*=.625;k.uuid=uid(k.uuid);
  }
  // Upper-body turn with an anticipatory head turn, feet stay still.
  const turn:Obj={name:'turn',length:1,loop:'once',override:false,snapping:24,uuid:uid(walk.uuid),animators:{}};
  for(const b of model.groups){
    if(!['body','head'].includes(b.name))continue;
    const head=b.name==='head';
    const keyframes=Array.from({length:17},(_,i)=>{
      const t=i/16,u=Math.max(0,Math.min(1,(t-(head?0:.125))/.75));
      const angle=(head?25:45)*Math.sin(Math.PI*u)**2;
      return {uuid:uid(b.uuid),channel:'rotation',time:t,interpolation:'linear',
        data_points:[{x:'0',y:String(+angle.toFixed(4)),z:'0'}]};
    });
    turn.animators[b.uuid]={type:'bone',name:b.name,rotation_global:false,keyframes};
  }
  model.animations.push(run,turn);
}
