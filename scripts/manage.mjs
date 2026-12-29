// Side-by-side releases. Version directories are never merged or removed.
// A manifest verifies consistency only. Install trusted local releases.
import {createHash,randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {readFile,mkdir,lstat,writeFile,copyFile,rename,unlink,readdir} from 'node:fs/promises';
import {resolve,join,dirname,relative,isAbsolute,sep} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {verifyBuild} from './build-info.mjs';

const here=resolve(fileURLToPath(new URL('..',import.meta.url)));
const hash=data=>createHash('sha256').update(data).digest('hex');
const exclusive={flag:'wx'};
const safePart=s=>s&&s.length<256&&!/[. ]$|[<>:"/\\|?*\x00-\x1f]/.test(s)&&
 !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)&&
 !/^(\.npmrc|\.git|\.env(?:\..*)?)$/i.test(s);
const inside=(root,dir)=>{const r=relative(root,dir);return r===''||!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep);};

async function folder(dir,make=false){
 if(make)try{await mkdir(dir);}catch(e){if(e.code!=='EEXIST')throw e;}
 if(!(await lstat(dir)).isDirectory())throw Error('Not a real directory: '+dir);
}
async function bytes(path,limit=128*1024*1024){
 const st=await lstat(path);
 if(!st.isFile()||st.size>limit)throw Error('Invalid local file: '+path);
 return readFile(path);
}
function validateName(path){
 if(typeof path!=='string'||path==='manifest.json'||path!=='.env.example'&&path.split('/').some(s=>!safePart(s)))throw Error('Invalid release path');
}
async function parallel(values,task){
 let cursor=0,failure;
 await Promise.all(Array.from({length:Math.min(8,values.length)},async()=>{
  while(!failure&&cursor<values.length){
   const i=cursor++;
   try{await task(values[i],i);}catch(error){failure=error;}
  }
 }));
 if(failure)throw failure;
}
async function verifyFiles(root,files,dest){
 const dirs=new Set(),seen=new Set();
 for(const file of files){
  validateName(file.path);
  const key=file.path.toLowerCase();
  if(seen.has(key)||key==='manifest.json')throw Error('Ambiguous manifest path');
  seen.add(key);
  let prefix='';
  for(const dir of file.path.split('/').slice(0,-1)){prefix=prefix?prefix+'/'+dir:dir;dirs.add(prefix);}
 }
 for(const dir of dirs){
  await folder(join(root,dir));
  if(dest)await folder(join(dest,dir),true);
 }
 await parallel(files,async f=>{
  const data=await bytes(join(root,f.path));
  if(data.length!==f.bytes||hash(data)!==f.sha256)throw Error('Release checksum mismatch: '+f.path);
  if(dest)await writeFile(join(dest,f.path),data,exclusive);
 });
}
export async function verifyTree(root,dest=null,pin){
 await folder(root);
 const raw=await bytes(join(root,'manifest.json'),16*1024*1024),fingerprint=hash(raw);
 if(pin&&pin!==fingerprint)throw Error('Installed manifest changed');
 const {version,files}=JSON.parse(raw);
 if(!/^\d+\.\d+\.\d+(?:-[a-z0-9.]+)?$/i.test(version)||!Array.isArray(files)||files.length>30000)throw Error('Invalid local manifest');
 const entries=new Map(files.map(f=>[f.path,f]));
 for(const p of ['package.json','package-lock.json','scripts/doctor.mjs','relay/cli.mjs','dist/minecraft_blockbench_mcp.js','dist/SHA256SUMS']){
  if(!entries.has(p))throw Error('Incomplete release: '+p);
 }
 await verifyFiles(root,files,dest);
 const read=p=>bytes(join(dest??root,p));
 const pkg=JSON.parse(await read('package.json')),lock=JSON.parse(await read('package-lock.json'));
 const sum=String(await read('dist/SHA256SUMS')).trim();
 if(pkg.name!=='minecraft-blockbench-mcp'||pkg.version!==version||lock.version!==version||lock.packages?.['']?.version!==version||
    sum!==entries.get('dist/minecraft_blockbench_mcp.js').sha256+'  minecraft_blockbench_mcp.js')throw Error('Inconsistent release versions or bundle digest');
 let buildId;
 // Preserve rollback support for older distributions without a pair ID.
 if(Number(version.split('.')[0])>=3&&!/^3\.0\.0-dev\./.test(version)){
  if(!entries.has('dist/build-info.json'))throw Error('Incomplete release: build-info.json');
  const pairRoot=dest??root;
  ({buildId}=await verifyBuild(join(pairRoot,'dist'),{expectedVersion:version,pairRoot}));
 }
 if(dest)await writeFile(join(dest,'manifest.json'),raw,exclusive);
 return {version,buildId,fingerprint,files:files.length,portable:files.some(f=>f.path.startsWith('node_modules/')),lock};
}

