import {build} from 'esbuild';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {root} from './bundle-options.mjs';
const output=resolve(process.env.BLOCKBENCH_TEST_DIR||resolve(root,'.test-output'),'upstream');
mkdirSync(output,{recursive:true});
const shared=resolve(root,'vendor/swag/packages/shared/src');
const tests=[];
for(const name of ['protocol.test','smoke-contract.test','uv-mode.test']) {
  const file=join(output,`${name}.mjs`);
  await build({entryPoints:[join(shared,`${name}.ts`)],bundle:true,platform:'node',format:'esm',outfile:file,
    define:{'import.meta.url':JSON.stringify(pathToFileURL(join(shared,`${name}.ts`)).href)}});tests.push(file);
}
for(const name of ['bedrock-host.test','startup.test']) {
  const original=resolve(root,`vendor/swag/packages/plugin/tests/${name}.mjs`);
  let source=readFileSync(original,'utf8');
  if(name==='bedrock-host.test'){
    // Adapt the generated harness, not the hash-pinned vendor files. URL.pathname
    // leaves spaces as %20 and is not a native Windows path.
    const suffix=String.raw`.pathname.replace(/^\/(\w:)/, "$1")`;
    for(const relative of ['../src','../src/host/node-modules.ts']){
      const url='new URL('+JSON.stringify(relative)+', import.meta.url)';
      if(!source.includes(url+suffix))throw Error('Pinned host test path changed: '+relative);
      source=source.replace(url+suffix,()=>JSON.stringify(fileURLToPath(new URL(relative,pathToFileURL(original)))));
    }
  }
  source=source.replace('from "esbuild"',`from ${JSON.stringify(pathToFileURL(resolve(root,'node_modules/esbuild/lib/main.js')).href)}`);
  source=source.replaceAll('import.meta.url',JSON.stringify(pathToFileURL(original).href));
  source=source.replaceAll('await build({',`await build({ alias: {"@blockbench-mcp/shared":${JSON.stringify(join(shared,'index.ts'))}},`);
  const file=join(output,`${name}.mjs`);writeFileSync(file,source);tests.push(file);
}
const sosadly=resolve(root,'vendor/sosadly');
for(const name of ['plugin-generators','plugin-bridge','plugin-commands','plugin-shapes','plugin-coach'])
  tests.push(join(sosadly,'test',name+'.test.js'));
// Catalogue tests expect a Node dist/ build, not our editor adapter.
for(const name of ['tools','references']){
  const file=join(output,'sosadly-'+name+'.test.mjs');
  await build({entryPoints:[join(sosadly,'test',name+'.test.js')],bundle:true,platform:'node',format:'esm',outfile:file,
    plugins:[{name:'upstream-test-dist',setup(b){b.onResolve({filter:/^\.\.\/dist\/(tools|references)\.js$/},a=>({path:join(sosadly,'src',a.path.split('/').pop().replace('.js','.ts'))}));}}]});
  tests.push(file);
}
const run=spawnSync(process.execPath,['--test',...tests],{cwd:root,stdio:'inherit',env:process.env});
process.exitCode=run.status??1;
