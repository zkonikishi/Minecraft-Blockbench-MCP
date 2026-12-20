import {repairTool} from './model-repair.js';
import {fxTool} from './ysm-fx.js';
import {director} from './ysm-director.js';
import {blockbench52} from './blockbench-52.js';
import {studioTools} from './studio.js';
import {makeTool} from './make-creature.js';
import {designTool} from './design.js';
import {buildBatchTool} from './build-batch.js';
import {contextTool} from './context.js';
import { ToolRegistry, zodTool, type ToolDefinition } from './registry.js';
import { z } from './schema.js';
import { vendorTools } from './vendor-runtime.mjs';
import { creatureTools, scaffoldPlan } from './creature-tools.js';
import { workflowTools } from './workflow-tools.js';
import { importTools } from './import-tools.js';
import { craftengineTools } from './craftengine-tools.js';
import { visualTools } from './visual-tools.js';
import { animationQualityTools } from './animation-quality.js';
import { animationOptimizationTools } from './animation-optimize.js';
import { modelLodTools } from './model-lod.js';
import { VERSION } from './version.js';
const DESKTOP_ONLY=new Set(['craft_propose_scoped_directory','craft_save_project','craft_export_model','craft_import_texture_png','craft_export_texture_png','anim_load_project','anim_save_project','anim_export_project','anim_export_model','anim_import_texture','studio_export_model','studio_save_checkpoint','studio_capture_app_screenshot']);
const PANEL_ONLY=new Set(['anim_request_review','anim_wait_review','anim_ask_user']);
const ADVANCED=new Set(['studio_risky_eval','studio_trigger_action','studio_emulate_clicks','studio_fill_dialog','anim_execute_script','anim_install_plugin','anim_uninstall_plugin']);
// These factories use the active editor at call time. Never cache visual
// baselines, a provider session, the queue, mode gates or the status closure.
let authoring:ToolDefinition[]|undefined;
let animationChecks:ToolDefinition[]|undefined;

export function createRuntime(options:{desktop?:boolean;advanced?:boolean}={}) {
  const registry=new ToolRegistry();
  const unavailable:{name:string;reason:string}[]=[];
  for(const tool of vendorTools()) {
    if(PANEL_ONLY.has(tool.name)){unavailable.push({name:tool.name,reason:'requires upstream Copilot panel; use the MCP client conversation for review'});continue;}
    if(!options.desktop&&DESKTOP_ONLY.has(tool.name)){unavailable.push({name:tool.name,reason:'desktop-only; use mc_export_bbmodel in Web'});continue;}
    if(!options.advanced&&ADVANCED.has(tool.name)){unavailable.push({name:tool.name,reason:'enable Advanced tools locally and reconnect'});continue;}
    registry.add(tool);
  }
  authoring??=[...creatureTools(),...workflowTools(),...importTools(),...craftengineTools()];
  animationChecks??=animationQualityTools();
  for(const tool of authoring)registry.add(tool);
  registry.add(designTool(scaffoldPlan));
  registry.add(makeTool(scaffoldPlan));
  for(const tool of studioTools(scaffoldPlan,registry.definitions))registry.add(tool);
  registry.add(blockbench52());
  registry.add(director());
  registry.add(fxTool());
  registry.add(contextTool());
  registry.add(buildBatchTool());
  registry.add(repairTool());
  for(const tool of visualTools(registry.definitions))registry.add(tool);
  for(const tool of animationChecks)registry.add(tool);
  for(const tool of animationOptimizationTools())registry.add(tool);
  for(const tool of modelLodTools())registry.add(tool);
  registry.add(zodTool('mc_status','Inspect this connection, available tool families, project and engine authoring profile.',z.object({brief:z.boolean().default(false)}).strict(),({brief})=>({
    name:'Minecraft Blockbench MCP',version:VERSION,mode:options.desktop?'desktop':'web',
    project:(globalThis as any).Project?{name:(globalThis as any).Project.name,uuid:(globalThis as any).Project.uuid,format:(globalThis as any).Format?.id}:null,
    toolCount:registry.definitions.size,...(brief?{unavailableCount:unavailable.length}:{unavailable}),targets:['BetterModel','ModelEngine','CraftEngine'],runtimeVerified:false,
  }),{annotations:{readOnlyHint:true}}));
  return registry;
}
