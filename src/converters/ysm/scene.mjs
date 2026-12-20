import {ordered,interpolate,editorTime} from './curve.mjs';
import {transform,rotation} from './pose.mjs';
import {scalar} from './expressions.mjs';
import {unpackKeys,splineRate,reviewKeys,previewMotion,previewModel} from './preview-model.mjs';
import {presentationFor} from './presentation.mjs';
import {cubePoints,textureCoverage,actorBoxes,actorBounds,frameChoice} from './framing.mjs';

// Build an inert, bounded scene. Never place model expressions, filesystem
// paths, controller code or unvalidated image URLs into the page.
const vec=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const png=s=>typeof s==='string'&&s.length<=12*1024*1024&&/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(s)?s:null;
const axes=['position','rotation','scale'];
const sides=['north','south','east','west','up','down'];
function faceUVs(c){
 let faces=c.faces;
 if(c.box_uv){
  const [x,y,z]=c.to.map((v,i)=>Math.abs(v-c.from[i]));
  const [u,v]=c.uv_offset??[0,0];
  const side=(a,w)=>({uv:[u+a,v+z,u+a+w,v+z+y]});
  faces={east:side(0,z),north:side(z,x),west:side(z+x,z),south:side(2*z+x,x),
    up:{uv:[u+z+x,v+z,u+z,v]},down:{uv:[u+z+2*x,v,u+z+x,v+z]}};
  if(c.mirror_uv){
   [faces.east,faces.west]=[faces.west,faces.east];
   for(const f of Object.values(faces))[f.uv[0],f.uv[2]]=[f.uv[2],f.uv[0]];
  }
 }
 return sides.map(k=>{
  const f=faces?.[k];
  return f&&f.texture!==null&&f.uv?.length===4&&f.uv.every(Number.isFinite)?
   [...f.uv,Number.isFinite(f.rotation)?Math.round(f.rotation/90):0]:null;
 });
}
export function sceneFor(model,source,extra,assets=[]){
 const groups=[],cubes=[],ids=new Map(),indices=new Map(),clips=[];
 const limit={cubes:0,groups:0,channels:0},fallback=[0,0,0];
 // Blockbench 5 stores rest transforms separately from the outliner.
 const definitions=new Map();
 for(const group of model.groups??[]){
  if(!group?.uuid)continue;
  if(definitions.has(group.uuid))throw Error('Ambiguous group UUID');
  definitions.set(group.uuid,group);
 }
 const pending=model.outliner.map(node=>[node,-1]).reverse();
 while(pending.length){
  const [n,parent]=pending.pop();
  if(typeof n==='string'){indices.set(n,parent);continue;}
  const rest=definitions.get(n?.uuid)??n;
  if(!rest||n.visibility===false||rest.visibility===false||!vec(rest.origin))continue;
  if(ids.has(n.uuid))throw Error('Repeated outliner group UUID');
  if(groups.length>=8192){limit.groups++;continue;}
  const i=groups.length;ids.set(n.uuid,i);
  groups.push([parent,rest.origin,vec(rest.rotation)?rest.rotation:fallback,n.uuid,String(rest.name??'bone').slice(0,128)]);
  for(const child of n.children??[])pending.push([child,i]);
 }
 for(const c of model.elements){
  const parent=indices.get(c.uuid);
  if(parent===undefined||parent<0||c.type!=='cube'||c.visibility===false||!vec(c.from)||!vec(c.to))continue;
  if(cubes.length>=30000){limit.cubes++;continue;}
  cubes.push([parent,c.from,c.to,vec(c.origin)?c.origin:fallback,vec(c.rotation)?c.rotation:fallback,
   Number.isFinite(c.inflate)?c.inflate:0,faceUVs(c),c.uuid,
   c.name===groups[parent][4]?null:String(c.name??'cube').slice(0,128)]);
 }
 const {preview,labels,hidden,variants}=presentationFor(model,assets,ids);
 const hide=new Set(hidden);
 let remaining=1000000;
 const ranked=Array.from(model.animations.slice(0,1024).entries());
 if(preview){
  const i=model.animations.findIndex(c=>c.uuid===preview);
  if(i>=1024)ranked[1023]=[i,model.animations[i]];
 }
 const priority=c=>c.uuid===preview?-1:/^(walk|run|idle|jump|sneak|fly|swim|sprint)([._$]|$)/i.test(c.name)?0:c.animators.effects?1:2;
 ranked.sort((a,b)=>priority(a[1])-priority(b[1]));
 for(const [i,clip] of ranked){
  const tracks=[],audio=[],overrides=[];
  const startLimited=limit.channels;
  let omitted=0,driven=0;
  const orig=source?.document.animations['animation.ysm_preview.'+i]?.bones;
  const drivenClip=extra?.document.animations['animation.ysm_drive.'+i];
  const demo=drivenClip?.bones;
  for(const [id,tr] of Object.entries(clip.animators)){
   if(id==='effects'){
    for(const k of tr.keyframes)if(k.channel==='sound'&&audio.length<256)audio.push(k.time);
    continue;
   }
   const g=ids.get(id);
   // An explicit scale wins even if it is driven, unsupported or omitted.
   if(hide.has(g)&&tr.keyframes.some(k=>k.channel==='scale'))overrides.push(g);
   if(g===undefined||tr.rotation_global){omitted++;continue;}
   for(const [channel,axis] of axes.entries()){
    const base=orig?.[tr.name]?.[axis],drive=demo?.[tr.name]?.[axis];
    const curve=base??drive;
    let keys;
    if(curve){
     keys=Object.entries(curve).map(([t,v])=>({time:Number(t),interpolation:'linear',data_points:v.pre?[v.pre,v.post]:[v]}))
        .sort((a,b)=>a.time-b.time);
    }else{
     const raw=tr.keyframes.filter(k=>k.channel===axis);
     if(!raw.length)continue;
     if(raw.length>remaining){limit.channels++;omitted++;continue;}
     keys=ordered(raw)?.map(k=>({time:k.time,interpolation:k.interpolation??'linear',
       data_points:k.data_points.map(p=>[p.x,p.y,p.z].map(v=>typeof v==='number'?v:scalar(v,new Map())))}));
    }
    if(!keys||keys.some(k=>!k.data_points.every(vec))){omitted++;continue;}
    if(keys.length>remaining){limit.channels++;omitted++;continue;}
    if(drive)driven++;else remaining-=keys.length;
    // Common case: [time,x,y,z]. Keep pre/post and interpolation when needed.
    tracks.push([g,channel,keys.map(k=>{
     const row=[k.time,...k.data_points[0]];
     if(k.data_points.length>1||k.interpolation!=='linear')row.push(['linear','step','catmullrom'].indexOf(k.interpolation));
     if(k.data_points.length>1)row.push(...k.data_points[1]);
     return row;
    }),!!drive]);
   }
  }
  clips.push({id:clip.uuid,label:clip.name.slice(0,100),length:clip.length||0,loop:clip.loop==='loop',hold:clip.loop==='hold',tracks,audio,omitted,driven,
    driveLength:driven?drivenClip?.animation_length:undefined,limited:limit.channels>startLimited||undefined,title:labels.get(clip.uuid),overrides:overrides.length?overrides:undefined});
 }
 // Optional estimates must not displace later source clips near the cap.
 for(const c of clips)if(c.driven){
  c.tracks=c.tracks.filter(track=>{
   if(!track[3])return true;
   if(track[2].length<=remaining){remaining-=track[2].length;return true;}
   c.driven--;c.omitted++;limit.channels++;c.limited=true;
   return false;
  });
  if(!c.driven)delete c.driveLength;
 }
 const tex=model.textures?.[0],texture=png(tex?.source);
 const name=tex?.name?.replace(/\.png$/i,'');
 const emissive=name?assets.find(a=>['textures/'+name+'_e.png','textures/'+name+'_emissive.png'].includes(a.path)):null;
 return {groups,cubes,clips,limit,preview,hidden,variants,texture,glow:emissive?png('data:image/png;base64,'+emissive.data):null,
  size:[model.resolution?.width||64,model.resolution?.height||64]};
}

