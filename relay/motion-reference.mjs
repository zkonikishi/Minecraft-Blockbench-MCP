// Compare against an independently selected ModelEngine export. No editor,
// JavaScript evaluation, network, server or renderer is involved here.
import {createHash} from 'node:crypto';

const zero=[0,0,0], identity=[0,0,0,1];
const fail=(code,where={})=>{throw Object.assign(Error('SYNC_'+code),{motion:where})};
const need=(ok,code,where)=>{if(!ok)fail(code,where)};
const valid=s=>typeof s==='string'&&s.trim().length>0&&s.length<=128;
const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
const difference=(a,b)=>a.map((x,i)=>x-b[i]);
const distance=(a,b)=>Math.hypot(...difference(a,b));
const rounded=x=>Number(x.toFixed(9));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

function multiply([x,y,z,w],[a,b,c,d]){
  return [w*a+x*d+y*c-z*b,w*b+y*d+z*a-x*c,w*c+z*d+x*b-y*a,w*d-x*a-y*b-z*c];
}
function rotate(q,point){
  const [x,y,z,w]=q;
  return multiply(multiply(q,[...point,0]),[-x,-y,-z,w]).slice(0,3);
}
function rotation([x,y,z]){
  const [a,b,c]=[-x,y,-z].map(t=>t*Math.PI/360);
  return multiply([0,0,Math.sin(c),Math.cos(c)],
    multiply([0,Math.sin(b),0,Math.cos(b)],[Math.sin(a),0,0,Math.cos(a)]));
}
// Compare orientations, not quaternion signs. Chord distance stays accurate
// for very small errors; treating a zero quaternion as identity would not.
function angle(a,b){
  const norm=Math.hypot(...a);
  const q=a.map(v=>v/norm),r=b.map(v=>v/Math.hypot(...b));
  return 4*Math.asin(Math.min(1,Math.min(distance(q,r),distance(q,r.map(t=>-t)))/2))*180/Math.PI;
}
function numeric(value){
  if(typeof value==='string'&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))value=Number(value);
  need(Number.isFinite(value)&&Math.abs(value)<=65536,'SOURCE_EXPRESSION');
  return value;
}
function tick(time){
  need(Number.isFinite(time)&&Math.abs(time*20-Math.round(time*20))<1e-6,'SOURCE_CLOCK');
  return Math.round(time*20);
}
function prepare(keys,length){
  if(!keys.length)return ()=>zero;
  keys.sort((a,b)=>a.tick-b.tick);
  need(keys[0].tick===0&&keys.at(-1).tick===length&&
    keys.every((k,i)=>!i||k.tick>keys[i-1].tick),'SOURCE_RANGE');
  let i=0;
  return t=>{
    while(keys[i+1].tick<t)i++;
    const a=keys[i],b=keys[i+1],u=(t-a.tick)/(b.tick-a.tick);
    return a.xyz.map((x,k)=>x+(b.xyz[k]-x)*u);
  };
}

