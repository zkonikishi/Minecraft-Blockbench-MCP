// Offline-only. Write exclusively into a new directory, never into an active server.
import {readFile,mkdir,writeFile,stat,lstat,readdir} from 'node:fs/promises';
import {resolve,join,dirname,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {validateHandoff} from '../relay/server-tools.mjs';
import {safeName} from '../relay/resource-audit.mjs';
import {probeServer} from '../relay/server-link.mjs';
import {sceneSummary,sceneSchema} from '../relay/scene-link.mjs';
import {rehearsal} from './scene-rehearsal.mjs';
import {previewHTML} from './scene-preview.mjs';
import {checkPack} from './read-pack.mjs';

export async function loadScene(file){
  if(!file||(await stat(file)).size>256*1024)throw Error('Expected a scene JSON up to 256 KiB');
  return JSON.parse(await readFile(file,'utf8'));
}
// Additional assets always come from sibling handoff directories selected by
// an operator on the CLI, never from filesystem paths passed to an MCP tool.
export async function readCast(scene,dir){
  const parsed=sceneSchema.parse(scene),cast=Object.create(null);
  let budget=64*1024*1024;
  for(const a of parsed.actors??[]){
    if(a.model===parsed.model||cast[a.model])continue;
    const folder=join(dirname(resolve(dir)),a.model);
    if(!(await lstat(folder)).isDirectory())throw Error('SCENE_CAST_FOLDER');
    async function read(name,max){
      const path=join(folder,name),st=await lstat(path);
      if(!st.isFile()||st.size>Math.min(max,budget))throw Error('SCENE_CAST_FILE');
      const bytes=await readFile(path);
      if(bytes.length!==st.size)throw Error('SCENE_CAST_CHANGED');
      budget-=bytes.length;
      return bytes;
    }
    const manifest=JSON.parse(await read('handoff.json',256*1024)),filesBase64={};
    for(const engine of ['modelengine','bettermodel'])
      filesBase64[engine]=(await read(engine+'.bbmodel',32*1024*1024)).toString('base64');
    cast[a.model]={manifest,filesBase64};
  }
  return cast;
}
// Only an in-memory verification plan; never ship these as extra combat waves.
export async function probeCast(o,dir,model,manifest,cast){
  if(basename(resolve(dir))!==model)throw Error('Handoff folder must match model id');
  const blockbench=[{model,manifest},...Object.entries(cast).map(([model,v])=>({model,manifest:v.manifest}))];
  const rooms=[];
  for(let i=0;i<blockbench.length;i+=4)rooms.push({waves:blockbench.slice(i,i+4).map(({model})=>({model,amount:1}))});
  const report=await probeServer(o['server-mcp']??process.env.BLOCKBENCH_SERVER_MCP_ROOT,o.version??'26.4.1',undefined,{
    directory:dirname(resolve(dir)),plan:{id:'cast_check',rooms,blockbench},events:[],
    catalog:{plugins:['MythicMobs','MythicDungeons','ModelEngine'],models:blockbench.map(b=>b.model),skills:[]}});
  if(!report.matched||!report.compatible)throw Error('SCENE_SERVER_CAST_REJECTED');
  return report;
}
export async function writeScene(folder,scene,cast={},lead){
  const root=resolve(folder);
  await mkdir(root);
  for(const [path,text] of Object.entries(scene.files)){
    if(!safeName(path))throw Error('Invalid scene path');
    const file=join(root,path);
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file,text,{flag:'wx'});
    if(createHash('sha256').update(await readFile(file)).digest('hex')!==scene.hashes[path])throw Error('Scene content changed');
  }
  const modelFiles={};
  for(const [model,entry] of Object.entries(cast)){
    const path='MythicMobs/packs/bb_'+scene.id+'/models/'+model+'.bbmodel';
    if(!safeName(path))throw Error('Invalid scene model path');
    const dest=join(root,path);
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest,Buffer.from(entry.filesBase64.modelengine,'base64'),{flag:'wx'});
    modelFiles[path]=createHash('sha256').update(await readFile(dest)).digest('hex');
    if(modelFiles[path]!==entry.manifest.models.modelengine.toLowerCase())throw Error('Scene cast bytes changed');
  }
  let stage;
  if(scene.actors){
    const t=JSON.parse(scene.files['review/timeline.json']);
    const models=new Map(Object.entries(cast).map(([name,h])=>[name,JSON.parse(Buffer.from(h.filesBase64.modelengine,'base64'))]));
    if(lead)models.set(scene.model,lead);
    let project;
    try{project=rehearsal(t,models);}
    catch(e){
      if(!e.message?.startsWith('REHEARSAL_'))throw e;
      stage={generated:false,reason:e.message};
    }
    if(project){
      const file='review/rehearsal.bbmodel',dest=join(root,file);
      const bytes=JSON.stringify(project,null,2);
      await writeFile(dest,bytes,{flag:'wx'});
      const sha256=createHash('sha256').update(bytes).digest('hex');
      if(createHash('sha256').update(await readFile(dest)).digest('hex')!==sha256)throw Error('Rehearsal bytes changed');
      stage={generated:true,file,sha256,editorOnly:true};
    }
  }
  const html=previewHTML(scene);
  await writeFile(join(root,'review','preview.html'),html,{flag:'wx'});
  const previewSha256=createHash('sha256').update(html).digest('hex');
  const receipt={...sceneSummary(scene),previewSha256,modelFiles,stage,filesVerified:true};
  await writeFile(join(root,'scene-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  return receipt;
}
// Never writes to the given library. Check page file names, internal IDs and
// global entry IDs; an existing page must not be replaced even if identical.
export async function checkLibrary(root,scene){
  const pending=Object.entries(scene.files).filter(([name])=>name.startsWith('Typewriter/pages/'));
  if(!pending.length)throw Error('TW_NO_NATIVE_PAGES');
  if(!(await lstat(root)).isDirectory())throw Error('TW_LIBRARY_DIRECTORY');
  const seen=new Set(),keys=(obj,file)=>[file,obj.id,obj.name,...obj.entries.map(e=>e.id)];
  for(const [path,value] of pending){
    const obj=JSON.parse(value),file=basename(path,'.json');
    for(const id of new Set(keys(obj,file))){
      if(seen.has(id.toLowerCase()))throw Error('TW_EXPORT_ID_CONFLICT');
      seen.add(id.toLowerCase());
    }
  }
  const names=await readdir(root,{withFileTypes:true});
  let checked=0,budget=64*1024*1024;
  for(const file of names){
    if(!file.name.toLowerCase().endsWith('.json')){
      if(file.isDirectory()||file.isSymbolicLink())throw Error('TW_EXPECT_FLAT_PAGES');
      continue;
    }
    const path=join(root,file.name),st=await lstat(path);
    if(!st.isFile()||st.size>8*1024*1024||(budget-=st.size)<0)throw Error('TW_LIBRARY_FILE');
    const obj=JSON.parse(await readFile(path,'utf8'));
    if(!Array.isArray(obj?.entries))throw Error('TW_LIBRARY_ENTRIES');
    for(const id of keys(obj,file.name.slice(0,-5))){
      if(typeof id!=='string'||!id)throw Error('TW_LIBRARY_ID');
      if(seen.has(id.toLowerCase()))throw Error('TW_LIBRARY_CONFLICT: '+id);
    }
    checked++;
  }
  return {checked,newPages:pending.length,collisions:0,readOnly:true};
}

export async function sceneLink(o){
  if(!o.recipe||!o.manifest||basename(o.manifest)!=='handoff.json')throw Error('Pass --recipe scene.json and --manifest <model>/handoff.json');
  const manifest=await loadScene(o.manifest),scene=await loadScene(o.recipe);
  const filesBase64={};
  for(const engine of ['bettermodel','modelengine']){
    const file=join(dirname(o.manifest),engine+'.bbmodel');
    if((await stat(file)).size>36*1024*1024)throw Error('Model size limit exceeded');
    filesBase64[engine]=(await readFile(file)).toString('base64');
  }
  const dir=dirname(o.manifest),cast=await readCast(scene,dir);
  const r=validateHandoff({manifest,filesBase64,scene,cast});
  if(!r.ok)throw Error(r.issues.join('; '));
  const pack=o.pack?await checkPack(o.pack,{sounds:r.scene.sounds}):undefined;
  if(pack&&!pack.ok)return {ok:false,pack,runtimeVerified:false};
  if(o.version&&!o['server-mcp'])throw Error('Scene version requires --server-mcp');
  const library=o.pages?await checkLibrary(o.pages,r.scene):undefined;
  const server=o['server-mcp']?await probeCast(o,dir,scene.model,manifest,cast):undefined;
  const bound=scene.actors?{...cast,[scene.model]:{manifest,filesBase64}}:cast;
  const result=o.out?await writeScene(o.out,r.scene,bound):sceneSummary(r.scene);
  return {ok:true,...result,pack,server,library};
}
