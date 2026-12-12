import {z} from './schema.js';
import {visitPosedVertices} from './posed-bounds.js';
import {zodTool} from './registry.js';

const id=z.string().min(1).max(256);
const schema=z.object({
  animation:id,brief:z.boolean().default(false),
  times:z.array(z.number().nonnegative()).min(2).max(61),
  pairs:z.array(z.tuple([id,id])).max(16).default([]),
  feet:z.array(z.object({node:id,start:z.number().nonnegative(),end:z.number().nonnegative()}).strict()).max(8).default([]),
  ground_y:z.number().finite().optional(),ground_tolerance:z.number().nonnegative().default(.25),
  overlap_tolerance:z.number().nonnegative().default(.05),
  slide_tolerance:z.number().nonnegative().default(.1)
}).strict();
type Box={min:number[],max:number[]};
function empty():Box{return {min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};}
function include(box:Box,p:number[]){
  for(let i=0;i<3;i++){
    if(!Number.isFinite(p[i]))throw Error('Invalid world vertex');
    box.min[i]=Math.min(box.min[i],p[i]);box.max[i]=Math.max(box.max[i],p[i]);
  }
}
function overlap(a:Box,b:Box){
  let depth=Infinity;
  for(let i=0;i<3;i++){
    const width=Math.min(a.max[i],b.max[i])-Math.max(a.min[i],b.min[i]);
    if(width<=0)return 0;
    depth=Math.min(depth,width);
  }
  return depth;
}
type FootSample={time:number;x:number;z:number;bottomY:number;drift:number;contact?:boolean;anchor?:number};
export type Sampler=(animation:string,times:number[],visit:(time:number)=>Promise<void>|void)=>Promise<void>;

