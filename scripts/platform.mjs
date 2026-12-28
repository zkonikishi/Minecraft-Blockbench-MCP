// Native Node entry point: no shell evaluation, GUI launch, or automatic network setup.
import {parseArgs} from 'node:util';
import {readFileSync,statSync,realpathSync,existsSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {verifyBuild} from './build-info.mjs';
import {dirname,resolve,join,extname} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {manage} from './manage.mjs';
import {VERSION,PROTOCOL_VERSION} from '../relay/protocol.mjs';
import {language} from '../relay/locale.mjs';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const actions=['install','upgrade','status','rollback','run','doctor','repair','info','exit'];
const ui={
  en:['Install','Upgrade','Status','Roll back','Start relay','Diagnose','Repair','Platform info','Exit','Choose','Invalid command or parameters','Node.js 22+ required','Failed','Check local .bbmodel','Only .bbmodel files up to 64 MiB are accepted'],
  zh:['安装','升级','状态','回滚','启动中继','连接诊断','修复','平台信息','退出','请选择','命令或参数不正确','需要 Node.js 22 或更高版本','操作失败','离线检查 .bbmodel','只接受不超过 64 MiB 的 .bbmodel 文件'],
  ja:['インストール','更新','状態','ロールバック','リレー起動','接続診断','修復','環境情報','終了','番号を選択','コマンドまたは引数が不正です','Node.js 22 以上が必要です','操作に失敗しました','ローカル .bbmodel の検査','64 MiB 以下の .bbmodel ファイルのみ対応'],
};
const print=value=>console.log(JSON.stringify(value,null,2));
export async function main(argv) {
  const {values:v,positionals:p}=parseArgs({args:argv,allowPositionals:true,options:{
    lang:{type:'string'},home:{type:'string'},target:{type:'string'},profile:{type:'string'},offline:{type:'boolean'},help:{type:'boolean'}}});
  const lang=language(v.lang||process.env.MINECRAFT_BLOCKBENCH_LANG||Intl.DateTimeFormat().resolvedOptions().locale);
  const t=ui[lang], home=resolve(v.home||process.env.BLOCKBENCH_MCP_HOME||join(root,'..','Blockbench-MCP-local'));
  if (Number(process.versions.node.split('.')[0])<22) throw Error(t[11]);
  let cmd=p[0];
  if(v.help || (!cmd && !process.stdin.isTTY)){
    console.log('Blockbench MCP '+VERSION+' [--lang zh|en|ja] [--home PATH] [--offline]');
    actions.forEach((key,i)=>console.log(key+'  '+t[i]));
    console.log('inspect FILE [--target bettermodel|modelengine|both] [--profile FILE.json]  '+t[13]);return;
  }
  if(!cmd){
    const rl=createInterface({input:process.stdin,output:process.stdout});
    try {
      console.log('Blockbench MCP '+VERSION+' · '+home);
      actions.forEach((key,i)=>console.log((i+1)+'. '+t[i]));
      cmd=actions[Number(await rl.question(t[9]+': '))-1];
    } finally {rl.close();}
  }
  if((cmd==='inspect' ? p.length!==2 : p.length>1 || v.target || v.profile!==undefined) ||
     (!actions.includes(cmd)&&cmd!=='inspect'))throw Error(t[10]);
  if(cmd==='exit')return;
  const buildDir=resolve(process.env.BLOCKBENCH_BUILD_DIR||join(root,'dist'));
  const verify=()=>verifyBuild(buildDir,{expectedVersion:VERSION,pairRoot:root});
  if(cmd==='info'){
    const plugin=existsSync(join(buildDir,'minecraft_blockbench_mcp.js'));
    let buildId=null,buildStatus=plugin?'BUILD_MISMATCH':'NOT_BUILT';
    if(plugin){
      try{buildId=(await verify()).buildId;buildStatus='OK'}catch{/* report the failed gate below */}
    }
    print({label:t[7],lang,platform:process.platform,arch:process.arch,node:process.versions.node,
      version:VERSION,protocol:PROTOCOL_VERSION,home,plugin,buildId,buildStatus,
      packageReady:buildStatus==='OK'&&existsSync(join(root,'manifest.json')),runtimeVerified:false});return;
  }
  if(cmd==='inspect'){
    const file=p[1],target=v.target||'both';
    if(!['bettermodel','modelengine','both'].includes(target))throw Error(t[10]);
    const st=statSync(file);
    if(!st.isFile() || st.size>64*1024*1024 || extname(file).toLowerCase()!=='.bbmodel') throw Error(t[14]);
    await verify();
    const {auditModel,profileSchema}=await import(pathToFileURL(join(buildDir,'engine-audit.mjs')).href);
    let profile;
    if(v.profile!==undefined){
      try{
        const record=statSync(v.profile);
        if(!record.isFile()||record.size>1024*1024||extname(v.profile).toLowerCase()!=='.json')throw Error();
        profile=profileSchema.parse(JSON.parse(readFileSync(v.profile,'utf8').replace(/^\uFEFF/,'')));
      }catch{throw Error(t[10]+': --profile (JSON, <=1 MiB)');}
    }
    let model;
    try{model=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));}catch{throw Error(t[10]+': bbmodel JSON');}
    if(!model || !Array.isArray(model.elements))throw Error(t[10]+': elements');
    const {ok,counts,findings,validation,compatibility}=auditModel(model,target,64,profile);
    if(compatibility) findings.sort((a,b)=>Number(b.severity==='error')-Number(a.severity==='error'));
    print({label:t[13],ok,target,counts,validation,issues:findings.length,...(compatibility?{compatibility}:{}),
      findings:findings.slice(0,20).map(({severity,code,path})=>({severity,code,path})),runtimeVerified:false});
    if(!ok)process.exitCode=2;
    return;
  }
  process.env.MINECRAFT_BLOCKBENCH_LANG=lang;
  try {
    const result=await manage(cmd,home,{offline:!!v.offline});
    print({label:t[actions.indexOf(cmd)],...result});
  } catch(error) {throw Error(t[12]+': '+error.message);}
}
if(process.argv[1] && realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
  main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
}
