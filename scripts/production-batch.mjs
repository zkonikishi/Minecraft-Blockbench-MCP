// CLI only. One model in memory at a time. Published generations are immutable.
import {z} from 'zod/v4';
import {createHash} from 'node:crypto';
import {lstat,readFile,mkdir,writeFile,rename,mkdtemp} from 'node:fs/promises';
import {dirname,join,resolve,relative} from 'node:path';
import {pathToFileURL} from 'node:url';
import {combatPlan} from '../relay/combat-link.mjs';
import {packageVariants,validateHandoff} from '../relay/server-tools.mjs';
import {checkPack} from './read-pack.mjs';

const id=z.string().regex(/^(?!(?:con|prn|aux|nul|com\d|lpt\d)$)[a-z][a-z0-9_]{0,47}$/);
const job=z.object({model:id,file:z.string().min(1).max(2048).regex(/\.bbmodel$/i),
  profile:z.record(z.string(),z.unknown()).optional(),combat:z.record(z.string(),z.unknown()).optional()}).strict();
const recipe=z.object({schema:z.literal(1),jobs:z.array(job).min(1).max(128)}).strict();
const hash=data=>createHash('sha256').update(data).digest('hex');
const targets=['bettermodel','modelengine'];
const read=async(path,max=32*1024*1024)=>{
  const st=await lstat(path);
  if(!st.isFile()||st.size>max||!st.size)throw Error('INVALID_FILE_OR_SIZE');
  return readFile(path);
};
const save=(p,obj)=>writeFile(p,JSON.stringify(obj,null,2),{flag:'wx'});
async function exists(path){
  try{const st=await lstat(path);if(!st.isDirectory())throw Error('INVALID_DIRECTORY');return true;}
  catch(e){if(e.code==='ENOENT')return false;throw e;}
}
async function produceOne(o,engine,job,source,key,run){
  const {model,combat}=job;
  const generation=join(o.out,key),folder=join(generation,model);
  const cached=await exists(generation);
  let manifest,summary;
  if(cached){
    if(!await exists(folder))throw Error('INCOMPLETE_GENERATION');
    const meta=JSON.parse(await read(join(generation,'generation.json'),65536));
    manifest=JSON.parse(await read(join(folder,'handoff.json'),4096));
    if(meta.key!==key||meta.digest!==hash(JSON.stringify(manifest)))throw Error('MANIFEST_CHANGED');
    const filesBase64={};
    for(const target of targets)filesBase64[target]=(await read(join(folder,target+'.bbmodel'))).toString('base64');
    if(!validateHandoff({manifest,filesBase64,combat}).ok)throw Error('CACHE_MISMATCH');
    summary=meta.summary;
  }else{
    const input=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(source));
    if(!input?.elements?.length||!Array.isArray(input.elements))throw Error('EMPTY_MODEL');
    const result=engine.productionItem(input,model,job.profile,false);
    const packed=packageVariants(result);
    if(!packed.ok){
      const codes=result.variants.flatMap(v=>v.report.findings.filter(f=>f.severity==='error').map(f=>f.code));
      throw Error('AUDIT_FAILED: '+[...new Set(codes)].slice(0,6).join(','));
    }
    manifest={...packed.manifest,source:'existing-export'};
    const models=Object.fromEntries(result.variants.map(v=>[v.target,v.model]));
    if(combat)combatPlan(combat,models,manifest);
    summary=result.variants.map(v=>({target:v.target,counts:v.report.counts,warnings:v.report.findings.length,
      changes:v.report.adaptation}));
    const tmp=join(run,'pending-'+model),dir=join(tmp,model);
    await mkdir(tmp);await mkdir(dir);
    for(const target of targets){
      const file=join(dir,target+'.bbmodel');
      await save(file,models[target]);
      if(hash(await read(file))!==manifest.models[target])throw Error('WRITE_MISMATCH');
    }
    await save(join(dir,'handoff.json'),manifest);
    await save(join(tmp,'generation.json'),{key,digest:hash(JSON.stringify(manifest)),summary});
    // Do not expose either variant until both bytes have been checked.
    await rename(tmp,generation);
  }
  return {model,cached,summary,handoff:relative(o.out,join(folder,'handoff.json'))};
}

export async function batch(o,link,moduleURL){
  if(!o.recipe||!o.out)throw Error('Batch requires --recipe and --out');
  const {jobs}=recipe.parse(JSON.parse(await read(o.recipe,1048576)));
  if(new Set(jobs.map(j=>j.model)).size!==jobs.length)throw Error('DUPLICATE_MODEL');
  const ids=jobs.map(j=>j.combat?.id).filter(Boolean);
  if(new Set(ids).size!==ids.length)throw Error('DUPLICATE_DUNGEON');
  if(!o.pack&&(o.items||o.sounds))throw Error('Supply --pack with required resources');
  const split=v=>v?.split(',').map(s=>s.trim())??[];
  const pack=o.pack?await checkPack(o.pack,{items:split(o.items),sounds:split(o.sounds)}):undefined;
  if(pack&&!pack.ok)return {ok:false,pack,runtimeVerified:false};
  const url=moduleURL??(process.env.BLOCKBENCH_BUILD_DIR?
    pathToFileURL(resolve(process.env.BLOCKBENCH_BUILD_DIR,'engine-audit.mjs')):new URL('../dist/engine-audit.mjs',import.meta.url));
  const engine=await import(url.href);
  if(typeof engine.productionItem!=='function')throw Error('Rebuild the matching 3.0 engine module');
  const build=hash(await readFile(url));
  if(!await exists(o.out))await mkdir(o.out);
  const run=await mkdtemp(join(o.out,'run-')),items=[];
  for(const job of jobs){
    const {model,combat}=job;
    try{
      const bytes=await read(resolve(dirname(o.recipe),job.file));
      const key=hash(JSON.stringify([1,build,model,hash(bytes),job.profile??{},combat??null]));
      const entry=await produceOne(o,engine,job,bytes,key,run);
      if(combat){
        const config=join(run,model+'.json'),out=join(run,'server-'+model);
        await save(config,combat);
        const r=await link({recipe:config,manifest:join(o.out,entry.handoff),version:o.version,'server-mcp':o['server-mcp'],out});
        if(!r.ok||!r.exportVerified)throw Error('SERVER_EXPORT_FAILED');
        entry.serverReceipt=relative(o.out,join(out,'receipt.json'));
      }
      items.push({...entry,state:'ready'});
    }catch(e){
      const code=e?.name==='ZodError'?'BAD_PROFILE':e instanceof SyntaxError?'BAD_JSON':
        e.code??(/^[A-Z][A-Z_]+(?::|$)/.test(e.message)?e.message.slice(0,160):'PRODUCTION_FAILED');
      items.push({model,state:'failed',code});
    }
  }
  const ready=items.filter(i=>i.state==='ready').length;
  const result={ok:ready===jobs.length,total:jobs.length,ready,reused:items.filter(i=>i.cached).length,
    serverExports:items.filter(i=>i.serverReceipt).length,pack,items,runtimeVerified:false,
    report:relative(o.out,join(run,'batch.json'))};
  await save(join(run,'batch.json'),result);
  return result;
}