// A deliberately narrow profile: BB5 groups, zero bind rotation, one
// hitbox pivot, absolute time, linear local keys. Reject unknown transforms
// instead of claiming an approximation proves the motion.
export function compileMotion(reference){
  const {model,animation,sha256,anchorBone}=reference??{};
  need(valid(animation)&&model&&['object','string'].includes(typeof model),'SOURCE_REQUIRED');
  const bytes=typeof model==='string'?model:JSON.stringify(model);
  need(Buffer.byteLength(bytes)<=16*1024*1024,'SOURCE_SIZE');
  const digest=hash(bytes);
  if(sha256!==undefined)need(digest===sha256,'SOURCE_HASH');
  let src;
  try{src=typeof model==='string'?JSON.parse(model):model}catch{fail('SOURCE_JSON')}
  need(Array.isArray(src?.groups)&&src.groups.length>=2&&src.groups.length<=129&&
    Array.isArray(src.outliner)&&Array.isArray(src.animations),'SOURCE_MODEL');
  const groups=new Map(),names=new Set(),nodes=[];
  for(const g of src.groups){
    need(valid(g?.uuid)&&!groups.has(g.uuid)&&valid(g.name)&&!names.has(g.name)&&
      vector(g.origin,3)&&g.origin.every(n=>Math.abs(n)<=65536)&&g.export!==false&&
      (g.rotation===undefined||vector(g.rotation,3)&&g.rotation.every(x=>x===0)),'SOURCE_GROUP');
    const group={name:g.name,index:groups.size+1,origin:g.origin,keys:{rotation:[],position:[]}};
    names.add(g.name);groups.set(g.uuid,group);
  }
  let root;
  const seen=new Set();
  function visit(list,parent){
    need(Array.isArray(list),'SOURCE_TREE');
    for(const node of list){
      if(typeof node==='string'){
        need(parent&&!groups.has(node)&&!seen.has(node),'SOURCE_TREE');
        seen.add(node);parent.render=true;continue;
      }
      const g=groups.get(node?.uuid);
      need(g&&!seen.has(node.uuid),'SOURCE_TREE');
      seen.add(node.uuid);g.parent=parent;
      if(g.name==='hitbox'){
        need(!parent,'SOURCE_PIVOT');root=g;
      }else{
        need(parent?.name!=='hitbox','SOURCE_PIVOT');nodes.push(g);
      }
      visit(node.children,g);
    }
  }
  visit(src.outliner,null);
  need(root&&root.render&&nodes.length+1===groups.size,'SOURCE_PIVOT');
  const selected=src.animations.filter(a=>a?.name===animation);
  need(selected.length===1,'SOURCE_ANIMATION');
  const anim=selected[0],length=tick(anim.length);
  need(length>0&&length<=400&&anim.loop==='once'&&anim.animators&&!anim.anim_time_update&&
    !anim.start_delay&&!anim.loop_delay&&!anim.blend_weight,'SOURCE_ANIMATION');
  const callbacks=[];
  for(const [uuid,a] of Object.entries(anim.animators)){
    need(Array.isArray(a?.keyframes)&&a.keyframes.length<=2*(length+1),'SOURCE_KEYS');
    if(a.type==='effect'&&uuid==='effects'){
      for(const key of a.keyframes)if(key.channel==='timeline')callbacks.push(tick(key.time));
      continue;
    }
    const g=groups.get(uuid);
    need(g&&g!==root&&a.name===g.name&&a.type==='bone'&&!a.rotation_global&&!a.quaternion_interpolation,'SOURCE_BINDING');
    for(const k of a.keyframes){
      need(['rotation','position'].includes(k?.channel)&&k.interpolation==='linear'&&
        Array.isArray(k.data_points)&&k.data_points.length===1,'SOURCE_CHANNEL',{boneIndex:g.index});
      const xyz=['x','y','z'].map(axis=>numeric(k.data_points[0]?.[axis]));
      g.keys[k.channel].push({tick:tick(k.time),xyz});
    }
  }
  const bones=nodes.filter(g=>g.render);
  need(bones.length>0,'SOURCE_TREE');
  root.frames=[{p:zero,q:identity}];
  for(const g of nodes){
    const pos=prepare(g.keys.position,length),rot=prepare(g.keys.rotation,length);
    const parent=g.parent??root;
    g.frames=Array.from({length:length+1},(_,t)=>{
      const {p,q}=parent.frames[parent===root?0:t];
      const offset=pos(t),local=g.origin.map((x,k)=>(x+offset[k]-parent.origin[k])*(k===1?1:-1)/16);
      return {p:rotate(q,local).map((x,k)=>x+p[k]),q:multiply(q,rotation(rot(t)))};
    });
    const first=g.frames[0];
    g.dynamic=g.frames.some(({p,q})=>distance(p,first.p)>1e-8||angle(q,first.q)>1e-6);
  }
  const anchor=anchorBone===undefined?null:bones.find(b=>b.name===anchorBone);
  if(anchorBone!==undefined)need(anchor&&!anchor.dynamic,'SOURCE_ANCHOR');
  need(bones.some(b=>b.dynamic),'SOURCE_STATIC');
  return {digest,length,callbacks,pivot:root.origin,anchor,bones,byName:new Map(bones.map(b=>[b.name,b]))};
}

// A helper for offline import: preserve the initial packet order for grouping.
// Never synthesize a zero pose from the source or from another observer.
export function captureInitial(events,parts,before){
  const ids=new Map(parts.map(p=>[p.bone,p.id])),found=new Map();
  for(const e of events){
    if(e.ts>=before)break;
    if(e.kind==='removed'&&parts.some(p=>p.id===e.id))fail('CONTINUITY');
    if(e.kind!=='pose'&&e.kind!=='move')continue;
    need(ids.has(e.bone)&&ids.get(e.bone)===e.id&&e.kind==='pose'&&!found.has(e.bone),'INITIAL');
    found.set(e.bone,{id:e.id,bone:e.bone,values:e.values});
  }
  need(found.size===ids.size,'INITIAL');
  return [...found.values()];
}

