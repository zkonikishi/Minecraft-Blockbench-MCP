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
export async function png(size:number,rows:Uint8Array<ArrayBuffer>,height=size){
  const header=new Uint8Array(13),view=new DataView(header.buffer);
  view.setUint32(0,size);view.setUint32(4,height);header.set([8,6],8);
  const stream=new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
  const zipped=new Uint8Array(await new Response(stream).arrayBuffer());
  let binary='';
  for(const bytes of [new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zipped),chunk('IEND',new Uint8Array())])
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return 'data:image/png;base64,'+btoa(binary);
}

export type Maps={normal:string;orm:string};
type Paint={materials?:{strength:number;cloth:number;metal:number;emit:(maps:Maps)=>void};flat?:boolean;fine?:boolean;glow?:(png:string)=>void;slippers?:boolean;portrait?:boolean;colors?:number[];gradient:boolean;share:boolean};
function roleOf(name:string,portrait=false){
  if(/^pixel[0-3]_/.test(name))return +name[5];
  if(portrait){
    if(name==='skull'||name==='face_chin'||name==='face_jaw'||name==='nose')return 4;
    if(name.endsWith('_pupil')||name.endsWith('_brow'))return 3;
    if(name.endsWith('_eye')||name.endsWith('_glint'))return 5;
    if(name==='cheek'||name.endsWith('_cheek'))return 6;
    if(name==='lip'||name==='lip_shade')return 0;
    if(name.endsWith('_lash'))return 3;
    if(/(^|_)locks(_|$)|^fringe$/.test(name)&&!name.endsWith('_gem'))return 3;
    if(/_trim$|^waist_band$/.test(name))return 1;
  }
  return /_eye$|crest|gem/.test(name)?2:/leg|jaw/.test(name)?3:/brow|cuff|ear|wing|snout|crown/.test(name)?1:0;
}
export async function mapDesign(model:Obj,id:string,palette:keyof typeof palettes,preview:boolean,paint?:Paint){
  const roleFor=(c:Obj)=>paint?.slippers&&c.name.endsWith('_lower_leg')?7:roleOf(c.name,paint?.portrait);
  const steps=model.elements.map((c:Obj)=>({kind:'cube',reuseGroup:String(roleFor(c)),map:true,fields:{from:c.from,to:c.to}}));
  const colors=paint?.colors??palettes[palette];
  for(const size of [64,128,256,512]){
    const sheet:Obj={uuid:id,id:'0',name:model.name+'.png',width:size,height:size,uv_width:size,uv_height:size,
      namespace:'',folder:'',group:'',render_mode:'default',render_sides:'auto',wrap_mode:'limited',
      file_format:'png',frame_time:1,frame_order_type:'loop',frame_order:'',frame_interpolate:false,
      mode:'bitmap',internal:true,visible:true,saved:false};
    model.textures=[sheet];model.resolution={width:size,height:size};
    let layout;
    try{layout=planAtlas(model,steps,id,{padding:1,reuse:paint?.share,density:paint?.portrait?2:1});}
    catch(e){
      if(e instanceof Error&&e.message.startsWith('Atlas has no fitting space')&&size<512)continue;
      throw e;
    }
    const summary={palette,size,faces:layout.summary.faces,padding:1,...(paint?{colors,shared:layout.summary.reused,coverage:+(layout.regions.reduce((n,r)=>n+r.w*r.h,0)/(size*size)).toFixed(4)}:{})};
    if(preview)return summary;
    const stride=4*size+1,pixels=new Uint8ClampedArray(size*stride);
    const mask=paint?.glow?new Uint8Array(size*stride):null;
    const materialMaps=paint?.materials;
    const orm=materialMaps?new Uint8Array(size*stride):undefined;
    const normal=materialMaps?new Uint8Array(size*stride):undefined;
    const painted=new Set<number>();
    for(const [i,c] of model.elements.entries()){
      layout.apply(steps[i],c);
      const role=roleFor(c);
      const material=role===3?'stone':palette==='moss'?'wood':role===0?'cloth':'metal';
      const color=role===4?0xffd4b6:role===5?0xfff5de:role===6?0xe88579:role===7?colors[3]:colors[role];
      for(const [dir,face] of Object.entries(c.faces) as [string,Obj][]){
        face.texture=0;
        const [u,v,right,bottom]=face.uv,w=right-u,h=bottom-v;
        if(paint?.share){
          if(/^right_|_mirror$/.test(c.name))face.uv=[right,v,u,bottom];
          const key=v*size+u;
          if(painted.has(key))continue;
          painted.add(key);
        }
        // Extrude the closest texel into the reserved border, including corners.
        for(let y=-1;y<=h;y++)for(let x=-1;x<=w;x++){
          const px=Math.max(0,Math.min(w-1,x)),py=Math.max(0,Math.min(h-1,y));
          const gradient=paint?.gradient?Math.round(28*(.5-py/Math.max(1,h-1)))+(py===0&&role===1?14:0):0;
          const delta=paint?.flat?0:gradient+light[dir]+(role>=4?0:shade(material,role*29+13,px,py,w,h));
          const brocade=paint?.fine&&role===0&&w>=6&&h>=4&&
            (dir==='north'||dir==='south')&&(py===h-2||Math.abs(px%8-4)+Math.abs(py%8-4)===2);
          // Paint footwear on the grounded leg itself so foot contact stays exact.
          const shoe=role===7&&dir!=='up'&&(dir==='down'||py>=h-Math.max(2,Math.round(h*.13)));
          const stitch=shoe&&dir==='north'&&py===h-2&&Math.abs(px-(w-1)/2)<=.8;
          const ink=stitch?colors[2]:brocade?colors[1]:shoe?colors[0]:color;
          const k=(v+y)*stride+1+4*(u+x);
          if(mask&&(role===2||stitch)&&x===px&&y===py){
            mask[k]=ink>>16;mask[k+1]=(ink>>8)&255;mask[k+2]=ink&255;mask[k+3]=255;
          }
          if(orm&&materialMaps){
            const metal=role===1||!!brocade||stitch;
            const roughness=metal?materialMaps.metal:role===2?.12:materialMaps.cloth;
            orm[k]=255;orm[k+1]=Math.round(255*roughness);orm[k+2]=metal?255:0;orm[k+3]=255;
          }
          pixels[k]=(ink>>16)+delta;pixels[k+1]=((ink>>8)&255)+delta;
          pixels[k+2]=(ink&255)+delta;pixels[k+3]=255;
        }
        if(normal&&materialMaps){
          // Height derivatives never sample a neighbouring UV island.
          const height=(x:number,y:number)=>{
            const k=(v+Math.min(h-1,Math.max(0,y)))*stride+1+4*(u+Math.min(w-1,Math.max(0,x)));
            return (.2126*pixels[k]+.7152*pixels[k+1]+.0722*pixels[k+2])/255;
          };
          for(let y=-1;y<=h;y++)for(let x=-1;x<=w;x++){
            const i=Math.min(w-1,Math.max(0,x)),j=Math.min(h-1,Math.max(0,y));
            const dx=(height(i-1,j)-height(i+1,j))*materialMaps.strength;
            const dy=(height(i,j+1)-height(i,j-1))*materialMaps.strength;
            const scale=127.5/Math.hypot(dx,dy,1),k=(v+y)*stride+1+4*(u+x);
            normal[k]=Math.round(127.5+scale*dx);normal[k+1]=Math.round(127.5+scale*dy);
            normal[k+2]=Math.round(127.5+scale);normal[k+3]=255;
          }
        }
      }
    }
    if(mask&&mask.some(v=>v))paint!.glow!(await png(size,mask));
    if(normal&&orm)materialMaps!.emit({normal:await png(size,normal),orm:await png(size,orm)});
    sheet.source=await png(size,new Uint8Array(pixels.buffer));
    return summary;
  }
  throw Error('Design exceeds atlas limit');
}

// A solid tile, not the partly transparent UV atlas of the animated model.
export async function blockTile(colors:number[]){
  const bytes=new Uint8ClampedArray(16*65);
  for(let y=0;y<16;y++)for(let x=0;x<16;x++){
    const rim=Math.min(x,y,15-x,15-y);
    const color=colors[rim===0?3:rim===1?1:Math.abs(x-7)+Math.abs(y-7)<3?2:0];
    const delta=shade('stone',17,x,y,16,16)+(7-y)*2;
    const i=y*65+x*4+1;
    bytes[i]=(color>>16)+delta;bytes[i+1]=((color>>8)&255)+delta;
    bytes[i+2]=(color&255)+delta;bytes[i+3]=255;
  }
  return (await png(16,new Uint8Array(bytes.buffer))).split(',')[1];
}
