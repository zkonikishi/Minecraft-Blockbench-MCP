import {z} from './schema.js';
import {zodTool} from './registry.js';
import {parseMotion} from './molang.js';

const key=z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const value=z.union([z.number().finite(),z.string().max(128)]);
const identifier=z.string().min(1).max(128);
export const motionSchema=z.object({
  mode:z.enum(['generate','preview','bake']),
  name:key, animation:identifier.optional(),
  engine:z.enum(['modelengine','bettermodel']).default('modelengine'),
  seconds:z.number().min(.05).max(30).optional(),
  tracks:z.array(z.object({
    bone:identifier, preset:z.enum(['walk','breath','hit','inertia','mythic']),
    axis:z.enum(['x','y','z']).default('x'),channel:z.enum(['rotation','position','scale']).default('rotation'),
    amplitude:z.number().min(-180).max(180).optional(),phase:z.number().min(-360).max(360).default(0),
    cycles:z.number().int().min(1).max(10).default(1),variable:z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/).optional()
  }).strict()).min(1).max(32).optional(),
  frames:z.array(z.object({tick:z.number().int().min(0).max(600),
    values:z.record(z.string().regex(/^(?:q|query|mythic\.var|mythic\.stat)\.\w+(?:\.\w+)?$/),value)
  }).strict()).max(601).optional(),
  dry_run:z.boolean().default(true)
}).strict();
type Args=z.infer<typeof motionSchema>;
type Obj=Record<string,any>;
const axes=['x','y','z'];
const round=(n:number)=>Math.round(n*1e6)/1e6;
function ticks(seconds:number){
  const n=Math.round(seconds*20);
  if(!Number.isFinite(seconds)||n<1||n>600||Math.abs(n-seconds*20)>1e-6)throw Error('Choose a 1..600 tick duration on the 20 Hz grid');
  return n;
}
function generate(a:Args,resolve:(bone:string)=>string){
  if(!a.tracks||a.animation||a.frames)throw Error('Generation requires tracks, not animation or frames');
  const seconds=a.seconds??1,n=ticks(seconds),bm=a.engine==='bettermodel';
  const animators:Obj=Object.create(null),used=new Set<string>(),vars=new Set<string>();
  let count=0;
  for(const t of a.tracks){
    const bone=resolve(t.bone),slot=bone+':'+t.channel+':'+t.axis;
    if(used.has(slot))throw Error('Duplicate bone/channel/axis');
    used.add(slot);
    const b=animators[bone]??={type:'bone',name:t.bone,keyframes:[]};
    const amp=t.amplitude??(t.channel==='rotation'?{walk:32,breath:2,hit:12,inertia:6,mythic:20}[t.preset]:t.channel==='scale'?.05:.25);
    if(t.channel==='scale'&&Math.abs(amp)>=1)throw Error('Use a scale amplitude below one to avoid zero or inverted scales');
    if(t.preset==='mythic'){
      if(bm||!t.variable)throw Error('Mythic tracks require ModelEngine and variable');
      vars.add(t.variable);
    }else if(t.variable)throw Error('Variable is only for mythic tracks');
    if(t.preset==='breath'||t.preset==='inertia'||(bm&&t.preset==='walk')){
      if(n<4*t.cycles)throw Error('Use at least four ticks per wave');
    }
    const base=t.channel==='scale'?1:0;
    for(let tick=0;tick<=(bm?n:0);tick++){
      const degrees=360*t.cycles*tick/n+t.phase;
      const angle='q.anim_time * '+round(360*t.cycles/seconds)+' + ('+t.phase+')';
      const sine=bm?String(round(Math.sin(degrees*Math.PI/180))):'math.sin('+angle+')';
      const drive={
        walk:bm?round(Math.cos(degrees*Math.PI/180))+' * math.clamp(q.ground_speed / 4.3, 0, 1)':
          'math.cos(q.modified_distance_moved * 38.17 + ('+t.phase+')) * q.modified_move_speed',
        breath:sine,
        hit:'math.clamp(q.'+(bm?'hurt_time':'invulnerable_ticks')+' / 10, 0, 1)',
        inertia:sine+' * math.clamp(q.ground_speed / 4.3, 0, 1)',
        mythic:'mythic.var.'+t.variable
      }[t.preset];
      const expression=(base?'1 + ':'')+'('+amp+') * ('+drive+')';
      let k=b.keyframes.find((k:Obj)=>k.channel===t.channel&&k.time===tick/20);
      if(!k){
        if(++count>12000)throw Error('Too many generated keys');
        k={time:tick/20,channel:t.channel,interpolation:'linear',data_points:[{x:base,y:base,z:base}]};
        b.keyframes.push(k);
      }
      k.data_points[0][t.axis]=expression;
    }
  }
  const bindings=[...vars].map(name=>({name,type:'FLOAT',scope:'caster',initial:0}));
  const skills=bindings.map(v=>'- setvariable{var=caster.'+v.name+';type=FLOAT;value=0} @self ~onSpawn');
  return {clip:{name:a.name,length:seconds,loop:'loop',snapping:20,override:false,animators},bindings,skills};
}

