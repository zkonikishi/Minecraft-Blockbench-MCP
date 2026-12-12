import { registerDisplayTools } from '../vendor/jason/server/tools/display.ts';
import { registerAnimationTools } from '../vendor/jason/server/tools/animation.ts';
import { registerArmatureTools } from '../vendor/jason/server/tools/armature.ts';
import { registerCameraTools } from '../vendor/jason/server/tools/camera.ts';
import { registerCubesTools } from '../vendor/jason/server/tools/cubes.ts';
import { registerElementTools } from '../vendor/jason/server/tools/element.ts';
import { registerExportTools } from '../vendor/jason/server/tools/export.ts';
import { registerGeckolibTools } from '../vendor/jason/server/tools/geckolib.ts';
import { registerHistoryTools } from '../vendor/jason/server/tools/history.ts';
import { registerImportTools } from '../vendor/jason/server/tools/import.ts';
import { registerMaterialInstanceTools } from '../vendor/jason/server/tools/material-instances.ts';
import { registerMeshTools } from '../vendor/jason/server/tools/mesh.ts';
import { registerPaintTools } from '../vendor/jason/server/tools/paint.ts';
import { registerProjectTools } from '../vendor/jason/server/tools/project.ts';
import { registerTextureTools } from '../vendor/jason/server/tools/texture.ts';
import { registerUITools } from '../vendor/jason/server/tools/ui.ts';
import { registerUVTools } from '../vendor/jason/server/tools/uv.ts';
import { listTools, callTool } from '../vendor/swag/packages/plugin/src/mcp/rpc.ts';
import { createSession } from '../vendor/swag/packages/plugin/src/session.ts';
import { tools as animationTools } from '../vendor/sosadly/src/tools.ts';
import Ajv from 'ajv';
import { importedJasonTools } from './jason-factory.ts';

// Upstream playbooks name the standalone commands. Explain the local mapping
// without renaming user-supplied parts, material keys or JSON result fields.
const guideNote='Local MCP: prepend anim_ to guide commands (plan_model → anim_plan_model). Use tools/list for availability. Use anim_load_reference for local images and chat for review; online search and the standalone panel are not included.\n\n';
// Only schemas are shared across reconnects. Scope and execution state stay
// on the new session. Ajv caches validators by the stable schema object.
let craftSpecs,ajv;
let registered = false;
export function vendorTools() {
  if (!registered) {
    for (const register of [registerDisplayTools,registerAnimationTools,registerArmatureTools,registerCameraTools,registerCubesTools,
      registerElementTools,registerExportTools,registerGeckolibTools,registerHistoryTools,registerImportTools,registerMaterialInstanceTools,
      registerMeshTools,registerPaintTools,registerProjectTools,registerTextureTools,registerUITools,registerUVTools]) register();
    registered = true;
  }
  const session = createSession();
  craftSpecs??=listTools().tools;
  return [
    ...craftSpecs.map(tool=>({...tool,name:`craft_${tool.name}`,description:`[Craft / SwagRee] ${tool.description}`,
      projectChange:tool.name==='create_project', execute:args=>callTool(session,tool.name,args)})),
    ...importedJasonTools,
    ...animationTools.map(tool=>{
      let validate;
      return {name:`anim_${tool.name}`,description:`[Animation / sosadly] ${tool.description}`,inputSchema:tool.inputSchema,
        projectChange:['new_project','load_project','close_project'].includes(tool.name),
        validate:args=>{
          // Only pinned, bundled schemas reach this compiler. The registry test
          // checks all their meta-schemas up front; validate every client payload here.
          ajv??=new Ajv({strict:false,allErrors:true,validateSchema:false});
          validate??=ajv.compile(tool.inputSchema);
          if(!validate(args))throw new Error(ajv.errorsText(validate.errors));
          return args;
        },
        execute:async args=>{
          const content=await tool.handler(args);
          if((tool.name==='get_guide'||tool.name==='plan_model')&&content[0]?.type==='text')
            content[0]={...content[0],text:guideNote+content[0].text};
          return {content};
        }};
    }),
  ];
}
export { createProject } from '../vendor/swag/packages/plugin/src/bb/project.ts';
export { applyGeometryBatch } from '../vendor/swag/packages/plugin/src/geometry/batch.ts';
export { upsertAnimation } from '../vendor/swag/packages/plugin/src/commands/animation.ts';
