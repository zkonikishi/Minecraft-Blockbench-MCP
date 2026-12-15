import {rotation,transform} from './pose.mjs';

// The renderer and the camera must use the same inflated, rotated vertices.
export function cubePoints([,a,b,o,r,inflate]){
 const m=rotation(r,[1,1,1]);
 return Array.from({length:8},(_,i)=>transform(m,o.map((v,j)=>
   ((i&(1<<j))?b[j]+inflate:a[j]-inflate)-v)).map((v,j)=>v+o[j]));
}

// UVs use the logical texture size, not necessarily the PNG size. A summed
// alpha table avoids scanning a large patch once per cube. This mask is for
// framing only; it never modifies the project, geometry or render triangles.
export function textureCoverage(cubes,size,w,h,rgba){
 if(!(w>0&&h>0&&w*h<=4194304)||rgba.length!==w*h*4)return null;
 const stride=w+1,area=new Uint32Array(stride*(h+1));
 for(let y=0;y<h;y++){
  let n=0;
  for(let x=0;x<w;x++){
   if(rgba[(y*w+x)*4+3]>=26)n++;
   area[(y+1)*stride+x+1]=area[y*stride+x+1]+n;
  }
 }
 const pixel=(u,n,max)=>Math.max(0,Math.min(n-1,Math.floor(u*n/max)));
 const end=(u,n,max,lo)=>Math.min(n,Math.max(lo+1,Math.ceil(u*n/max)));
 function visible(face){
  if(!face)return false;
  const [u,v,s,t]=face;
  const a=pixel(Math.min(u,s),w,size[0]),b=pixel(Math.min(v,t),h,size[1]);
  const c=end(Math.max(u,s),w,size[0],a),d=end(Math.max(v,t),h,size[1],b);
  return area[d*stride+c]+area[b*stride+a]>area[b*stride+c]+area[d*stride+a];
 }
 return cubes.map(c=>c[6].some(visible));
}

export function actorBoxes(cubes,mask){
 const boxes=[];
 for(const [i,c] of cubes.entries()){
  if(mask&&!mask[i])continue;
  const box=boxes[c[0]]??=[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]];
  for(const p of cubePoints(c))for(let j=0;j<3;j++){
   box[0][j]=Math.min(box[0][j],p[j]);box[1][j]=Math.max(box[1][j],p[j]);
  }
 }
 return boxes;
}

// Fit once per selection, not per frame: a waving hand must not cause zoom
// pumping. Reuse the bone palette and one box per group even for large rigs.
export function actorBounds(boxes,clip,sample,project){
 let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
 const n=clip.length>0&&clip.tracks.length?8:0;
 for(let step=0;step<=n;step++){
  const m=sample(n?clip.length*step/n:0);
  boxes.forEach((box,g)=>{
   const k=16*g;
   if(!(m[k]||m[k+1]||m[k+2]||m[k+4]||m[k+5]||m[k+6]||m[k+8]||m[k+9]||m[k+10]))return;
   for(let i=0;i<8;i++){
    const x=box[i&1][0],y=box[(i>>1)&1][1],z=box[(i>>2)&1][2];
    const [u,v]=project([-(x*m[k]+y*m[k+4]+z*m[k+8]+m[k+12]),
      x*m[k+1]+y*m[k+5]+z*m[k+9]+m[k+13],x*m[k+2]+y*m[k+6]+z*m[k+10]+m[k+14]]);
    if(!Number.isFinite(u)||!Number.isFinite(v))continue;
    left=Math.min(left,u);right=Math.max(right,u);
    top=Math.min(top,v);bottom=Math.max(bottom,v);
   }
  });
 }
 return left<=right&&(right-left>1e-4||bottom-top>1e-4)?[left,right,top,bottom]:null;
}

// Some clips park inactive emitters many thousands of units off screen.
// Keep their data and let the user inspect all of it without shrinking
// the default character view to a dot.
export function frameChoice(actor,particles,mode){
 if(!actor)return {box:particles??[-16,16,-38,4],focused:false};
 if(!particles||mode==='actor')return {box:actor,focused:false};
 const all=actor.map((v,i)=>i%2?Math.max(v,particles[i]):Math.min(v,particles[i]));
 const span=b=>Math.max(.0001,(b[1]-b[0])/1250,(b[3]-b[2])/530);
 const focused=mode==='auto'&&span(all)>3*span(actor);
 return {box:focused?actor:all,focused};
}
