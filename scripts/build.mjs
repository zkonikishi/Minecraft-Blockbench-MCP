import { build } from 'esbuild';
import {bedrockBundle} from './build-bedrock.mjs';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync, lstatSync, mkdtempSync, rmSync, renameSync } from 'node:fs';
import { resolve, join, dirname, basename, relative, isAbsolute, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { bundleOptions, root, version, protocolVersion } from './bundle-options.mjs';
import {writeBuildInfo, verifyBuild, readBuildInfo, buildFingerprints, pairId} from './build-info.mjs';
const fingerprints=await buildFingerprints(root);
const requested=resolve(process.env.BLOCKBENCH_BUILD_DIR || resolve(root,'dist'));
// Never turn an arbitrary existing directory into a disposable build backup.
const rel=relative(requested,root);
if(!rel||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)))
  throw Error('Build directory cannot contain the source checkout.');
async function inspectDestination(){
  if(!existsSync(requested))return null;
  const st=lstatSync(requested);
  if(st.isSymbolicLink()||!st.isDirectory())throw Error('Expected a regular build directory.');
  if(!readdirSync(requested).length)return null;
  const previous=await readBuildInfo(requested);
  if(previous?.name!=='minecraft-blockbench-mcp'||previous.schema!==1||!Array.isArray(previous.files))
    throw Error('Refusing to replace a non-build directory. Choose an empty directory.');
  return previous;
}
await inspectDestination();
mkdirSync(dirname(requested),{recursive:true});
// Build into a sibling staging directory, verify it, then swap directories. A
// failed build therefore leaves the previous dist/ intact and a successful
// build cannot retain files from an older release.
const output=mkdtempSync(join(dirname(requested),`.${basename(requested)}-next-`));
try {
const file=resolve(output,'minecraft_blockbench_mcp.js');
// AGPL-3.0 section 5(a) requires modified versions to carry prominent notices
// stating that they were changed. scripts/bundle-options.mjs rewrites vendored
// sources in memory at build time, so the bundle says so explicitly.
const banner='/*! Minecraft Blockbench MCP | AGPL-3.0-only\n'
 +' * MODIFIED BUILD. Bundles code from Jason J. Gardner (GPL-3.0-only), SwagRee (MIT)\n'
 +' * and sosadly (MIT); the combined work is distributed under AGPL-3.0-only.\n'
 +' * The vendored sources are adapted at build time; the unmodified\n'
 +' * upstream snapshots, their SHA-256 hashes and the exact local changes are recorded in\n'
 +' * upstream-lock.json, scripts/bundle-options.mjs and src/.\n'
 +' * See THIRD_PARTY_NOTICES.md: https://github.com/zkonikishi/Minecraft-Blockbench-MCP */';
const desktop=bundleOptions();
await build({...desktop,define:{...desktop.define,__MCP_BUILD__:JSON.stringify(pairId(fingerprints))},entryPoints:[resolve(root,'src/main.ts')],format:'iife',outfile:file,
  banner:{js:banner}});
// The desktop plugin and the offline file inspector share one validator.
await build({entryPoints:[resolve(root,'src/offline-engine.ts')],bundle:true,format:'esm',platform:'node',
  target:'node22',outfile:resolve(output,'engine-audit.mjs')});
writeFileSync(resolve(output,'bedrock-animation.mjs'),await bedrockBundle());
for(const name of ['LICENSE','THIRD_PARTY_NOTICES.md'])writeFileSync(resolve(output,name),readFileSync(resolve(root,name)));
const licenses=resolve(output,'licenses');mkdirSync(licenses,{recursive:true});
writeFileSync(resolve(licenses,'sosadly-MIT.txt'),readFileSync(resolve(root,'vendor/sosadly/LICENSE')));
const lock=JSON.parse(readFileSync(resolve(root,'package-lock.json'),'utf8'));
const inventory=[];
for(const [path,entry] of Object.entries(lock.packages)){
  if(!path)continue;
  if(!existsSync(resolve(root,path,'package.json'))){
    if(entry.optional)continue;
    throw Error('Missing build dependency: '+path+'. Run npm ci before building.');
  }
  const pkg=JSON.parse(readFileSync(resolve(root,path,'package.json'),'utf8'));
  // Read the installed package, not node_modules/.package-lock.json. The
  // latter can already name the new version following a dry run.
  if(pkg.version!==entry.version||pkg.name!==(entry.name??path.split('node_modules/').at(-1)))
    throw Error('Build dependency mismatch: '+path+'. Run npm ci before building.');
  inventory.push({name:pkg.name,version:pkg.version,license:pkg.license});
  for(const name of readdirSync(resolve(root,path)).filter(n=>/^(license|licence|copying|notice)(\.|$)/i.test(n))){
    try{writeFileSync(resolve(licenses,`${pkg.name.replace(/[^a-z0-9_-]/gi,'_')}-${name}`),readFileSync(resolve(root,path,name)));}catch{}
  }
}
writeFileSync(resolve(licenses,'dependency-inventory.json'),JSON.stringify(inventory,null,2));
writeFileSync(resolve(output,'SHA256SUMS'),`${createHash('sha256').update(readFileSync(file)).digest('hex')}  minecraft_blockbench_mcp.js\n`);
const info=await writeBuildInfo(output,{version,protocolVersion,apiVersion:'2',fingerprints});
const verified=await verifyBuild(output,{expectedVersion:version,pairRoot:root});
const backup=`${requested}.previous-${process.pid}-${Date.now()}`;
const previous=await inspectDestination();
let preserve=false;
if(previous){
  // An old format, user file or altered inventory remains available beside
  // the new build for recovery. Never discard an unverified prior tree.
  try{await verifyBuild(requested)}catch{preserve=true}
}
let movedOld=false;
try { renameSync(requested,backup); movedOld=true; } catch(error) { if(error.code!=='ENOENT')throw error; }
try { renameSync(output,requested); }
catch(error) { if(movedOld)renameSync(backup,requested); throw error; }
if(movedOld&&!preserve)rmSync(backup,{recursive:true,force:true});
console.log(JSON.stringify({built:resolve(requested,'minecraft_blockbench_mcp.js'),version,protocolVersion,files:info.files.length,
  buildId:verified.buildId,bundleSHA256:verified.bundleSHA256,retainedBackup:preserve&&movedOld?backup:null,previousVersion:previous?.version??null,replacedOldVersion:previous?.version!==version}));
} finally {
 if(existsSync(output))rmSync(output,{recursive:true,force:true});
}
