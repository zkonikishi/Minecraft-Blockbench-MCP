// Two MCP clients, two trust boundaries. No server commands, file installation, or GUI automation.
import {editorCall} from './editor-transport.mjs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {editorTransport} from './editor-transport.mjs';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {batch} from './production-batch.mjs';
import {compileScene,sceneSummary} from '../relay/scene-link.mjs';
import {validatedCast} from '../relay/server-tools.mjs';
import {loadScene,sceneLink,writeScene,readCast,probeCast} from './scene-export.mjs';
import {combatPlan} from '../relay/combat-link.mjs';
import {checkPack} from './read-pack.mjs';
import {execFileSync} from 'node:child_process';
import {basename,dirname,resolve,join} from 'node:path';
import {observeCycle} from './game-observation.mjs';
import {nativeProtocol,nativeVersion,probeServer,serverEntry} from '../relay/server-link.mjs';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const targets=['bettermodel','modelengine'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const client=()=>new Client({name:'blockbench-server-handoff',version:'1'});
async function call(c,name,args={}){
  const r=name==='mc_export_engine_variants'?await editorCall(c,name,args):await c.callTool({name,arguments:args});
  if(r.isError||r.content[0]?.type!=='text')throw Error(name+' failed: '+String(r.content[0]?.text??'no text').slice(0,300));
  return r.content[0].text;
}
export async function stageModels(o,fromEditor,env=process.env){
  let c;
  try{
    let variants;
    if(fromEditor){
      const profile=o.profile?JSON.parse(await readFile(o.profile,'utf8')):undefined;
      c=client();await c.connect(editorTransport(env));
      variants=JSON.parse(await call(c,'mc_export_engine_variants',{brief:false,profile})).variants;
      if(profile&&(!Array.isArray(variants)||variants.some(v=>v.report?.compatibility?.usage!==(profile.usage??'generic')||
        (profile.adapt&&!v.report?.adaptation))))throw Error('Editor did not apply profile');
    }
    const items=await Promise.all(targets.map(async target=>{
      const v=variants?.find(v=>v.target===target);
      if(fromEditor&&(!v?.report?.ok||!v.model))throw Error('Missing or rejected editor export: '+target);
      const bytes=fromEditor?Buffer.from(JSON.stringify(v.model,null,2)):await readFile(o[target]);
      const model=JSON.parse(bytes);
      if(!Array.isArray(model.elements)||!model.elements.length)throw Error('Empty or invalid bbmodel: '+target);
      return {target,bytes,sha256:sha(bytes)};
    }));
    await mkdir(o.out); // refuse existing directory rather than overwrite prior evidence
    for(const i of items)await writeFile(join(o.out,i.target+'.bbmodel'),i.bytes,{flag:'wx'});
    const manifest={schema:1,source:fromEditor?'live-blockbench-mcp':'existing-export',models:Object.fromEntries(items.map(i=>[i.target,i.sha256]))};
    await writeFile(join(o.out,'handoff.json'),JSON.stringify(manifest,null,2),{flag:'wx'});return manifest;
  }finally{if(c)await c.close()}
}
export async function checkInputs(manifest,paths){
  if(manifest.schema!==1)throw Error('Unknown handoff schema');
  for(const k of targets)if(sha(await readFile(paths[k]))!==manifest.models?.[k])throw Error(k+' model does not match handoff');
}
export async function preflight(o){
  const version=nativeVersion(o.version);
  let handoff;
  if(o.manifest){
    const manifest=JSON.parse(await readFile(o.manifest,'utf8'));
    const paths=Object.fromEntries(targets.map(k=>[k,o[k]??join(dirname(o.manifest),k+'.bbmodel')]));
    await checkInputs(manifest,paths);
    handoff={hashesMatch:true,targets};
  }else if(o.bettermodel||o.modelengine)throw Error('Pass --manifest to verify exported model files');
  return {...await probeServer(o['server-mcp']??process.env.BLOCKBENCH_SERVER_MCP_ROOT,version),...(handoff?{handoff}:{})};
}
function packOptions(o){
  const split=s=>s===undefined?[]:s.split(',').map(t=>t.trim());
  return {items:split(o.items),sounds:split(o.sounds)};
}
export async function combatLink(o){
  if(!o.manifest||!o.recipe||basename(o.manifest)!=='handoff.json')throw Error('Expected --recipe and --manifest <model>/handoff.json');
  if(!o.pack&&(o.items||o.sounds))throw Error('Supply --pack with required resources');
  const resources=packOptions(o);
  const manifest=JSON.parse(await readFile(o.manifest,'utf8'));
  const dir=dirname(resolve(o.manifest)),directory=dirname(dir),models={};
  for(const k of targets){
    const bytes=await readFile(join(dir,k+'.bbmodel'));
    if(sha(bytes)!==manifest.models?.[k])throw Error(k+' model does not match handoff');
    models[k]=JSON.parse(bytes);
  }
  const {plan,catalog,events,callbacks}=combatPlan(JSON.parse(await readFile(o.recipe,'utf8')),models,manifest);
  const {model}=plan.blockbench[0];
  const script=o.scene?await loadScene(o.scene):undefined;
  const cast=script?await readCast(script,dir):{};
  const scene=script?compileScene(script,models.modelengine,manifest,validatedCast(cast)):undefined;
  if(scene&&scene.model!==model)throw Error('Scene lead differs from combat model');
  if(scene)resources.sounds=[...new Set([...resources.sounds,...scene.sounds])];
  const pack=o.pack?await checkPack(o.pack,resources):undefined;
  if(pack&&!pack.ok)return {ok:false,pack,runtimeVerified:false};
  if(basename(dir)!==model)throw Error('Handoff folder must match model id');
  const {root}=await serverEntry(o['server-mcp']??process.env.BLOCKBENCH_SERVER_MCP_ROOT);
  const report=await probeServer(root,o.version??'26.4.1',undefined,{plan,catalog,events,directory});
  const result={...report,ok:report.compatible&&report.matched,callbacks,pack,...(scene?{scene:sceneSummary(scene)}:{}),exportVerified:false};
  if(result.ok&&script?.actors)result.cast=await probeCast(o,dir,model,manifest,cast);
  if(!result.ok||!o.out)return result;
  // Only the explicit local CLI invokes the selected project's offline exporter.
  const out=resolve(o.out),recipe=join(out,'plan.json'),destination=join(out,'export');
  await mkdir(out);
  await writeFile(recipe,JSON.stringify(plan,null,2),{flag:'wx'});
  const env={MCP_BLOCKBENCH_DIR:directory};
  for(const key of ['TEMP','TMP','TMPDIR','SYSTEMROOT','HOME','USERPROFILE','PATH'])if(process.env[key])env[key]=process.env[key];
  execFileSync(process.execPath,[join(root,'tools','dungeon-pack.mjs'),recipe,destination],
    {cwd:root,windowsHide:true,timeout:45000,env});
  const name='MCP_'+plan.id,base=join(destination,'MythicMobs','packs',name);
  const bindings=JSON.parse(await readFile(join(destination,'bindings.json'),'utf8'));
  if(sha(await readFile(join(base,'models',model+'.bbmodel')))!==manifest.models.modelengine||
     JSON.stringify(bindings.animationBindings)!==JSON.stringify(report.animationBindings))throw Error('Exported bytes or bindings changed');
  const yaml=async dir=>(await readFile(join(base,dir,name+'.yml'),'utf8')).replaceAll('\r\n','\n');
  const mobs=await yaml('mobs'),skills=await yaml('skills');
  if(!mobs.includes('model{mid='+model+'} @self ~onSpawn'))throw Error('Missing model trigger');
  for(const b of report.animationBindings){
    const lines=[b.generatedSkill+':','  Skills:','  - state{mid='+model+';s='+b.clip+'} @self'];
    if(b.delayTicks)lines.push('  - delay '+b.delayTicks);
    if(b.skill)lines.push('  - skill{s='+b.skill+'} @self');
    if(!mobs.includes('skill{s='+b.generatedSkill+'} @self ~'+b.trigger)||!skills.includes(lines.join('\n')+'\n'))
      throw Error('Incorrect exported skill: '+b.trigger);
  }
  if(scene)result.scene=await writeScene(join(out,'scene'),scene,cast,models.modelengine);
  result.exportVerified=true;
  await writeFile(join(out,'receipt.json'),JSON.stringify(result,null,2),{flag:'wx'});
  return result;
}

async function verify(o){
  const version=nativeVersion(o.version);
  const port=Number(o.port),auth=o.auth??'offline',username=o.username;
  if(!Number.isInteger(port)||port<1||port>65535||!['microsoft','offline'].includes(auth)||!/^\w{1,16}$/.test(username??''))throw Error('Pass an explicit test port, auth and Minecraft username');
  const manifest=JSON.parse(await readFile(o.manifest,'utf8'));
  await checkInputs(manifest,o);
  const {root,entry}=await serverEntry(o['server-mcp']??process.env.BLOCKBENCH_SERVER_MCP_ROOT);
  const c=client(),report={schema:1,manifest,host:'127.0.0.1',port,version,protocol:nativeProtocol(version),visualVerified:false,modelIdentityVerified:false,runtimeVerified:false,protocolObserved:false};
  const args=[entry,'--host',report.host,'--port',String(port),'--connection-mode','native','--version',version,'--username',username,'--auth',auth,'--behavior-mode','player','--access-policy','restricted','--no-auto-reconnect'];
  await mkdir(o.out);
  try{
    await c.connect(new StdioClientTransport({command:process.execPath,args,cwd:root,stderr:'inherit'}));
    const names=(await c.listTools()).tools.map(t=>t.name);
    for(const n of ['get-capabilities','get-connection-status','get-player-state','list-nearby-entities'])
      if(!names.includes(n))throw Error('Missing Server MCP tool: '+n);
    const observed=await observeCycle(c,report,wait);
    await checkInputs(manifest,o);
    return Object.assign(report,observed);
  }catch(e){report.error='Game observation incomplete';throw e}
  finally{try{await c.close()}finally{await writeFile(join(o.out,'server-receipt.json'),JSON.stringify(report,null,2),{flag:'wx'})}}
}
if(import.meta.main??(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))){
  const {values:o,positionals:[mode]}=parseArgs({allowPositionals:true,options:Object.fromEntries(['out','bettermodel','modelengine','server-mcp','port','username','auth','manifest','version','pack','items','sounds','recipe','profile','scene','pages','trace','animation','anchor-bone'].map(k=>[k,{type:'string'}]))});
  if('pages' in o&&mode!=='scene')throw Error('--pages requires scene mode');
  if('scene' in o&&(!o.scene||mode!=='combat'))throw Error('--scene is only for combat; scene mode takes --recipe');
  if((('trace' in o)||('animation' in o)||('anchor-bone' in o))&&mode!=='sync')throw Error('--trace requires sync');
  if(mode==='sync'){
    if(Object.keys(o).some(k=>!o[k]||!['trace','out','modelengine','animation','manifest','anchor-bone'].includes(k)))throw Error('Unsupported sync option');
    const result=await (await import('./sync-report.mjs')).exportTrace(o);
    console.log(JSON.stringify(result));if(!result.ok)process.exitCode=2;
  }else if(mode==='fx'){
    if(Object.keys(o).some(k=>!o[k]||!['recipe','manifest','out'].includes(k)))throw Error('Unsupported fx option');
    console.log(JSON.stringify(await (await import('./fx-export.mjs')).fxExport(o)));
  }else if(mode==='scene'){
    if(Object.keys(o).some(k=>!o[k]||!['recipe','out','manifest','pack','server-mcp','version','pages'].includes(k)))throw Error('Unsupported scene option');
    const result=await sceneLink(o);console.log(JSON.stringify(result));if(!result.ok)process.exitCode=2;
  }else{
    if(['pack','items','sounds'].some(k=>k in o)&&!['combat','batch','check-pack'].includes(mode))
      throw Error('Resource checks require check-pack or combat');
    if('pack' in o&&!o.pack)throw Error('Missing pack path');
    if('recipe' in o&&!['batch','combat'].includes(mode))throw Error('--recipe requires combat or batch');
    if(o.profile&&mode!=='export')throw Error('--profile is for export only');
    if(mode==='batch'){
      const r=await batch(o,combatLink);
      console.log(JSON.stringify({...r,items:r.items?.map(({summary,...rest})=>rest)}));
      if(!r.ok)process.exitCode=2;
    }else if(mode==='check-pack'||mode==='combat'){
      const result=mode==='combat'?await combatLink(o):await checkPack(o.pack,packOptions(o));
      console.log(JSON.stringify(result));if(!result.ok)process.exitCode=2;
    }else if(mode==='preflight'){
      const result=await preflight(o);
      console.log(JSON.stringify(result));if(!result.compatible)process.exitCode=2;
    }else{
      if(!o.out||!['export','from-files','observe'].includes(mode))throw Error('Usage: server-mcp-link.mjs sync|fx|scene|batch|check-pack|combat|preflight|export|from-files|observe (see docs/SERVER-MCP.md)');
      console.log(JSON.stringify(mode==='observe'?await verify(o):await stageModels(o,mode==='export')));
    }
  }
}
