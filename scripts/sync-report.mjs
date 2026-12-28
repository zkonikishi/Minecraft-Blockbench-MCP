// Offline, read-only comparison of explicitly supplied packet summaries.
// No MCP server, credentials, game files, raw frames or identifiers are exported.
import {open,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {compareViews} from '../relay/sync.mjs';

export function checkTrace(input,reference){
  // Use stable aliases across windows, not arbitrary observer names, in the report.
  const aliases=new Map();
  const anonymize=v=>{
    if(!Array.isArray(v.views))throw Error('SYNC_VIEWERS');
    return {...v,views:v.views.map(item=>{
      if(typeof item.slot!=='string'||!item.slot.trim()||item.slot.length>128)throw Error('SYNC_VIEWERS');
      if(!aliases.has(item.slot))aliases.set(item.slot,'S'+(aliases.size+1));
      return {...item,slot:aliases.get(item.slot)};
    })};
  };
  try{
    const data=input.rounds!==undefined?
      {...input,rounds:input.rounds.map(anonymize)}:anonymize(input);
    const stats=compareViews(data,reference);
    const results=stats.results??[stats];
    return {ok:true,observers:stats.observers,rounds:results.length,
      scope:stats.scope,windows:stats.windows,pairChecks:stats.pairChecks,motionVerified:stats.motionVerified,
      ...(stats.motion?{motion:stats.motion}:{}),
      worstPairP95Ms:Math.max(...results.map(r=>r.worstPair.p95Ms)),
      maxMs:Math.max(...results.map(r=>r.skew.maxMs)),
      maxTickErrorMs:Math.max(...results.map(r=>r.maxTickErrorMs)),results,visualVerified:false,runtimeVerified:false};
  }catch(e){
    return {ok:false,code:/^SYNC_[A-Z_]+$/.test(e.message)?e.message:'SYNC_INPUT',
      ...(e.sync?{diagnostic:e.sync}:{}),...(e.motion?{motionFailure:e.motion}:{}),motionVerified:false,visualVerified:false,runtimeVerified:false};
  }
}

function table(rows){
  const head=['| 席位对 | 样本 | P50 | P95 | 最大 | 动作 P95 | 粒子 P95 | 声音 | 结果 |',
              '|---|---:|---:|---:|---:|---:|---:|---:|---|'];
  for(const p of rows)head.push('| '+[p.slots?.join(' / ')??'#'+p.pair,p.samples,p.p50Ms,p.p95Ms,p.maxMs,p.motion.p95Ms,p.particles.p95Ms,p.soundMs,
    p.p95Ms>100||p.maxMs>250?'超限':'合格'].join(' | ')+' |');
  return head.join('\n');
}
export function renderTrace(report){
  const rows=['# 多端同步 · 离线检查','',
    '单位：毫秒。每一对与合并值都须 P95 ≤100、最大 ≤250。时间按同机接收时钟；席位按首次出现依次编号。'];
  if(report.ok){
    rows.push('',report.observers+' 席 · '+report.rounds+' 轮 · 最差对 P95 '+report.worstPairP95Ms+
      ' · 最大 '+report.maxMs+' · 计划最大偏差 '+report.maxTickErrorMs);
    rows.push('',report.windows+' 个观察窗，'+report.pairChecks+' 对逐轮检查。');
    const m=report.motion;
    if(m)rows.push('','## 原始动作核对','',
      '模型 SHA-256：`'+m.sourceSHA256+'`。'+m.bones+' 骨 × '+(m.ticks+1)+' 采样点 × '+m.windows+' 窗 = '+m.samples+'。',
      '平移基准：'+(m.placement==='absolute'?'原点':'相对静态骨（Y 偏移 '+m.anchorY+' 格）')+'。',
      '实收更新最大误差：'+m.maxUpdateDeg+'° / '+m.maxUpdateBlocks+' 格。沿用上次观测的最大误差：'+m.maxHeldDeg+'° / '+m.maxHeldBlocks+' 格。',
      '最大相位偏差：'+m.maxPhaseMs+' ms。未发包的分量不算新观测。');
    else rows.push('','仅核对端间一致性，未提供独立原始动作，不能判断共同比错。');
    report.results.forEach((r,i)=>rows.push('','## 第 '+(i+1)+' 轮','',
      '活动骨 '+r.dynamic+' / '+r.parts+'，每席 '+r.transforms+' 条变换、'+r.particles+' 个粒子点、1 声事件。','',table(r.pairs)));
  }else{
    rows.push('','**未通过：'+report.code+'**');
    if(report.motionFailure)rows.push('','原始动作差异（骨号按源 groups 从 1 起）：`'+JSON.stringify(report.motionFailure)+'`');
    if(report.diagnostic)rows.push('','第 '+(report.diagnostic.round??1)+' 轮 · 按该轮输入顺序展开两两组合','',table(report.diagnostic.pairs));
  }
  return [...rows,'','本报告只检查给定记录的一致性，不证明攻击归属、服务端伤害、图形显示或实际听感。',''].join('\n');
}
async function readText(path,limit){
  const file=await open(path,'r');
  try{
    const info=await file.stat();
    if(!info.isFile()||info.size>limit)throw Error('Invalid reference size');
    return await file.readFile('utf8');
  }finally{await file.close()}
}
export async function exportTrace({trace,out,modelengine,animation,manifest,'anchor-bone':anchorBone}){
  if(!trace||!out)throw Error('Expected sync --trace observations.json --out NEW_DIR');
  const f=await open(trace,'r');
  let input;
  try{
    const st=await f.stat();
    if(!st.isFile()||st.size>32*1024*1024)throw Error('Expected one file up to 32 MiB');
    try{input=JSON.parse(await f.readFile('utf8'))}catch{throw Error('Invalid sync JSON')}
  }finally{await f.close()}
  let reference;
  if(modelengine||animation||manifest||anchorBone){
    if(!modelengine||!animation)throw Error('Pass both --modelengine FILE.bbmodel and --animation NAME');
    reference={model:await readText(modelengine,16*1024*1024),animation,anchorBone};
    if(manifest){
      const doc=JSON.parse(await readText(manifest,1024*1024));
      if(doc.schema!==1||!/^[a-f0-9]{64}$/.test(doc.models?.modelengine))throw Error('Expected a schema 1 handoff with a ModelEngine SHA-256');
      reference.sha256=doc.models.modelengine;
    }
  }
  const report=checkTrace(input,reference);
  await mkdir(out);
  await writeFile(join(out,'sync.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  await writeFile(join(out,'sync.md'),renderTrace(report),{flag:'wx'});
  const {results,diagnostic,...brief}=report;
  if(brief.motion){const {byWindow,...m}=brief.motion;brief.motion=m}
  return {...brief,...(diagnostic?.round?{round:diagnostic.round}:{})};
}
