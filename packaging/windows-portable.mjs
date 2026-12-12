// Build-time only. Use a trusted offline package, not a mutable install.
// Prepare Node separately (see README); this script does not access the network.
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {dirname,join,resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkDeps,verifyTree} from '../scripts/manage.mjs';

const version='24.24.0';
const pins={
 'node.exe':'48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e',
 'LICENSE':'64baf6633cdbe45fcb8c0cabcb9c278b325b1ff1f828b51481d4e4e2b4c8c7c6'
};
const sha=b=>createHash('sha256').update(b).digest('hex');
const inside=(parent,path)=>{
 const d=relative(parent,path);
 return !d||!isAbsolute(d)&&d!=='..'&&!d.startsWith('..'+sep);
};
const launchers=['YSM-Export.cmd','YSM-Batch.cmd','YSM-Compare.cmd','Blockbench-Manager.cmd'];
const help=[
 'Minecraft Blockbench MCP · Windows x64 便携包',
 '',
 '完整解压到独立短目录，例如 E:\\MCP\\release。请勿在压缩包内直接运行。',
 '此便携包包含 Node.js '+version+' 和生产依赖，不修改系统 PATH，无需 npm，不含 Blockbench 本身。',
 '仅使用可信安装包。运行时出处与许可证见 runtime。不要编辑发布目录中的文件。',
 '',
 '只转模型：双击 YSM-Export.cmd 选择一个 YSM，也可把一个或多个 .ysm 拖到它上面。',
 '批量转换：拖一个含 .ysm 的文件夹到 YSM-Batch.cmd。再次运行会复查并复用已完成的项目。',
 '对照实录：把已填写的 *.reference.json 放在 OPEN.bbmodel 旁，将文件拖到 YSM-Compare.cmd。',
 '模型导出在输入文件旁。若有 EDIT.bbmodel，优先打开它；没有则打开 OPEN.bbmodel。',
 'FX.html 提供离线预览和分卷定位。一次只开一卷，控制器只在完整工程。原件可恢复，游戏表现未验证。',
 '不要覆盖原导出。完整工程包含源文件。请勿公开个人模型、私有素材和配置。',
 '',
 '需要 MCP：双击 Blockbench-Manager.cmd，选 1 安装，选 2 找插件路径。',
 '在安装目录 active.json 旁的私有 .env 配置随机 MINECRAFT_BLOCKBENCH_TOKEN。',
 '选 4 启动中继，在 Blockbench 加载插件并填同一 Token；另开管理器选 5 检查连接。',
 '升级或回退后重新加载配套插件并重启中继。详见 docs/1.51-1.56.md。',
 '在本包根目录运行手册命令时，把 node 换成 .\\runtime\\node.exe 即可。',
 ''
].join('\r\n');

export async function buildPortable(offline,runtime,destination){
 const source=resolve(offline),bin=resolve(runtime),out=resolve(destination);
 if([source,bin].some(p=>inside(p,out)||inside(out,p)))throw Error('Use a separate new output directory');
 const info=await verifyTree(source);
 if(!info.portable)throw Error('Use the package with production dependencies already in its manifest');
 await checkDeps(source,info.lock);
 const manifest=JSON.parse(await readFile(join(source,'manifest.json'),'utf8'));
 const binaries=[];
 for(const [name,digest] of Object.entries(pins)){
  const file=join(bin,name),stat=await lstat(file);
  if(!stat.isFile()||stat.size>128*1024*1024)throw Error('Invalid runtime file');
  const data=await readFile(file);
  if(sha(data)!==digest)throw Error('Unexpected Node.js distribution: '+name);
  binaries.push(['runtime/'+name,data]);
 }
 await mkdir(out);
 const files=[],seen=new Set();
 async function emit(path,data){
  const bytes=Buffer.isBuffer(data)?data:Buffer.from(data);
  const file=join(out,path);
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,bytes,{flag:'wx'});
  files.push({path,bytes:bytes.length,sha256:sha(bytes)});
 }
 for(const entry of manifest.files){
  const path=entry.path;
  let data=await readFile(join(source,path));
  if(sha(data)!==entry.sha256)throw Error('Source changed: '+path);
  if(launchers.includes(path)){
   const before=data.toString('utf8');
   data=before.replace(/^([ \t]*)node (?="(?:%~dp0|%ROOT%)scripts\\)/gm,'$1"%~dp0runtime\\node.exe" ');
   if(data===before||/^[ \t]*node /im.test(data))throw Error('Launcher entry point changed: '+path);
   seen.add(path);
  }
  if(path==='README.md')data='**Windows x64 portable:** use the bundled runtime; see 使用说明.txt. No separate Node installation is needed.\n\n'+data;
  if(path==='README.zh-CN.md'||path==='docs/1.51-1.56.md')data='**Windows x64 便携包**：本包已含 Node.js，跳过安装 Node 和 npm 的步骤。先看根目录的 使用说明.txt。\n\n'+data;
  await emit(path,data);
 }
 if(seen.size!==launchers.length)throw Error('Missing Windows launcher');
 for(const [p,data] of binaries)await emit(p,data);
 await emit('runtime/origin.json',JSON.stringify({name:'Node.js',version,platform:'win-x64',
  source:'https://nodejs.org/dist/v'+version+'/node-v'+version+'-win-x64.zip',files:pins},null,2));
 await emit('使用说明.txt','\uFEFF'+help);
 await writeFile(join(out,'manifest.json'),JSON.stringify({...manifest,files},null,2),{flag:'wx'});
 const verify=await verifyTree(out);
 return {version:verify.version,files:verify.files,runtime:version,fingerprint:verify.fingerprint};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==5)throw Error('Usage: node packaging/windows-portable.mjs OFFLINE_RELEASE NODE_DISTRIBUTION NEW_OUTPUT');
 console.log(JSON.stringify(await buildPortable(...process.argv.slice(2))));
}
