import {createHash} from 'node:crypto';
import {readdir,lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {convertAssets} from './model.mjs';

// Re-open an already extracted, user-owned asset tree. No external references,
// links, device nodes, recursive imports of the output tree or plugin execution.
export async function fromFolder(root,{texture}={}){
  const files=[],manifest=[],paths=new Set();
  let size=0,entries=0;
  async function visit(dir,rel,depth){
    const folder=await lstat(dir);
    if(depth>12||!folder.isDirectory()||folder.isSymbolicLink())throw Error('Expected a real asset directory (depth <= 12)');
    for(const name of (await readdir(dir)).sort()){
      if(++entries>2048)throw Error('Too many asset entries');
      const path=rel+name,src=join(dir,name);
      if(/[\\:\x00]/.test(name)||paths.has(path.toLowerCase()))throw Error('Ambiguous asset path');
      paths.add(path.toLowerCase());
      const st=await lstat(src);
      if(st.isDirectory()){await visit(src,path+'/',depth+1);continue;}
      if(!st.isFile()||st.isSymbolicLink())throw Error('Only regular files are supported');
      if((size+=st.size)>33554432)throw Error('Asset folder exceeds 32 MiB');
      const data=await readFile(src);
      if(data.length!==st.size)throw Error('Asset changed while reading');
      files.push({path,data:data.toString('base64')});
      manifest.push({path,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
    }
  }
  await visit(root,'',0);
  const result=convertAssets(files,{texture});
  return {...result,assets:files,report:{...result.report,input:{format:'extracted',bytes:size,manifest},
    parser:'local extracted assets',clientVerified:false,lossless:false}};
}
