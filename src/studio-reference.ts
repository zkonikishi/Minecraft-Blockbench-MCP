import {pixels,referenceImage} from './visual-pixels.js';
import {visualFrame} from './visual-detail.js';
import {normalizeResult,zodTool,type ToolDefinition} from './registry.js';
import {z} from './schema.js';

const png=z.string().max(1600000);
const schema=z.object({size:z.number().int().min(8).max(512),
  hullBudget:z.number().int().min(8).max(256).optional(),current:z.boolean().optional(),front:png.optional(),side:png.optional(),back:png.optional()}).strict();

// Reduce square, transparent PNGs to a tiny transferable palette and occupancy masks.
// Decode through the editor's canvas, without filesystem or remote URLs.
export function referenceTool(tools:Map<string,ToolDefinition>){
  return zodTool('mc_studio_reference','Extract a palette and masks from transparent square PNG data URLs of equal size (front, optional side and back). Or current:true and size 192 to capture the active model locally. Set hullBudget for a hull recipe. Reuse design in studio; no mesh or texture transfer.',schema,async raw=>{
    const {size,current,hullBudget,...images}=raw as z.infer<typeof schema>;
    const g=globalThis as any,project=g.Project;
    if(current){
      if(Object.keys(images).length||size<64)throw Error('Current reference requires size >=64 and no images');
      if(!project||g.Timeline?.playing)throw Error('Open a model and pause playback');
      const capture=tools.get('mc_visual_capture')!;
      const args={views:['north','east','south'],frame:visualFrame(g.Outliner?.elements??[]),render:'textured',max_edge:size};
      const output=normalizeResult(await capture.execute(capture.validate!(args)));
      const views=output.content.filter(v=>v.type==='image');
      if(output.isError||views.length!==3||project!==g.Project)throw Error('Reference capture interrupted');
      [images.front,images.side,images.back]=views.map(v=>'data:image/png;base64,'+v.data);
    }
    if(!images.front)throw Error('Provide front PNG or current:true');
    const edge=Math.min(size,32);
    const counts=new Map<number,number>();
    const grids=new Map<string,Int16Array>();
    for(const [name,source] of Object.entries(images)){
      if(!source)continue;
      referenceImage(source,size);
      const rgba=await pixels(source.slice('data:image/png;base64,'.length),size);
      if(current&&g.Project!==project)throw Error('Reference project changed');
      const grid=new Int16Array(edge*edge).fill(-1);
      for(let i=0;i<size*size;i++){
        const p=i*4;
        if(rgba[p+3]<64)continue;
        const key=(rgba[p]>>4)*256+(rgba[p+1]>>4)*16+(rgba[p+2]>>4);
        counts.set(key,(counts.get(key)??0)+1);
        grid[Math.floor(Math.floor(i/size)*edge/size)*edge+Math.floor(i%size*edge/size)]=key;
      }
      if(!grid.some(n=>n>=0))throw Error('Empty reference: '+name);
      grids.set(name,grid);
    }
    const top=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([key])=>
      '#'+key.toString(16).padStart(3,'0').split('').map(c=>c+c).join(''));
    const colors=[top[0],top[1]??top[0],top[2]??'#ffffff',top[3]??'#303040'];
    const reference:Record<string,string[]>={};
    const palette=top.map(s=>parseInt(s[1]+s[3]+s[5],16));
    function closest(n:number){
      if(n<0)return '.';
      const distances=palette.map(p=>[0,4,8].reduce((d,i)=>d+(((n>>i)&15)-((p>>i)&15))**2,0));
      return String(distances.indexOf(Math.min(...distances)));
    }
    for(const [name,grid] of grids)
      reference[name]=Array.from({length:edge},(_,y)=>Array.from(grid.subarray(y*edge,(y+1)*edge),closest).join(''));
    return {design:{reference,colors,...(hullBudget?{geometry:'hull',hullBudget}:{})},edge,swatches:top.length};
  },{annotations:{readOnlyHint:true}});
}
