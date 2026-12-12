import {z} from './schema.js';
import type {AtlasSlot} from './build-atlas.js';

export const paintOptions=z.object({
  material:z.enum(['stone','wood','metal','cloth']),
  color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  seed:z.number().int().min(0).max(2147483647).optional()
}).strict();

type Options=z.infer<typeof paintOptions>;
type Obj=Record<string,any>;
const colors={stone:'#85888d',wood:'#9b653d',metal:'#8599b4',cloth:'#a34f60'};
const light:Record<string,number>={up:24,north:5,south:-9,east:1,west:-16,down:-34};

// Integer noise is stable across browsers and independent of Math.random.
function noise(x:number,y:number,seed:number){
  let n=Math.imul(x,374761393)^Math.imul(y,668265263)^seed;
  n=Math.imul(n^(n>>>13),1274126177);
  return (n^(n>>>16))&255;
}
export function shade(material:Options['material'],seed:number,x:number,y:number,w:number,h:number){
  const grain=noise(x,y,seed);
  const rim=(x===0||y===0?12:0)-(x===w-1||y===h-1?15:0);
  switch(material){
    case 'wood':return rim+((noise(x>>2,y,seed)>>3)-16)+(grain<16?-22:0);
    case 'metal':return rim*2+((x+y*2+(seed%11))%11<2?35:-6)+(grain>>5);
    case 'cloth':return rim+(((x^y^seed)&1)?7:-8)+(grain>>5)-4;
    case 'stone':return rim+((noise(x>>1,y>>1,seed)>>3)-16)+(grain>>4)-8;
  }
}
function equal(a:Uint8ClampedArray,b:Uint8ClampedArray){
  if(a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
  return true;
}

// The ticket only retains bounded pixel data, never a canvas or a texture.
export type PaintSnapshot={bounds:string;bytes:Uint8ClampedArray};
export function planPaint(sheet:Obj,resolution:Obj,slots:AtlasSlot[],options:Options,prior?:PaintSnapshot){
  const ctx:CanvasRenderingContext2D=sheet.ctx,canvas=ctx?.canvas;
  if(sheet.mode!=='bitmap'||sheet.internal===false||sheet.layers_enabled||sheet.layers?.length||
    sheet.error||sheet.locked||!canvas||canvas!==sheet.canvas||typeof sheet.updateChangesAfterEdit!=='function')
    throw Error('Paint requires a loaded, unlocked internal bitmap without layers');
  const sx=canvas.width/resolution.width,sy=canvas.height/resolution.height;
  if(!Number.isInteger(sx)||!Number.isInteger(sy)||sx<1||sy<1||canvas.width>2048||canvas.height>2048||
      sheet.width!==canvas.width||sheet.height!==canvas.height)
    throw Error('Paint requires integer bitmap/UV scale and a bitmap up to 2048 per side');
  const left=Math.min(...slots.map(s=>s.x))*sx,top=Math.min(...slots.map(s=>s.y))*sy;
  const width=Math.max(...slots.map(s=>s.x+s.w))*sx-left,height=Math.max(...slots.map(s=>s.y+s.h))*sy-top;
  if(width*height>1048576)throw Error('Paint area exceeds 1M pixels; split the batch');
  const read=()=>ctx.getImageData(left,top,width,height);
  const before=read();
  const snapshot={bounds:JSON.stringify([sheet.uuid,sx,sy,left,top,width,height]),bytes:before.data};
  if(prior&&(prior.bounds!==snapshot.bounds||!equal(prior.bytes,before.data)))
    throw Error('Texture changed since preview; preview again');
  // Native Undo may update the image before its edit canvas catches up.
  // Never write pixels from a stale buffer back into a restored image.
  if(sheet.img&&sheet.img!==canvas){
    if(sheet.img.complete===false)throw Error('Texture still loading; retry when ready');
    const scratch=document.createElement('canvas');
    // Publishing a native bitmap serializes the entire canvas. Check even
    // untouched rows, in strips to keep the temporary surface small.
    scratch.width=canvas.width;scratch.height=Math.min(128,canvas.height);
    const check=scratch.getContext('2d',{willReadFrequently:true});
    if(!check)throw Error('Cannot verify bitmap');
    for(let y=0;y<canvas.height;y+=scratch.height){
      const rows=Math.min(scratch.height,canvas.height-y);
      check.clearRect(0,0,scratch.width,rows);
      check.drawImage(sheet.img,0,-y);
      if(!equal(check.getImageData(0,0,scratch.width,rows).data,ctx.getImageData(0,y,canvas.width,rows).data))
        throw Error('Texture image and canvas differ; refresh the texture first');
    }
  }
  const {material,seed=0,color=colors[material]}=options;
  const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
  const next=ctx.createImageData(width,height),data=next.data;
  data.set(before.data);
  let painted=0,preserved=0;
  for(const tile of slots){
    const w=tile.w*sx,h=tile.h*sy,u=tile.x*sx-left,v=tile.y*sy-top;
    const salt=seed^Math.imul(tile.x,31)^Math.imul(tile.y,131);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const at=((v+y)*width+u+x)*4;
      if(data[at+3]!==0){preserved++;continue;}
      const delta=light[tile.dir]+shade(material,salt,x,y,w,h);
      for(let c=0;c<3;c++)data[at+c]=rgb[c]+delta;
      data[at+3]=255;painted++;
    }
  }
  if(!painted)throw Error('No fully transparent pixels in mapped slots; choose a blank bitmap');
  let written=false;
  const originalSource=sheet.source;
  function active(){
    if(sheet.ctx!==ctx||sheet.canvas!==canvas||canvas.width!==sx*resolution.width||canvas.height!==sy*resolution.height)
      throw Error('Texture canvas changed');
  }
  return {
    snapshot,summary:{material,painted,preserved},
    aspects:{textures:[sheet],bitmap:true},
    write(){
      active();
      if(sheet.source!==originalSource||!equal(read().data,before.data))throw Error('Texture changed during build');
      written=true;
      ctx.putImageData(next,left,top);
      sheet.updateChangesAfterEdit();
      active();
      if(sheet.source===originalSource||!equal(read().data,data))throw Error('Paint was not preserved');
    },
    verifyCancelled(){
      if(!written)return;
      active();
      // Some hosts restore the PNG on cancellation but leave the edit
      // canvas dirty. Restore only our exact write, never foreign changes.
      if(sheet.source!==originalSource)throw Error('Bitmap source not restored');
      const current=read().data;
      if(equal(current,data))ctx.putImageData(before,left,top);
      if(!equal(read().data,before.data))throw Error('Bitmap pixels not restored');
    }
  };
}
