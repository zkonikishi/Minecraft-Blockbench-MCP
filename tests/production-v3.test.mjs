import {observeCycle} from '../scripts/game-observation.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {runtime,modelFixture,content} from './helpers.mjs';
import {batch} from '../scripts/production-batch.mjs';

test('preview is equivalent to detached export, including UV rescale and timeline edits',()=>{
  for(const target of ['bettermodel','modelengine'])for(const rescale of [false,true]){
    const src=modelFixture();
    if(rescale)Object.assign(src.textures[0],{uv_width:32,uv_height:32});
    src.animations[0].animators['bone-id'].keyframes[0].time=.486;
    const saved=structuredClone(src);
    for(const adapt of [{model_id:'wolf'},{align_ticks:true,callbacks:[{clip:'idle',tick:1,skill:'Cue'}]}]){
      const preview=runtime.previewEngineExport(src,target,true,{adapt});
      const exported=runtime.prepareEngineExport(src,target,true,{adapt});
      assert.deepEqual(preview,exported.report);
      exported.model.elements[0].faces.north.uv[0]=99;
      assert.deepEqual(src,saved);
    }
  }
});

test('MCP batch shares the read-only prepare_variants route and isolates invalid jobs',async()=>{
  const r=runtime.createRuntime();
  const job={name:'wolf',model:modelFixture()};
  const run=args=>r.call('mc_prepare_variants',args);
  const args={jobs:[job,{name:'other',model:{}}]};
  const report=content(await run(args));
  assert.equal(report.ready,1);assert(!report.ok);assert.equal(report.runtimeVerified,false);
  assert(report.items[0].variants.every(v=>!v.model));
  const full=content(await run({...args,brief:false}));
  assert.equal(full.items[0].variants[0].model.model_identifier,'wolf');
  assert(!full.items[1].variants);
  assert((await run({jobs:[job,job]})).isError);
  assert((await run({...job,...args})).isError);
});

test('CLI generation retries only failed or changed inputs, never overwrites corrupted output',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bb-production-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const recipe=join(dir,'jobs.json'),out=join(dir,'out');
  const url=pathToFileURL(join(process.env.BLOCKBENCH_TEST_DIR,'runtime.mjs'));
  const run=()=>batch({recipe,out},undefined,url);
  const jobs=['red','green','blue','pink','purple'].map(model=>({model,file:model+'.bbmodel'}));
  const put=(item,m)=>writeFile(join(dir,item.file),JSON.stringify(m));
  await writeFile(recipe,JSON.stringify({schema:1,jobs}));
  for(const j of jobs)await put(j,modelFixture());
  await put(jobs[1],{});
  const first=await run();
  assert.equal(first.ready,4);assert.equal(first.items[1].code,'EMPTY_MODEL');
  assert(!first.items[1].handoff);
  await put(jobs[1],modelFixture());
  const again=await run();
  assert.equal(again.ready,5);assert.equal(again.reused,4);
  const saved=join(out,dirname(again.items[2].handoff),'modelengine.bbmodel');
  await writeFile(saved,'tampered');
  await put(jobs[0],{...modelFixture(),credit:'changed'});
  const next=await run();
  assert.equal(next.ready,4);assert.equal(next.reused,3);
  assert.equal(next.items[2].code,'CACHE_MISMATCH');
  assert.notEqual(next.items[0].handoff,first.items[0].handoff);
  assert.equal(await readFile(saved,'utf8'),'tampered');
  await writeFile(recipe,JSON.stringify({schema:1,jobs:[jobs[0],jobs[0]]}));
  await assert.rejects(run,/DUPLICATE_MODEL/);
});

test('game receipt needs a continuous session and persistent displays, never claims visual proof',async()=>{
  const endpoint={host:'127.0.0.1',port:25565,version:'26.4.1',protocol:779};
  function fixture(ids,source='observed',sessions=1){
    let at=0;
    return {callTool:async({name,arguments:args})=>{
      const values={
        'get-capabilities':{clientProtocol:779,mode:'native',source,clientVersion:'26.4.1'},
        'get-connection-status':{state:'connected',sessions,autoReconnect:false,pending:false},
        'get-player-state':{position:{x:0,y:1,z:0},connection:{endpoint,clientVersion:'26.4.1'}},
      };
      if(name==='list-nearby-entities'){
        assert.deepEqual(args,{type:'item_display',maxDistance:32});
        return {structuredContent:{type:'item_display',entities:(ids[at++]??[]).map(id=>({id,distance:2}))}};
      }
      assert(Object.hasOwn(values,name));return {structuredContent:values[name]};
    }};
  }
  const samples=[[1,2],[2],[2,3],[2]];
  const elapsed=[];
  const run=(...args)=>observeCycle(fixture(...args),endpoint,async ms=>elapsed.push(ms));
  const r=await run(samples);
  assert.deepEqual(elapsed,[7000,7000,7000]);
  assert.equal(r.itemDisplayCount,1);assert(r.protocolObserved);
  assert(!r.runtimeVerified&&!r.visualVerified&&!r.modelIdentityVerified);
  await assert.rejects(run([[1],[2]]),/common/);
  await assert.rejects(run(samples,'configured'),/session/);
  await assert.rejects(run(samples,'observed',2),/changed/);
  await assert.rejects(run([[]]),/No item/);
  const disconnected={callTool:async({name})=>{
    assert.equal(name,'get-connection-status');return {structuredContent:{state:'disconnected',autoReconnect:false,pending:false}};
  }};
  await assert.rejects(observeCycle(disconnected,endpoint,()=>assert.fail('No retry after disconnect')),/disconnected/);
});