function resample(a:Args,source:Obj){
  if(!source||!a.animation||source.name===a.name||a.tracks||a.seconds!==undefined)throw Error('Pass source animation, without tracks or duration');
  const preview=a.mode==='preview';
  if(!preview&&a.frames)throw Error('Baking runtime input is not allowed');
  for(const key of ['anim_time_update','blend_weight','start_delay','loop_delay']){
    const raw=source[key];
    if(typeof raw==='string'&&raw.trim()&&!Number.isFinite(Number(raw)))throw Error('Separate clip-level expressions before sampling: '+key);
  }
  const n=ticks(source.length);
  const values:Record<string,string|number>=Object.create(null);
  const snapshots:typeof values[]=[];
  const frames=new Map<number,typeof values>();
  for(const f of a.frames??[]){
    if(f.tick>n||frames.has(f.tick)||Object.keys(f.values).length>64)throw Error('Invalid, duplicate or oversized frame');
    frames.set(f.tick,f.values);
  }
  for(let i=0;i<=n;i++){
    for(const [k,v] of Object.entries(frames.get(i)??{}))values[k.replace(/^query\./,'q.')]=v;
    if(Object.keys(values).length>128)throw Error('Too many input variables');
    snapshots.push({...values});
  }
  const clip=structuredClone(source);delete clip.uuid;clip.name=a.name;clip.selected=false;clip.snapping=20;
  const cache=new Map<string,ReturnType<typeof parseMotion>>(),required=new Set<string>();
  let work=0,total=0,changed=0;
  for(const [id,b] of Object.entries(clip.animators) as [string,Obj][]){
    const keys:Obj[]=b.keyframes??[];
    if(id==='effects'||b.type==='effect'){
      if(keys.length)throw Error('Separate event tracks before sampling; no effects will be replayed');
      continue;
    }
    for(const k of keys)delete k.uuid;
    for(const channel of ['rotation','position','scale']){
      const list=keys.filter(k=>k.channel===channel).sort((x,y)=>x.time-y.time);
      const dynamic=list.some(k=>k.data_points?.some((p:Obj)=>axes.some(axis=>typeof p[axis]==='string'&&!Number.isFinite(Number(p[axis])))));
      if(!dynamic)continue;
      if((total+=n+1)>12000)throw Error('Sample limit exceeded');
      changed++;
      const grid=list.map((k,i)=>{
        if(k.data_points?.length!==1||!['linear',undefined].includes(k.interpolation)||!Number.isFinite(k.time)||k.time<0||
           k.time>source.length||Math.abs(k.time*20-Math.round(k.time*20))>1e-6||(i&&k.time===list[i-1].time)||k.uniform)
          throw Error('Require linear, non-uniform, one-point transform keys on distinct ticks');
        return axes.map(axis=>{
          const raw=k.data_points[0][axis];
          if(typeof raw!=='number'&&typeof raw!=='string'||!String(raw).trim())throw Error('Incomplete axis');
          const text=String(raw);
          const p=cache.get(text)??parseMotion(text);cache.set(text,p);
          if(p.shared||p.random||(!preview&&!p.bakeable))throw Error('Stateful, random or runtime-dependent channel cannot be baked');
          if([...p.issues].some(x=>x.startsWith(a.engine==='modelengine'?'ME_':'BM_')&&x!=='BM_TIME_COMPILED'))
            throw Error('Unsupported target expression');
          for(const key of p.inputs)required.add(key);
          return p;
        });
      });
      b.keyframes=b.keyframes.filter((k:Obj)=>k.channel!==channel);
      let left=0;
      for(let i=0;i<=n;i++){
        const time=i/20;
        while(left+1<list.length&&list[left+1].time<=time)left++;
        const right=Math.min(list.length-1,left+1);
        const mix=right===left?0:Math.max(0,(time-list[left].time)/(list[right].time-list[left].time));
        const point:Obj={};
        for(const [j,axis] of axes.entries()){
          const at=(index:number)=>{
            const p=grid[index][j];
            if((work+=p.cost)>2500000)throw Error('Expression cost limit');
            return p.sample(preview&&a.engine==='bettermodel'?list[index].time:time,snapshots[i]);
          };
          const x=at(left),v=mix?x+(at(right)-x)*mix:x;
          if(!Number.isFinite(v)||Math.abs(v)>1e6)throw Error('Out of range transform');
          point[axis]=round(v);
        }
        b.keyframes.push({time,channel,interpolation:'linear',data_points:[point]});
      }
    }
  }
  if(!changed)throw Error('No expression channels found');
  return {clip,changed,required:[...required],simulation:preview};
}

