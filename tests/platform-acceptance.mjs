// Exercise the actual packaged entry points with no local profile or editor.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve, join, dirname} from 'node:path';
import assert from 'node:assert/strict';
import {packOffline} from '../scripts/manage.mjs';
import {VERSION} from '../relay/protocol.mjs';

if(!process.argv[2])throw Error('Expected freshly staged package path');
const stage=resolve(process.argv[2]);
const temp=mkdtempSync(join(dirname(stage),'manager QA-'));
const pkg=join(temp,'MCP 安装包'),home=join(temp,'作業 目录');
await packOffline(stage,pkg);
const run=(file,args)=>execFileSync(file,args,{cwd:pkg,encoding:'utf8',windowsHide:true,timeout:180000});
const manager=(...args)=>run(process.execPath,['scripts/platform.mjs',...args,'--home',home,'--offline']);
const launch=process.platform==='darwin'?'Blockbench-Manager.command':'Blockbench-Manager.sh';
// Local builds may use a portable runtime outside the login shell's PATH.
if(!process.env.GITHUB_ACTIONS) process.env.BLOCKBENCH_MCP_NODE=process.execPath;
const native=process.platform==='win32'
  ?run('cmd.exe',['/d','/c','Blockbench-Manager.cmd','info','--lang','en'])
  :run('/bin/sh',[launch,'info','--lang','en']);
const build=JSON.parse(readFileSync(join(pkg,'dist','build-info.json'),'utf8'));
assert.match(build.buildId,/^[a-f0-9]{64}$/);
assert.equal(JSON.parse(native).version,VERSION);
assert.equal(JSON.parse(native).buildId,build.buildId);
for(const [lang,label] of [['zh-CN','平台信息'],['en-US','Platform info'],['ja-JP','環境情報'],['fr','Platform info']]){
  const env=JSON.parse(manager('info','--lang',lang));
  assert.equal(env.label,label);
  assert.equal(env.home,home);
  assert.equal(env.platform,process.platform);
  assert(env.plugin && env.packageReady && env.protocol===2);
  assert.equal(env.buildId,build.buildId);
  assert.equal(env.buildStatus,'OK');
}
const file=join(temp,'合成 fixture.bbmodel');
const raw=JSON.stringify({meta:{format_version:'5.0',model_format:'free'},name:'fixture',resolution:{width:16,height:16},
  elements:[],textures:[],animations:[],groups:[],outliner:[]});
writeFileSync(file,raw);
let result;
try{result=manager('inspect',file,'--lang','ja');}catch(e){assert.equal(e.status,2);result=e.stdout;}
const audit=JSON.parse(result);
assert.equal(audit.validation,'static-authoring-only');
assert.equal(audit.runtimeVerified,false);
assert.equal(audit.counts.elements,0);
const policy=join(temp,'特效 profile.json');
writeFileSync(policy,JSON.stringify({usage:'vfx'}));
let inspected;
try{inspected=manager('inspect',file,'--profile',policy,'--lang','zh');}catch(e){assert.equal(e.status,2);inspected=e.stdout;}
const report=JSON.parse(inspected);
assert.equal(report.compatibility.usage,'vfx');
assert.equal(report.runtimeVerified,false);
assert(!report.findings.some(f=>f.code==='STATE_MISSING'));
const invalid=join(temp,'invalid.json');
writeFileSync(invalid,JSON.stringify({usage:'anything'}));
assert.throws(()=>manager('inspect',file,'--profile',invalid),e=>e.status===1&&e.stderr.includes('--profile'));
assert.equal(readFileSync(file,'utf8'),raw);
manager('install','--lang','zh');
const installed=JSON.parse(manager('status','--lang','ja'));
assert.equal(installed.buildId,build.buildId);
assert.equal(installed.version,VERSION);assert.equal(installed.portable,true);
assert.equal(installed.label,'状態');
assert.deepEqual(readFileSync(installed.plugin),readFileSync(join(pkg,'dist','minecraft_blockbench_mcp.js')));
console.log(JSON.stringify({platform:process.platform,node:process.versions.node,version:VERSION,nativeLauncher:true,
  locales:3,offlineInstall:true,offlineInspection:true,editorVerified:false}));
