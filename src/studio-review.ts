import {normalizeResult,type ToolDefinition} from './registry.js';
import {pixels} from './visual-pixels.js';
import {visualFrame,frameSchema} from './visual-detail.js';
import type {z} from './schema.js';

type Frame=z.infer<typeof frameSchema>;
const size=192;
const views=['north','east','south','iso'];

function measure(view:string,data:Uint8ClampedArray){
  let visible=0,edge=0,l=size,r=-1,t=size,b=-1;
  for(let i=3;i<data.length;i+=4)if(data[i]>15){
    visible++;
    const p=i>>>2,x=p%size,y=Math.floor(p/size);
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
    if(!x||x===size-1||!y||y===size-1)edge++;
  }
  return {view,visible,edge,width:visible?r-l+1:0,height:visible?b-t+1:0,state:!visible?'empty':edge?'edge':'clear'};
}

// One initial pass, then at most one batch of failed views. Capture errors
// (including native screenshot timeouts) never trigger an automatic retry.
export async function reviewViews(tools:Map<string,ToolDefinition>,initial?:Frame,opening=false){
  const g=globalThis as any,project=g.Project;
  if(!project)throw Error('Open a project first');
  const guard=()=>{
    if(g.Project!==project)throw Error('Project changed during review');
  };
  const settle=async(ms:number)=>{
    await new Promise<void>(resolve=>setTimeout(resolve,ms));
    guard();
  };
  if(opening)await settle(120);
  const fit=()=>frameSchema.parse(visualFrame(g.Outliner?.elements??[]));
  const first=initial??fit();
  const capture=tools.get('mc_visual_capture')!;
  async function scan(names:string[],frame:Frame){
    guard();
    const args={views:names,render:'textured',frame,max_edge:size};
    const response=normalizeResult(await capture.execute(capture.validate!(args)));
    guard();
    const images=response.content.filter(c=>c.type==='image');
    if(response.isError||images.length!==names.length)throw Error('Incomplete studio capture');
    const metrics=[];
    for(const [index,image] of images.entries()){
      const rgba=await pixels(image.data,size);
      guard();
      metrics.push(measure(names[index],rgba));
    }
    return metrics;
  }
  const metrics=await scan(views,first);
  const failed=metrics.filter(m=>m.state!=='clear');
  const base={metrics,frame:first,visualVerified:false};
  if(!failed.length)return {...base,needsReview:false};
  try{
    if(failed.some(m=>!m.visible))await settle(350);
    const retry=fit();
    // Use measured scene bounds, not the potentially off-center user frame.
    if(failed.some(m=>m.edge))retry.span*=1.25;
    const candidates=await scan(failed.map(m=>m.view),retry);
    const attempts=candidates.map((after,i)=>{
      const before=failed[i];
      // Do not replace a clipped silhouette with a blank or a different crop.
      const accepted=after.state==='clear';
      if(accepted)metrics[views.indexOf(after.view)]=after;
      return {before,after,accepted};
    });
    guard();
    return {...base,refit:{frame:retry,attempts},needsReview:attempts.some(a=>!a.accepted)};
  }catch(error){
    guard();
    return {...base,needsReview:true,error:String(error)};
  }
}
