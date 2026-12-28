import {skyline} from './build-atlas.js';
import {png} from './design-atlas.js';
import {textureLookup,remapCubeUvs} from './engine-audit.js';

type Obj=Record<string,any>;
type Rect={x:number;y:number;w:number;h:number;faces:Obj[];at?:number[]};
const identity=new Set(['uuid','id','name','source','saved','selected']);
function materialKey(t:Obj){
  // Equal pixels do not imply equal materials. Unknown fields must match too.
  return JSON.stringify(Object.keys(t).filter(k=>!identity.has(k)).sort().map(k=>[k,t[k]]));
}
const mask=/_(?:e|n|s|t|orm|layer_[12])(?:\.png)?$/i;
function eligible(t:Obj,s:Obj|undefined){
  return !!s && !s.error&&!s.locked&&(s.frameCount??s.frame_count??1)<=1&&(t.frame_count??t.frameCount??1)<=1&&!s.layers_enabled&&!s.layers?.length&&
    !t.layers_enabled&&!t.layers?.length&&!t.particle&&!t.use_as_default&&!t.group&&!t.frame_order&&
    !t.path&&!t.relative_path&&!t.namespace&&!t.folder&&!t.locked&&!t.sync_to_project&&
    t.internal!==false&&t.visible!==false&&t.source?.startsWith('data:image/png;base64,')&&
    (t.wrap_mode??'limited')==='limited'&&(t.render_mode??'default')==='default'&&
    (t.pbr_channel??'color')==='color'&&!t.emissive&&!mask.test(t.name);
}
async function compact(t:Obj,sheet:Obj,faces:Obj[],width:number,height:number,pad:number){
  const w=sheet.canvas?.width,h=sheet.canvas?.height;
  const u=t.uv_width??width,v=t.uv_height??height;
  if(!sheet.ctx||![w,h].every(n=>Number.isInteger(n)&&n>=2&&n<=2048)||
      ![u,v,width,height].every(n=>Number.isFinite(n)&&n>0)||w*v!==h*u||w*height!==h*width||
      sheet.width!==w||sheet.height!==h)return;
  // Pixel-space islands: no resampling, no guesses for sub-pixel cut lines.
  const islands=new Map<string,Rect>();
  for(const f of faces){
    if(!Array.isArray(f.uv)||f.uv.length!==4)return;
    const uv=f.uv.map((a:number,i:number)=>a*(i%2?h/v:w/u));
    if(uv.some((a:number,i:number)=>!Number.isFinite(a)||a<0||a>(i%2?h:w)||Math.abs(a-Math.round(a))>1e-6))return;
    const [a,b,c,d]=uv.map(Math.round),x=Math.min(a,c),y=Math.min(b,d),dx=Math.abs(c-a),dy=Math.abs(d-b);
    if(!dx||!dy)return;
    const key=[x,y,dx,dy].join(':');
    let rect=islands.get(key);
    if(!rect){rect={x,y,w:dx,h:dy,faces:[]};islands.set(key,rect);}
    rect.faces.push(f);
  }
  const tiles=[...islands.values()].sort((a,b)=>b.h-a.h||b.w-a.w);
  const needed=tiles.reduce((n,r)=>n+(r.w+2*pad)*(r.h+2*pad),0);
  if(tiles.length>4096||needed>w*h)return;
  // Retain aspect ratio so the editor cannot interpret a compacted sheet as
  // an animation strip. Never expand or downsample source pixel regions.
  let size=w,rowsHigh=h;
  while(size%2===0&&rowsHigh%2===0&&needed<=size*rowsHigh/4){size/=2;rowsHigh/=2;}
  for(;size<=w;size*=2,rowsHigh*=2){
    const layout=skyline(size,rowsHigh);
    try{for(const r of tiles)r.at=layout.place(r.w+2*pad,r.h+2*pad);break;}
    catch{continue;}
  }
  if(size>w)return;
  const pixels=sheet.ctx.getImageData(0,0,w,h).data;
  const stride=4*size+1,rows=new Uint8Array(stride*rowsHigh);
  for(const r of tiles){
    const [a,b]=r.at!,x=a+pad,y=b+pad;
    for(let j=-pad;j<r.h+pad;j++){
      const sy=r.y+Math.max(0,Math.min(r.h-1,j));
      for(let i=-pad;i<r.w+pad;i++){
        const sx=r.x+Math.max(0,Math.min(r.w-1,i));
        const src=4*(sy*w+sx),out=(y+j)*stride+1+4*(x+i);
        for(let k=0;k<4;k++)rows[out+k]=pixels[src+k];
      }
    }
    for(const f of r.faces){
      const flipX=f.uv[0]>f.uv[2],flipY=f.uv[1]>f.uv[3];
      f.uv=[x+(flipX?r.w:0),y+(flipY?r.h:0),x+(flipX?0:r.w),y+(flipY?0:r.h)].map(a=>a*width/size);
    }
  }
  t.source=await png(size,rows,rowsHigh);t.width=size;t.height=rowsHigh;t.uv_width=width;t.uv_height=height;
  return {faces:faces.length,islands:tiles.length,savedPixels:w*h-size*rowsHigh};
}

