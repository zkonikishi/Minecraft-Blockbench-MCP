import {cameraPose} from '../relay/scene-director.mjs';
export {cameraPose};

function player(s,story,pose){
  const $=id=>document.getElementById(id);
  const el=(name,text)=>{const n=document.createElement(name);n.textContent=text;return n;};
  const stage=$('plot'),ctx=stage.getContext('2d');
  const path=s.points.flatMap((p,i)=>s.points[i+1]?Array.from({length:40},(_,j)=>pose(s,p.tick+p.hold*j/40).position):[p.position]);
  const actors=(s.actors??[]).map(a=>({...a,pos:a.position.map((v,i)=>v+s.origin[i])}));
  const corners=[...path,...actors.map(a=>a.pos),...(s.world==='~'?[[0,0,0]]:[])];
  const xs=corners.map(x=>x[0]),zs=corners.map(x=>x[2]),minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
  const scale=Math.min(750/Math.max(.5,maxX-minX),370/Math.max(.5,maxZ-minZ));
  const xy=p=>[435+(p[0]-(minX+maxX)/2)*scale,240+(p[2]-(minZ+maxZ)/2)*scale];
  const dot=(p,r,color)=>{ctx.fillStyle=color;ctx.beginPath();ctx.arc(...xy(p),r,0,Math.PI*2);ctx.fill();};
  const events=[...s.tracks,...s.callbacks.map(c=>({...c,kind:'callback'}))].sort((a,b)=>a.tick-b.tick);
  const label={dialogue:'对白',skill:'技能',clip:'动作',sound:'声音',callback:'模型回调'};
  const rows=events.map(c=>{
    const b=el('button',(c.tick/20).toFixed(2)+'s  '+(c.actor?c.actor+' · ':'')+label[c.kind]+' / '+(c.text??c.skill??c.clip??c.sound));
    b.onclick=()=>seek(c.tick);$('events').append(b);return b;
  });
  function branch(id){
    const n=story.nodes.find(n=>n.entry===id),q=$('choices');
    q.replaceChildren(el('strong',n.text),el('small',[n.entry,n.quest].filter(Boolean).join(' · ')));
    for(const c of n.choices){const b=el('button',c.label);b.onclick=()=>branch(c.to);q.append(b);}
    if(!n.choices.length){const b=el('button','返回选择');b.onclick=()=>branch(story.start);q.append(b);}
  }
  let tick=0,animation=0;
  function draw(t){
    tick=Math.min(s.duration,t);$('slider').value=tick;
    const now=pose(s,tick);
    ctx.clearRect(0,0,870,480);ctx.font='18px sans-serif';ctx.lineWidth=3;ctx.strokeStyle='#78ada9';
    ctx.beginPath();
    for(const p of path)ctx.lineTo(...xy(p));ctx.stroke();
    s.points.forEach((p,i)=>{
      const [x,y]=xy(p.position);dot(p.position,7,'#ccede8');ctx.fillText(String(i+1),x+13,y-10);
    });
    if(!actors.length&&s.world==='~'){dot([0,0,0],9,'#9aacff');const [x,y]=xy([0,0,0]);ctx.fillText('演员原点',x+16,y+5);}
    actors.forEach((a,i)=>{
      const active=events.find(c=>c.actor===a.id&&c.kind==='clip'&&c.tick<=tick&&tick<c.end);
      const [x,y]=xy(a.pos),color=['#91b7ff','#fa9382','#abe88c','#d7a6ff'][i%4];
      dot(a.pos,active?12:7,color);
      ctx.save();ctx.fillStyle=color;ctx.textAlign=x>435?'right':'left';
      ctx.fillText(a.id+(active?' / '+active.clip:''),x+(x>435?-15:15),y-12);ctx.restore();
    });
    const [cx,cy]=xy(now.position);
    ctx.save();ctx.translate(cx,cy);ctx.rotate(now.yaw*Math.PI/180);
    ctx.fillStyle='#ffba5244';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-29,52);ctx.lineTo(29,52);ctx.fill();ctx.restore();
    dot(now.position,10,'#ffbe64');
    $('clock').textContent=(tick/20).toFixed(2)+' / '+(s.duration/20).toFixed(2)+' s';
    $('coord').textContent='XYZ  '+now.position.map(v=>v.toFixed(2)).join('  ·  ')+'   /   Yaw '+now.yaw.toFixed(1)+'°   Pitch '+now.pitch.toFixed(1)+'°';
    const i=events.findLastIndex(c=>c.tick<=tick);
    rows.forEach((b,j)=>b.className=(events[j].tick===events[i]?.tick||(events[j].kind==='clip'&&events[j].tick<=tick&&events[j].end>tick))?'highlight':'');
    const speech=events.findLast(c=>c.kind==='dialogue'&&c.tick<=tick&&tick<(c.end??(c.tick+60)));
    $('subtitle').textContent=speech?[speech.title,speech.text].filter(Boolean).join(' · '):'';
    if(story&&tick===s.duration){if(!$('choices').hasChildNodes())branch(story.start);}
    else $('choices').replaceChildren();
  }
  function stop(){cancelAnimationFrame(animation);animation=0;$('play').textContent='播放';}
  function seek(t){stop();draw(t);}
  $('play').onclick=()=>{
    if(animation)return stop();
    if(tick>=s.duration)draw(0);
    const start=performance.now()-tick*50;
    function play(ms){draw(Math.max(0,(ms-start)/50));if(tick<s.duration)animation=requestAnimationFrame(play);else stop();}
    $('play').textContent='暂停';animation=requestAnimationFrame(play);
  };
  $('slider').max=s.duration;$('slider').oninput=e=>seek(Number(e.target.value));
  $('end').onclick=()=>seek(s.duration);
  $('name').textContent=s.id+'  /  '+s.owner;
  $('meta').textContent=s.model+'  ·  '+s.points.length+' 个关键帧  ·  '+s.duration+' ticks';
  draw(0);
}

