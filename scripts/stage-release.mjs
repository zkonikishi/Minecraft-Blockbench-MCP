import {verifyBuild} from './build-info.mjs';
import {mkdir,lstat,readdir,copyFile,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
/** True when `child` resolves to `parent` itself or to a path beneath it. */
function isInside(parent,child){
 const rel=relative(parent,child);
 return rel===''||(!rel.startsWith('..')&&!isAbsolute(rel));
}
export async function stageRelease(output,build=process.env.BLOCKBENCH_BUILD_DIR || resolve(root,'dist')){
 output=resolve(output);build=resolve(build);
 // Never stage within a source subtree that this operation copies. `relative` is
 // case-insensitive on Windows and returns an absolute path across drives, so
 // compare through isInside instead of testing for a leading '..'.
 if(isInside(root,output))throw Error('Release staging directory must be outside the repository');
 // The whole build directory is staged: the bundle, its license inventory,
 // SHA-256 sums and the bundled LICENSE / THIRD_PARTY_NOTICES copies.
 if(isInside(build,output)||isInside(output,build))throw Error('Build directory and staging directory must not contain each other');
 try{await lstat(join(build,'minecraft_blockbench_mcp.js'));}
 catch{throw Error(`Build output is missing minecraft_blockbench_mcp.js: ${build}`);}
 await verifyBuild(build,{pairRoot:root});
 await mkdir(output);const manifest=[];
 async function copy(source,destination){
  const stat=await lstat(source);if(stat.isSymbolicLink())throw Error(`Symlinks are not allowed in release sources: ${relative(root,source)}`);
  if(stat.isDirectory()){await mkdir(destination);for(const name of (await readdir(source)).sort())await copy(join(source,name),join(destination,name));return;}
  if(!stat.isFile())throw Error('Unsupported release file type');
  await copyFile(source,destination);const bytes=await readFile(destination);manifest.push({path:relative(output,destination).replaceAll('\\','/'),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
 }
 for(const name of ['Blockbench-Manager.cmd','Blockbench-Manager.sh','Blockbench-Manager.command','YSM-Drop.cmd','YSM-Compare.cmd','YSM-Batch.cmd','YSM-Export.cmd','package.json','package-lock.json','.env.example','README.md','README.zh-CN.md','README.ja.md','LICENSE','THIRD_PARTY_NOTICES.md','CHANGELOG.md','relay','scripts','docs'])await copy(join(root,name),join(output,name));
 await mkdir(join(output,'src'));await copy(join(root,'src/converters'),join(output,'src/converters'));
 await mkdir(join(output,'vendor'));await copy(join(root,'vendor/ysmparser'),join(output,'vendor/ysmparser'));
 await copy(build,join(output,'dist'));
 await verifyBuild(join(output,'dist'),{pairRoot:output});
 await writeFile(join(output,'manifest.json'),JSON.stringify({version:JSON.parse(await readFile(join(root,'package.json'),'utf8')).version,files:manifest},null,2),{flag:'wx'});
 return {output,files:manifest.length};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length<3)throw Error('Usage: node scripts/stage-release.mjs NEW_EXTERNAL_DIRECTORY [BUILD_DIRECTORY]');
 console.log(JSON.stringify(await stageRelease(process.argv[2],process.argv[3])));
}
