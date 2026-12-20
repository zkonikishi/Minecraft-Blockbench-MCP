import type {Style} from './studio-shape.js';
import type {Scaffold} from './design.js';

type Box={name:string;parent:string;from:number[];to:number[]};
// Intersect front/back occupancy with each row of the side projection.
// Positions in the back projection are reversed. Only the front supplies color.
type Mask=NonNullable<Style['reference']>;
function reduceGrid(rows:string[]){
  // Preserve thin silhouettes, and vote for a color instead of sampling
  // the last opaque pixel. All projections share the same vertical scale.
  const result:string[]=[];
  for(let y=0;y<rows.length;y+=2){
    let row='';
    for(let x=0;x<rows[0].length;x+=2){
      const votes=[0,0,0,0];
      for(const line of rows.slice(y,y+2))for(const c of line.slice(x,x+2))if(c!=='.')votes[+c]++;
      const best=Math.max(...votes);
      row+=best?String(votes.indexOf(best)):'.';
    }
    result.push(row);
  }
  return result;
}
export function reconstruct(a:Style){
  if(!a.reference)throw Error('Hull needs a front reference');
  if(a.relief&&a.reference.side)throw Error('Relief is only for a front projection without side');
  const budget=a.hullBudget??256;
  let ref:Mask=a.reference,scale=1;
  for(;;){
    try{
      const {boxes,report}=intersect({...a,reference:ref},budget);
      if(scale>1)for(const b of boxes)for(const endpoint of [b.from,b.to]){
        endpoint[0]*=scale;endpoint[1]*=scale;
        if(a.reference.side)endpoint[2]*=scale;
      }
      return {boxes,report:{...report,budget,scale,approximated:scale>1||!!a.relief,depth:a.relief}};
    }catch(e){
      if(!a.hullBudget||!(e instanceof Error)||!e.message.startsWith('Hull exceeds')||scale>=128)throw e;
      const coarse:Mask={front:reduceGrid(ref.front)};
      if(ref.side)coarse.side=reduceGrid(ref.side);
      if(ref.back)coarse.back=reduceGrid(ref.back);
      ref=coarse;scale*=2;
    }
  }
}
function intersect(a:Style,budget:number){
  const r=a.reference;
  if(!r)throw Error('Hull needs a front reference');
  const h=r.front.length,w=r.front[0].length,d=r.side?.[0].length??1;
  if(r.side&&r.side.length!==h||r.back&&(r.back.length!==h||r.back[0].length!==w))
    throw Error('Align reference heights and front/back widths');
  const boxes:Box[]=[];
  let previous=new Map<string,Box>(),voxels=0,missingFront=0,missingSide=0,missingBack=0;
  for(let row=0;row<h;row++){
    const front=r.front[row],back=r.back?.[row],side=r.side?.[row]??'0';
    const active=(x:number)=>front[x]!=='.'&&back?.[w-1-x]!=='.';
    const next=new Map<string,Box>();
    const y=h-row-1;
    let filled=false;
    for(let x=0;x<w;){
      if(!active(x)||!/[0-3]/.test(side)){
        if(front[x]!=='.')missingFront++;
        if(back&&back[w-1-x]!=='.')missingBack++;
        x++;continue;
      }
      filled=true;
      const start=x,c=front[x++];
      while(x<w&&active(x)&&front[x]===c)x++;
      for(let z=0;z<d;){
        if(side[z]==='.'){z++;continue;}
        const near=z++;
        while(z<d&&side[z]!=='.')z++;
        // Row-dependent half ellipse for a single frontal drawing.
        const depth=a.relief?Math.max(1,Math.round(a.relief*Math.sqrt(1-((row+.5)*2/h-1)**2))):0;
        const key=[start,x,near,z,c,depth].join(':');
        voxels+=(x-start)*(depth||z-near);
        let box=previous.get(key);
        if(!box){
          if(boxes.length>=budget)throw Error('Hull exceeds '+budget+' merged boxes; simplify the reference');
          box={name:'pixel'+c+'_'+boxes.length,parent:'body',
            from:[start-w/2,y,depth?-depth/2:near-d/2],to:[x-w/2,y+1,depth?depth/2:z-d/2]};
          boxes.push(box);
        }else box.from[1]=y;
        next.set(key,box);
      }
    }
    if(!filled&&r.side)missingSide+=side.replaceAll('.','').length;
    previous=next;
  }
  if(!boxes.length)throw Error('Empty reference intersection');
  const ground=Math.min(...boxes.map(b=>b.from[1]));
  for(const b of boxes){b.from[1]-=ground;b.to[1]-=ground;}
  return {boxes,report:{voxels,merged:boxes.length,missingFront,missingBack,missingSide}};
}

export function freeForm(a:Style,boxes:Box[]):Scaffold{
  return ()=>{
    const create_groups=[{name:'body_root',origin:[0,0,0],parent:''},{name:'body',origin:[0,0,0],parent:'body_root'}];
    const names=new Set(['body_root','body','hitbox','shadow','mount']);
    for(const joint of a.joints??[]){
      if(names.has(joint.name)||!create_groups.some(g=>g.name===joint.parent)||joint.name.endsWith('_leg'))
        throw Error('Joint must be unique, non-reserved and follow its parent: '+joint.name);
      names.add(joint.name);create_groups.push(joint);
    }
    return {create_groups,create_cubes:boxes};
  };
}