// Column-major affine palette: one 4x4 transform per bone, with the bind
// origin subtracted. Coordinates entering this function are editor positions.
export function framePalette(groups,clip,t,drive=true,buffer=new Float32Array(groups.length*16),hidden=[]){
 const keys=new Map();
 if(hidden.length){
  const overrides=new Set(clip?.overrides);
  for(const id of hidden)if(!overrides.has(id))keys.set(id*3+2,[0,0,0]);
 }
 if(clip){
  if(clip.loop&&clip.length>0)t%=clip.length;
  for(const [id,axis,raw,example] of clip.tracks){
   if(example&&!drive)continue;
   const list=unpackKeys(raw);
   const values=interpolate(list,editorTime(list,t),v=>v,true,clip.loop).slice();
   if(axis===0)values[0]*=-1;
   if(axis===1){values[0]*=-1;values[1]*=-1;}
   keys.set(id*3+axis,values);
  }
 }
 const world=[],zero=[0,0,0],one=[1,1,1];
 for(const [i,[parent,o,r]] of groups.entries()){
  const delta=keys.get(i*3)??zero,angles=keys.get(i*3+1)??zero,scale=keys.get(i*3+2)??one;
  const local=rotation(r.map((v,j)=>v+angles[j]),scale);
  const p=world[parent];
  const point=o.map((v,j)=>v+delta[j]);
  const pivot=p?transform(p.matrix,point).map((v,j)=>v+p.shift[j]):point;
  const matrix=p?local.map(c=>transform(p.matrix,c)):local;
  const shift=transform(matrix,o).map((v,j)=>pivot[j]-v);
  world.push({matrix,shift});
  for(let j=0;j<3;j++)buffer.set(matrix[j],i*16+j*4);
  buffer.set(shift,i*16+12);buffer[i*16+15]=1;
 }
 return buffer;
}
export function actorFunctions(){
 return [transform,rotation,editorTime,interpolate,unpackKeys,splineRate,reviewKeys,previewMotion,previewModel,framePalette,cubePoints,textureCoverage,actorBoxes,actorBounds,frameChoice,actorRenderer].map(fn=>{
  const s=fn.toString();
  return s.startsWith('function ')?s:'const '+fn.name+'='+s+';';
 }).join('\n');
}

