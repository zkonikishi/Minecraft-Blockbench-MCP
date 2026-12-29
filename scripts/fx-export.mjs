import {mkdir,readFile,writeFile,stat} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {validateHandoff} from '../relay/server-tools.mjs';
import {bake,fxSummary} from '../relay/skill-effects.mjs';
import {loadScene} from './scene-export.mjs';

function mount(r,last){
  const $=id=>document.getElementById(id),canvas=$('plane'),c=canvas.getContext('2d');
  const colors={end_rod:'#ffde99',soul_fire_flame:'#79e9ed',flame:'#ff854e',crit:'#ff9baf',cloud:'#dae7ff',enchant:'#c59dff'};
  const kinds=['ring','arc','helix','burst','bolt','ribbon','lotus','comet'];
  let t=r.tick,index=0,playing=false,frames;
  $('clock').max=last;
  const modes=['iso','front','top'];
  let view='iso',solo=false,previous=performance.now();
  const path=(pts,ink,w=1)=>{
    c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.strokeStyle=ink;c.lineWidth=w;c.stroke();
  };
  function draw(){
    $('clock').value=t;$('time').textContent=t+' / '+last+' t';
    const bg=c.createRadialGradient(388,250,12,388,250,456);
    bg.addColorStop(0,'#142f3a');bg.addColorStop(.7,'#0b1725');bg.addColorStop(1,'#080f1c');
    c.fillStyle=bg;c.fillRect(0,0,760,530);
    const project=(x,y,z)=>view==='top'?[x,z]:view==='front'?[x,-y]:[(x-z)*.78,(x+z)*.36-y*.86];
    const all=(frames?.timeline??[]).flatMap(row=>row.points.map(p=>project(p.x,p.y,p.z)));
    const ys=[0,view==='top'?0:-1.9,...all.map(p=>p[1])];
    const min=Math.min(...ys)-.45,max=Math.max(...ys)+.45;
    const scale=Math.min(124,438/(max-min),325/Math.max(1,...all.map(p=>Math.abs(p[0]))));
    const point=(x,y,z)=>{const [u,v]=project(x,y,z);return [380+u*scale,268+(v-(min+max)/2)*scale]};
    const base=point(0,0,0),head=point(0,1.8,0);
    c.save();
    for(let n=-16;n<=16;n++){
      const ink=n?'#263d4a77':'#4a788955';
      if(view==='front'){
        path([point(n,-12,0),point(n,12,0)],ink);
        path([point(-12,n,0),point(12,n,0)],ink);
      }else{
        path([point(-16,0,n),point(16,0,n)],ink);
        path([point(n,0,-16),point(n,0,16)],ink);
      }
    }
    if(view!=='front'){
      c.setLineDash([3,6]);
      for(const r of [1,2])path(Array.from({length:97},(_,j)=>point(r*Math.cos(j*Math.PI/48),0,r*Math.sin(j*Math.PI/48))),'#5b9a9b85');
      c.setLineDash([]);
    }
    const h=base[1]-head[1];
    c.fillStyle='#41647080';c.strokeStyle='#70a1a87d';
    const box=(x,y,w,h)=>{c.fillRect(x,y,w,h);c.strokeRect(x,y,w,h)};
    if(view!=='top'){
      box(380-h*.115,head[1],h*.23,h*.22);
      box(380-h*.15,head[1]+h*.235,h*.3,h*.38);
      for(const sign of [-1,1]){
        box(380+sign*h*.21-h*.045,head[1]+h*.235,h*.09,h*.37);
        box(380+sign*h*.079-h*.069,head[1]+h*.63,h*.138,h*.37);
      }
      c.fillStyle='#9cc4c6';c.fillRect(380-h*.086,head[1]+h*.093,h*.172,h*.021);
    }else box(380-scale*.23,base[1]-scale*.23,scale*.46,scale*.46);
    let current=0;
    const dots=[];
    for(const row of frames?.timeline??[]){
      const age=t-row.tick;if(age<0||age>7)continue;
      for(const p of row.points)if(!solo||p.id===r.layers[index].id){
        dots.push({...p,age});if(!age)current++;
      }
    }
    c.globalCompositeOperation='lighter';
    for(const p of dots){
      const [x,y]=point(p.x,p.y,p.z),col=colors[p.particle],a=(8-p.age)/8;
      const radius=(.55+a*.5)*Math.min(29,5+scale*.19);
      const halo=c.createRadialGradient(x,y,0,x,y,radius);
      halo.addColorStop(0,col+'ba');halo.addColorStop(.26,col+'55');halo.addColorStop(1,col+'00');
      c.globalAlpha=a;c.fillStyle=halo;c.fillRect(x-radius,y-radius,radius*2,radius*2);
      c.fillStyle=col;c.beginPath();c.arc(x,y,1.2+a*2.25,0,Math.PI*2);c.fill();
      if(p.age<3&&p.particle==='end_rod'){
        const k=11*a;
        path([[x,y-k],[x,y+k]],col,1.55);path([[x-k*.57,y],[x+k*.57,y]],col);
      }
    }
    c.restore();
    c.fillStyle='#adc4cb';c.font='14px system-ui';
    c.fillText('1 格 / 网格　·　1.8 格参照',20,31);
    c.fillText('本刻 '+current+' 点',650,31);
    // Scrubbing and the bottom histogram share the exact baked callback clock.
    const unit=712/(last+1);
    for(const row of frames?.timeline??[]){
      let y=510;
      for(const layer of r.layers){
        if(solo&&layer!==r.layers[index])continue;
        const n=row.points.filter(p=>p.id===layer.id).length;
        const bar=n*25/frames.peak;
        c.fillStyle=colors[layer.particle];c.globalAlpha=t===row.tick?1:.52;
        c.fillRect(24+row.tick*unit,y-bar,Math.max(.5,unit-2),bar);y-=bar;
      }
    }
    c.globalAlpha=1;path([[24+(t+.5)*unit,478],[24+(t+.5)*unit,515]],'#fff',1.5);
  }
  function update(){
    try{
      frames=bake(r,last);
      $('status').textContent=frames.points+' particles · peak '+frames.peak+'/tick';
    }catch(e){frames=null;$('status').textContent=e.message}
    $('json').disabled=$('yaml').disabled=!frames;draw();
  }
  function refresh(){
    const l=r.layers[index],list=$('list');list.replaceChildren();
    r.layers.forEach((item,i)=>list.add(new Option(item.id,i)));list.value=index;
    $('fields').replaceChildren();
    for(const k of Object.keys(l)){
      if(k==='id'||(k==='petals'&&l.shape!=='lotus'))continue;
      const label=document.createElement('label');label.textContent=({shape:'形状',particle:'粒子',start:'起始刻',end:'结束刻',every:'间隔',count:'点数',radius:'半径',height:'高度',rise:'升降',turns:'转数',angle:'方位角',enabled:'显示',easing:'缓动',spread:'展开量',petals:'花瓣数',tilt:'倾角 °'})[k]??k;label.dataset.key=k;
      const opts=k==='particle'?Object.keys(colors):k==='shape'?kinds:k==='easing'?['linear','smooth','out']:null;
      const input=document.createElement(opts?'select':'input');
      if(opts)opts.forEach(v=>input.add(new Option(v,v)));
      else if(k==='enabled'){input.type='checkbox';input.checked=l[k]}
      else{
        const [lo,hi,step]=({petals:[2,12,1],tilt:[-90,90,.1],every:[1,100,1],count:[1,32,1],spread:[0,1,.01],radius:[0,12,.01],height:[-8,8,.01],rise:[-8,8,.01],turns:[-8,8,.01],angle:[-360,360,.1]})[k]??[0,1200,1];
        Object.assign(input,{type:'number',min:lo,max:hi,step,required:true});
      }
      input.value=l[k];
      input.onchange=()=>{
        if(!input.checkValidity()){input.value=l[k];return}
        l[k]=opts?input.value:k==='enabled'?input.checked:input.valueAsNumber;k==='shape'?refresh():update();
      };
      label.append(input);$('fields').append(label);
    }
    update();
  }
  $('list').onchange=e=>{index=+e.target.value;refresh()};
  $('add').onclick=()=>{
    if(r.layers.length>=12)return;
    let n=1;while(r.layers.some(x=>x.id==='layer_'+n))n++;
    index=r.layers.push({...r.layers[index],id:'layer_'+n})-1;refresh();
  };
  $('remove').onclick=()=>{if(r.layers.length>1){r.layers.splice(index,1);index=0;refresh()}};
  $('clock').oninput=e=>{play(false);t=+e.target.value;draw()};
  const play=on=>{playing=on;previous=performance.now();$('play').textContent=on?'暂停':'播放'};
  $('play').onclick=()=>play(!playing);
  $('solo').onclick=()=>{solo=!solo;$('solo').setAttribute('aria-pressed',String(solo));draw()};
  for(const mode of modes)$('v_'+mode).onclick=()=>{
    view=mode;
    for(const id of modes)$('v_'+id).setAttribute('aria-pressed',String(view===id));
    draw();
  };
  function step(now){
    const speed=+$('speed').value;
    if(playing){
      const n=Math.floor((now-previous)*speed/50);
      if(n>=1){previous+=n*50/speed;t=(t+n)%(last+1);draw()}
    }
    requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
  function download(ext,data){
    const a=document.createElement('a');a.download=r.id+'.'+ext;a.href=URL.createObjectURL(new Blob([data],{type:'text/plain'}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }
  $('yaml').onclick=()=>download('yml',frames.yaml);
  $('json').onclick=()=>download('json',JSON.stringify(r,null,2));
  refresh();if(frames){t=frames.timeline[Math.floor(frames.timeline.length/2)].tick;draw()}
}
export function fxHTML({recipe,last}){
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>FX / ${recipe.id}</title><style>
body{max-width:1140px;margin:2.6vh auto;background:#0b111c;color:#e2ecf6;font:16px system-ui;padding:0 20px}
main{display:grid;grid-template-columns:minmax(0,2.25fr) minmax(320px,1fr);gap:24px}canvas{width:100%;border-radius:12px}small,output{color:#93dbd0}h2{font-weight:500}
label,nav{display:flex;justify-content:space-between;align-items:center;gap:6px;margin:6px 0}nav input{flex:1;min-width:0}
button,input,select{min-width:0;background:#192739;color:#fff;border:1px solid #425167;border-radius:6px;padding:6px 10px;font:inherit}button{cursor:pointer}button:hover{background:#116b71}button:disabled{opacity:.35}
nav.modes{justify-content:flex-start}#solo{margin-left:auto}button[aria-pressed=true],#play,#yaml{background:#14585a;border-color:#4caaa2;color:#eafff9}
:focus-visible{outline:2px solid #f4d490}input{accent-color:#66d6cf}#fields{display:grid;gap:7px 15px;grid-template-columns:1fr 1fr}
#fields label{margin:0;font-size:14px;color:#b5c8d4}#fields label:is([data-key=particle],[data-key=shape],[data-key=easing],[data-key=enabled]){grid-column:1/-1}
#fields label[data-key=enabled]{justify-content:flex-start}#fields input[type=checkbox]{width:auto}
#fields label :is(input,select){min-width:0;padding:7px 4px}
label :is(input,select){width:56%;box-sizing:border-box}select#list{flex:1} @media(max-width:760px){main{display:block}}</style>
<small>BLOCKBENCH MCP　/　SKILL FX　·　20 TPS</small><h2>${recipe.id}　·　${recipe.model} / ${recipe.clip}　+ ${recipe.tick} t</h2>
<main><section><nav class="modes"><button id=v_iso aria-pressed=true>立体</button><button id=v_front aria-pressed=false>正面</button><button id=v_top aria-pressed=false>俯视</button><button id=solo aria-pressed=false>只看当前层</button></nav><canvas width=760 height=530 id=plane></canvas><nav><button id=play>播放</button><select id=speed aria-label="速度"><option value=".25">¼×</option><option value=".5">½×</option><option value="1" selected>1×</option></select><input type=range min=0 aria-label="时间轴" id=clock><output id=time></output></nav>
<p id=status></p><small>施法者相对坐标 · 图层时间相对回调 · 余迹仅辅助观察，不模拟客户端粒子物理或声音。</small></section>
<aside><nav><select id=list aria-label="图层"></select><button id=add>复制</button><button id=remove>删除</button></nav><div id=fields></div><nav><button id=json>保存配方</button><button id=yaml>导出 YML</button></nav></aside></main>
<script>${bake.toString()};(${mount.toString()})(${JSON.stringify(recipe).replaceAll('<','\\u003c')},${last})</script></html>`;
}
export async function fxExport(o){
  if(!o.recipe||!o.out||!o.manifest||basename(o.manifest)!=='handoff.json')throw Error('Expected --recipe --manifest --out');
  const manifest=await loadScene(o.manifest),fx=await loadScene(o.recipe),filesBase64={};
  for(const key of ['bettermodel','modelengine']){
    const f=join(dirname(o.manifest),key+'.bbmodel');
    if((await stat(f)).size>48*1024*1024)throw Error('Model too large');
    filesBase64[key]=(await readFile(f)).toString('base64');
  }
  const result=validateHandoff({manifest,filesBase64,fx});
  if(!result.ok)throw Error(result.issues.join('; '));
  const f=result.fx;await mkdir(o.out);
  for(const [file,data] of Object.entries({'editor.html':fxHTML(f),'recipe.json':JSON.stringify(f.recipe,null,2),
    'timeline.json':JSON.stringify(f.timeline),[f.recipe.id+'.yml']:f.yaml})){
    const path=join(o.out,file);await writeFile(path,data,{flag:'wx'});
    if(await readFile(path,'utf8')!==data)throw Error('FX readback differs');
  }
  return fxSummary(f);
}