export function planMotion(args:unknown,source?:Obj,resolve=(s:string)=>s){
  const a=motionSchema.parse(args);
  return a.mode==='generate'?generate(a,resolve):resample(a,source!);
}

export function motionTool(){
  return zodTool('mc2_molang','Generate walk/breath/hit/inertia/Mythic tracks; simulate explicit query inputs or bake time-only channels into a NEW clip. Dry run by default. No server writes.',motionSchema,raw=>{
    const a=motionSchema.parse(raw),g=globalThis as any;
    if(!g.Project||!g.Animation)throw Error('Open an animatable project');
    const clips=g.Animation.all;
    if(clips.some((c:Obj)=>c.name===a.name))throw Error('Destination animation already exists');
    const find=(items:Obj[],name:string)=>{
      const found=items.filter(c=>c.name===name||c.uuid===name);
      if(found.length!==1)throw Error('Missing or ambiguous bone/clip; use UUID');
      return found[0];
    };
    const source=a.animation?find(clips,a.animation).getUndoCopy():undefined;
    const {clip,...details}=planMotion(a,source,s=>find(g.Group.all,s).uuid);
    const counts=(b:Obj)=>b.keyframes?.length??0;
    const tracks=Object.values(clip.animators) as Obj[];
    const keys=tracks.reduce((n,b)=>n+counts(b),0);
    const samples=tracks.slice(0,8).map(b=>({bone:b.name,frames:(b.keyframes??[]).filter((k:Obj)=>['rotation','position','scale'].includes(k.channel))
        .filter((_:Obj,i:number,arr:Obj[])=>[0,Math.floor(arr.length/4),Math.floor(arr.length/2),arr.length-1].includes(i))
        .map((k:Obj)=>({time:k.time,channel:k.channel,point:k.data_points?.[0]}))}));
    const report={...details,name:a.name,mode:a.mode,engine:a.engine,keys,samples,dry_run:a.dry_run,runtimeVerified:false};
    if(a.dry_run)return report;
    if(!g.Undo||g.Undo.current_save)throw Error('Finish current edit first');
    const additions:any[]=[];
    g.Undo.initEdit({animations:additions});
    try{
      const created=new g.Animation({...clip,animators:{}}).add(false);
      additions.push(created);
      for(const [id,b] of Object.entries(clip.animators) as [string,Obj][]){
        if(!counts(b))continue;
        const target=created.getBoneAnimator(find(g.Group.all,id));
        if(!target)throw Error('No native bone animator');
        target.rotation_global=b.rotation_global??false;
        for(const key of b.keyframes){
          if(!target.addKeyframe(structuredClone(key)))throw Error('Native key rejected');
        }
        if(counts(target)!==counts(b))throw Error('Keyframe count mismatch on readback: '+counts(target)+' vs '+counts(b));
      }
      g.Undo.finishEdit('Create MoLang '+a.mode,{animations:additions});
      return {...report,uuid:created.uuid};
    }catch(e){g.Undo.cancelEdit(true);throw e;}
  });
}
