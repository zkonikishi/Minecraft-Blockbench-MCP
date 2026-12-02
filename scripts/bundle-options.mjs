import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
export const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
/** Single source of truth for every advertised version string. */
export const version = JSON.parse(readFileSync(resolve(root,'package.json'),'utf8')).version;
export function bundleOptions() {
  return {bundle:true,platform:'neutral',target:'es2022',legalComments:'inline',mainFields:['module','main'],external:['fs','path','net'],
    define:{__MCP_VERSION__:JSON.stringify(version)},
    alias:{'@/lib/factories':resolve(root,'src/jason-factory.ts'),'@':resolve(root,'vendor/jason'),
      '@blockbench-mcp/shared':resolve(root,'vendor/swag/packages/shared/src/index.ts')},
    plugins:[{name:'upstream-adapters',setup(build){
      // Swag's RPC still imports the Zod 3 schema converter; its live validators are Zod 4.
      build.onResolve({filter:/^zod-to-json-schema$/},args=>args.importer.replaceAll('\\','/').endsWith('/swag/packages/plugin/src/mcp/rpc.ts')?{path:resolve(root,'src/schema.ts')}:undefined);
      build.onResolve({filter:/^zod$/},()=>({path:resolve(root,'src/schema.ts')}));
      build.onLoad({filter:/vendor[\\/]swag[\\/]packages[\\/]plugin[\\/]src[\\/]host[\\/]preview-port\.ts$/},args=>{
        const original=readFileSync(args.path,'utf8');
        if(!original.includes('visible.flatMap(cubeWorldCorners)'))throw Error('Pinned screenshot framing boundary changed');
        return {contents:`import {posedCubeCorners} from ${JSON.stringify(resolve(root,'src/posed-bounds.ts').replaceAll('\\','/'))};\n`+original.replace('visible.flatMap(cubeWorldCorners)','visible.flatMap(posedCubeCorners)'),loader:'ts'};
      });
      build.onLoad({filter:/vendor[\\/]jason[\\/]lib[\\/]constants\.ts$/},args=>({contents:readFileSync(args.path,'utf8').replace(' assert { type: "json" }',''),loader:'ts'}));
      build.onResolve({filter:/^\.\/client\.js$/},args=>args.importer.replaceAll('\\','/').includes('/vendor/sosadly/')?{path:resolve(root,'src/sosadly-client.mjs')}:undefined);
      // The upstream catalogue also serves a Node image-search server. Keep its
      // network handlers out of the editor; retain local reference image loading.
      build.onLoad({filter:/vendor[\\/]sosadly[\\/]src[\\/]tools\.ts$/},args=>{
        const source=readFileSync(args.path,'utf8');
        const start=source.indexOf('  {\n    name: "find_references"');
        const end=source.indexOf('  forwardWithImages(\n    "zoom_reference"',start);
        if(start<0||end<start)throw Error('Pinned reference tool boundary changed');
        const local='  forward("load_reference","Load a local reference image from data_url or a desktop path.",obj({data_url:{type:"string"},path:{type:"string"},name:{type:"string"},overlay:{type:"boolean"},opacity:{type:"number"}})),\n';
        const contents=(source.slice(0,start)+local+source.slice(end))
          .replace(/import \{\s*searchReferences,[^}]*\} from "\.\/references\.js";/,'')
          .replace(/async function loadSearchResults\([\s\S]*?(?=function shotsResult\()/,'');
        return {contents,loader:'ts',resolveDir:resolve(args.path,'..')};
      });
      build.onResolve({filter:/^sosadly-commands$/},()=>({path:'commands',namespace:'sosadly'}));
      build.onLoad({filter:/.*/,namespace:'sosadly'},()=>{
        const original = readFileSync(resolve(root,'vendor/sosadly/plugin/blockbench_mcp.js'),'utf8');
        const stateStart = original.indexOf('const G =');
        const stateEnd = original.indexOf('// Blockbench gives plugins');
        if(stateStart<0||stateEnd<stateStart)throw new Error('Pinned state boundary changed');
        const state=original.slice(stateStart,stateEnd).replaceAll('globalThis.__BLOCKBENCH_MCP__','globalThis.__MINECRAFT_BLOCKBENCH_ANIM__');
        const start = original.indexOf('function requireProject()');
        const end = original.indexOf('// HTTP server');
        if(start<0||end<start)throw new Error('Pinned sosadly extraction boundary changed');
        const faceLookup='const tex = findTexture(fd.texture);';
        const extracted=original.slice(start,end);
        if(extracted.split(faceLookup).length!==3)throw new Error('Pinned face texture adapter boundary changed');
        const adapted=extracted.replaceAll(faceLookup,'if (fd.texture === null) { face.texture = null; continue; }\n\t\t\t'+faceLookup);
        return {contents:`const PROTOCOL_VERSION=1;\n${state}\nfunction scriptsAllowed(){return globalThis.settings?.minecraft_blockbench_mcp_advanced?.value === true;}\n${adapted}\nexport { commands, applyFaces };`,loader:'js',resolveDir:root};
      });
      build.onLoad({filter:/vendor[\\/]swag[\\/]packages[\\/]plugin[\\/]src[\\/]mcp[\\/]rpc\.ts$/},args=>({
        contents:readFileSync(args.path,'utf8')+'\nexport { listTools, callTool };\n',loader:'ts'}));
      build.onLoad({filter:/vendor[\\/]swag[\\/]packages[\\/]shared[\\/]src[\\/]protocol-base\.ts$/},args=>({
        contents:readFileSync(args.path,'utf8').replace('export const PROJECT_FORMATS = [','export const PROJECT_FORMATS = ["free", '),loader:'ts'}));
    }}]};
}
