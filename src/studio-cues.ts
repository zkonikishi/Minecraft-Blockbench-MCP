import {z} from './schema.js';
import {label} from './studio-shape.js';

const resource=z.string().max(128).regex(/^[a-z0-9_-]+:[a-z0-9_-]+(?:[/.][a-z0-9_-]+)*$/);
const particle=z.object({
  id:resource,shape:z.enum(['ring','helix','burst']),radius:z.number().positive().max(64).default(4),
  count:z.number().int().min(1).max(64).default(12),seed:z.number().int().min(1).max(2147483647).default(1)
}).strict();
const sound=z.object({id:resource,volume:z.number().min(0).max(2).default(1),
  pitch:z.number().min(.5).max(2).default(1)}).strict();
const camera=z.object({view:z.enum(['north','east','south','west','up','iso']),
  zoom:z.number().min(.25).max(4).default(1)}).strict();
export const cues=z.array(z.object({
  clip:label,at:z.number().min(0).max(60),bone:label,
  sound:sound.optional(),particle:particle.optional(),camera:camera.optional()
}).strict()).min(1).max(64);

function offsets(p:z.infer<typeof particle>){
  let state=p.seed;
  const random=()=>{state=state*16807%2147483647;return state/2147483647;};
  const phase=2*Math.PI*random();
  return Array.from({length:p.count},(_,i)=>{
    const t=i/p.count,helix=p.shape==='helix',burst=p.shape==='burst';
    const a=phase+Math.PI*2*(burst?random():t*(helix?2:1));
    const y=burst?random()*2-1:helix?i/Math.max(1,p.count-1):0;
    const r=burst?Math.sqrt(Math.max(0,1-y*y)):1;
    return [Math.cos(a)*r,y,Math.sin(a)*r].map(v=>+(v*p.radius).toFixed(5));
  });
}

export function timeline(model:Record<string,any>,events:z.infer<typeof cues>){
  const seen=new Set<string>();
  const rows=events.map(e=>{
    const clip=model.animations.filter((a:{name:string})=>a.name===e.clip);
    if(clip.length!==1||e.at>clip[0].length)throw Error('Unknown clip or cue outside duration: '+e.clip);
    if(e.bone==='hitbox'||model.groups.filter((b:{name:string})=>b.name===e.bone).length!==1)
      throw Error('Invalid cue bone: '+e.bone);
    if(!e.sound&&!e.particle&&!e.camera)throw Error('Empty cue');
    const key=JSON.stringify(e);
    if(seen.has(key))throw Error('Duplicate cue');
    seen.add(key);
    return {...e,tick:Math.round(e.at*20),...(e.particle?{offsets:offsets(e.particle)}:{})};
  }).sort((a,b)=>a.clip<b.clip?-1:a.clip>b.clip?1:a.at-b.at);
  return {schema:1,model:model.name,space:'bone-local',ticksPerSecond:20,events:rows,runtimeVerified:false};
}
