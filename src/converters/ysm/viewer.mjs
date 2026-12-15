import {actorFunctions} from './scene.mjs';
import {particleAt,particleWindow} from './motion.mjs';
import {resolveParticles,previewDefaults} from './expressions.mjs';

// Keep only inert event times and category codes. Never send an event
// payload, sound path or script to the timeline controls.
export function eventCues(events){
 const groups=new Map();
 let left=100000;
 for(const {model,uuid,time,channel} of events){
  if(!Number.isFinite(time)||time<0||time>86400)continue;
  const id=JSON.stringify([model,uuid]);
  if(!groups.has(id))groups.set(id,{items:[],total:0});
  const group=groups.get(id);group.total++;
  if(!left||group.items.length>=4096)continue;
  group.items.push([time,channel==='timeline'?0:channel==='sound'?1:channel==='particle'?2:3]);
  left--;
 }
 for(const g of groups.values())g.items.sort((a,b)=>a[0]-b[0]);
 return groups;
}

// Only inert numeric coordinates and plain labels enter the standalone viewer.
// Model expressions and filenames are never inserted into executable HTML.
export function fxPage(events,pivots=new Map(),counts={},motionStats={},samplers=new Map(),scene=null,edits=[],playIndex){
 Object.assign(motionStats,{poseResolved:0,poseChanged:0,poseFallback:0,absolute:0,parsed:0,directed:0,scatter:0,stationary:0});
 const clips=new Map(),contexts=new Map();
 Object.assign(counts,{literal:0,computed:0,context:0,pivot:0,conditional:0,unknown:0,capped:0});
 for(const e of events){
  if(e.channel!=='timeline')continue;
  if(!contexts.has(e.model))contexts.set(e.model,{scripts:[],pivots:pivots.get(e.model)});
  for(const p of e.points)contexts.get(e.model).scripts.push(p.script);
 }
 for(const c of contexts.values())c.variables=previewDefaults(c.scripts);
 let total=0;
 for(const e of events){
  if(e.channel!=='timeline')continue;
  const ctx=contexts.get(e.model);
  ctx.variables.set('q.anim_time',e.time);
  for(const point of e.points){
   const calls=resolveParticles(point.script,ctx);
   const sample=samplers.get(e.model);
   let posed;
   if(sample&&calls.some(c=>c.kind==='pivot')){
    const pivots=sample(e.uuid,e.time,ctx.variables);
    posed=resolveParticles(point.script,{variables:ctx.variables,pivots});
   }
   for(const [index,call] of calls.entries()){
   const id=JSON.stringify([e.model,e.uuid,call.absolute]);
   if(call.absolute)motionStats.absolute++;
   if(!clips.has(id))clips.set(id,{uuid:e.uuid,name:e.clip.slice(0,100),model:e.model,absolute:call.absolute,motion:0,data:[],unknown:0,estimated:0,computed:0,conditional:0});
   const c=clips.get(id);
   if(call.conditional){counts.conditional++;c.conditional++;}
   if(!call.position||!call.effect){counts.unknown++;c.unknown++;continue;}
   if(total>=250000){counts.capped++;c.unknown++;continue;}
   counts[call.kind]++;
   if(call.kind==='computed')c.computed++;
   let atEvent;
   if(call.kind==='pivot'){
    atEvent=posed?.[index]?.position;
    if(atEvent){
     motionStats.poseResolved++;
     if(atEvent.some((v,i)=>Math.abs(v-call.position[i])>1e-8)){
      motionStats.poseChanged++;c.followed=(c.followed??0)+1;
     }
    }else motionStats.poseFallback++;
   }
   const row=[e.time,...call.position,call.effect.slice(0,100)];
   if(call.kind==='context'||call.kind==='pivot'){row.push(true);c.estimated++;}
   if(call.motion){
    c.motion++;motionStats.parsed++;
    const [x,y,z,speed,n]=call.motion;
    if(n)motionStats.scatter++;
    else if(speed&&(x||y||z))motionStats.directed++;
    else motionStats.stationary++;
    row[5]??=false;row.push(call.motion,call.offset+Math.round(e.time*1000));
   }
   if(atEvent)row[8]=atEvent;
   c.data.push(row);total++;
   }
  }
 }
 const rows=[...clips.values()].sort((a,b)=>b.data.length-a.data.length);
 for(const c of rows)c.data.sort((a,b)=>a[0]-b[0]);
 if(scene){
  const used=new Set(rows.map(r=>JSON.stringify([r.model,r.uuid])));
  for(const rig of [scene,...(scene.parts??[])])for(const clip of rig.clips){
   if(!used.has(JSON.stringify([rig.path,clip.id])))rows.push({name:clip.label,uuid:clip.id,model:rig.path,absolute:false,data:[],unknown:0});
  }
 }
 const cues=eventCues(events);
 const shown=new Set();
 for(const row of rows){
  const id=JSON.stringify([row.model,row.uuid]);
  if(cues.has(id)){row.cues=cues.get(id);shown.add(id);}
 }
 // Even when the rig hit its clip limit, its event table is still useful.
 if(scene)for(const e of events){
  const id=JSON.stringify([e.model,e.uuid]);
  if(e.model!==scene.path||!cues.has(id)||shown.has(id))continue;
  shown.add(id);
  rows.push({name:e.clip.slice(0,100),uuid:e.uuid,model:e.model,absolute:false,data:[],unknown:0,cues:cues.get(id)});
 }
 const body=JSON.stringify(scene).replaceAll('<','\\u003c');
 if(playIndex){
  const locations=new Map(playIndex.clips.map(c=>[c.uuid,c.estimateKeys?(c.file?c.file+' + DRIVE.bbmodel':'DRIVE.bbmodel'):c.file]));
  for(const row of rows)if(row.model===playIndex.full&&locations.has(row.uuid))row.play=locations.get(row.uuid);
 }
 if(edits.length){
  const volumes=new Map(edits.map(m=>[m.full,new Map(m.clips.map(c=>[c.uuid,c.file]))]));
  for(const r of rows){
   const files=volumes.get(r.model);
   if(files?.has(r.uuid))r.edit=files.get(r.uuid);
  }
 }
 const data=JSON.stringify(rows).replaceAll('<','\\u003c');
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>YSM · 特效时间轴</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#10151e;color:#eef4f9;font:15px system-ui,sans-serif}
main{margin:4vh auto;padding:0 20px;max-width:960px}small,footer{color:#a1b2c9}h1{font-size:26px;margin:6px 0 20px}
section{display:flex;gap:10px;align-items:center;flex-wrap:wrap}button,select,input[type=search]{font:inherit;color:inherit;background:#253246;border:1px solid #435774;border-radius:8px;padding:9px 14px;max-width:100%}
button{cursor:pointer;background:#80e5c6;color:#10151e;font-weight:600}canvas{display:block;width:100%;margin:16px 0;border:1px solid #374457;border-radius:14px}
[hidden]{display:none!important}section+section{margin-top:10px}#findClip,#clip{min-width:0;flex:1 1 280px}button:disabled{opacity:.6;cursor:default}label{max-width:100%}input[type=file]{max-width:100%}#volume,output{overflow-wrap:anywhere}#time{flex:1;accent-color:#80e5c6;min-width:120px}output{font-variant-numeric:tabular-nums}#legend{margin:14px 0;overflow-wrap:anywhere}
</style>
<main><small>BLOCKBENCH MCP　/　YSM</small><h1>人物与特效时间轴</h1>
<section><input type="search" id="findClip" placeholder="查找动作名、别名或 UUID，回车定位" aria-label="查找动作"><button id="jumpClip" disabled>定位 / 下一项</button><output id="matchCount" aria-live="polite"></output></section>
<section><select id="clip" aria-label="动作"></select><select id="view" aria-label="视角"><option>斜视</option><option>正视</option><option>俯视</option><option>侧视</option><option>背视</option></select><label><input id="estimate" type="checkbox" checked> 包含估算</label><label><input id="motion" type="checkbox" checked> 运动估算</label><label><input id="follow" type="checkbox" checked> 骨骼跟随</label><span id="stats"></span></section>
<section><label><input type="checkbox" id="actor" checked> 人物</label><label><input type="checkbox" id="drive"> 外部驱动（估算）</label><select id="center" aria-label="取景方式"><option value="auto">自动取景</option><option value="actor">聚焦人物</option><option value="all">包含全部特效</option></select><select id="speed" aria-label="播放速度"><option value=".25">¼ ×</option><option value=".5">½ ×</option><option value="1" selected>1 ×</option><option value="2">2 ×</option></select><output id="rig" aria-live="polite"></output></section>
<section><button id="preview" hidden>默认展示</button><select id="skin" aria-label="人物贴图" hidden></select><label id="layerControl" hidden><input id="layers" type="checkbox" checked> 应用前置隐藏（估算）</label><small id="display"></small></section>
<div id="volume" aria-live="polite"></div>\n<canvas width="1440" height="700" id="plot"></canvas>
<section><button id="play">播放</button><button id="back" aria-label="上一帧">− 帧</button><button id="next" aria-label="下一帧">+ 帧</button><input type="range" id="time" min="0" max="1" step="0.001" value="0" aria-label="时间"><output id="now"></output></section>
<section id="cueBar" hidden><button id="cueBack">上一事件</button><button id="cueSeek">定位事件</button><button id="cueNext">下一事件</button><output id="cueText" aria-live="polite"></output><small>只定位时间，不执行脚本或播放声音。</small></section>
<section><button id="saveModel" disabled>保存动作副本 · bbmodel</button><small>仅当前可预览的几何、贴图与数值动作，不含脚本、控制器和特效。完整工程请保留 OPEN.bbmodel。</small></section><output id="modelStatus" aria-live="polite"></output>
<div id="legend"></div><section><button id="snap">保存帧</button><label>本地参考 <input type="file" id="photo" accept="image/png,image/jpeg"></label><button id="diff">差异图</button><button id="restore">还原画面</button><output id="diffResult" aria-live="polite"></output></section><section><button id="verify">检查画面</button><output id="check" aria-live="polite"></output></section><footer>运动估算：按 20 步/秒、最多 5 秒，每次最多绘制 8 个采样点。跟随按当前动作发射时刻估算，空心表示位置估算，未识别运动参数的点按发射位置显示。固定朝向单独显示。人物为单动作近似预览，未解析通道沿用静态姿态。前置隐藏仅估算循环前置动作的恒定零缩放，可关闭；不会改写工程。取景按动作采样，不保证覆盖所有瞬时位移。外部驱动含示例或指定输入，不代表原作。不执行模型脚本，不模拟碰撞、风力、玩家转身与触发条件。</footer></main>
<script>
'use strict';
const rows=${data},el=id=>document.getElementById(id),sel=el('clip'),view=el('view'),time=el('time'),play=el('play'),ctx=el('plot').getContext('2d');
${actorFunctions()}
const mainScene=${body},rigs=new Map();
if(mainScene)for(const rig of [mainScene,...(mainScene.parts??[])]){
 rig.skin=0;rig.variants??=[];rig.hidden??=[];
 rig.index=new Map(rig.clips.map(c=>[c.id,c]));rigs.set(rig.path,rig);
}
let scene=null;
let render=null,clip=null;
${particleAt.toString()}\n${particleWindow.toString()}\nlet pts=[],activeParticles,duration=1,playing=false,last=0,colors=new Map(),zoom=1,cx=0,cy=0;
for(const c of rows){
 const title=rigs.get(c.model)?.index.get(c.uuid)?.title;
 sel.add(new Option(c.name+'  /  '+(title?title+' · ':'')+(c.absolute?'固定朝向':'跟随朝向')+'  ·  '+c.model+'  ·  '+c.data.length));
}
const search=el('findClip'),found=el('matchCount');
let matches=[],cursor=-1;
search.oninput=()=>{
 const q=search.value.trim().toLowerCase();
 matches=[];cursor=-1;
 if(!q){found.textContent='';el('jumpClip').disabled=true;return;}
 const exact=[],others=[];
 for(const [i,c] of rows.entries()){
  const values=[c.name,c.uuid,rigs.get(c.model)?.index.get(c.uuid)?.title].filter(Boolean).map(s=>s.toLowerCase());
  if(values.includes(q))exact.push(i);
  else if(values.some(s=>s.includes(q)))others.push(i);
 }
 matches=exact.concat(others);
 found.textContent=matches.length?'匹配 '+matches.length+' 项':'没有匹配的动作';
 el('jumpClip').disabled=!matches.length;
};
el('jumpClip').onclick=()=>{
 if(!matches.length)return;
 stopPlayback();cursor=(cursor+1)%matches.length;sel.selectedIndex=matches[cursor];
 found.textContent=(cursor+1)+' / '+matches.length;
 choose(true);
};
search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();el('jumpClip').click();}};
const first=mainScene?.preview?rows.findIndex(c=>c.model===mainScene.path&&c.uuid===mainScene.preview):-1;
if(first>=0){
 el('preview').hidden=false;
 el('preview').onclick=()=>{
  stopPlayback();sel.selectedIndex=first;view.selectedIndex=1;
  if(mainScene.skin){mainScene.skin=0;mainScene.boxes=null;el('skin').selectedIndex=0;}
  el('actor').checked=true;el('layers').checked=true;el('center').value='auto';choose(true);
 };
 sel.selectedIndex=first;view.selectedIndex=1;
}
const params=new URLSearchParams(location.hash.slice(1)),wanted=params.get('clip');
let jumpCue=false;
if(wanted&&mainScene){
 const pos=rows.findIndex(r=>r.model===mainScene.path&&r.uuid===wanted);
 if(pos>=0){
  sel.selectedIndex=pos;view.selectedIndex=1;
  jumpCue=params.get('cue')==='1';
  el('drive').checked=params.get('drive')==='1'&&!!mainScene.index.get(wanted)?.driven;
 }
}
let activeCues,cueIndex=0;
function showCue(index,jump=false){
 const group=activeCues,n=group?.items.length??0;
 el('cueBar').hidden=!group;
 if(!group)return;
 cueIndex=Math.max(0,Math.min(index,n-1));
 const item=group.items[cueIndex];
 el('cueBack').disabled=cueIndex===0;
 el('cueNext').disabled=cueIndex+1>=n;
 el('cueSeek').disabled=!item;
 el('cueText').textContent=(item?(cueIndex+1)+' / '+n+' · '+['时间线','声音','粒子','事件'][item[1]]+' · '+item[0]+' s':'')+
  (group.total>n?' · 已限量，完整 '+group.total+' 项见 events.json':'');
 if(jump&&item){stopPlayback();time.value=item[0];draw();}
}
el('cueSeek').onclick=()=>showCue(cueIndex,true);
el('cueBack').onclick=()=>showCue(cueIndex-1,true);
el('cueNext').onclick=()=>showCue(cueIndex+1,true);
el('skin').onchange=()=>{
 if(!scene)return;
 scene.skin=el('skin').selectedIndex;scene.boxes=null;
 choose(false);
};
function layerHides(){return el('layers').checked?scene.hidden:[];}
function project([x,y,z]){
 switch(view.selectedIndex){
  case 1:return [x,-y];
  case 2:return [x,z];
  case 3:return [z,-y];
  case 4:return [-x,-y];
  default:return [.866*(x-z),-.4*(x+z)-y];
 }
}
function choose(reset){
 el('check').textContent='';el('diffResult').textContent='';
 const row=rows[sel.selectedIndex]||{data:[],unknown:0};
 const edit=row.edit===undefined?'':row.edit===null?'无编辑卷 · 可按 UUID 单独提取：'+row.uuid:'编辑卷：'+row.edit;
 const playFile=row.play===undefined?'':row.play===null?'原动作见 OPEN.bbmodel':row.play==='DRIVE.bbmodel'?'驱动估算：DRIVE.bbmodel':'预览卷：'+row.play;
 el('volume').textContent=[playFile,edit].filter(Boolean).join(' · ');
 const rig=rigs.get(row.model);
 if(scene!==rig){
  const picker=el('skin');picker.replaceChildren();
  picker.hidden=!rig?.variants.length;
  if(!picker.hidden){
   picker.add(new Option('贴图 1 · 工程'));
   for(let i=0;i<rig.variants.length;i++)picker.add(new Option('贴图 '+(i+2)));
   picker.selectedIndex=rig.skin;
  }
 }
 scene=rig;clip=scene?.index.get(row.uuid);
 el('layerControl').hidden=!scene?.hidden.length;
 el('display').textContent=clip&&scene.preview===clip.id?'配置指定的展示动作':clip?.title??'';
 if(clip&&!clip.ready){
  for(const track of clip.tracks)track[2]=unpackKeys(track[2]);
  clip.ready=true;
 }
 const playable=clip?.tracks.some(t=>!t[3]||el('drive').checked);
 el('saveModel').disabled=!playable||!!scene?.limit.groups||!!scene?.limit.cubes;
 el('modelStatus').textContent=clip&&!playable?'没有可导出的数值轨道。请查看原工程或外部驱动选项。':'';
 render=scene?.render;
 const show=!!clip&&el("actor").checked;
 const moving=el('motion').checked,est=el('estimate').checked;
 colors.clear();let lo=0,hi=0,bottom=0,top=0,end=1;
 function bounds(xyz){
  if(!xyz)return;
  const [u,v]=project(xyz);
  lo=Math.min(lo,u);hi=Math.max(hi,u);bottom=Math.min(bottom,v);top=Math.max(top,v);
 }
 pts=[];
 for(const [t,x,y,z,type,estimated,motion,seed=0,atEvent] of row.data){
  if(estimated&&!est)continue;
  if(!colors.has(type))colors.set(type,'hsl('+(160+colors.size*141)%360+' 75% 68%)');
  const origin=atEvent&&el('follow').checked?atEvent:[x,y,z],m=moving?motion:null;
  const life=m&&m[5]>0?Math.min(5,m[5]/20):1;
  const count=m?Math.min(m[4]||1,8):1;
  bounds(origin);
  if(m)for(let i=0;i<count;i++){
   bounds(particleAt(origin,m,0,seed,i));
   bounds(particleAt(origin,m,life,seed,i));
  }
  pts.push({t,origin,type,estimated,m,life,count,seed});end=Math.max(end,t+life);
 }
 activeParticles=particleWindow(pts);
 if(activeCues!==row.cues){activeCues=row.cues;showCue(0);}
 if(activeCues?.items.length)end=Math.max(end,activeCues.items.at(-1)[0]);
 if(clip)end=Math.max(end,clip.length,el('drive').checked?clip.driveLength??0:0);
 if(playable&&el('drive').checked&&clip.driveLength)el('modelStatus').textContent='估算驱动 · 采样至 '+clip.driveLength+' 秒，之后保持末值。不是原作轨道。';
 if(clip?.stateLinks?.length&&el('drive').checked){
  const times=[...new Set(clip.stateLinks.flatMap(s=>s.times))].sort((a,b)=>a-b);
  el('modelStatus').textContent='时间轴联动 · '+clip.stateLinks.length+' 个部件开关 · '+times.slice(0,12).join(' / ')+' 秒。取消外部驱动可对照。';
 }
 let focused=false;
 if(show){
  const palette=new Float32Array(scene.groups.length*16),drive=el('drive').checked,hidden=layerHides();
  const box=actorBounds(scene.boxes??=actorBoxes(scene.cubes),clip,
    t=>framePalette(scene.groups,clip,t,drive,palette,hidden),project);
  const framing=frameChoice(box,pts.length?[lo,hi,bottom,top]:null,el('center').value);
  [lo,hi,bottom,top]=framing.box;focused=framing.focused;
 }
 zoom=Math.min(1250/Math.max(.1,hi-lo),530/Math.max(.1,top-bottom));
 cx=(lo+hi)/2;cy=(bottom+top)/2;
 time.max=duration=end;if(reset)time.value=pts.length&&sel.selectedIndex!==first?pts[0].t+Math.min(.25,pts[0].life/2):0;
 el('stats').textContent=(focused?'远端特效在画面外，可选「包含全部特效」 · ':'')+'显示 '+pts.length+' · 含运动参数 '+(row.motion||0)+' · 本段计算 '+(row.computed||0)+' · 位置估算 '+(row.estimated||0)+' · 未解析或超限 '+row.unknown+' · 跟随位移 '+(row.followed||0)+' · 条件待定 '+(row.conditional||0);
 el('legend').replaceChildren();
 for(const [type,color] of colors){const label=document.createElement('span');label.textContent='● '+type+'　';label.style.color=color;el('legend').append(label);}
 draw();
}
function draw(){
 const t=Number(time.value);ctx.fillStyle='#151e2c';ctx.fillRect(0,0,1440,700);ctx.fillStyle='#283548';
 for(let x=20;x<1440;x+=40)for(let y=10;y<700;y+=40)ctx.fillRect(x,y,3,3);
 el('rig').textContent='';
 if(clip&&el('actor').checked&&scene.groups.length){
  const rig=scene;
  render=scene.render??=actorRenderer(scene,()=>{
   if(scene!==rig)return;
   choose(false);
   if(!playing)automaticCheck();
  });
  const status=render(ctx,clip,t,el('drive').checked,view.selectedIndex,cx,cy,zoom,project,layerHides());
  el('rig').textContent=status+' · 外部通道 '+clip.driven+' · 未解析 '+clip.omitted+' · 音效标记 '+clip.audio.filter(v=>Math.abs(v-t)<.06).length;
 }
 let n=0;
 for(const p of activeParticles(t)){
  if(n>=4096)break;
  const age=t-p.t;
  ctx.fillStyle=ctx.strokeStyle=colors.get(p.type);
  ctx.globalAlpha=1-.8*age/p.life;
  for(let i=0;i<p.count&&n<4096;i++){
   const [u,v]=project(particleAt(p.origin,p.m,age,p.seed,i));
   const x=720+(u-cx)*zoom,y=350+(v-cy)*zoom;
   if(p.m){
    const [a,b]=project(particleAt(p.origin,p.m,Math.max(0,age-.15),p.seed,i));
    ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(720+(a-cx)*zoom,350+(b-cy)*zoom);ctx.lineTo(x,y);ctx.stroke();
   }
   ctx.beginPath();ctx.arc(x,y,8-4*age/p.life,0,Math.PI*2);if(p.estimated){ctx.lineWidth=3;ctx.stroke();}else ctx.fill();
   n++;
  }
 }
 ctx.globalAlpha=1;ctx.fillStyle='#bfd3e9';ctx.font='24px system-ui';
 ctx.fillText(pts.length?('当前采样   '+n+(n>=4096?'  · 已达预览上限':'')):clip?'当前动作没有可绘制的粒子':'没有可绘制的坐标，请查看 events.json',32,46);
 el('now').textContent=t.toFixed(2)+' / '+duration.toFixed(2)+' s';
}
// Compare rendered pixels (excluding the count label), not event metadata.
// Always restore the current playhead; an unchanged image is not a failure.
function verifyFrames(){
 const output=el('check');
 if(!pts.length&&!clip){output.textContent='无可测发射点';return;}
 const old=time.value;
 try{
  const point=pts[Math.floor(pts.length/2)]??{t:duration*.4,life:1};
  function capture(at){
   time.value=at;draw();
   return ctx.getImageData(0,60,1440,640).data;
  }
  const t=point.t+Math.min(.04,point.life*.1);
  const a=capture(t),b=capture(t+Math.min(.075,point.life*.5)),again=capture(t);
  let changed=false;
  for(let i=0;i<a.length;i++){
   if(a[i]!==again[i]){output.textContent='回拖像素不一致';return;}
   if(a[i]!==b[i])changed=true;
  }
  output.textContent='回拖像素一致 · '+(changed?'采样画面有变化':'采样画面相同');
 }catch{output.textContent='无法读取预览像素';}
 finally{time.value=old;draw();}
}
function automaticCheck(){
 if(scene?.cubes.length>8000||pts.length>5000){
  el('check').textContent='大型场景 · 需要时点击「检查画面」';
 }else verifyFrames();
}
el('verify').onclick=verifyFrames;
let frame;function tick(ts){if(!playing)return;if(last)time.value=(Number(time.value)+(ts-last)*Number(el('speed').value)/1000)%duration;last=ts;draw();frame=requestAnimationFrame(tick);}
play.onclick=()=>{playing=!playing;play.textContent=playing?'暂停':'播放';last=0;cancelAnimationFrame(frame);if(playing)frame=requestAnimationFrame(tick)};
el('follow').onchange=()=>choose(false);el('motion').onchange=()=>choose(false);el('estimate').onchange=()=>choose(true);sel.onchange=()=>choose(true);view.onchange=()=>choose(false);time.oninput=draw;
for(const id of ['center','actor','drive','layers'])el(id).onchange=()=>choose(false);
for(const [id,n] of [['back',-1],['next',1]])el(id).onclick=()=>{
 if(playing)play.click();
 time.value=Number(time.value)+n/20;draw();
};
// User-supplied reference is decoded locally. The output is an RGB alignment
// aid, not a measure of runtime fidelity. Do not compare different aspect ratios.
function pixelReview(ctx,canvas,image){
 const w=canvas.width,h=canvas.height;
 if(Math.abs(image.naturalWidth/image.naturalHeight-w/h)>.005)throw Error('需要与预览相同比例的参考图（1440 × 700）');
 const temp=document.createElement('canvas');temp.width=w;temp.height=h;
 const q=temp.getContext('2d',{willReadFrequently:true});
 q.drawImage(image,0,0,w,h);
 const ref=q.getImageData(0,0,w,h),actual=ctx.getImageData(0,0,w,h);
 let count=0,mae=0,delta=0;
 for(let i=w*60*4;i<ref.data.length;i+=4){
  if(ref.data[i+3]===0)continue;
  const error=(Math.abs(ref.data[i]-actual.data[i])+Math.abs(ref.data[i+1]-actual.data[i+1])+Math.abs(ref.data[i+2]-actual.data[i+2]))/3;
  count++;mae+=error;if(error>=16)delta++;
  actual.data[i]=Math.min(255,error*4+20);actual.data[i+1]=Math.min(225,error+24);actual.data[i+2]=42;
 }
 if(!count)throw Error('参考区域透明');
 ctx.putImageData(actual,0,0);
 return 'RGB 平均差 '+(mae/count).toFixed(2)+' / 255 · 差值 ≥16 占比 '+(100*delta/count).toFixed(2)+'%';
}
let reference=null;
function stopPlayback(){if(playing)play.click();}
el('saveModel').onclick=()=>{
 stopPlayback();const info=el('modelStatus');
 try{
  const copy=previewModel(scene,clip,{drive:!!clip.driven&&el('drive').checked,layers:el('layers').checked,skin:scene.skin});
  const summary=copy.ysm_numeric_preview;
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(copy)],{type:'application/json'}));
  a.href=url;a.download=(summary.drive?'drive-estimate-':'preview-')+clip.label.replace(/[^a-zA-Z0-9_\u3400-\u9fff-]/g,'_').slice(0,60)+'.bbmodel';
  try{a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),30000);}
  info.textContent=(summary.drive?'驱动估算副本 · ':'数值副本 · ')+summary.keys+' 关键帧 · 采样曲线 '+summary.baked+' · 前置隐藏 '+summary.hidden+' · 未解析 '+summary.unresolved+' · 跳过驱动 '+summary.skippedDrive;
 }catch(e){info.textContent=e.message;}
};
el('snap').onclick=()=>{
 stopPlayback();draw();
 const a=document.createElement('a');a.href=ctx.canvas.toDataURL('image/png');a.download='ysm-'+time.value+'.png';a.click();
};
el('photo').onchange=async()=>{
 const f=el('photo').files[0];reference=null;if(!f)return;
 const output=el('diffResult');
 if(f.size>12582912||!['image/png','image/jpeg'].includes(f.type)){output.textContent='请选择不超过 12 MiB 的 PNG 或 JPEG';return;}
 const reader=new FileReader();
 reader.onload=async()=>{
  try{
   const img=new Image();img.src=reader.result;await img.decode();
   if(f!==el('photo').files[0])return;
   reference=img;output.textContent='参考已载入 · 请固定相机和时间';
  }catch{output.textContent='无法解码图片';}
 };
 reader.readAsDataURL(f);
};
el('diff').onclick=()=>{
 stopPlayback();draw();
 const out=el('diffResult');
 try{
  if(!reference)throw Error('请先选择参考图');
  out.textContent='t='+time.value+'s · '+pixelReview(ctx,ctx.canvas,reference);
 }catch(e){out.textContent=e.message;}
};
el('restore').onclick=()=>{draw();el('diffResult').textContent='';};
choose(true);if(jumpCue)showCue(0,true);automaticCheck();
</script></html>`;
}
