// Shared sampler for legacy Bedrock keyframes. The caller evaluates an axis
// at the requested time; the interpolator never executes model scripts.
export function ordered(keys){
 const sorted=[...keys].sort((a,b)=>a.time-b.time);
 if(sorted.some((k,i)=>!Number.isFinite(k.time)||k.time<0||(i&&sorted[i-1].time===k.time)||
   ![1,2].includes(k.data_points?.length)||!['linear','catmullrom','step'].includes(k.interpolation??'linear')))return null;
 return sorted;
}

export function interpolate(keys,t,read,pre=false,loop=false){
 let l=0,h=keys.length;
 while(l<h){const m=(l+h)>>1;if(keys[m].time<=t)l=m+1;else h=m;}
 const i=l-1,a=keys[i],b=keys[i+1];
 const point=(j,post)=>read(post?keys[j].data_points.at(-1):keys[j].data_points[0]);
 if(i<0)return point(0,false);
 if(a.time===t)return point(i,!pre);
 if(!b||a.interpolation==='step')return point(i,true);
 const u=(t-a.time)/(b.time-a.time),p=point(i,true),q=point(i+1,false);
 if(a.interpolation!=='catmullrom'&&b.interpolation!=='catmullrom')return p.map((x,j)=>x+(q[j]-x)*u);
 const before=i>0?i-1:loop&&keys.length>=3?keys.length-2:-1;
 const after=i+2<keys.length?i+2:loop&&keys.length>=3?1:-1;
 const left=before>=0&&a.data_points.length===1?point(before,true):p;
 const right=after>=0&&b.data_points.length===1?point(after,false):q;
 return p.map((x,j)=>{
  const v=(q[j]-left[j])/2,w=(right[j]-x)/2;
  return x+u*(v+u*(3*(q[j]-x)-2*v-w+u*(2*(x-q[j])+v+w)));
 });
}

// The editor snaps to the earlier nearby key before checking the next one.
// A snapped frame reads the incoming point; baking still preserves both sides.
export function editorTime(keys,t){
 let l=0,r=keys.length;
 while(l<r){const m=(l+r)>>1;if(keys[m].time<t)l=m+1;else r=m;}
 for(const k of [keys[l-1],keys[l]])if(k&&Math.abs(k.time-t)<1/1200)return k.time;
 return t;
}
