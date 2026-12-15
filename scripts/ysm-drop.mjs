import {execFileSync} from 'node:child_process';
import {lstat,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {exportYsm} from '../src/converters/ysm/export.mjs';
import {exportBatch} from '../src/converters/ysm/batch.mjs';

function chooseFiles(){
 if(process.platform!=='win32')throw Error('Pass a .ysm file or a folder');
 const pick="Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.OpenFileDialog; $d.Filter='YSM (*.ysm)|*.ysm'; $d.Multiselect=$true; if($d.ShowDialog() -eq 'OK'){[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$d.FileNames|ForEach-Object{[Console]::WriteLine($_)}}";
 const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 return execFileSync(shell,['-NoProfile','-STA','-Command',pick],{encoding:'utf8',windowsHide:true}).split(/\r?\n/).filter(Boolean);
}

export async function dropFiles(files,out,log=console.log,warn=console.error){
 if(!files.length){log('未选择文件。');return 0;}
 await mkdir(out,{recursive:true});
 if(!(await lstat(out)).isDirectory())throw Error('输出目录无效');
 let failed=false;
 for(const raw of files){
  try{
   const file=resolve(raw),st=await lstat(file);
   if(st.isDirectory()){
    const result=await exportBatch(file,out,{progress:r=>log(r.name,r.status,r.output??r.error,r.catalog??'')});
    log('文件夹：已转换 '+result.converted+'，复用 '+result.cached+'，失败 '+result.failed+'。详情：'+result.report);
    if(result.failed||result.pending)failed=true;
    continue;
   }
   if(!st.isFile()||!/\.ysm$/i.test(file))throw Error('请选择 .ysm 或包含 .ysm 的文件夹');
   log('转换中：'+file);
   const r=await exportYsm(file,out),p=r.playback;
   log('已转换：'+r.output);
   if(p){
    log('查动作：'+join(r.output,p.catalog)+'（'+p.clips+' 个数值预览，'+p.volumes+' 卷；'+p.skipped+' 个不在 PLAY 分卷）');
    if(p.drive)log('驱动估算：'+join(r.output,p.drive)+'（'+p.driveClips+' 个，非原始动作）');
    if(p.file)log('看动作：'+join(r.output,p.file)+'（首卷 '+p.firstClips+' 个，Blockbench → 动画 → 选动作 → 播放）');
   }
   log('完整主工程：'+join(r.output,'OPEN.bbmodel'));
   if(r.open!=='OPEN.bbmodel')log('大工程编辑：'+join(r.output,r.open)+'，一次打开一卷。');
   log('原件已校验。修改请另存，预览不包含运行时脚本。');
  }catch(e){warn('转换失败：'+raw+'  '+e.message);failed=true;}
 }
 return failed?1:0;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const files=process.argv.length>2?process.argv.slice(2):chooseFiles();
  process.exitCode=await dropFiles(files,fileURLToPath(new URL('../导出/',import.meta.url)));
 }catch(e){console.error(e.message);process.exitCode=1;}
}
