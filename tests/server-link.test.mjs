import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stageModels,checkInputs} from '../scripts/server-mcp-link.mjs';
test('server handoff preserves exact bytes, rejects changed models and refuses to overwrite',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'mcp handoff '));
  try{
    const paths={bettermodel:join(dir,'b'),modelengine:join(dir,'m'),out:join(dir,'handoff')};
    await writeFile(paths.bettermodel,'{"elements":[{"name":"b"}]}\n');
    await writeFile(paths.modelengine,'{"elements":[{"name":"m"}]}');
    const manifest=await stageModels(paths,false);
    assert.equal(manifest.source,'existing-export');await checkInputs(manifest,paths);
    assert.deepEqual(await readFile(join(paths.out,'bettermodel.bbmodel')),await readFile(paths.bettermodel));
    await assert.rejects(stageModels(paths,false),{code:'EEXIST'});
    await writeFile(paths.modelengine,'different');await assert.rejects(checkInputs(manifest,paths),/modelengine/);
  }finally{await rm(dir,{recursive:true,force:true})}
});

import {preflightTool,assessCapabilities,nativeVersion,projectSummary,serverLink} from '../relay/server-link.mjs';
import {preflight} from '../scripts/server-mcp-link.mjs';

test('Server link checks advertised vs enabled tools and never infers game or plugin success',()=>{
 const tools=['get-player-state','list-nearby-entities'],inventory=new Set(tools);
 const status={sessions:0,autoReconnect:false,pending:false};
 const versions=[['26.3',777],['26.4',778],['26.4.1',779]];
 assert.deepEqual(preflightTool.inputSchema.properties.version.enum,versions.map(([v])=>v));
 assert.equal(nativeVersion(),'26.3');assert.throws(()=>nativeVersion('26.4.10'),/native/);
 for(const [v,p] of versions){
  const caps={mode:'native',source:'configured',clientVersion:v,clientProtocol:p,enabled:tools};
  const r=assessCapabilities(v,inventory,caps,status);
  if(v==='26.4.1')assert.throws(()=>assessCapabilities(v,inventory,{...caps,clientProtocol:778},status),/protocol/);
  assert.equal(r.compatible,true);assert.equal(r.gameConnected,false);
  assert.equal(r.visualVerified,false);assert.equal(r.pluginsVerified,false);
  assert.deepEqual(assessCapabilities(v,inventory,{...caps,enabled:tools.slice(0,1)},status).missing,[tools[1]]);
  assert.equal(assessCapabilities(v,new Set(),caps,status).compatible,false);
  assert.throws(()=>assessCapabilities(v,inventory,{...caps,clientProtocol:0},status),/protocol/);
  assert.throws(()=>assessCapabilities(v,inventory,{...caps,source:'observed'},status),/protocol/);
  assert.throws(()=>assessCapabilities(v,inventory,caps,{...status,sessions:1}),/isolated/);
 }
 assert.throws(()=>nativeVersion('via-auto'),/native/);
});

test('Server link returns only engine counts, not editor payloads or file paths',()=>{
 const preview={previewOnly:true,variants:['bettermodel','modelengine'].map((target,i)=>({
  target,filename:'private.bbmodel',model:{},report:{ok:!i,errors:{invalid:i},warnings:{overlap:2},remappedFaces:3,examples:['private']}
 }))};
 const r=projectSummary(preview);
 assert.equal(r.status,'needs-fixes');assert.equal(r.engines[1].errors,1);
 assert.equal(r.engines[0].remappedFaces,3);assert(!JSON.stringify(r).includes('private'));
 assert.throws(()=>projectSummary({...preview,previewOnly:false}),/Brief/);
 assert.throws(()=>projectSummary({...preview,variants:[]}),/Incomplete/);
});

test('Server link rejects arbitrary destinations, fails before launching on hash mismatch',async()=>{
 const bridge=serverLink('not-a-package');
 for(const args of [{host:'remote'},{port:25565},{root:'.'},{version:26.3},{tool:'chat'},{project:'true'}]){
  const r=await bridge.call(args);assert(r.isError);assert.match(r.content[0].text,/Only native/);
 }
 assert.match((await bridge.call({project:true})).content[0].text,/Connect/);
 const dir=await mkdtemp(join(tmpdir(),'link-verify-'));
 try{
  await writeFile(join(dir,'handoff.json'),JSON.stringify({schema:1,models:{}}));
  await writeFile(join(dir,'bettermodel.bbmodel'),'{}');
  await assert.rejects(preflight({manifest:join(dir,'handoff.json')}),/does not match/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
