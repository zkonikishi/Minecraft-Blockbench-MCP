import {readFile} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {checkDeps} from './manage.mjs';
import {verifyBuild} from './build-info.mjs';
if(!process.argv[2])throw Error('Pass a staged release directory with npm ci --omit=dev completed');
const root=resolve(process.argv[2]);
const manifest=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'));
// Files a release must carry: the bundle, the distributed licenses/checksums that
// build.mjs emits into dist/, and the third-party notices the bundle relies on.
const required=[
 'Blockbench-Manager.cmd','Blockbench-Manager.sh','Blockbench-Manager.command','YSM-Drop.cmd','scripts/ysm-drop.mjs','scripts/stage-ysm-portable.mjs','scripts/manage.mjs','docs/1.51-1.56.md',
 'docs/FX-REFERENCE.md','src/converters/ysm/state-links.mjs','src/converters/ysm/playback.mjs','src/converters/ysm/play-index.mjs','src/converters/ysm/preview-model.mjs','src/converters/ysm/viewer.mjs','src/converters/ysm/presentation.mjs','src/converters/ysm/framing.mjs',
 'YSM-Compare.cmd','scripts/ysm-game-check.mjs','YSM-Batch.cmd','scripts/ysm-compare.mjs','src/converters/ysm/compare.mjs','src/converters/ysm/scene.mjs','src/converters/ysm/batch.mjs','src/converters/ysm/batch-job.mjs','YSM-Export.cmd','scripts/ysm-export.mjs','src/converters/ysm/export.mjs','package.json','package-lock.json','LICENSE','THIRD_PARTY_NOTICES.md','README.md','README.zh-CN.md',
 'relay/server.mjs','relay/sync.mjs','relay/motion-reference.mjs','scripts/sync-report.mjs','relay/cli.mjs','relay/launcher.mjs','relay/api-v2.mjs','relay/protocol.mjs','relay/ysm-tools.mjs','README.ja.md','relay/locale.mjs','docs/TOOL-CATALOG.md',
 'CHANGELOG.md','docs/MIGRATION-V2.md','docs/V2-FEATURE-MATRIX.md','scripts/build-info.mjs','dist/build-info.json','dist/bedrock-animation.mjs','dist/engine-audit.mjs','scripts/platform.mjs','relay/locale.mjs','dist/minecraft_blockbench_mcp.js','dist/LICENSE','dist/THIRD_PARTY_NOTICES.md','dist/SHA256SUMS',
 'dist/licenses/sosadly-MIT.txt','dist/licenses/dependency-inventory.json',
 'vendor/ysmparser/LICENSE.txt','vendor/ysmparser/provenance.json',
];
for(const path of required){
 if(!manifest.files.some(file=>file.path===path))throw Error(`Release is missing required file: ${path}`);
}
for(const file of manifest.files){
 const segments=file.path.split('/');
 // `.env.example` is a documented, secret-free template; every other `.env*` is a credential file.
 const secret=segments.some(s=>/^\.env(\..+)?$/.test(s)&&s!=='.env.example');
 if(segments.some(s=>s===''||s==='.'||s==='..')||secret||file.path.includes('\\')||isAbsolute(file.path))throw Error(`Unsafe manifest path: ${file.path}`);
 const full=resolve(root,file.path);
 const escape=relative(root,full);
 if(escape.startsWith('..'+sep)||escape==='..'||isAbsolute(escape))throw Error(`Manifest path escapes the release directory: ${file.path}`);
 const bytes=await readFile(full);assert.equal(bytes.length,file.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256);
}
// SHA256SUMS must describe the bundle that was actually staged.
const bundle=await readFile(join(root,'dist/minecraft_blockbench_mcp.js'));
const sums=(await readFile(join(root,'dist/SHA256SUMS'),'utf8')).trim();
assert.equal(sums,`${createHash('sha256').update(bundle).digest('hex')}  minecraft_blockbench_mcp.js`);
const staged=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
assert.equal(staged.version,manifest.version);
const lock=JSON.parse(await readFile(join(root,'package-lock.json'),'utf8'));
assert.equal(lock.version,staged.version);assert.equal(lock.packages[''].version,staged.version);
assert.deepEqual(lock.packages[''].dependencies,staged.dependencies);
await verifyBuild(join(root,'dist'),{expectedVersion:staged.version,pairRoot:root});
if(staged.scripts?.manage){
 for(const p of ['scripts/manage.mjs','Blockbench-Manager.cmd','src/converters/ysm/edit-volumes.mjs'])assert(manifest.files.some(f=>f.path===p),'Missing manager file: '+p);
}
const dependenciesVerified=await checkDeps(root,lock);
const load=p=>import(pathToFileURL(join(root,p)).href);
const {startRelay}=await load('relay/server.mjs');
const {Client}=await load('node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js');
const {StreamableHTTPClientTransport}=await load('node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js');
const token=randomBytes(32).toString('hex'),relay=await startRelay({token,port:0,pluginFile:join(root,'dist','minecraft_blockbench_mcp.js')}),client=new Client({name:'release-verification',version:'1'});
try{
 await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${relay.port}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));
 const list=await client.listTools();assert.ok(list.tools.some(t=>t.name==='mc_ysm_inspect'));
 assert.ok(list.tools.length>0&&list.tools.length<=70,`offline v2 catalogue has ${list.tools.length} tools`);
 assert.ok(!list.tools.some(t=>/^(studio_|craft_|anim_)/.test(t.name)),'offline v2 list exposes legacy vendor names');
 const directory=await client.callTool({name:'mc_tool_catalog',arguments:{action:'list',args:{category:'ysm'}}});
 assert(!directory.isError,directory.content?.[0]?.text);
 const directoryData=JSON.parse(directory.content[0].text);assert.equal(directoryData.ok,true);
 assert(directoryData.data.tools.some(t=>t.name==='mc_ysm_inspect'));
 const header=Buffer.from([89,83,71,80,0,0,0,2]);const result=await client.callTool({name:'mc_ysm_inspect',arguments:{action:'ysm_inspect',args:{data:header.toString('base64')}}});assert.ok(!result.isError,result.content?.[0]?.text);
 assert.equal(JSON.parse(result.content[0].text).ok,true);
 // Header inspection cannot detect an unusable WASM loader. Recover original test
 // content through the packaged relay and parser before accepting a release.
 const {createYsmFixture}=await load('scripts/ysm-fixture.mjs');
 const recovered=await client.callTool({name:'mc_ysm_convert',arguments:{action:'ysm_recover',args:{data:createYsmFixture().toString('base64')},detail:'full'}});
 assert.ok(!recovered.isError,JSON.stringify(recovered));
 const recoveredEnvelope=JSON.parse(recovered.content[0].text);assert.equal(recoveredEnvelope.ok,true);assert.equal(recoveredEnvelope.runtimeVerified,false);
 const recovery=recoveredEnvelope.data;
 const parser=JSON.parse(await readFile(join(root,'vendor/ysmparser/provenance.json'),'utf8'));
 assert.equal(recovery.report.parser,'OpenYSM/YSMParser '+parser.version);
 assert.equal(recovery.models.length,1);assert.equal(recovery.models[0].model.elements.length,1);
 assert.equal(recovery.models[0].model.animations.length,1);assert.equal(recovery.assets.length,3);
 // Load both new features from the staged package, not from the source tree.
 const {exportBedrock}=await load('dist/bedrock-animation.mjs');
 const {animation,summary}=exportBedrock(recovery.models[0].model,['idle']);
 assert.equal(summary.keys,2);
 assert.equal(animation.animations.idle.bones.body.rotation['1.0'][1],15);
 const {repackYsm,identifyYsm}=await load('src/converters/ysm/index.mjs');
 const repacked=await repackYsm(createYsmFixture(),'v2');
 assert.equal(identifyYsm(repacked).containerVersion,2);
 console.log(JSON.stringify({bedrockExport:true,verifiedRepack:true,filesVerified:manifest.files.length,dependenciesVerified,licensesStaged:true,checksumsVerified:true,isolatedInitialize:true,offlineToolCall:true,offlineRecovery:true,parser:parser.version,editorVerified:false}));
}finally{await client.close();await relay.close();}