export async function refineAtlas(model:Obj,sheets:Obj[],protectedIds:Set<string>,dedup:boolean,pack:boolean,pad:number){
  const textures:Obj[]=model.textures??[],lookup=textureLookup(textures);
  const live=new Map(sheets.map(t=>[t.uuid,t]));
  const blocked=new Set<Obj>(),used=new Map<Obj,Obj[]>();
  const report={removedTextures:0,redirectedFaces:0,packedTextures:0,remappedFaces:0,packedFaces:0,islands:0,savedPixels:0,skipped:0};
  if(!pack&&!dedup)return report;
  if(new Set(textures.map(t=>t.uuid)).size!==textures.length||textures.some(t=>!t.uuid))
    throw Error('Texture refinement needs unique UUIDs');
  for(const c of model.elements){
    for(const f of Object.values<Obj>(c.faces??{})){
      const t=lookup(f.texture);
      if(!t){
        if(f.texture!=null&&f.texture!==false)throw Error('Unresolved face texture; fix references first');
        continue;
      }
      if(protectedIds.has(c.uuid)||c.locked||c.export===false||c.visibility===false||
          (c.type??'cube')!=='cube'||(c.box_uv??model.meta?.box_uv))blocked.add(t);
      let list=used.get(t);if(!list){list=[];used.set(t,list);}list.push(f);
    }
  }
  const foreign=JSON.stringify({...model,textures:undefined,elements:model.elements.map((c:Obj)=>({...c,faces:undefined}))});
  if(textures.length>512||foreign.length*textures.length>128*1024*1024)throw Error('Texture reference scan budget exceeded');
  const canonical=new Map<string,Map<string,Obj>>(),removed=new Set<Obj>();
  const safe:Obj[]=[];
  const paired=new Set(textures.filter(t=>mask.test(t.name)).map(t=>t.name.replace(mask,'').toLowerCase()));
  const grouped=model.texture_groups?.length||textures.some(t=>t.layers_enabled);
  for(const t of textures){
    if(!used.has(t)||blocked.has(t)||!eligible(t,live.get(t.uuid))||foreign.includes(t.uuid)||
      (t.name&&foreign.includes(JSON.stringify(t.name)))||grouped||paired.has(String(t.name).replace(/\.png$/i,'').toLowerCase())){
      report.skipped++;continue;
    }
    if(dedup){
      const key=materialKey(t);
      let matches=canonical.get(key);if(!matches){matches=new Map();canonical.set(key,matches);}
      const keep=matches.get(t.source);
      if(keep){
        const refs=used.get(t)!;
        for(const face of refs)used.get(keep)!.push(face);
        report.redirectedFaces+=refs.length;
        removed.add(t);continue;
      }
      matches.set(t.source,t);
    }
    safe.push(t);
  }
  if(removed.size){
    model.textures=textures.filter(t=>!removed.has(t));
    report.removedTextures=removed.size;
    // Resolve all slots before removing any entry, including mesh/protected faces.
    model.textures.forEach((t:Obj,i:number)=>{
      for(const f of used.get(t)??[])if(lookup(f.texture)!==t||typeof f.texture==='number'||
          (typeof f.texture==='string'&&/^\d+$/.test(f.texture)))f.texture=i;
    });
  }
  if(pack)report.remappedFaces=remapCubeUvs(model,new Set(safe)).reduce((n,c)=>n+c.faces,0);
  let area=0;
  if(pack)for(const t of safe){
    const sheet=live.get(t.uuid)!;
    area+=(sheet.canvas?.width??0)*(sheet.canvas?.height??0);
    if(area>16*1024*1024)throw Error('Atlas pixel budget exceeded');
    const stats=await compact(t,sheet,used.get(t)!,model.resolution?.width,model.resolution?.height,pad);
    if(!stats){report.skipped++;continue;}
    report.packedTextures++;report.packedFaces+=stats.faces;
    report.islands+=stats.islands;report.savedPixels+=stats.savedPixels;
  }
  return report;
}
