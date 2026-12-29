import { createRuntime } from './runtime.js';
import { type ToolRegistry, errorResult } from './registry.js';
import { VERSION, PROTOCOL_VERSION } from './version.js';
const G=globalThis as any;
const ID='minecraft_blockbench_mcp';
// Desktop may evaluate a file twice when its delayed plugin catalogue finishes
// loading. Reuse only this exact active build; a real upgrade still drains it.
declare const __MCP_BUILD__:string;
const buildId=typeof __MCP_BUILD__==='string'?__MCP_BUILD__:VERSION;
const previous=G[`${ID}_cleanup`];
const existing=previous?.reuse?.(buildId);
const previousDrain=existing?undefined:previous?.();
let socket:WebSocket|null=null;
let runtime:ToolRegistry|null=null;
let draining:Promise<void>=Promise.resolve(previousDrain);
let generation=0;
let loaded=false;
let retry:ReturnType<typeof setTimeout>|null=null;
let retryDelay=500;
let watchdog:ReturnType<typeof setTimeout>|null=null;
function clearWatchdog(){
  if(watchdog!==null){clearTimeout(watchdog);watchdog=null;}
}
function scheduleRetry(){
  if(!loaded||!setting('autoconnect')||retry!==null)return;
  const delay=retryDelay;retryDelay=Math.min(retryDelay*2,4000);
  retry=setTimeout(()=>{retry=null;void connect();},delay);
}
let settingsTimer:ReturnType<typeof setTimeout>|null=null;
// A short-lived, in-memory reply only. Never retain arguments or replay edits.
let receipt:{id:string;wire:string;expires:number;scope:()=>boolean}|null=null;
function forgetReceipt(){receipt=null;}
const activeCalls=new Map<string,AbortController>();
const disposables:{delete:()=>void}[]=[];
const EDITOR_ID=(()=>{try{return G.crypto?.randomUUID?.()??`editor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,12)}`;}catch{return `editor-${Date.now().toString(36)}`;}})();
function projectInfo(){
  const project=G.Project;
  return project?{uuid:project.uuid??null,name:project.name??null,format:G.Format?.id??null}:null;
}
function abortActiveCalls(){for(const controller of activeCalls.values())controller.abort();activeCalls.clear();}
function cleanup(){loaded=false;forgetReceipt();disconnect();for(const item of disposables.splice(0))item.delete();return draining;}
if(!existing)G[`${ID}_cleanup`]=cleanup;
const setting=(key:string)=>G.settings?.[`${ID}_${key}`]?.value;
function message(text:string){G.Blockbench?.showQuickMessage?.(text,4000);}
// Some hosts repeat the settings callback after a manual connect. Compare
// against the active bridge, not against a previous edit or an expired socket.
let matchesActiveSettings:(()=>boolean)|null=null;
function disconnect(){
  clearWatchdog();
  matchesActiveSettings=null;
  if(settingsTimer!==null){clearTimeout(settingsTimer);settingsTimer=null;}
  if(retry!==null){clearTimeout(retry);retry=null;}
  generation++;
  abortActiveCalls();
  if(runtime){runtime.stop();draining=runtime.drain();runtime=null;}
  socket?.close();socket=null;
}
// Settings are often entered after onload. Reconnect once after the settings
// batch settles; do not require a separate Connect action or reload.
function settingsChanged(){
  if(!loaded)return;
  if(socket && socket.readyState<=WebSocket.OPEN && matchesActiveSettings?.())return;
  disconnect();retryDelay=500;
  if(!setting('autoconnect'))return;
  settingsTimer=setTimeout(()=>{settingsTimer=null;if(loaded&&setting('autoconnect'))void connect();},250);
}
async function connect(){
  if(socket?.readyState===WebSocket.OPEN&&matchesActiveSettings?.())return;
  disconnect();const ticket=generation;
  await draining;
  if(!loaded||ticket!==generation)return;
  const token=String(setting('token')||'');
  if(token.length<16||token==='REPLACE_WITH_YOUR_RANDOM_TOKEN'){message('Set your private MCP token in Settings; auto-connect will run when saved.');return;}
  const address=String(setting('relay')||'ws://127.0.0.1:39800/bridge');
  let url:URL;
  try{url=new URL(address);}catch{message('Invalid MCP bridge URL');return;}
  if(!['ws:','wss:'].includes(url.protocol)||url.username||url.password||url.search){message('Use ws://127.0.0.1:39800/bridge or an authenticated local WSS proxy.');return;}
  if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)){message('MCP bridge must be on loopback.');return;}
  try {
    const advanced=setting('advanced')===true, auto=setting('autoconnect');
    const current=createRuntime({desktop:G.isApp===true,advanced});runtime=current;
    const ws=new WebSocket(url);socket=ws;
    matchesActiveSettings=()=>setting('token')===token && setting('relay')===address &&
      (setting('advanced')===true)===advanced && setting('autoconnect')===auto;
    const sameScope=matchesActiveSettings;
    // A half-open loopback connection can otherwise stay OPEN indefinitely.
    // Only the current generation may recycle its transport. Never replay calls.
    let silence=0;
    const arm=(ms:number)=>{
      clearWatchdog();
      watchdog=setTimeout(()=>{
        if(ticket!==generation||socket!==ws||!loaded)return;
        disconnect();
        message('MCP bridge stopped responding; check relay status. Pending edits are not retried.');
        scheduleRetry();
      },ms);
    };
    arm(15000);
    ws.onopen=()=>{if(socket!==ws||ticket!==generation)return;ws.send(JSON.stringify({type:'hello',version:VERSION,buildId,protocol:PROTOCOL_VERSION,editorId:EDITOR_ID,repairReceipts:true,blockbenchVersion:G.Blockbench?.version,token,tools:current.list(),mode:G.isApp?'desktop':'web',project:projectInfo()}));};
    ws.onmessage=async event=>{
      if(ticket!==generation)return;
      let data:any;
      try{data=JSON.parse(String(event.data));}catch{return;}
      if(!data||typeof data!=='object'||Array.isArray(data))return;
      if(data.type==='ready'){
        clearWatchdog();
        if(data.compatible===false||data.status==='version_mismatch'){
          message(`MCP version mismatch: ${data.suggestion||'Update the matching relay and Blockbench plugin.'}`);
          disconnect();return;
        }
        if(typeof __MCP_BUILD__==='string'&&(data.buildId!==buildId||data.version!==VERSION||data.protocol!==PROTOCOL_VERSION)){
          message('MCP build mismatch. Restart the matching relay and reload its plugin.');disconnect();return;
        }
        if(data.compatible===undefined&&data.version&&data.version!==VERSION){
          message('MCP versions differ. Reload the matching plugin and relay.');disconnect();return;
        }
        if(receipt){
          if(receipt.expires>Date.now()&&receipt.scope()&&data.repairReceipts===true&&ws.readyState===WebSocket.OPEN)
            ws.send(receipt.wire);
          else forgetReceipt();
        }
        const interval=Number(data.heartbeatIntervalMs),timeout=Number(data.pongTimeoutMs);
        if(interval>0&&timeout>0&&Number.isFinite(interval+timeout)){
          silence=Math.max(15000,Math.min(2400000,3*interval+2*timeout));
          arm(silence);
        }
        retryDelay=500;message('Minecraft Blockbench MCP connected');return;}
      // Answer responsiveness probes immediately from the editor event loop.
      // A blocked main thread cannot send this pong; the relay then marks the
      // editor unresponsive instead of pretending a queued call is still live.
      if(data.type==='repair_ack'&&data.id===receipt?.id){forgetReceipt();return;}
      if(data.type==='ping'){
        if(silence)arm(silence);
        if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'pong',nonce:data.nonce,sentAt:data.sentAt,project:projectInfo(),busy:activeCalls.size}));
        return;
      }
      if(data.type==='cancel'&&typeof data.id==='string'){
        activeCalls.get(data.id)?.abort();return;
      }
      if(data.type!=='call'||typeof data.id!=='string'||typeof data.name!=='string')return;
      const controller=new AbortController();activeCalls.set(data.id,controller);
      // Relay and plugin share the loopback host clock. A delayed cancel
      // frame alone cannot prevent stale work after a blocked main thread.
      const deadlineAt=Number.isSafeInteger(data.deadlineAt)?data.deadlineAt:undefined;
      const result=await current.call(data.name,data.arguments,{signal:controller.signal,deadlineAt}).catch(errorResult);
      activeCalls.delete(data.id);
      // Late results of a cancelled synchronous handler still clean up the
      // relay's unknown-outcome lock; the relay itself never auto-retries it.
      const wire=JSON.stringify({type:'result',id:data.id,result});
      if(loaded&&ticket===generation&&data.name==='mc2_model_repair'&&data.arguments?.commit===true&&
         !result.isError&&wire.length<=65536&&sameScope()){
        receipt={id:data.id,wire,scope:sameScope,expires:Date.now()+6000};
        const id=data.id;
        setTimeout(()=>{if(receipt?.id===id)forgetReceipt();},6100);
      }
      if(ws.readyState===WebSocket.OPEN)ws.send(wire);
    };
    ws.onerror=()=>message('MCP connection failed. Check the relay, token and browser local-network permission.');
    ws.onclose=event=>{
      current.stop();
      if(socket!==ws||ticket!==generation)return;
      clearWatchdog();abortActiveCalls();
      socket=null;matchesActiveSettings=null;
      const rejected=event.code===1008||event.code===4001||event.code===1013;
      if(rejected)forgetReceipt();
      message(rejected?'MCP connection rejected. Check the token, compatibility or editor admission; saving corrected settings reconnects automatically.':'Minecraft Blockbench MCP disconnected; auto-connect will retry if enabled.');
      // Policy/authentication rejection includes another editor owning the relay.
      // Do not compete with it or retry an invalid credential indefinitely.
      if(!rejected)scheduleRetry();
    };
  }catch(e){message(`MCP startup failed: ${e instanceof Error?e.message:String(e)}`);disconnect();}
}
const definition={
  title:'Minecraft Blockbench MCP',author:'zkonikishi; Jason J. Gardner; SwagRee; sosadly',
  description:'Unified Minecraft creature authoring for BetterModel and ModelEngine. Desktop and Web.',
  icon:'smart_toy',version:VERSION,variant:'both',min_version:'5.1.0',
  onload(){
    if(loaded)return;
    loaded=true;
    const locale=String(G.settings?.language?.value ?? G.navigator?.language ?? 'en').toLowerCase().split(/[-_]/)[0];
    const label=(en:string,zh:string,ja:string)=>locale==='zh'?zh:locale==='ja'?ja:en;
    for(const [key,options] of Object.entries({
      relay:{value:'ws://127.0.0.1:39800/bridge',type:'text',name:label('Minecraft MCP bridge URL','Minecraft MCP 桥接地址','Minecraft MCP 接続先'),description:'Local relay address. Automatically reconnects when auto connect is enabled.'},
      token:{value:'',type:'password',name:label('Minecraft MCP token','Minecraft MCP 令牌','Minecraft MCP トークン'),description:'Use the same secret token as your local relay. Automatically connects when saved and auto connect is enabled.'},
      advanced:{value:false,type:'toggle',name:label('Minecraft MCP advanced tools','Minecraft MCP 高级工具','Minecraft MCP 高度なツール'),description:'Enable script execution and general UI/plugin operations. Refreshes the connection when auto connect is enabled.'},
      autoconnect:{value:true,type:'toggle',name:label('Minecraft MCP auto connect','Minecraft MCP 自动连接','Minecraft MCP 自動接続'),description:'Connect to your configured loopback relay when the plugin loads.'},
    })) {
      const id=`${ID}_${key}`;
      if(!G.settings?.[id])new G.Setting(id,{category:'general',...options});
      const entry=G.settings[id],oldChange=entry.onChange;
      entry.onChange=settingsChanged;
      disposables.push({delete(){if(entry.onChange===settingsChanged)entry.onChange=oldChange;}});
    }
    const add=(id:string,name:string,click:()=>void)=>{
      G.BarItems?.[id]?.delete();
      const action=new G.Action(id,{name,icon:'smart_toy',click});disposables.push(action);G.MenuBar.addAction(action,'tools');
    };
    add(`${ID}_connect`,label('Connect Minecraft MCP','连接 Minecraft MCP','Minecraft MCP に接続'),()=>{void connect();});
    add(`${ID}_disconnect`,label('Disconnect Minecraft MCP','断开 Minecraft MCP','Minecraft MCP を切断'),()=>{forgetReceipt();disconnect();message('Minecraft MCP stopped');});
    if(G.Dialog)add(ID+'_studio_log',label('Minecraft MCP · History','Minecraft MCP · 制作记录','Minecraft MCP · 制作履歴'),()=>{
      if(!runtime){message('请先连接 Minecraft MCP');return;}
      void runtime.call('mc_studio',{action:'history'}).then(result=>{
        const text=result.content.find(c=>c.type==='text');
        if(!text||result.isError)return;
        const steps:Record<string,string>={start:'开始',generated:'生成完成',opened:'已打开',failed:'失败',end:'结束'};
        const lines=JSON.parse(text.text).events.map((e:any)=>e.action+' · '+steps[e.step]+' · '+e.elapsed+' ms');
        G.Blockbench.showMessageBox({title:'最近 24 条制作记录',message:lines.join('\n\n')||'尚无记录'});
      });
    });
    if(G.Dialog)add(ID+'_studio','Minecraft MCP · 制作工作台',()=>{
      const current=runtime;
      if(!current){message('请先连接 Minecraft MCP');return;}
      const dialog=new G.Dialog({
        id:ID+'_studio_dialog',title:'模型制作工作台',
        form:{
          prompt:{label:'描述',type:'text',value:'铜色双足机器人，背包，皇冠'},
          name:{label:'英文标识',type:'text',value:'walker'},
          action:{label:'操作',type:'select',options:{preview:'预检（不修改项目）',open:'新标签打开',review:'新标签打开并检查四视图'},value:'preview'}
        },
        onConfirm(form:{prompt:string;name:string;action:string}){
          dialog.hide();
          if(runtime!==current){message('连接已改变，请重新打开工作台');return;}
          message('正在建模、绘制贴图并检查导出…');
          G.Blockbench.setProgress?.(.15);
          void current.call('mc_studio',{design:{prompt:form.prompt,name:form.name},action:form.action}).then(result=>{
            G.Blockbench.setProgress?.(0);
            if(runtime!==current)return;
            if(result.isError){message('未完成，请检查模型名称与描述，或查看 MCP 诊断。');return;}
            const text=result.content.find(c=>c.type==='text');
            if(!text)return;
            const info=JSON.parse(text.text);
            const status=info.check?.needsReview?'四视图需复查':info.check?.refit?'已重新取景并检查四视图':info.check?'已检查四视图':'未检查视图';
            G.Blockbench.showMessageBox({title:'制作结果',message:[
              '静态检查：'+(info.ok?'通过':'未通过')+'，评分 '+info.score+'/100',
              '方块 '+info.cubes+'，骨骼 '+info.bones+'，动作 '+info.clips,
              '贴图 '+info.atlas.size+' px，复用面 '+info.atlas.shared,
              status+'，未验证游戏运行效果。','修订号：'+info.revision
            ].join('\n\n')});
          });
        }
      });
      dialog.show();
    });
    message('Minecraft MCP loaded. Configure token in Settings, then Tools → Connect Minecraft MCP.');
    if(setting('autoconnect')&&String(setting('token')||'').length>=16)void connect();
  },
  onunload(){cleanup();if(G[`${ID}_cleanup`]===cleanup)delete G[`${ID}_cleanup`];},
};
cleanup.reuse=(key:string)=>key===buildId&&loaded&&socket?.readyState===WebSocket.OPEN&&
  matchesActiveSettings?.()?definition:undefined;
G.Plugin.register(ID,existing??definition);
