import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {exportYsm,restoreOriginal,verifyExport,singleEdit} from '../src/converters/ysm/export.mjs';
try{
  const argv=process.argv.slice(2);
  let variables;
  if(argv[0]==='--inputs'){
    const path=argv[1];
    if(!path||!argv[2]||argv[2]==='--restore'||!statSync(path).isFile()||statSync(path).size>16384)throw Error('Expected --inputs variables.json INPUT.ysm [PARENT]');
    variables=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
    argv.splice(0,2);
  }
  let [file,target,restore,...extra]=argv;
  if(file==='--repack'){
    const [format,input,output]=argv.slice(1);
    if(argv.length!==4||variables!==undefined||!['v1','v2','v3'].includes(format)||!input.toLowerCase().endsWith('.ysm')||!output.toLowerCase().endsWith('.ysm'))throw Error('Usage: --repack v1|v2|v3 INPUT.ysm NEW.ysm');
    const stat=statSync(input);
    if(!stat.isFile()||!stat.size||stat.size>32*1024*1024)throw Error('Expected a YSM file up to 32 MiB');
    const {repackYsm,identifyYsm}=await import('../src/converters/ysm/index.mjs');
    const data=await repackYsm(readFileSync(input),format);
    writeFileSync(output,data,{flag:'wx'});
    console.log(JSON.stringify({output,format,sha256:identifyYsm(data).sha256,assetsVerified:true,clientVerified:false}));
  }else if(file==='--edit'){
    if(argv.length!==4||variables!==undefined)throw Error('Usage: --edit OPEN.bbmodel CLIP_NAME_OR_UUID NEW.bbmodel');
    console.log(JSON.stringify(await singleEdit(target,restore,extra[0])));
  }else if(file==='--batch'){
    const {exportBatch}=await import('../src/converters/ysm/batch.mjs');
    if(!target||extra.length>1)throw Error('Usage: --batch INPUT_DIRECTORY [OUTPUT_DIRECTORY [1|2]]');
    const stop=new AbortController();
    process.once('SIGINT',()=>stop.abort());
    const {items,...summary}=await exportBatch(target,restore??target,{variables,workers:Number(extra[0]??1),signal:stop.signal,
      progress:r=>console.error(JSON.stringify({file:r.name,status:r.status,ms:r.ms,...(r.open?{open:r.open,play:r.play,catalog:r.catalog}:{})}))});
    console.log(JSON.stringify(summary));if(summary.failed||summary.pending)process.exitCode=2;
  }else if(file==='--verify'&&target&&argv.length===2){
    console.log(JSON.stringify(await verifyExport(target)));
  }else if(file==='--restore'&&target&&restore&&!extra.length){
    console.log(JSON.stringify(await restoreOriginal(target,restore)));
  }else{
    if(!file&&process.platform==='win32'){
      const pick="Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.OpenFileDialog; $d.Filter='YSM|*.ysm'; if($d.ShowDialog() -eq 'OK'){[Console]::OutputEncoding=[Text.Encoding]::UTF8;[Console]::Write($d.FileName)}";
      file=execFileSync('powershell.exe',['-NoProfile','-STA','-Command',pick],{encoding:'utf8',windowsHide:true}).replace(/^\uFEFF/,'');
      if(!file)process.exit(0);
    }
    if(!file||restore||file.startsWith('--'))throw Error('Usage: node scripts/ysm-export.mjs INPUT.ysm [EXISTING_PARENT] | --restore OPEN.bbmodel NEW.ysm');
    const result=await exportYsm(file,target,variables);
    if(process.env.BLOCKBENCH_YSM_DESKTOP==='1'){
      console.log('导出目录：'+result.output);
      if(result.playback){
        const p=result.playback;
        console.log('动作目录：'+p.catalog+'（'+p.clips+' 个数值预览，'+p.volumes+' 卷；'+p.skipped+' 个不在 PLAY 分卷）');
        if(p.drive)console.log('驱动估算：'+p.drive+'（'+p.driveClips+' 个，非原始动作）');
        if(p.file)console.log('看动作：'+p.file+'（Blockbench → 动画 → 选动作播放，首卷 '+p.firstClips+' 个）');
      }
      console.log('编辑入口：'+result.open+'\n完整工程：OPEN.bbmodel\n报告：recovery-report.json');
      if(result.editing)console.log('分卷：'+result.editing.volumes+'。请一次打开一份，其他动作见 edit-index.json。完整工程 OPEN.bbmodel 可能超过编辑器内存。');
      console.log('原件校验通过。修改请另存；完整工程与原始资源请保留。');
    }else console.log(JSON.stringify(result,null,2));
  }
}catch(e){console.error(e.message);process.exitCode=1;}