function update(state,values,where){
  need(values&&typeof values==='object','SOURCE_TRANSFORM',where);
  for(const [key,v] of Object.entries(values)){
    need(['11','12','13','14'].includes(key)&&vector(v,Number(key)<13?3:4),'SOURCE_TRANSFORM',where);
    if(key==='13'||key==='14')need(Math.abs(Math.hypot(...v)-1)<.00002,'SOURCE_UNIT',where);
    if(key==='12')need(v.every(x=>x>0),'SOURCE_SCALE',where);
    if(key==='14')need(angle(v,identity)<.001,'SOURCE_RIGHT_ROTATION',where);
    state[key]=v;
  }
  need(state[11]&&state[13],'INITIAL',where);
}

// Tolerances are fixed, not read from the evidence. Values not carried by
// the current packet are tested against the most recent actual observation.
const limits={updateDeg:.001,updateBlocks:.00001,heldDeg:.15,heldBlocks:.0011,clockMs:200};
function verifyObserver(plan,view,triggerTick,where,prior){
  const {parts,initial,events}=view;
  const rank=new Map(),states=new Map(),ids=new Map(parts.map(p=>[p.bone,p.id]));
  need(ids.size===plan.bones.length&&plan.bones.every(b=>ids.has(b.name)),'SOURCE_PARTS',where);
  if(prior){
    need(initial===undefined,'RESET',where);
    for(const [bone,v] of prior){rank.set(bone,rank.size);states.set(bone,{...v})}
  }else{
    need(Array.isArray(initial)&&initial.length===ids.size,'INITIAL',where);
    for(const row of initial){
      const b=plan.byName.get(row?.bone);
      need(b&&ids.get(row.bone)===row.id&&!rank.has(row.bone),'INITIAL',where);
      rank.set(row.bone,rank.size);
      const s={};
      update(s,row.values,{...where,boneIndex:b.index,tick:0});
      states.set(row.bone,s);
    }
  }
  const groups=[[]];
  let last=Infinity,prev=-Infinity;
  for(const e of events){
    need(Number.isSafeInteger(e.seq)&&e.ts>=prev,'SOURCE_ORDER',where);
    prev=e.ts;
    need(e.kind!=='pose','RESET',where);
    if(e.kind!=='move')continue;
    const index=rank.get(e.bone);
    need(index!==undefined&&e.changes.length>0&&e.changes.every(x=>x===11||x===13),'SOURCE_TRANSFORM',where);
    if(index<=last)groups.push([]);
    groups.at(-1).push(e);last=index;
  }
  need(groups.length===plan.length+1,'SOURCE_FRAMES',{...where,expected:plan.length,observed:groups.length-1});
  const chime=events.find(e=>e.kind==='sound');
  const anchorY=plan.anchor?states.get(plan.anchor.name)[11][1]-plan.anchor.frames[0].p[1]:0;
  const stats={updates:0,rotations:0,translations:0,heldRotations:0,heldTranslations:0,
    maxUpdateDeg:0,maxHeldDeg:0,maxUpdateBlocks:0,maxHeldBlocks:0,maxPhaseMs:0,maxSpreadMs:0,anchorY:rounded(anchorY)};
  for(let t=0;t<=plan.length;t++){
    const frame=groups[t],touched=new Map(),current={...where,tick:t};
    if(t)stats.maxSpreadMs=Math.max(stats.maxSpreadMs,frame.at(-1).ts-frame[0].ts);
    for(const e of frame){
      const row=states.get(e.bone),loc={...current,boneIndex:plan.byName.get(e.bone).index};
      need(e.changes.every(k=>Object.hasOwn(e.values??{},k)),'SOURCE_TRANSFORM',loc);
      for(const [k,v] of Object.entries(e.values)){
        const same=row[k]?.length===v?.length&&row[k].every((x,i)=>x===v[i]);
        need(same!==e.changes.includes(+k),'SOURCE_FLAGS',loc);
      }
      update(row,e.values,loc);
      touched.set(e.bone,e.changes);
      const lag=Math.abs(e.ts-chime.ts-50*(t-triggerTick));
      need(lag<=limits.clockMs,'SOURCE_PHASE',{...loc,errorMs:lag});
      stats.maxPhaseMs=Math.max(stats.maxPhaseMs,lag);
      stats.updates++;
    }
    for(const b of plan.bones){
      const s=states.get(b.name),keys=touched.get(b.name)??[];
      const expected=b.frames[t],p=expected.p.slice();
      p[1]+=anchorY;
      const da=angle(s[13],expected.q),dp=distance(s[11],p);
      const rotation=keys.includes(13),position=keys.includes(11);
      const rot=rotation||(!t&&!prior)?'update':'held',pos=position||(!t&&!prior)?'update':'held';
      if(da>limits[rot+'Deg'])fail('SOURCE_ROTATION',{...current,boneIndex:b.index,kind:rot,errorDeg:rounded(da)});
      if(dp>limits[pos+'Blocks'])fail('SOURCE_POSITION',{...current,boneIndex:b.index,kind:pos,errorBlocks:rounded(dp)});
      if(t){
        stats[rotation?'rotations':'heldRotations']++;
        stats[position?'translations':'heldTranslations']++;
      }
      const rk=rot==='update'?'maxUpdateDeg':'maxHeldDeg',pk=pos==='update'?'maxUpdateBlocks':'maxHeldBlocks';
      stats[rk]=Math.max(stats[rk],da);
      stats[pk]=Math.max(stats[pk],dp);
    }
  }
  for(const k of Object.keys(stats))stats[k]=rounded(stats[k]);
  return {stats,states};
}