// Portable WebGL2, one draw call. On hosts without WebGL2, show a bone
// overlay in exactly the same projection instead of dropping the timeline.
function actorRenderer(scene,refresh){
 const {cubes,groups,size}=scene;
 const canvas=document.createElement('canvas');
 canvas.width=1440;canvas.height=700;
 const palette=new Float32Array(groups.length*16);
 function fallback(reason){
  return function(ctx,clip,t,drive,view,cx,cy,z,project,hidden){
   framePalette(groups,clip,t,drive,palette,hidden);
   const points=[];
   ctx.lineWidth=2;ctx.strokeStyle='#94abc9';ctx.beginPath();
   for(const [i,[parent,o]] of groups.entries()){
    const [u,v]=project([0,1,2].map(j=>(j===0?-1:1)*(palette[i*16+12+j]+
      o[0]*palette[i*16+j]+o[1]*palette[i*16+4+j]+o[2]*palette[i*16+8+j])));
    const p=[720+(u-cx)*z,350+(v-cy)*z];points.push(p);
    if(points[parent]){ctx.moveTo(...points[parent]);ctx.lineTo(...p);}
   }
   ctx.stroke();return '骨架模式 · '+reason;
  };
 }
 try{
  const gl=canvas.getContext('webgl2',{antialias:false,preserveDrawingBuffer:true,alpha:true});
  if(!gl||groups.length>gl.getParameter(gl.MAX_TEXTURE_SIZE))return fallback('WebGL2 不可用');
  const program=gl.createProgram();
  function shader(kind,src){
   const s=gl.createShader(kind);gl.shaderSource(s,src);gl.compileShader(s);
   if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
   gl.attachShader(program,s);gl.deleteShader(s);
  }
  shader(gl.VERTEX_SHADER,`#version 300 es
   precision highp float;
   layout(location=0) in vec3 pos;
   layout(location=1) in vec2 uv;
   layout(location=2) in vec2 layer;
   uniform highp sampler2D bones;
   uniform vec3 camera;
   uniform int viewId;
   out vec2 tex;
   out float light;
   void main(){
    int i=int(layer.x);
    mat4 m=mat4(texelFetch(bones,ivec2(0,i),0),texelFetch(bones,ivec2(1,i),0),texelFetch(bones,ivec2(2,i),0),texelFetch(bones,ivec2(3,i),0));
    vec3 p=(m*vec4(pos,1.)).xyz;p.x=-p.x;
    vec3 s=vec3(.866*(p.x-p.z),-.4*(p.x+p.z)-p.y,p.x+p.z-.8*p.y);
    if(viewId==1)s=vec3(p.x,-p.y,p.z);
    if(viewId==2)s=vec3(p.x,p.z,-p.y);
    if(viewId==3)s=vec3(p.z,-p.y,-p.x);
    if(viewId==4)s=vec3(-p.x,-p.y,-p.z);
    gl_Position=vec4((s.xy-camera.xy)*camera.z/vec2(720.,-350.),clamp(s.z/8192.,-.999,.999),1.);
    tex=uv;light=layer.y;
   }`);
  shader(gl.FRAGMENT_SHADER,`#version 300 es
   precision highp float;
   in vec2 tex;in float light;
   uniform sampler2D skin;uniform sampler2D glowMap;
   out vec4 color;
   void main(){
    vec4 c=texture(skin,tex);
    vec4 e=texture(glowMap,tex);
    if(max(c.a,e.a)<.1)discard;
    color=vec4(max(c.rgb*light,e.rgb*e.a),1.);
   }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const data=new Float32Array(cubes.length*36*7);
  let offset=0;
  const faces=[[3,2,0,1],[6,7,5,4],[7,3,1,5],[2,6,4,0],[2,3,7,6],[4,5,1,0]];
  // Bit 0 selects x, bit 1 y, bit 2 z. UV ordering follows each face.
  for(const cube of cubes){
   const g=cube[0],sides=cube[6],points=cubePoints(cube);
   for(let k=0;k<6;k++){
    if(!sides[k])continue;
    const [u,v,w,h,turn]=sides[k];
    for(const j of [0,1,2,0,2,3]){
     const index=(j-turn)&3;
     const p=points[faces[k][j]];
     data[offset++]=p[0];data[offset++]=p[1];data[offset++]=p[2];
     data[offset++]=(index===1||index===2?w:u)/size[0];
     data[offset++]=(index>=2?h:v)/size[1];
     data[offset++]=g;data[offset++]=[.94,.89,.86,.83,1,.72][k];
    }
   }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,data.subarray(0,offset),gl.STATIC_DRAW);
  for(const [i,n,start] of [[0,3,0],[1,2,12],[2,2,20]]){
   gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,28,start);
  }
  const loc=k=>gl.getUniformLocation(program,k);
  function texture(unit,key){
   gl.activeTexture(gl.TEXTURE0+unit);
   gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   gl.uniform1i(loc(key),unit);
  }
  texture(1,'skin');texture(2,'glowMap');
  let skin=false,glow=false,selected=null,generation=0;
  function useSkin(variant){
   if(selected===variant)return;
   selected=variant;skin=glow=false;
   const current=++generation,masks=[];
   function image(unit,url,pixel){
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(pixel));
    if(!url)return;
    const img=new Image();
    img.onload=()=>{
     if(current!==generation||Math.max(img.width,img.height)>gl.getParameter(gl.MAX_TEXTURE_SIZE))return;
     gl.activeTexture(gl.TEXTURE0+unit);
     gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
     if(unit===1)skin=true;else glow=true;
     if(img.width*img.height<=4194304){
      try{
       const tmp=document.createElement('canvas');tmp.width=img.width;tmp.height=img.height;
       const ctx=tmp.getContext('2d');ctx.drawImage(img,0,0);
       masks[unit]=textureCoverage(cubes,size,img.width,img.height,ctx.getImageData(0,0,img.width,img.height).data);
       tmp.width=tmp.height=0;
      }catch{/* Keep the conservative full geometry bounds. */}
     }
     if(masks[1]&&(!variant.glow||masks[2])){
      const mask=masks[2]?masks[1].map((v,i)=>v||masks[2][i]):masks[1];
      scene.boxes=actorBoxes(cubes,mask);
     }
     refresh();
    };
    img.src=url;
   }
   image(1,variant.texture,[153,177,193,255]);image(2,variant.glow,[0,0,0,0]);
  }
  texture(0,'bones');
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
  const camera=loc('camera'),viewId=loc('viewId');
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,4,groups.length);
  return function(ctx,clip,t,drive,view,cx,cy,z,project,hidden){
   useSkin(scene.variants[scene.skin-1]??scene);
   framePalette(groups,clip,t,drive,palette,hidden);
   gl.activeTexture(gl.TEXTURE0);
   gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,4,groups.length,gl.RGBA,gl.FLOAT,palette);
   gl.uniform3f(camera,cx,cy,z);gl.uniform1i(viewId,view);
   gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
   gl.drawArrays(gl.TRIANGLES,0,offset/7);ctx.drawImage(canvas,0,0);
   return (skin?'贴图':'灰模')+(glow?' + 发光':'')+' · '+cubes.length+' 方块';
  };
 }catch(error){return fallback('渲染器初始化失败');}
}
