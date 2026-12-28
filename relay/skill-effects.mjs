// One tick clock for preview and MythicMobs. No commands, damage or target selection.
import {z} from 'zod/v4';
import {staticSkill} from '../src/converters/skill-id.mjs';
const name=z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,47}$/);
const tick=z.number().int().min(0).max(1200);
const layer=z.object({
  id:name,shape:z.enum(['arc','ring','helix','burst','bolt','ribbon','lotus','comet']),
  particle:z.enum(['end_rod','soul_fire_flame','flame','crit','cloud','enchant']),
  start:tick,end:tick,every:z.number().int().min(1).max(100).default(2),
  count:z.number().int().min(1).max(32).default(8),radius:z.number().min(0).max(12).default(1),
  height:z.number().min(-8).max(8).default(1),rise:z.number().min(-8).max(8).default(0),
  turns:z.number().min(-8).max(8).default(1),angle:z.number().min(-360).max(360).default(0),
  easing:z.enum(['linear','smooth','out']).default('linear'),
  spread:z.number().min(0).max(1).default(0),
  petals:z.number().int().min(2).max(12).default(4),
  tilt:z.number().min(-90).max(90).default(0),
  enabled:z.boolean().default(true)
}).strict();
export const fxSchema=z.object({
  id:name,model:name,clip:name,tick,layers:z.array(layer).min(1).max(12),
  sound:z.object({id:z.enum(['block.amethyst_block.chime','block.note_block.bell','entity.allay.ambient_with_item']),
    volume:z.number().positive().max(1).default(.6),pitch:z.number().min(.5).max(2).default(1)}).strict().optional()
}).strict();

