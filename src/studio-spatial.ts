// Solve an open, unconstrained chain in world space by intersecting the
// reachable radial intervals of its remaining links. The pole chooses a
// consistent bend side; rotations are converted back to rest-relative locals.
type Point=[number,number,number];
type Q=[number,number,number,number];
const sub=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const plus=(a:Point,b:Point,s=1):Point=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s];
const dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Point,b:Point):Point=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=(a:Point)=>Math.hypot(...a);
function unit(a:Point):Point{
  const n=norm(a);
  if(n<1e-10)throw Error('Degenerate IK direction');
  return [a[0]/n,a[1]/n,a[2]/n];
}
function side(axis:Point,hint:Point){
  const projected=plus(hint,axis,-dot(axis,hint));
  return norm(projected)>1e-8?unit(projected):unit(cross(axis,Math.abs(axis[1])<.8?[0,1,0]:[1,0,0]));
}
function mul(a:Q,b:Q):Q{
  const [x,y,z,w]=a,[i,j,k,s]=b;
  return [w*i+x*s+y*k-z*j,w*j-x*k+y*s+z*i,w*k+x*j-y*i+z*s,w*s-x*i-y*j-z*k];
}
function inverse([x,y,z,w]:Q):Q{return [-x,-y,-z,w];}
function rotate(q:Q,p:Point):Point{
  const [x,y,z]=mul(mul(q,[...p,0]),inverse(q));
  return [x,y,z];
}
function between(a:Point,b:Point):Q{
  const v=cross(a,b),w=1+dot(a,b),n=Math.hypot(...v,w);
  if(n<1e-9)return [...side(a,[0,1,0]),0];
  return [v[0]/n,v[1]/n,v[2]/n,w/n];
}
function zyx([x,y,z,w]:Q){
  const s=2*(w*y-x*z),d=180/Math.PI;
  if(Math.abs(s)>1-1e-12)return [0,Math.sign(s)*90,2*Math.atan2(z,w)*d];
  return [Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y))*d,Math.asin(s)*d,
    Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))*d];
}

export function solveSpatial(rest:Point[],target:Point,pole?:Point){
  const lengths=rest.slice(1).map((p,i)=>norm(sub(p,rest[i])));
  if(lengths.some(n=>n<1e-5))throw Error('Zero length IK segment');
  function reach(start:number){
    const chain=lengths.slice(start),max=chain.reduce((a,b)=>a+b,0);
    return {max,min:Math.max(0,2*Math.max(0,...chain)-max)};
  }
  const r=norm(sub(target,rest[0])),bounds=reach(0);
  if(r<bounds.min-1e-7||r>bounds.max+1e-7)throw Error('Unreachable IK target');
  let p=rest[0],parent:Q=[0,0,0,1];
  const angles:number[][]=[];
  for(const [i,len] of lengths.entries()){
    const original=sub(rest[i+1],rest[i]);
    const delta=sub(target,p),distance=norm(delta);
    const direction=distance<1e-9?unit(original):unit(delta);
    const tail=reach(i+1);
    const low=Math.max(tail.min,Math.abs(distance-len));
    const high=Math.min(tail.max,distance+len);
    const natural=rotate(parent,original);
    const want=pole?(low+high)/2:Math.min(high,Math.max(low,norm(sub(delta,natural))));
    const along=distance<1e-9?len:Math.min(len,Math.max(-len,(distance*distance+len*len-want*want)/(2*distance)));
    const offset=Math.sqrt(Math.max(0,len*len-along*along));
    const perpendicular=side(direction,pole?sub(pole,p):natural);
    const next=plus(plus(p,direction,along),perpendicular,offset);
    const local=between(unit(original),unit(rotate(inverse(parent),sub(next,p))));
    angles.push(zyx(local));
    parent=mul(parent,local);
    p=plus(p,rotate(parent,original));
  }
  const residual=norm(sub(p,target));
  if(residual>.001)throw Error('IK endpoint tolerance exceeded');
  return {angles,residual};
}
