import { build } from 'esbuild';
import {bedrockBundle} from './build-bedrock.mjs';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, rmSync, renameSync } from 'node:fs';
import { resolve, join, dirname, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { bundleOptions, root, version, protocolVersion } from './bundle-options.mjs';
import {writeBuildInfo, verifyBuild, readBuildInfo, buildFingerprints} from './build-info.mjs';
const fingerprints=await buildFingerprints(root);
const requested=resolve(process.env.BLOCKBENCH_BUILD_DIR || resolve(root,'dist'));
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
await build({...bundleOptions(),entryPoints:[resolve(root,'src/main.ts')],format:'iife',outfile:file,
  banner:{js:banner}});
// The desktop plugin and the offline file inspector share one validator.
await build({entryPoints:[resolve(root,'src/engine-audit.ts')],bundle:true,format:'esm',platform:'node',
  target:'node22',outfile:resolve(output,'engine-audit.mjs')});
writeFileSync(resolve(output,'bedrock-animation.mjs'),await bedrockBundle());
for(const name of ['LICENSE','THIRD_PARTY_NOTICES.md'])writeFileSync(resolve(output,name),readFileSync(resolve(root,name)));
const licenses=resolve(output,'licenses');mkdirSync(licenses,{recursive:true});
writeFileSync(resolve(licenses,'sosadly-MIT.txt'),readFileSync(resolve(root,'vendor/sosadly/LICENSE')));
const lock=JSON.parse(readFileSync(resolve(root,'package-lock.json'),'utf8'));
const inventory=[];
for(const [path,entry] of Object.entries(lock.packages)){
  if(!path||!existsSync(resolve(root,path,'package.json')))continue;
  const pkg=JSON.parse(readFileSync(resolve(root,path,'package.json'),'utf8'));
  inventory.push({name:pkg.name,version:pkg.version,license:pkg.license});
  for(const name of readdirSync(resolve(root,path)).filter(n=>/^(license|licence|copying|notice)(\.|$)/i.test(n))){
    try{writeFileSync(resolve(licenses,`${pkg.name.replace(/[^a-z0-9_-]/gi,'_')}-${name}`),readFileSync(resolve(root,path,name)));}catch{}
  }
}
writeFileSync(resolve(licenses,'dependency-inventory.json'),JSON.stringify(inventory,null,2));
writeFileSync(resolve(output,'SHA256SUMS'),`${createHash('sha256').update(readFileSync(file)).digest('hex')}  minecraft_blockbench_mcp.js\n`);
const previous=await readBuildInfo(requested);
const info=await writeBuildInfo(output,{version,protocolVersion,apiVersion:'2',fingerprints});
const verified=await verifyBuild(output,{expectedVersion:version,pairRoot:root});
const backup=`${requested}.previous-${process.pid}-${Date.now()}`;
let movedOld=false;
try { renameSync(requested,backup); movedOld=true; } catch(error) { if(error.code!=='ENOENT')throw error; }
try { renameSync(output,requested); }
catch(error) { if(movedOld)renameSync(backup,requested); throw error; }
if(movedOld)rmSync(backup,{recursive:true,force:true});
console.log(JSON.stringify({built:resolve(requested,'minecraft_blockbench_mcp.js'),version,protocolVersion,files:info.files.length,
  bundleSHA256:verified.bundleSHA256,previousVersion:previous?.version??null,replacedOldVersion:previous?.version!==version}));
} finally {
 if(existsSync(output))rmSync(output,{recursive:true,force:true});
}