export async function checkDeps(root,lock){
 const runtime=Object.entries(lock.packages).filter(([p,m])=>p.startsWith('node_modules/')&&!m.dev&&!m.optional);
 for(const name of Object.keys(lock.packages['']?.dependencies??{})){
  const pkg=lock.packages['node_modules/'+name];
  if(!pkg||pkg.dev||pkg.optional)throw Error('Missing direct dependency in lockfile: '+name);
 }
 await parallel(runtime,async ([path,item])=>{
  validateName(path);
  const name=item.name??path.split('node_modules/').at(-1);
  const pkg=JSON.parse(await bytes(join(root,path,'package.json'),2*1024*1024));
  if(typeof item.version!=='string'||pkg.version!==item.version||pkg.name!==name)
   throw Error('Dependency mismatch: '+path+' (expected '+name+'@'+item.version+', found '+pkg.name+'@'+pkg.version+')');
 });
 return runtime.length;
}

// For maintainers: use a clean staged directory after npm ci --omit=dev
// --ignore-scripts. Ship only lockfile-listed production packages and licenses.
export async function packOffline(root,dest){
 root=resolve(root);dest=resolve(dest);
 if(inside(root,dest)||inside(dest,root))throw Error('Choose a new directory outside the release');
 const {lock,portable}=await verifyTree(root);
 if(portable)throw Error('Already portable');
 await checkDeps(root,lock);
 const manifest=JSON.parse(await bytes(join(root,'manifest.json')));
 const runtime=[];
 async function gather(dir){
  const current=join(root,dir);
  await folder(current);
  for(const name of (await readdir(current)).sort()){
   if(name==='node_modules'||name==='.bin')continue;
   const p=dir+'/'+name;
   validateName(p);
   const st=await lstat(join(root,p));
   if(st.isDirectory())await gather(p);
   else if(st.isFile())runtime.push({path:p});
   else throw Error('Unexpected runtime link: '+p);
  }
 }
 for(const [p,item] of Object.entries(lock.packages)){
  if(!p||!p.startsWith('node_modules/')||item.dev||item.optional)continue;
  validateName(p);await gather(p);
 }
 await parallel(runtime,async f=>{
  const data=await bytes(join(root,f.path));f.bytes=data.length;f.sha256=hash(data);
 });
 manifest.files.push(...runtime);
 await mkdir(dest);
 await verifyFiles(root,manifest.files,dest);
 await writeFile(join(dest,'manifest.json'),JSON.stringify(manifest,null,2),exclusive);
 return {directory:dest,version:manifest.version,runtimeFiles:runtime.length};
}

async function run(script,args,cwd,inherit=false){
 await new Promise((done,fail)=>{
  const env={...process.env};
  if(!inherit){
   delete env.BLOCKBENCH_YSM_INBOX;delete env.MINECRAFT_BLOCKBENCH_TOKEN;
   delete env.MINECRAFT_BLOCKBENCH_CLIENTS;delete env.MINECRAFT_BLOCKBENCH_CLIENTS_DPAPI;
   env.npm_config_cache??=join(cwd,'..','..','npm-cache');
  }
  const child=spawn(process.execPath,[script,...args],{cwd,env,stdio:'inherit',windowsHide:true});
  child.once('error',fail);
  child.once('exit',code=>code===0?done():fail(Error('Command did not complete successfully: '+script)));
 });
}

async function readState(home,optional=false){
 const path=join(home,'active.json');
 let raw;
 try{raw=await bytes(path,8192);}catch(e){if(optional&&e.code==='ENOENT')return null;throw e;}
 const state=JSON.parse(raw);
 for(const ref of [state.current,...state.previous?[state.previous]:[]]){
  if(!ref||!/^build-[a-f0-9-]{36}$/.test(ref.directory)||!/^[a-f0-9]{64}$/.test(ref.fingerprint))throw Error('Invalid install pointer');
 }
 return state;
}
async function inspect(home,ref){
 const path=join(home,'versions',ref.directory);
 const {version,buildId,fingerprint,files,portable,lock}=await verifyTree(path,null,ref.fingerprint);
 if(version!==ref.version)throw Error('Active version mismatch');
 const dependencies=await checkDeps(path,lock);
 return {path,plugin:join(path,'dist','minecraft_blockbench_mcp.js'),version,buildId,fingerprint,files,dependencies,portable};
}

