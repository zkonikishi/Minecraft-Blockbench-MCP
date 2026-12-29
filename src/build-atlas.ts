import {textureLookup} from './engine-audit.js';

type Obj=Record<string,any>;
type Step={kind:string;reuseGroup?:string;existing?:Obj;fields:Record<string,number[]>;map?:boolean};
type Options={density?:number;padding?:number;reuse?:boolean};
export type AtlasSlot={dir:string;x:number;y:number;w:number;h:number};
type Tile={step:Step;dir:string;w:number;h:number;flipU:boolean;flipV:boolean;rotation:number};
const axes={north:[0,1],south:[0,1],east:[2,1],west:[2,1],up:[0,2],down:[0,2]};
const valid=(v:any):v is number[]=>Array.isArray(v)&&v.length===4&&v.every(Number.isFinite);

// Conservative skyline: gaps below an occupied face are never considered free.
// The sliding maximum keeps each placement linear in width, not face area.
export function skyline(width:number,height:number){
  const top=new Uint16Array(width),queue=new Uint16Array(width);
  function reserve(uv:number[]){
    if(!valid(uv)||uv.some((n,i)=>n<0||n>(i%2?height:width)))
      throw Error('Cannot reserve invalid or wrapped UV on this atlas');
    const [a,b,c,d]=uv;
    for(let x=Math.floor(Math.min(a,c));x<Math.max(a,c);x++)
      top[x]=Math.max(top[x],Math.ceil(Math.max(b,d)));
  }
  function place(w:number,h:number){
    let start=0,end=0,x=0,y=height;
    for(let i=0;i<width;i++){
      if(start<end&&queue[start]<=i-w)start++;
      while(start<end&&top[queue[end-1]]<=top[i])end--;
      queue[end++]=i;
      if(i>=w-1&&top[queue[start]]<y){
        y=top[queue[start]];x=i-w+1;
        if(y===0)break;
      }
    }
    if(w>width||y+h>height)throw Error('Atlas has no fitting space; lower density or use a larger free texture');
    top.fill(y+h,x,x+w);
    return [x,y];
  }
  return {reserve,place};
}

export function planAtlas(model:Obj,steps:Step[],id:string,{density=1,padding=0,reuse=false}:Options){
  const textures=model.textures??[],lookup=textureLookup(textures),texture=lookup(id);
  if(!texture||texture.uuid!==id)throw Error('Texture missing from compiled project');
  const {width,height}=model.resolution??{};
  if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=4096)
      ||(texture.uv_width??width)!==width||(texture.uv_height??height)!==height)
    throw Error('Atlas requires matching project and texture UV dimensions (1–4096)');
  if(texture.frame_count>1||texture.frameCount>1||texture.wrap_mode&&texture.wrap_mode!=='limited')
    throw Error('Use a static non-repeating atlas');
  const space=skyline(width,height),tiles:Tile[]=[],remapped=new Set<string>();
  for(const step of steps){
    if(!step.map)continue;
    const {from,to}=step.fields,size=to.map((v,i)=>v-from[i]);
    if(size.some(n=>n<=0))throw Error('Atlas requires solid cubes');
    const cube=step.existing;
    if(cube){
      if(cube.box_uv)throw Error('Switch to per-face UV before remapping');
      remapped.add(cube.uuid);
    }
    const start=tiles.length;
    for(const [dir,pair] of Object.entries(axes)){
      const face=cube?.faces?.[dir];
      if(cube&&!face)throw Error('Incomplete cube faces');
      if(face?.texture===null)continue;
      const rotation=face?.rotation??0;
      if(!Number.isInteger(rotation)||rotation%90!==0)throw Error('Atlas needs quarter-turn rotations');
      const [u,v]=rotation%180===0?pair:[pair[1],pair[0]];
      const uv=face?.uv;
      tiles.push({step,dir,w:Math.ceil(size[u]*density),h:Math.ceil(size[v]*density),
        flipU:uv?.[2]<uv?.[0],flipV:uv?.[3]<uv?.[1],rotation});
    }
    if(tiles.length===start)throw Error('Atlas edit has no enabled faces');
  }
  if(!tiles.length)throw Error('Atlas needs new cubes or map:true edits with enabled faces');
  for(const element of model.elements){
    if(remapped.has(element.uuid))continue;
    for(const face of Object.values(element.faces??{}) as Obj[]){
      if(lookup(face.texture)!==texture)continue;
      if(element.box_uv||element.type==='mesh'||!valid(face.uv))
        throw Error('Cannot reserve box, mesh or invalid UV on this atlas');
      space.reserve(face.uv);
    }
  }
  const layouts=new Map<Step,Map<string,{uv:number[];rotation:number}>>();
  const slots=new Map<string,number[]>();
  const regions:AtlasSlot[]=[];
  tiles.sort((a,b)=>b.h-a.h||b.w-a.w);
  for(const tile of tiles){
    const {step,dir,w,h,flipU,flipV,rotation}=tile,key=(step.reuseGroup??'')+':'+dir+':'+w+':'+h;
    let slot=slots.get(key);
    if(!slot){
      slot=space.place(w+2*padding,h+2*padding);
      if(reuse)slots.set(key,slot);
      regions.push({dir,x:slot[0]+padding,y:slot[1]+padding,w,h});
    }
    const x=slot[0]+padding,y=slot[1]+padding;
    const uv=[flipU?x+w:x,flipV?y+h:y,flipU?x:x+w,flipV?y:y+h];
    if(!layouts.has(step))layouts.set(step,new Map());
    layouts.get(step)!.set(dir,{uv,rotation});
  }
  return {
    regions,summary:{texture:id,faces:tiles.length,slots:regions.length,reused:tiles.length-regions.length},
    apply(step:Step,cube:Obj){
      const layout=layouts.get(step);
      if(!layout)return;
      cube.autouv=0;
      for(const [dir,{uv}] of layout){
        const face=cube.faces[dir];
        face.texture=id;
        face.uv.splice(0,4,...uv);
      }
    },
    verify(step:Step,cube:Obj,saved:Obj,resolve:ReturnType<typeof textureLookup>){
      const layout=layouts.get(step);
      if(!layout)return;
      if(cube.autouv||cube.box_uv||saved.box_uv)throw Error('Native auto/box UV override');
      for(const [dir,{uv,rotation}] of layout){
        const live=cube.faces[dir],copy=saved.faces?.[dir];
        if(live.texture!==id||resolve(copy?.texture)?.uuid!==id||
          [live,copy].some(f=>!valid(f.uv)||(f.rotation??0)!==rotation||uv.some((n,i)=>f.uv[i]!==n)))
          throw Error('Atlas mapping not preserved: '+cube.name+'.'+dir);
      }
    }
  };
}
