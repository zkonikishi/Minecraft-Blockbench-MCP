import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {checkGame} from '../scripts/ysm-game-check.mjs';

const hash=data=>createHash('sha256').update(data).digest('hex');
const read=async file=>JSON.parse(await readFile(file,'utf8'));
const save=(file,value)=>writeFile(file,JSON.stringify(value),{flag:'wx'});
const temp=()=>mkdtemp(join(process.env.BLOCKBENCH_TEST_DIR||tmpdir(),'game-check '));
// All the data below is synthetic: it exercises the declared game input format
// and must never be cited as independent measurements from a running client.
async function setup(folder,x=0){
 const model={elements:[],outliner:[{name:'foot',uuid:'f',origin:[x,0,0],children:[]}],
  animations:[{name:'walk',uuid:'a',length:1,animators:{}}]};
 await save(join(folder,'OPEN.bbmodel'),model);
 return {schema:1,source:'game',version:'test-1',modVersion:'test-2',loader:'test-3',clip:'walk',
  modelSHA256:hash(JSON.stringify(model)),coordinates:'editor-model-units',
  frames:[{time:.125,bones:[{bone:'foot',position:[x,0,0]}]}]};
}

test('game check binds to exact bytes, keeps multiple versions distinct and never overwrites',async()=>{
 const dir=await temp(),ref=await setup(dir),file=join(dir,'01.reference.json');
 await save(file,ref);
 await save(join(dir,'02.reference.json'),{...ref,modVersion:'test-4'});
 const first=await checkGame(dir);
 assert.equal(first.exitCode,0);
 assert.deepEqual(first.counts,{matched:2,different:0,invalid:0});
 const {rows,runtimeVerified}=await read(join(first.folder,'summary.json'));
 assert.equal(runtimeVerified,false);
 assert.deepEqual(rows.map(r=>r.modVersion),['test-2','test-4']);
 assert.equal(rows[0].pose.measured,1);
 const report=await read(join(first.folder,rows[0].report));
 assert.equal(report.referenceSHA256,hash(await readFile(file)));
 assert.equal(report.runtimeVerified,false);
 assert.equal(report.modelSHA256,ref.modelSHA256);
 const again=await checkGame(file);
 assert.notEqual(again.folder,first.folder);
 assert.equal(again.rows.length,1);
 assert.deepEqual(await read(join(first.folder,rows[0].report)),report);
});

test('game check matches sibling exports by hash instead of name and reports measured deltas',async()=>{
 const dir=await temp(),inbox=await temp(),out=await temp();
 const a=join(dir,'模型-export-ac_1dE'),b=join(dir,'other-export-Xb17_4');
 await mkdir(a);await mkdir(b);
 const one=await setup(a),two=await setup(b,3);
 await save(join(inbox,'a.reference.json'),two);
 one.frames[0].bones[0].position=[1,0,0];
 await save(join(inbox,'b.reference.json'),one);
 const r=await checkGame(inbox,dir,out);
 assert.equal(r.exitCode,2);
 assert.deepEqual(r.counts,{matched:1,different:1,invalid:0});
 assert.equal(r.rows[0].export,'other-export-Xb17_4');
 assert.equal(r.rows[1].pose.max,1);
 assert.deepEqual(r.rows[1].counts,{pose_delta:1});
 assert.equal((await readdir(out)).length,1);
 assert.equal((await readdir(inbox)).length,2);
});

test('game check isolates missing measurements, malformed files and editor/fixture inputs',async()=>{
 const dir=await temp(),ref=await setup(dir);
 const changes=[{source:'fixture'},{source:'blockbench'},{version:null},{modVersion:'unknown'},
  {loader:''},{frames:[],events:[]},{frames:[],textures:[{name:'t',sha256:hash('x')}]},
  {frames:[{time:0,bones:[{bone:'foot',position:null}]}]},{clip:'no such clip'},
  {modelSHA256:hash('wrong bytes')},{coordinates:'world'},{frames:undefined}];
 for(const [i,change] of changes.entries())await save(join(dir,i+'.reference.json'),{...ref,...change});
 await writeFile(join(dir,'bad.reference.json'),'{"invalid"');
 await save(join(dir,'good.reference.json'),ref);
 const r=await checkGame(dir);
 assert.equal(r.exitCode,1);
 assert.deepEqual(r.counts,{matched:1,different:0,invalid:changes.length+1});
 for(const row of r.rows.filter(row=>row.status==='invalid'))assert(row.error&&!row.report);
 assert.equal((await readdir(r.folder)).length,2);
});

test('game check will not accept EDIT instead of OPEN or use paths in a reference',async()=>{
 const inbox=await temp(),source=await temp();
 const ref=await setup(source);
 await writeFile(join(inbox,'EDIT.bbmodel'),await readFile(join(source,'OPEN.bbmodel')));
 await save(join(inbox,'x.reference.json'),{...ref,modelPath:join(source,'OPEN.bbmodel'),output:source});
 const r=await checkGame(inbox);
 assert.equal(r.exitCode,1);assert.match(r.rows[0].error,/OPEN\.bbmodel/);
 assert.deepEqual(await readdir(source),['OPEN.bbmodel']);
 await assert.rejects(checkGame(source),/1.128/);
 await assert.rejects(checkGame(join(inbox,'EDIT.bbmodel')),/reference/);
});

test('game CLI has distinct exit codes and its reports feed the matrix tool',async()=>{
 const dir=await temp(),ref=await setup(dir);
 const invoke=(...args)=>spawnSync(process.execPath,['scripts/ysm-compare.mjs',...args],{encoding:'utf8'});
 const file=join(dir,'walk.reference.json');
 await save(file,ref);
 const r=invoke('--game',file);
 assert.equal(r.status,0,r.stderr);
 const {folder}=JSON.parse(r.stdout.trim().split('\n').at(-1));
 const matrix=join(dir,'matrix.json');
 assert.equal(invoke('--matrix',folder,matrix).status,0);
 assert.equal((await read(matrix)).rows[0].measured,1);
 await save(join(dir,'delta.reference.json'),{...ref,events:[{time:0,channel:'sound',effect:'test'}]});
 assert.equal(invoke('--game',dir).status,2);
 await save(join(dir,'empty.reference.json'),{});
 assert.equal(invoke('--game',dir).status,1);
 assert.equal(invoke('--game').status,1);
});
