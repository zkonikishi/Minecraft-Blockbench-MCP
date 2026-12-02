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