export function motionReviewTool(sample:Sampler){
  return zodTool('mc_visual_motion_review','Sample increasing times in seconds. Per-part AABB overlap and foot XZ drift. ground_y splits contacts at lifts. Use UUIDs for duplicate names. Heuristic, not proof of clipping.',schema,async raw=>{
    const a=raw as z.infer<typeof schema>,g=globalThis as any;
    if(!a.pairs.length&&!a.feet.length)throw Error('Supply pairs or planted feet');
    if(a.times.some((t,i)=>i>0&&t<=a.times[i-1]))throw Error('Use strictly increasing sample times');
    for(const f of a.feet)if(a.times.filter(t=>t>=f.start&&t<=f.end).length<2)
      throw Error('Each planted interval needs at least two samples: '+f.node);

    const elements:any[]=g.Outliner?.elements||[],nodes=[...(g.Group?.all||[]),...elements];
    const targets=new Map<string,Set<any>>();
    for(const key of new Set([...a.pairs.flat(),...a.feet.map(f=>f.node)])){
      const matches=nodes.filter(n=>n.uuid===key||n.name===key);
      if(matches.length!==1)throw Error('Missing or ambiguous node: '+key);
      const parts=new Set(elements.filter(n=>{
        for(let p=n;p&&typeof p==='object';p=p.parent)if(p===matches[0])return true;
        return false;
      }));
      targets.set(key,parts);
    }
    let comparisons=0;
    const pairs=a.pairs.map(([left,right])=>{
      if([...targets.get(left)!].some(n=>targets.get(right)!.has(n)))throw Error('Pair members share geometry: '+left+', '+right);
      comparisons+=targets.get(left)!.size*targets.get(right)!.size*a.times.length;
      if(comparisons>1000000)throw Error('Motion review too large: split pairs or sample times');
      return {left,right,samples:[] as {time:number,overlap:number}[]};
    });
    const feet=a.feet.map(f=>({...f,samples:[] as FootSample[]}));
    const extent=empty(),measured:number[]=[];
    await sample(a.animation,a.times,time=>{
      const boxes=new Map<string,Box>(),cache=new Map<any,Box|null>();
      for(const [key,parts] of targets){
        if(!pairs.some(p=>p.left===key||p.right===key)&&!feet.some(f=>f.node===key&&time>=f.start&&time<=f.end))continue;
        const box=empty();
        for(const part of parts){
          if(!cache.has(part)){
            const b=empty();
            if(part.visibility!==false&&part.mesh?.geometry?.attributes?.position)
              visitPosedVertices(part,(x,y,z)=>{
                if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))throw Error('Invalid world vertex');
                b.min[0]=Math.min(x,b.min[0]);b.max[0]=Math.max(x,b.max[0]);
                b.min[1]=Math.min(y,b.min[1]);b.max[1]=Math.max(y,b.max[1]);
                b.min[2]=Math.min(z,b.min[2]);b.max[2]=Math.max(z,b.max[2]);
              });
            cache.set(part,Number.isFinite(b.min[0])?b:null);
          }
          const b=cache.get(part);
          if(b){include(box,b.min);include(box,b.max);}
        }
        if(!Number.isFinite(box.min[0]))throw Error('No visible geometry for '+key+' at '+time+'s');
        boxes.set(key,box);include(extent,box.min);include(extent,box.max);
      }
      if(boxes.size)measured.push(time);
      for(const p of pairs){
        const l=boxes.get(p.left)!,r=boxes.get(p.right)!;
        // Aggregate boxes are only a broad phase: the space between
        // disconnected parts of a group is not solid geometry.
        let depth=0;
        if(overlap(l,r)>0){
          for(const left of targets.get(p.left)!){
            const aBox=cache.get(left);
            if(!aBox||!overlap(aBox,r))continue;
            for(const right of targets.get(p.right)!){
              const bBox=cache.get(right);
              if(bBox)depth=Math.max(depth,overlap(aBox,bBox));
            }
          }
        }
        p.samples.push({time,overlap:depth});
      }
      for(const f of feet){
        if(time<f.start||time>f.end)continue;
        const b=boxes.get(f.node)!,x=(b.min[0]+b.max[0])/2,z=(b.min[2]+b.max[2])/2;
        const grounded=a.ground_y===undefined||b.min[1]<=a.ground_y+a.ground_tolerance;
        const last=f.samples.at(-1);
        const anchor=grounded?(last?.anchor??f.samples.length):undefined;
        const origin=anchor===undefined?undefined:f.samples[anchor];
        f.samples.push({time,x,z,bottomY:b.min[1],anchor,
          ...(a.ground_y===undefined?{}:{contact:grounded}),
          drift:origin?Math.hypot(x-origin.x,z-origin.z):0});
      }
    });
    const cues=new Set<number>();
    const collisions=pairs.map(p=>{
      const peak=p.samples.reduce((l,r)=>l.overlap>=r.overlap?l:r);
      const flagged=peak.overlap>a.overlap_tolerance;
      if(flagged)cues.add(peak.time);
      return {...p,peak,flagged};
    });
    const contacts=feet.map(f=>{
      const eligible=f.samples.filter((s,i)=>s.anchor!==undefined&&s.anchor<i);
      const peak=eligible.length?eligible.reduce((l,r)=>l.drift>=r.drift?l:r):null;
      const flagged=!!peak&&peak.drift>a.slide_tolerance;
      if(flagged&&peak){cues.add(f.samples[peak.anchor!].time);cues.add(peak.time);}
      const publicSample=({anchor,...s}:FootSample)=>s;
      const ground=a.ground_y;
      const lowest=f.samples.reduce((l,r)=>l.bottomY<=r.bottomY?l:r);
      const penetration=ground===undefined?0:Math.max(0,ground-lowest.bottomY);
      if(penetration>a.ground_tolerance)cues.add(lowest.time);
      return {...f,samples:f.samples.map(publicSample),peak:peak?publicSample(peak):null,flagged,
        ...(ground===undefined?{}:{compared:eligible.length,penetration,belowGround:penetration>a.ground_tolerance})};
    });
    const center=extent.min.map((v,i)=>(v+extent.max[i])/2);
    const span=1.15*Math.max(2,Math.hypot(...extent.max.map((v,i)=>v-extent.min[i])));
    if(!Number.isFinite(span)||span>1e7)throw Error('Motion bounds exceed capture range');
    if(!cues.size){cues.add(measured[0]);cues.add(measured.at(-1)!);}
    const times=[...cues].sort((l,r)=>l-r);
    const review=[];
    for(let i=0;i<times.length;i+=8)review.push({tool:'mc_visual_animation',arguments:{
      animation:a.animation,times:times.slice(i,i+8),frame:{center,span},views:['iso','north','east'],max_edge:256
    }});
    return {animation:a.animation,overlapTolerance:a.overlap_tolerance,slideTolerance:a.slide_tolerance,
      pairs:a.brief?collisions.map(({samples,...peak})=>peak):collisions,
      feet:a.brief?contacts.map(({samples,...peak})=>peak):contacts,review,visualVerified:false,clientVerified:false,
      limitations:'Sampled world bounds only. Rotation and root motion can cause false positives. Null peak means insufficient contact. Check the images.'};
  });
}