// Keep the payload as data, not markup. No media, online resources or raw skill script.
export function previewHTML(scene){
  const data=JSON.parse(scene.files['review/timeline.json']);
  const plan=scene.files['review/typewriter.plan.json'];
  const serialize=v=>JSON.stringify(v??null).replaceAll('<','\\u003c');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline';base-uri 'none';form-action 'none'">
<title>分镜预览 · Blockbench MCP</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0f161e;color:#e9eded;font:16px system-ui,sans-serif}main{max-width:1180px;margin:auto;padding:4vw 3vw}
header,nav{display:flex;align-items:center;gap:18px;flex-wrap:wrap}header{justify-content:space-between}h1{font-size:clamp(21px,3vw,34px);margin:10px 0;color:#fff}h2{font-size:17px}
small,#coord{font-size:14px;color:#a1b7c7;display:block}#clock{color:#ffbf67;font:22px monospace}
article{margin:26px 0;display:grid;grid-template-columns:2.2fr 1fr;gap:24px}aside,section{min-width:0}section,aside{background:#17232f;border:1px solid #2b3a49;border-radius:16px;padding:18px}canvas{width:100%;display:block;background:linear-gradient(#273746 1px,transparent 1px),linear-gradient(90deg,#273746 1px,transparent 1px);background-size:28px 28px;border-radius:8px}
#subtitle{min-height:36px;text-align:center;color:#ffe8c7;padding:10px 0}#coord{padding:12px 0;font:13px monospace;line-height:1.7}button{border:0;border-radius:8px;font:inherit;padding:11px 15px;color:#dcf1f1;background:#273949;cursor:pointer;text-align:left;overflow-wrap:anywhere}
button:hover,.highlight{background:#315853;color:#bdfcec}#play{background:#85dcc3;color:#102a25}input{flex:1;min-width:90px;accent-color:#ffbf67}
#events,#choices{display:grid;gap:10px}#events{max-height:300px;overflow:auto}#choices{margin-top:22px}strong{color:#ffd08d}
@media(max-width:780px){article{grid-template-columns:1fr}nav{gap:6px}button{font-size:14px}main{padding:18px}}
</style><main><header><div><small>BLOCKBENCH MCP　/　分镜预览</small><h1 id="name"></h1><small id="meta"></small></div><output id="clock"></output></header>
<article><section><canvas id="plot" width="870" height="480"></canvas><div id="subtitle"></div><div id="coord"></div><nav><button id="play">播放</button><input aria-label="时间" type="range" id="slider" min="0" step="1"><button id="end">片尾</button></nav></section>
<aside><h2>事件时间轴</h2><div id="events"></div><div id="choices"></div></aside></article>
<small>俯视运镜示意 · 金色为镜头朝向。彩色圆点为演员，放大表示动作正在播放。点击事件可定位，片尾可试选已编排的分支。此页不播放声音、不执行指令、不连接游戏。</small></main>
<script>const cameraPose=${cameraPose.toString()};(${player.toString()})(${serialize(data)},${serialize(plan&&JSON.parse(plan).story)},cameraPose)</script></html>\n`;
}
