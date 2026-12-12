import type {Style} from './studio-shape.js';
import type {Scaffold} from './design.js';

type Box={name:string;parent:string;from:number[];to:number[]};
// Intersect front/back occupancy with each row of the side projection.
// Positions in the back projection are reversed. Only the front supplies color.
export function reconstruct(a:Style){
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
        const key=[start,x,near,z,c].join(':');
        voxels+=(x-start)*(z-near);
        let box=previous.get(key);
        if(!box){
          if(boxes.length>=256)throw Error('Hull exceeds 256 merged boxes; simplify the reference');
          box={name:'pixel'+c+'_'+boxes.length,parent:'body',
            from:[start-w/2,y,near-d/2],to:[x-w/2,y+1,z-d/2]};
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