async function switchState(home,current,previous,old){
 const id=randomUUID(),target=join(home,'active.json');
 const tmp=join(home,'.next-'+id);
 if(old)await copyFile(target,join(home,'backup-'+id+'.json'),constants.COPYFILE_EXCL);
 await writeFile(tmp,JSON.stringify({current,previous},null,2),exclusive);
 await rename(tmp,target);
}

export async function manage(action,home,{source=here,offline=false,verifyRelease=true}={}){
 if(!['install','upgrade','repair','rollback','status','doctor','run'].includes(action)||!home)throw Error('Expected install|upgrade|repair|rollback|status|doctor|run HOME [--offline]');
 if(Number(process.versions.node.split('.')[0])<22)throw Error('Node.js 22 or newer is required');
 home=resolve(home);source=resolve(source);
 const versions=join(home,'versions');
 if(['install','upgrade','repair'].includes(action)&&(inside(source,home)||inside(home,source)))throw Error('Install beside, not inside, the unzipped package');
 await folder(home,action==='install');
 const initial=await readState(home,true);
 if(action==='install'&&initial)throw Error('Already installed; choose upgrade');
 if((action==='upgrade'||action==='repair')&&!initial)throw Error('Choose install first');
 if(action==='rollback'&&!initial?.previous)throw Error('No previous verified build');
 if(action==='install')await folder(versions,true);
 if(['status','doctor','run','upgrade','repair','rollback'].includes(action))await folder(versions);
 if(['status','doctor','run'].includes(action)){
  const state=await readState(home),info=await inspect(home,state.current);
  if(action==='status')return {...info,previous:state.previous?.version??null,node:process.version};
  const config=join(home,'.env');
  try{if(!(await lstat(config)).isFile())throw Error('Invalid private configuration');process.loadEnvFile(config);}
  catch(e){if(e.code!=='ENOENT')throw e;}
  if(!process.env.MINECRAFT_BLOCKBENCH_CLIENTS && !process.env.MINECRAFT_BLOCKBENCH_CLIENTS_DPAPI &&
     (!process.env.MINECRAFT_BLOCKBENCH_TOKEN||process.env.MINECRAFT_BLOCKBENCH_TOKEN.length<16))
   throw Error('Set a private MINECRAFT_BLOCKBENCH_TOKEN in the home .env or process environment. Do not share it.');
  await run(join(info.path,action==='run'?'relay/cli.mjs':'scripts/doctor.mjs'),[],info.path,true);
  return {version:info.version};
 }
 const lockPath=join(home,'.install-lock');
 await writeFile(lockPath,JSON.stringify({pid:process.pid}),exclusive);
 try{
  const state=await readState(home,true);
  if(action==='rollback'){
   if(!state?.previous)throw Error('No previous verified build');
   const info=await inspect(home,state.previous);
   await switchState(home,state.previous,state.current,true);
   return {action,...info};
  }
  if(action==='install'&&state)throw Error('Already installed; choose upgrade');
  if((action==='upgrade'||action==='repair')&&!state)throw Error('Choose install first');
  const directory='build-'+randomUUID(),next=join(versions,directory);
  await mkdir(next);
  const {version,portable,fingerprint}=await verifyTree(source,next);
  if(!portable){
   const npm=process.env.npm_execpath??join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');
   if(!isAbsolute(npm)||!/[\\/]npm-cli\.js$/i.test(npm))throw Error('Use npm run manage -- install HOME');
   await run(npm,['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund',offline?'--offline':'--prefer-offline'],next);
  }
  const current={version,directory,fingerprint};
  const info=await inspect(home,current);
  if(verifyRelease){
   // Use the manager's verifier, never a command from a manifest field.
   await run(join(here,'scripts','verify-release.mjs'),[next],next);
  }
  // A repair refreshes the active build while preserving the last known-good
  // rollback target. Install/upgrade make the old active build the rollback.
  const previousRef=action==='repair'?(state?.previous??null):(state?.current??null);
  let switched=false;
  try{
   await switchState(home,current,previousRef,!!state);
   switched=true;
   const checked=await inspect(home,current);
   return {action,...checked,previous:previousRef?.version??null};
  }catch(error){
   if(switched&&state){try{await switchState(home,state.current,state.previous??null,false);}catch{}}
   throw error;
  }
 }finally{await unlink(lockPath);}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [action,home,extra,...rest]=process.argv.slice(2);
 try{
  if(rest.length||extra!==undefined&&extra!=='--offline')throw Error('Unexpected install option');
  console.log(JSON.stringify(await manage(action,home,{offline:extra==='--offline'}),null,2));
 }catch(e){console.error(e.message);process.exitCode=1;}
}
