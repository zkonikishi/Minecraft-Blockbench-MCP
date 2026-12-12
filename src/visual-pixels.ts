import type {ToolResult} from './registry.js';

const prefix='data:image/png;base64,';
export function referenceImage(value:string,size:number):ToolResult{
  if(!value.startsWith(prefix))throw Error('Expected an inline PNG data URL');
  const data=value.slice(prefix.length);
  const header=atob(data.slice(0,32));
  if(header.length!==24||header.slice(0,8)!=='\x89PNG\r\n\x1a\n'||header.slice(12,16)!=='IHDR')
    throw Error('Invalid PNG header');
  const view=new DataView(Uint8Array.from(header,c=>c.charCodeAt(0)).buffer);
  if(view.getUint32(16)!==size||view.getUint32(20)!==size)throw Error('Reference PNG dimensions must match max_edge square');
  return {content:[{type:'image',mimeType:'image/png',data}]};
}

export async function pixels(data:string,size:number){
  const image=new Image();
  image.src=prefix+data;
  await image.decode();
  if(image.naturalWidth!==size||image.naturalHeight!==size)throw Error('Inconsistent PNG dimensions');
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Canvas unavailable for pixel comparison');
  ctx.drawImage(image,0,0);
  return ctx.getImageData(0,0,size,size).data;
}

// Compare premultiplied channels: invisible RGB noise is not a visual change.
export async function comparePixels(before:ToolResult,after:ToolResult,views:string[],size:number){
  const images=(result:ToolResult)=>result.content.filter(c=>c.type==='image');
  const left=images(before),right=images(after);
  if(left.length!==views.length||right.length!==views.length)throw Error('Incomplete comparison');
  const diffs=[];
  for(const [index,view] of views.entries()){
    const a=await pixels(left[index].data,size),b=await pixels(right[index].data,size);
    let changed=0,sum=0,minX=size,minY=size,maxX=-1,maxY=-1;
    for(let i=0;i<a.length;i+=4){
      const alpha=a[i+3],beta=b[i+3];
      let delta=Math.abs(alpha-beta);
      for(let c=i;c<i+3;c++)delta=Math.max(delta,Math.abs(a[c]*alpha-b[c]*beta)/255);
      sum+=delta;
      if(delta<=8)continue;
      changed++;
      const x=i/4%size,y=Math.floor(i/4/size);
      minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
    }
    diffs.push({view,changed,total:size*size,changedRatio:changed/(size*size),meanDelta:sum/(size*size),
      threshold:8,bounds:changed?[minX,minY,maxX,maxY]:null});
  }
  return diffs;
}
