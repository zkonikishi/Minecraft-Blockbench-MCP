// Portable, bounded trajectory approximation shared by the host and the
// standalone HTML. No host state, clock, code from a model or Math.random.
export function particleAt(origin,motion,age,seed,index=0){
 if(age<0)return null;
 if(!motion)return age<=1&&index===0?origin:null;
 const [dx,dy,dz,speed,count,life]=motion;
 if(index>=Math.min(8,count||1)||age>Math.min(5,life>0?life/20:1))return null;
 let state=(Math.imul(seed+1,1597334677)^Math.imul(index+1,3812015801))>>>0;
 const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
 const normal=()=>Math.sqrt(-2*Math.log(Math.max(random(),1e-10)))*Math.cos(2*Math.PI*random());
 return [dx,dy,dz].map((d,i)=>origin[i]+(count?normal()*d+normal()*speed*age*20:d*speed*age*20));
}