// Only call after the per-observer identity, continuity and peer checks.
// The trace does not get to supply or replace its own reference.
export function verifyMotion(plan,{dynamic,triggerTick,rounds}){
  const moving=plan.bones.filter(b=>b.dynamic);
  need(moving.length===dynamic.length&&moving.every(b=>dynamic.includes(b.name)),'SOURCE_PARTS');
  need(triggerTick<=plan.length&&(!plan.callbacks.length||plan.callbacks.includes(triggerTick)),'SOURCE_TRIGGER');
  const states=new Map(),windows=[];
  let y;
  for(const [i,round] of rounds.entries()){
    for(const [j,v] of round.views.entries()){
      const where={round:i+1,observer:j+1};
      const r=verifyObserver(plan,v,triggerTick,where,states.get(v.slot));
      if(y===undefined)y=r.stats.anchorY;
      need(Math.abs(r.stats.anchorY-y)<=limits.updateBlocks,'SOURCE_ANCHOR',where);
      states.set(v.slot,r.states);
      windows.push({...where,...r.stats});
    }
  }
  const max=key=>Math.max(...windows.map(w=>w[key]));
  return {sourceSHA256:plan.digest,profile:'modelengine-linear-20',ticks:plan.length,
    bones:plan.bones.length,animated:moving.length,windows:windows.length,
    samples:plan.bones.length*(plan.length+1)*windows.length,
    placement:plan.anchor?'relative-y':'absolute',anchorY:y,
    maxUpdateDeg:max('maxUpdateDeg'),maxHeldDeg:max('maxHeldDeg'),
    maxUpdateBlocks:max('maxUpdateBlocks'),maxHeldBlocks:max('maxHeldBlocks'),
    maxPhaseMs:max('maxPhaseMs'),maxSpreadMs:max('maxSpreadMs'),byWindow:windows};
}

// Compare live BB world matrices (in model pixels) to the independently
// parsed export. The hitbox sets the origin; the ME local basis turns X/Z.
export function verifyEditorFrames(plan,frames){
  need(Array.isArray(frames)&&frames.length===plan.length+1,'EDITOR_FRAMES');
  let maxDeg=0,maxBlocks=0;
  for(const [tick,frame] of frames.entries()){
    const where={tick};
    need(frame?.tick===tick&&Number.isFinite(frame.time)&&Math.abs(frame.time*20-tick)<1e-6&&
      Array.isArray(frame.groups),'EDITOR_CLOCK',where);
    const groups=new Map(frame.groups.map(g=>[g.name,g]));
    const hitbox=groups.get('hitbox');
    need(groups.size===frame.groups.length&&vector(hitbox?.p,3)&&vector(hitbox.q,4)&&
      Math.abs(Math.hypot(...hitbox.q)-1)<.00002&&angle(hitbox.q,identity)<.001&&
      distance(hitbox.p,plan.pivot)<.00001,'EDITOR_ORIGIN',where);
    for(const bone of plan.bones){
      const sample=groups.get(bone.name),expected=bone.frames[tick];
      const loc={...where,boneIndex:bone.index};
      need(vector(sample?.p,3)&&vector(sample.q,4)&&Math.abs(Math.hypot(...sample.q)-1)<.00002,'EDITOR_BONE',loc);
      const p=difference(sample.p,hitbox.p).map((v,i)=>v*(i===1?1:-1)/16);
      const q=sample.q.map((v,i)=>(i===0||i===2)?-v:v);
      const deg=angle(q,expected.q),blocks=distance(p,expected.p);
      need(deg<=limits.updateDeg&&blocks<=limits.updateBlocks,'EDITOR_POSE',
        {...loc,errorDeg:rounded(deg),errorBlocks:rounded(blocks)});
      maxDeg=Math.max(maxDeg,deg);maxBlocks=Math.max(maxBlocks,blocks);
    }
  }
  return {sourceSHA256:plan.digest,bones:plan.bones.length,frames:frames.length,
    samples:plan.bones.length*frames.length,maxDeg,maxBlocks,scope:'editor-world-matrices',runtimeVerified:false};
}
