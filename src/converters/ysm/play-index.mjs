// Offline directory. No paths, code or expressions from a model are ever
// evaluated. All source labels are text nodes; links target only FX.html.
export function playbackPage(index){
 const data=JSON.stringify(index).replaceAll('<','\\u003c');
 return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>动作目录 · Blockbench</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#202d37;background:#f4f6f6;font:15px/1.6 "Segoe UI","Microsoft YaHei",sans-serif}
main{max-width:1120px;margin:auto;padding:44px 24px}header{border-top:4px solid #127364;padding-top:20px}
small{font-size:12px;letter-spacing:.1em;font-weight:700;color:#136455}h1{font-size:32px;line-height:1.2;margin:.4em 0}
p{margin:.5em 0;color:#4d5c65}strong,code{font-family:Consolas,monospace}code{font-size:14px;color:#144a61}
nav{display:flex;gap:12px;margin:26px 0 12px;flex-wrap:wrap}input,select{color:#213642;border:1px solid #bfcecd;border-radius:7px;background:white;font:inherit;min-width:0;padding:9px 12px}
input{flex:1 1 280px}input:focus,select:focus,a:focus{outline:3px solid #269b8f;outline-offset:2px}
output{font-size:14px;color:#56676b}table{width:100%;border-collapse:collapse;margin:10px 0 20px;background:white;border-radius:9px;overflow:hidden}
td,th{text-align:left;padding:14px;border-bottom:1px solid #e3e9e8;overflow-wrap:anywhere}th{background:#e0eae8;color:#365858;font-size:13px}
td:first-child{width:30%;max-width:320px}td:nth-child(2){width:23%}td:last-child{white-space:nowrap}
em{font-style:normal;font-weight:600;display:block;color:#116b57}em.none{color:#935216}
span{display:block;font-size:13px;color:#596672}a{display:block;color:#046059;text-underline-offset:4px;font-weight:600}
footer{padding:12px 0 36px;border-top:1px solid #d4e0de}button{font:inherit;border:0;background:#17675b;color:white;border-radius:5px;padding:6px 14px;margin-right:8px;cursor:pointer}button:disabled{opacity:.4;cursor:auto}
@media(max-width:680px){main{padding:24px 14px}nav{gap:8px}input{flex-basis:100%}select{flex:1}thead{display:none}table,tbody,tr,td{display:block}
tr{border-bottom:1px solid #c8d7d5;padding:12px}td:first-child,td:nth-child(2),td{width:100%;max-width:100%;padding:3px 0;border:0}h1{font-size:27px}}
</style>
<main><header><small>BLOCKBENCH &nbsp; / &nbsp; YSM &nbsp; · &nbsp; OFFLINE</small>
<h1>动作目录</h1><p id="intro"></p>
<p>在 Blockbench 打开对应的 <b>预览文件</b>，切到「动画」，按动作原名选择并播放。一次只开一卷。</p>
<p>大文件加载较慢，可点「单动作预览」先看效果。只需要这个动作时，在预览页点「保存动作副本」。</p>
<p>仅预览数值轨道，不执行脚本、事件或控制器。原动作均保留在 <strong>OPEN.bbmodel</strong>，编辑请另存。</p></header>
<nav><input id="find" type="search" placeholder="查找动作名、别名或 UUID" aria-label="查找动作">
<select id="status" aria-label="收录状态"><option value="all">全部状态</option><option value="ready">已收录</option><option value="partial">部分轨道</option><option value="linked">时间轴联动</option><option value="signal">变量写入</option><option value="auto">已生成 DRIVE</option><option value="drive">可估算驱动</option><option value="events">含事件</option><option value="skip">无数值分卷</option></select>
<select id="file" aria-label="选择预览卷"><option value="">全部分卷</option></select></nav>
<output id="count" aria-live="polite"></output>
<table><thead><tr><th>动作原名 / 别名</th><th>预览文件</th><th>轨道与事件</th><th>离线查看</th></tr></thead><tbody></tbody></table>
<button id="prev">上一页</button><button id="next">下一页</button>
<footer><p>「部分轨道」表示有无法求值或需要外部驱动的通道。「驱动估算」使用示例、模型初值或自定义输入。「查看联动」在原动作上叠加部件开关，估算另存 DRIVE.bbmodel，不改 PLAY 分卷。「事件定位」只查时间和类型，原记录见 <strong>events.json</strong>。</p>
<p>分卷索引 <strong>play-index.json</strong> 按原始顺序记录 UUID。预览不代表游戏运行效果。</p></footer></main>
<script>
'use strict';
const data=${data};
const el=id=>document.getElementById(id),list=document.querySelector('tbody'),size=60;
const why={empty:'没有关键帧',events:'仅时间线或事件，没有骨骼轨道',runtime:'需要运行时变量或赋值',drive:'仅外部驱动',unsupported:'不支持的骨骼或曲线',geometry:'没有可预览的几何体','scene-limit':'场景超过上限','channel-limit':'轨道超过上限','clip-limit':'超过场景动作上限',oversize:'单动作超限或数值异常',budget:'超过分卷容量'};
const pages=new Map(data.volumes.map(v=>[v.file,v]));
const ready=data.clips.filter(c=>c.file).length;
el('intro').textContent='主模型共 '+data.clips.length+' 个动作 · '+ready+' 个含数值预览 · '+data.volumes.length+' 卷 · '+(data.clips.length-ready)+' 个无数值分卷'+(data.drive?' · DRIVE 另存 '+data.drive.clips+' 个（含联动副本）':'');
for(const v of data.volumes)el('file').add(new Option(v.file+' ('+v.clips+')',v.file));
const byId=new Map(data.clips.map(c=>[c.uuid,c]));
const writers=new Map();
for(const c of data.clips)if(c.file)for(const id of c.layers??[]){
 if(!writers.has(id))writers.set(id,[]);
 writers.get(id).push(c);
}
const part=c=>c.unresolved||c.skippedDrive;
const canDrive=c=>c.skippedDrive>0&&(c.file||c.reason==='drive');
function match(c,mode){
 if(mode==='events')return c.events>0;
 if(mode==='linked')return !!c.linkedScales;
 if(mode==='signal')return !!c.signal;
 if(mode==='auto')return !!c.estimateKeys;
 if(mode==='drive')return canDrive(c);
 if(mode==='skip')return !c.file;
 return mode==='all'||c.file&&(mode==='ready'||part(c));
}
function node(p,tag,text){const n=document.createElement(tag);n.textContent=text;p.append(n);return n;}
let page=0;
function draw(){
 const q=el('find').value.trim().toLowerCase(),mode=el('status').value,f=el('file').value;
 const rows=data.clips.filter(c=>(!f||c.file===f)&&match(c,mode)&&
  [c.name,c.uuid,c.title].some(v=>v&&v.toLowerCase().includes(q)));
 list.replaceChildren();const start=page*size;
 for(const c of rows.slice(start,start+size)){
  const tr=list.insertRow(),name=tr.insertCell(),path=tr.insertCell(),state=tr.insertCell(),view=tr.insertCell();
  node(name,'b',c.name).title=c.uuid;
  node(name,'span','#'+(c.index+1)+(c.title?' · '+c.title:''));
  node(path,'code',c.file??(c.estimateKeys?'DRIVE.bbmodel':'OPEN.bbmodel'));
  if(c.file&&c.estimateKeys)node(path,'code',' + DRIVE.bbmodel');
  const v=pages.get(c.file);
  if(v){
   const mb=v.bytes/1048576;
   node(path,'span',(mb<.1?'< 0.1':mb.toFixed(1))+' MiB'+(mb>=30||v.keys>=100000?' · 大文件':''));
  }
  const status=node(state,'em',c.file?(part(c)?'部分轨道':'数值轨道'):'无数值分卷');
  if(c.estimateKeys){status.textContent=c.linkedScales?'原轨道 + 联动估算':'驱动估算';node(state,'span',c.estimateKeys+' 关键帧 · 不代表原作');}
  else if(!c.file){status.className='none';node(state,'span',c.signal?'变量写入，不作为骨骼动作播放':why[c.reason]);}
  if(c.linkedScales)node(state,'span',c.linkedScales+' 个部件开关 · '+c.layers.map(id=>byId.get(id)?.name).join(' / '));
  if(c.file)node(state,'span',c.keys+' 关键帧'+(c.unresolved?' · 未解析 '+c.unresolved:'')+(c.skippedDrive?' · 跳过驱动 '+c.skippedDrive:''));
  if(c.events)node(state,'span',c.events+' 个事件（不播放）');
  const link='FX.html#clip='+encodeURIComponent(c.uuid);
  if(c.file)node(view,'a','单动作预览 ↗').href=link;
  if(canDrive(c))node(view,'a',c.linkedScales?'查看联动 ↗':'驱动估算 ↗').href=link+'&drive=1';
  if(c.events)node(view,'a','事件定位 ↗').href=link+'&cue=1';
  const related=writers.get(c.uuid)??[];
  if(related.length)node(state,'span','读取开关 · 见 '+related.length+' 个联动动作');
  for(const w of related.slice(0,4))node(view,'a',w.name+' ↗').href='FX.html#clip='+encodeURIComponent(w.uuid)+'&drive=1';
  if(!view.childElementCount)view.textContent='—';
 }
 el('count').textContent=rows.length?'找到 '+rows.length+' 项 · 第 '+(page+1)+' / '+Math.ceil(rows.length/size)+' 页':'未找到匹配动作，试试更短的名字或清空筛选。';
 el('prev').disabled=page===0;el('next').disabled=start+size>=rows.length;
}
function reset(){page=0;draw();}
el('find').oninput=reset;el('status').onchange=el('file').onchange=reset;
for(const [key,d] of [['prev',-1],['next',1]])el(key).onclick=()=>{page+=d;draw();el('find').focus();};
draw();
</script></html>`;
}
