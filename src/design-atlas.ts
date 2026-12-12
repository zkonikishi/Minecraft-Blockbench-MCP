import {planAtlas} from './build-atlas.js';
import {shade} from './build-paint.js';

type Obj=Record<string,any>;
export const palettes={
  copper:[0x317b80,0xc57a42,0xffdf83,0x425266],
  frost:[0x769fc6,0x35508d,0xcbffff,0x27324a],
  moss:[0x61894f,0x834d39,0xcffe85,0x38463a]
};
const light:Record<string,number>={up:20,down:-26,west:-12,north:6,east:0,south:-8};

function chunk(type:string,data:Uint8Array){
  const out=new Uint8Array(data.length+12),view=new DataView(out.buffer);
  view.setUint32(0,data.length);
  out.set(new TextEncoder().encode(type),4);out.set(data,8);
  let crc=-1;
  for(let i=4;i<out.length-4;i++){
    crc^=out[i];
    for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  view.setUint32(out.length-4,~crc);
  return out;
}
// DOM-independent: a single RGBA8 image with unfiltered scanlines.
async function png(size:number,rows:Uint8Array<ArrayBuffer>){
  const header=new Uint8Array(13),view=new DataView(header.buffer);
  view.setUint32(0,size);view.setUint32(4,size);header.set([8,6],8);
  const stream=new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
  const zipped=new Uint8Array(await new Response(stream).arrayBuffer());
  let binary='';
  for(const bytes of [new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zipped),chunk('IEND',new Uint8Array())])
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return 'data:image/png;base64,'+btoa(binary);
}

export async function mapDesign(model:Obj,id:string,palette:keyof typeof palettes,preview:boolean){
  const steps=model.elements.map((c:Obj)=>({kind:'cube',map:true,fields:{from:c.from,to:c.to}}));
  const colors=palettes[palette];
  for(const size of [64,128,256,512]){
    const sheet:Obj={uuid:id,id:'0',name:model.name+'.png',width:size,height:size,uv_width:size,uv_height:size,
      namespace:'',folder:'',group:'',render_mode:'default',render_sides:'auto',wrap_mode:'limited',
      file_format:'png',frame_time:1,frame_order_type:'loop',frame_order:'',frame_interpolate:false,
      mode:'bitmap',internal:true,visible:true,saved:false};
    model.textures=[sheet];model.resolution={width:size,height:size};
    let layout;
    try{layout=planAtlas(model,steps,id,{padding:1});}
    catch(e){
      if(e instanceof Error&&e.message.startsWith('Atlas has no fitting space')&&size<512)continue;
      throw e;
    }
    const summary={palette,size,faces:layout.summary.faces,padding:1};
    if(preview)return summary;
    const stride=4*size+1,pixels=new Uint8ClampedArray(size*stride);
    for(const [i,c] of model.elements.entries()){
      layout.apply(steps[i],c);
      const role=/_eye$|crest/.test(c.name)?2:/leg|jaw/.test(c.name)?3:/brow|cuff|ear|wing|snout/.test(c.name)?1:0;
      const material=role===3?'stone':palette==='moss'?'wood':role===0?'cloth':'metal';
      const color=colors[role];
      for(const [dir,face] of Object.entries(c.faces) as [string,Obj][]){
        face.texture=0;
        const [u,v,right,bottom]=face.uv,w=right-u,h=bottom-v;
        // Extrude the closest texel into the reserved border, including corners.
        for(let y=-1;y<=h;y++)for(let x=-1;x<=w;x++){
          const px=Math.max(0,Math.min(w-1,x)),py=Math.max(0,Math.min(h-1,y));
          const delta=light[dir]+shade(material,role*29+13,px,py,w,h);
          const k=(v+y)*stride+1+4*(u+x);
          pixels[k]=(color>>16)+delta;pixels[k+1]=((color>>8)&255)+delta;
          pixels[k+2]=(color&255)+delta;pixels[k+3]=255;
        }
      }
    }
    sheet.source=await png(size,new Uint8Array(pixels.buffer));
    return summary;
  }
  throw Error('Design exceeds atlas limit');
}