// Serialized into the standalone editor; keep self contained.
export function bake(r,last){
  const frames=new Map(),names=new Set();
  let total=0;
  const round=n=>Math.round(n*1000)/1000;
  for(const l of r.layers){
    if(names.has(l.id)||l.end<l.start)throw Error('Duplicate layer or reversed ticks');
    names.add(l.id);
    if(!l.enabled)continue;
    if(l.shape==='lotus'&&(l.count<l.petals*2||l.count%l.petals!==0))throw Error('Lotus: use at least two points per petal and a multiple of petals');
    if(l.shape==='comet'&&(l.count<4||l.count%2))throw Error('Comet: use an even count of at least four');
    if(r.tick+l.end>last)throw Error('Layer exceeds clip duration');
    for(let t=l.start;t<=l.end;t+=l.every){
      const row=frames.get(t)??[],phase=l.end===l.start?1:(t-l.start)/(l.end-l.start);
      const u=l.easing==='smooth'?phase*phase*(3-2*phase):l.easing==='out'?1-(1-phase)**3:phase;
      if(row.length+l.count>48||(total+=l.count)>512)throw Error('Particle budget: 48/tick, 512/clip');
      for(let j=0;j<l.count;j++){
        const f=j/l.count,g=j/Math.max(1,l.count-1);
        let a=l.angle*Math.PI/180+2*Math.PI*(l.turns*u+f);
        let d=l.radius,y=l.height+l.rise*u;
        if(l.shape==='arc')a+=(g*.5-.25-f)*2*Math.PI;
        if(l.shape==='burst')d*=l.spread+(1-l.spread)*u;
        if(l.shape==='ribbon'){
          const side=j%2===0?1:-1, along=Math.floor(j/2)/Math.max(1,Math.ceil(l.count/2)-1);
          const sweep=2*Math.PI*(l.turns*u-.29*along);
          a=l.angle*Math.PI/180+sweep+(side<0?Math.PI:0);
          d*=1-l.spread*along;
          y+=side*.24*Math.sin(sweep+u*Math.PI);
        }
        // The two sides bloom from a narrow bud then bend outward. Sample
        // mirrored flanks, not a ring of duplicate tips at u=0 or u=1.
        if(l.shape==='lotus'){
          const n=l.count/l.petals,petal=Math.floor(j/n),v=((j%n)+.5)/n*2-1;
          const open=.18+.82*u,curve=Math.sin(u*Math.PI);
          a=l.angle*Math.PI/180+2*Math.PI*(petal/l.petals+l.turns*u)+
            v*(.26+.62*curve)*Math.PI/l.petals;
          d*= (l.spread+(1-l.spread)*open)*(1-.48*v*v);
          y+=l.radius*(.32*curve-.18*open*v*v);
        }
        if(l.shape==='comet'){
          const tail=Math.floor(j/2)/(l.count/2-1),q=u-.16*tail;
          a=l.angle*Math.PI/180+Math.PI*(j%2)+2*Math.PI*l.turns*q;
          d*=(1-tail*l.spread*.88)*(.52+.48*Math.sin(u*Math.PI));
          y=l.height+l.rise*q+.28*l.radius*Math.sin(Math.PI*u);
        }
        if(l.shape==='helix'){a+=Math.PI*2*f*(l.turns-1);y=l.height+l.rise*(g+u)/2}
        if(l.shape==='bolt'){d*=u*(.75+g*.25);a=l.angle*Math.PI/180}
        const x=Math.cos(a)*d,z=Math.sin(a)*d,b=(l.tilt??0)*Math.PI/180;
        // Tilt around the layer pivot, so changing pitch never displaces its anchor.
        const dy=y-l.height;
        row.push({id:l.id,particle:l.particle,x:round(x),y:round(b?l.height+dy*Math.cos(b)-z*Math.sin(b):y),
          z:round(b?dy*Math.sin(b)+z*Math.cos(b):z)});
      }
      frames.set(t,row);
    }
  }
  if(!total)throw Error('Enable a layer');
  const lines=[r.id+':','  Skills:'];
  if(r.sound)lines.push('  - sound{s='+r.sound.id+';v='+r.sound.volume+';p='+r.sound.pitch+'} @self');
  let prev=0;
  const ticks=[...frames.keys()].sort((a,b)=>a-b);
  for(const t of ticks){
    if(t>prev)lines.push('  - delay '+(t-prev));
    prev=t;
    for(const p of frames.get(t))lines.push('  - particles{particle='+p.particle+';a=1;hs=0;vs=0;s=0;y=0} @SelfLocation{xoffset='+p.x+';yoffset='+p.y+';zoffset='+p.z+'}');
  }
  return {points:total,peak:Math.max(...ticks.map(t=>frames.get(t).length)),timeline:ticks.map(t=>({tick:t+r.tick,points:frames.get(t)})),yaml:lines.join('\n')+'\n'};
}
export function compileFX(recipe,model){
  const r=fxSchema.parse(recipe);
  if((model.model_identifier||model.name)!==r.model)throw Error('FX model mismatch');
  const clips=model.animations?.filter(c=>c.name===r.clip);
  if(clips?.length!==1||!Number.isFinite(clips[0].length))throw Error('Missing or ambiguous FX clip');
  const clip=clips[0],last=Math.floor(clip.length*20+1e-6);
  const cues=[];
  for(const k of clip.animators?.effects?.keyframes??[])if(k.channel==='timeline')
    for(const p of k.data_points??[])for(const line of String(p.script??'').split(/[\r\n]+/))
      if(staticSkill(line)?.toLowerCase()===r.id.toLowerCase())cues.push(k.time*20);
  if(cues.length!==1||!Number.isFinite(cues[0])||Math.abs(cues[0]-r.tick)>1e-5)throw Error('FX needs exactly one matching mm: callback at tick '+r.tick);
  return {recipe:r,last,...bake(r,last),runtimeVerified:false};
}
export function fxSummary(f){
  return {id:f.recipe.id,clip:f.recipe.clip,tick:f.recipe.tick,layers:f.recipe.layers.length,points:f.points,peak:f.peak,runtimeVerified:false};
}
