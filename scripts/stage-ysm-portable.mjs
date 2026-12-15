// Stage only the offline file converter. The release is assembled in a
// fresh directory; never zip a tool somebody has already used for exports.
import {lstat,readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve,join,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isYsmEntry} from './ysm-entry.mjs';
import {bedrockBundle} from './build-bedrock.mjs';
import {createHash} from 'node:crypto';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const sha=data=>createHash('sha256').update(data).digest('hex');
const version='24.24.0';
const files={
 'node.exe':'48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e',
 LICENSE:'64baf6633cdbe45fcb8c0cabcb9c278b325b1ff1f828b51481d4e4e2b4c8c7c6'
};
const source='https://nodejs.org/dist/v'+version+'/node-v'+version+'-win-x64.zip';
const converters=('batch-job batch bindings blend compare controllers curve diagnostics edit-volumes export expressions '+
 'folder framing index json metrics model motion parse particles physics play-index playback pose presentation '+
 'preview-model replay rig-check scene split state-links viewer worker').split(' ');
const allow=['LICENSE','THIRD_PARTY_NOTICES.md','docs/FX-REFERENCE.md','scripts/ysm-entry.mjs','scripts/ysm-drop.mjs','scripts/ysm-export.mjs',
 ...converters.map(n=>'src/converters/ysm/'+n+'.mjs'),
 ...['LICENSE.txt','provenance.json','YSMParser.js','YSMParser.wasm'].map(n=>'vendor/ysmparser/'+n)];

async function regular(file){
 const st=await lstat(file);
 if(!st.isFile()||st.size>128*1024*1024)throw Error('Expected an ordinary file: '+file);
 return readFile(file);
}

// Use the same pinned, licensed runtime for both Windows packages.
export async function windowsRuntime(folder){
 const result=new Map();
 for(const [file,expected] of Object.entries(files)){
  const data=await regular(join(folder,file));
  if(sha(data)!==expected)throw Error('Unexpected Windows x64 runtime: '+file);
  result.set('runtime/'+file,data);
 }
 result.set('runtime/origin.json',Buffer.from(JSON.stringify({name:'Node.js',version,platform:'win-x64',source,files},null,2)+'\n'));
 return result;
}

export async function stageConverter(output,runtime){
 output=resolve(output);
 const path=relative(root,output);
 if(!isAbsolute(path)&&path!=='..'&&!path.startsWith('..'+sep))throw Error('Stage outside the repository');
 const node=runtime?await windowsRuntime(runtime):new Map();
 await mkdir(output);
 const lines=[];
 async function save(name,data){
  await mkdir(dirname(join(output,name)),{recursive:true});
  await writeFile(join(output,name),data,{flag:'wx'});
  lines.push(sha(data)+'  '+name);
 }
 for(const file of allow)await save(file,await regular(join(root,file)));
 await save('scripts/bedrock-animation.mjs',await bedrockBundle());
 for(const [file,data] of node)await save(file,data);
 const pkg=JSON.parse(await regular(join(root,'package.json')));
 await save('package.json',JSON.stringify({name:'ysm-to-bbmodel',version:pkg.version,private:true,type:'module',
  license:pkg.license,engines:pkg.engines},null,2)+'\n');
 await save('一键转换.cmd',(await regular(join(root,'YSM-Drop.cmd'))).toString().replace(/\r?\n/g,'\r\n'));
 const readme=[
  'YSM → BBModel · '+pkg.version,
  runtime?'已含 Windows x64 Node.js '+version+'，不需要另装运行时。':'需要本机 Node.js 22+。',
  '完整解压到可写目录。无需游戏、Mod、MCP、账号、联网或录像，不含 Blockbench。','',
  '1. 把 .ysm 文件或文件夹拖到「一键转换.cmd」，也可双击选文件。',
  '2. 在工具旁的「导出」目录找结果。文件夹模式只扫描第一层，可续跑。',
  '3. 看动作：Blockbench 打开 PLAY.bbmodel → 动画 → 选动作 → 播放。',
  '   用浏览器离线打开 PLAY.html 可搜索全部动作、对应分卷及未收录原因。',
  '   DRIVE.bbmodel（如有）含驱动和时间轴联动估算，不是原始动作；「事件定位」查看时间与类型。FX.html 不执行脚本或控制器。',
  '4. 编辑请用 OPEN.bbmodel。大工程优先按 edit-index.json 打开 EDIT.bbmodel 等分卷。',
  '   修改后请另存，保留原件和导出目录，切勿公开分发私人素材。详见 docs/FX-REFERENCE.md。','',
  '可选命令行（在本目录运行，已有文件不覆盖）：',
  (runtime?'runtime\\node.exe':'node')+' scripts/bedrock-animation.mjs PLAY.bbmodel new.animation.json [动作名或UUID]',
  '仅导出骨骼变换，不含事件、控制器或全局旋转标记。省略动作名时导出该卷全部动作，同名自动加后缀，见 renamed。',
  (runtime?'runtime\\node.exe':'node')+' scripts/ysm-export.mjs --repack v2 input.ysm new.ysm',
  '实验性容器转换：v1/v2/v3。解回的资源路径或内容有变化则拒绝输出，不会回写 BBModel 修改。','',
  'Only convert files you are entitled to use. No game, mod or relay needed.',
  'Drop .ysm files or a folder onto the .cmd launcher. Results: 导出/. See PLAY.html for the animation index.',
  'Check LICENSE, THIRD_PARTY_NOTICES.md and the licenses in vendor and runtime (if bundled).',''
 ];
 await save('使用说明.txt','\ufeff'+readme.join('\r\n'));
 await writeFile(join(output,'SHA256SUMS.txt'),lines.sort().join('\n')+'\n',{flag:'wx'});
 return {output,version:pkg.version,files:lines.length+1,runtime:runtime?version:null};
}

if(isYsmEntry(import.meta)){
 if(process.argv.length!==4)throw Error('Usage: node scripts/stage-ysm-portable.mjs NEW_OUTPUT VERIFIED_NODE_WIN_X64_DIR');
 console.log(JSON.stringify(await stageConverter(process.argv[2],process.argv[3])));
}
