import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
export const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
/** Single source of truth for every advertised version string. */
const manifest = JSON.parse(readFileSync(resolve(root,'package.json'),'utf8'));
export const version = manifest.version;
export const protocolVersion = Number.isInteger(manifest.mcpProtocol) ? manifest.mcpProtocol : 2;
export function bundleOptions() {
  return {bundle:true,platform:'neutral',target:'es2022',legalComments:'inline',mainFields:['module','main'],external:['fs','path','net'],
    define:{__MCP_VERSION__:JSON.stringify(version),__MCP_PROTOCOL__:JSON.stringify(protocolVersion)},
    alias:{'@/lib/factories':resolve(root,'src/jason-factory.ts'),'@':resolve(root,'vendor/jason'),
      '@blockbench-mcp/shared':resolve(root,'vendor/swag/packages/shared/src/index.ts')},
    plugins:[{name:'upstream-adapters',setup(build){
      // Swag packs using project units. Generic projects also store UV units on
      // each texture. Keep both in sync during the same tracked pack operation.
      build.onLoad({filter:/vendor[\\/]swag[\\/]packages[\\/]plugin[\\/]src[\\/]paint[\\/]pack-uv\.ts$/},args=>{
        const source=readFileSync(args.path,'utf8');
        const adapter=JSON.stringify(resolve(root,'src/pack-atlas.ts').replaceAll('\\','/'));
        const setup='  const fixed =', apply='      for (const c of list) texture?.applyToCube';
        if(!source.includes(setup)||!source.includes(apply)) throw Error('Pinned UV packing boundary changed');
        const code=source.replace(setup,
          '  const atlas=repackAtlas(texture?.uuid,selected,opts.auto_resize!==false);\n'+
          '  if(atlas){texW=Math.max(texW,atlas.width);texH=Math.max(texH,atlas.height);}\n'+setup)
          .replace(apply,'      if(atlas){Project.texture_width=atlas.uv_width=texW;Project.texture_height=atlas.uv_height=texH;}\n'+apply);
        return {contents:'import {repackAtlas} from '+adapter+';\n'+code,loader:'ts'};
      });
      // Swag's RPC still imports the Zod 3 schema converter; its live validators are Zod 4.
      build.onResolve({filter:/^zod-to-json-schema$/},args=>args.importer.replaceAll('\\','/').endsWith('/swag/packages/plugin/src/mcp/rpc.ts')?{path:resolve(root,'src/schema.ts')}:undefined);
      build.onResolve({filter:/^zod$/},()=>({path:resolve(root,'src/schema.ts')}));
      build.onLoad({filter:/vendor[\\/]swag[\\/]packages[\\/]plugin[\\/]src[\\/]host[\\/]preview-port\.ts$/},args=>{
        const original=readFileSync(args.path,'utf8');
        const start=original.indexOf('  const corners = visible.flatMap(cubeWorldCorners);');
        const end=original.indexOf('  const directions:',start);
        if(start<0||end<0||!original.slice(start,end).includes('const radius = Math.max('))
          throw Error('Pinned screenshot framing boundary changed');
        const adapter=JSON.stringify(resolve(root,'src/posed-bounds.ts').replaceAll('\\','/'));
        const fit='  const {center,radius}=posedExtent(visible)??{center:[0,0,0],radius:1};\n';
        return {contents:'import {posedExtent} from '+adapter+';\n'+original.slice(0,start)+fit+original.slice(end),loader:'ts'};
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
          .replace(/async function loadSearchResults\([\s\S]*?(?=function coachLines\()/,'');
        // Keep ordinary command responses valid JSON for existing MCP clients.
        // Detailed guides and plans still use the upstream human-readable formatter.
        const jsonForward='coachText(await callBlockbench(action, args))';
        if(!contents.includes('function coachLines(')||!contents.includes(jsonForward)||contents.includes('downloadResult('))
          throw Error('Pinned coach / reference adapter boundary changed');
        return {contents:contents.replace(jsonForward,'text(await callBlockbench(action, args))'),loader:'ts',resolveDir:resolve(args.path,'..')};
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
        // Workflow gates and coaching wrap the command table in 0.5.0. Keep dispatch,
        // not the server, panel or argument trace that surrounds it.
        const dispatchStart=original.indexOf('async function dispatch(action, params) {',end);
        const dispatchEnd=original.indexOf('const MAX_BODY =',dispatchStart);
        if(dispatchStart<0||dispatchEnd<dispatchStart)throw Error('Pinned dispatch boundary changed');
        const dispatch=original.slice(dispatchStart,dispatchEnd).replace(/^\s*log(?:Activity|Trace)\(.*$/gm,'');
        if(!dispatch.includes('buildGate(action,')||!dispatch.includes('coachAfter(action,'))
          throw Error('Missing upstream workflow hooks');
        const faceLookup='const tex = findTexture(fd.texture);';
        const extracted=original.slice(start,end);
        if(extracted.split(faceLookup).length!==3)throw new Error('Pinned face texture adapter boundary changed');
        const adapted=extracted.replaceAll(faceLookup,'if (fd.texture === null) { face.texture = null; continue; }\n\t\t\t'+faceLookup);
        return {contents:`const PROTOCOL_VERSION=1;\n${state}\nfunction scriptsAllowed(){return globalThis.settings?.minecraft_blockbench_mcp_advanced?.value === true;}\n${adapted}\n${dispatch}\nexport { commands, applyFaces, dispatch };`,loader:'js',resolveDir:root};
      });
      build.onLoad({filter:/vendor[\\/]swag[\\/]packages[\\/]plugin[\\/]src[\\/]mcp[\\/]rpc\.ts$/},args=>({
        contents:readFileSync(args.path,'utf8')+'\nexport { listTools, callTool };\n',loader:'ts'}));
      build.onLoad({filter:/vendor[\\/]swag[\\/]packages[\\/]shared[\\/]src[\\/]protocol-base\.ts$/},args=>({
        contents:readFileSync(args.path,'utf8').replace('export const PROJECT_FORMATS = [','export const PROJECT_FORMATS = ["free", '),loader:'ts'}));
    }}]};
}
