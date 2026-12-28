import {compileFX} from './skill-effects.mjs';
import {compileScene} from './scene-link.mjs';
import {combatPreview} from './combat-link.mjs';
// Relay-local Server MCP helpers. They never launch a Minecraft client or
// connect to a server; they only transform/scoped-validate caller-provided
// data or query the connected editor's in-memory export preview.
import {createHash} from 'node:crypto';

export const SERVER_TARGETS = ['bettermodel', 'modelengine'];
const isObj = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const textList = value => Array.isArray(value) ? value : value === undefined ? [] : [value];
const asText = value => typeof value === 'string' ? value : value == null ? '' : (() => { try { return JSON.stringify(value); } catch { return String(value); } })();

/**
 * Build a live-editor handoff manifest from `mc_export_engine_variants` output.
 * Byte serialization matches scripts/server-mcp-link.mjs stageModels so the
 * same SHA-256 can be verified by that CLI. No files are written here.
 */
export function packageVariants(exportResult) {
  const variants = exportResult?.variants;
  if (!Array.isArray(variants)) return {ok: false, issues: ['Editor export did not return a variants array'], files: [], manifest: null};
  const issues = [], files = [], models = {};
  if(variants.length!==SERVER_TARGETS.length)issues.push('Expected exactly two engine variants');
  for (const target of SERVER_TARGETS) {
    const variant = variants.find(item => item?.target === target);
    if (!variant) { issues.push(`Missing editor export for ${target}`); continue; }
    if (variant.report?.ok !== true) { issues.push(`${target} export report is not ok`); continue; }
    const model = variant.model;
    if (!isObj(model) || !Array.isArray(model.elements) || model.elements.length === 0) {
      issues.push(`${target} model is empty or has no elements array`);
      continue;
    }
    const bytes = Buffer.from(JSON.stringify(model, null, 2), 'utf8');
    const digest = sha256(bytes);
    models[target] = digest;
    files.push({target, bytes: bytes.length, sha256: digest, elements: model.elements.length,
      animations: Array.isArray(model.animations) ? model.animations.length : 0,
      textures: Array.isArray(model.textures) ? model.textures.length : 0});
  }
  if (issues.length) return {ok: false, issues, files, manifest: null};
  return {ok: true, issues: [], manifest: {schema: 1, source: 'live-blockbench-mcp', models}, files,
    note: 'Manifest and hashes only; this tool writes no files and does not contact a Minecraft server.',
    verification: {serverVerified: false, runtimeVerified: false}};
}

/**
 * Validate caller-supplied handoff bytes against a handoff manifest.
 * `models` accepts parsed bbmodel objects (pretty-printed with 2 spaces, as
 * the CLI exports them); `filesBase64` accepts exact raw bytes instead.
 */
export function validatedCast(cast){
  const result=new Map();
  if(cast===undefined)return result;
  if(!isObj(cast)||Object.keys(cast).length>7)throw Error('SCENE_CAST_LIMIT');
  let total=0;
  for(const [id,item] of Object.entries(cast)){
    if(!isObj(item)||!(/^[a-z][a-z0-9_]{0,47}$/).test(id)||
      Object.keys(item).some(k=>!['manifest','models','filesBase64'].includes(k))||
      (item.models!==undefined)===(item.filesBase64!==undefined))throw Error('SCENE_CAST_INPUT');
    const proof=checkHandoff(item,decoded=>{
      for(const engine of SERVER_TARGETS){
        const m=decoded[engine];
        if((m.model_identifier||m.name)!==id)throw Error('SCENE_CAST_ID: '+id);
      }
      result.set(id,{model:decoded.modelengine,manifest:item.manifest});
    });
    if(!proof.ok)throw Error('SCENE_CAST_HASH: '+id+' '+proof.issues.join('; '));
    total+=proof.files.reduce((n,f)=>n+f.bytes,0);
    if(total>64*1024*1024)throw Error('SCENE_CAST_SIZE');
  }
  return result;
}
export function validateHandoff(args={}){return checkHandoff(args)}
function checkHandoff({manifest, models, filesBase64, combat, scene, cast, fx},onVerified) {
  const decoded = {};
  const issues = [];
  let hashesMatch = true, modelsValid = true;
  if (!isObj(manifest) || manifest.schema !== 1 || !isObj(manifest.models)) {
    return {ok: false, issues: ['manifest must be an object with schema:1 and models'], files: [],
      verification: {serverVerified: false, runtimeVerified: false}};
  }
  if (models !== undefined && !isObj(models)) issues.push('models must be an object');
  if (filesBase64 !== undefined && !isObj(filesBase64)) issues.push('filesBase64 must be an object');
  const files = [];
  for (const target of SERVER_TARGETS) {
    const expected = manifest.models[target];
    if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/i.test(expected)) { issues.push(`manifest hash for ${target} is missing or invalid`); hashesMatch = false; modelsValid = false; continue; }
    let bytes;
    if (isObj(filesBase64) && Object.hasOwn(filesBase64, target)) {
      const encoded = filesBase64[target];
      if (typeof encoded !== 'string' || encoded.length > 48 * 1024 * 1024 || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) {
        issues.push(`filesBase64.${target} is not valid bounded base64`);
        hashesMatch = false; modelsValid = false;
        continue;
      }
      bytes = Buffer.from(encoded, 'base64');
    } else if (isObj(models) && Object.hasOwn(models, target)) {
      if (!isObj(models[target])) { issues.push(`models.${target} must be a parsed bbmodel object`); hashesMatch = false; modelsValid = false; continue; }
      bytes = Buffer.from(JSON.stringify(models[target], null, 2), 'utf8');
    } else { issues.push(`No model bytes supplied for ${target}`); hashesMatch = false; modelsValid = false; continue; }
    let parsed;
    try { parsed = JSON.parse(bytes.toString('utf8')); }
    catch { issues.push(`${target} is not valid JSON`); parsed = null; modelsValid = false; }
    decoded[target] = parsed;
    const elements = Array.isArray(parsed?.elements) ? parsed.elements.length : 0;
    if (!elements) { issues.push(`${target} has no non-empty elements array`); modelsValid = false; }
    const actual = sha256(bytes); const matches = actual === expected.toLowerCase();
    if (!matches) { issues.push(`${target} SHA-256 does not match the manifest`); hashesMatch = false; }
    files.push({target, bytes: bytes.length, sha256: actual, expected: expected.toLowerCase(), matches,
      elements, animations: Array.isArray(parsed?.animations) ? parsed.animations.length : 0});
  }
  let preview;
  if (!issues.length && combat !== undefined) {
    try { preview = combatPreview(combat, decoded, manifest); }
    catch(e) { issues.push(e.message); }
  }
  if(!issues.length&&onVerified)onVerified(decoded);
  if(cast!==undefined&&scene===undefined)issues.push('SCENE_CAST_WITHOUT_SCENE');
  let effects;
  if(!issues.length&&fx!==undefined){
    try{effects=compileFX(fx,decoded.modelengine);}
    catch(e){issues.push('FX: '+e.message.slice(0,320));}
  }
  let cinematic;
  if(!issues.length&&scene!==undefined){
    try{cinematic=compileScene(scene,decoded.modelengine,manifest,validatedCast(cast));}
    catch(e){issues.push(e.message);}
  }
  return {ok: issues.length === 0, issues, files, ...(effects?{fx:effects}:{}), ...(cinematic?{scene:cinematic}:{}), ...(preview ? {combat:preview} : {}), manifestSchema: 1, hashesMatch, modelsValid,
    verification: {serverVerified: false, runtimeVerified: false},
    note: 'Offline manifest validation only; loading the model into a Minecraft server is a separate check.'};
}

const REPAIR_RULES = [
  {area: 'bones', pattern: /bone|skeleton|骨骼/i,
    suggestion: '核对骨骼名称、层级与旋转中心：mc_bone_query / mc_bone_edit / mc_inspect_nodes；同时对照目标的骨骼名称映射。'},
  {area: 'animation', pattern: /animation|clip|keyframe|controller|timeline|动画|关键帧/i,
    suggestion: '核对动画名、时长、循环与控制器时间轴：mc_animation_query / mc_review_animation / mc_animation_preview；必要时用 mc_animation_optimize 或 mc_animation_transition。'},
  {area: 'texture', pattern: /texture|texture|uv|material|贴图|纹理|材质/i,
    suggestion: '核对贴图引用、UV 空间与材质通道：mc_texture_query / mc_uv_optimize / mc_validate_project；再重新导出目标变体。'},
  {area: 'hitbox', pattern: /hitbox|collision|height|width|size|碰撞箱|实体高度/i,
    suggestion: '核对碰撞箱、实体高度与包围盒：mc_model_measure / mc_model_query / mc_model_create.convert_hitbox；比较目标引擎的实体参数。'},
  {area: 'spawn', pattern: /spawn|position|ground|feet|foot|出生|贴地|脚底/i,
    suggestion: '核对出生位置、脚底贴地与重心：mc_validate_project.quality_pass 的接触检查与 mc_review_animation；在隔离世界复测。'},
  {area: 'dependencies', pattern: /dependen|resource|missing|unknown model|model id|pack|依赖|资源|模型 id/i,
    suggestion: '核对模型 ID、资源依赖与资源包路径：mc_validate_project / mc_export_model；与 Server MCP 的模型 ID 对照表逐项核对。'},
  {area: 'export', pattern: /export|codec|manifest|json|导出/i,
    suggestion: '重新检查导出报告并校验交接清单：mc_export_model.export_engine_variants / mc_server_package / mc_server_validate。'},
];

export function classifyFeedbackText(text) {
  const value = asText(text);
  const rule = REPAIR_RULES.find(item => item.pattern.test(value));
  return {text: value.slice(0, 1000), area: rule?.area ?? 'general',
    suggestion: rule?.suggestion ?? '定位日志中的具体错误码后重新做隔离验收；不要自动反复重装或重启服务器。'};
}

/**
 * Interpret a caller-supplied observation receipt. It never talks to a server
 * and never upgrades visual/runtime verification from observation alone.
 */
export function feedbackFromReceipt({receipt} = {}) {
  if (!isObj(receipt)) return {ok: false, issues: ['receipt must be an object'], verification: {serverVerified: false, runtimeVerified: false}};
  const protocolObserved = receipt.protocolObserved === true;
  const displaysObserved = Number(receipt.itemDisplayCount) > 0 ||
    (typeof receipt.entities === 'string' && /item_display/i.test(receipt.entities));
  const errorReported = Boolean(receipt.error) || textList(receipt.errors).length > 0;
  const texts = [];
  for (const key of ['error', 'message', 'errors', 'warnings', 'findings', 'log', 'engineErrors', 'engineWarnings']) for (const item of textList(receipt[key])) if (item) texts.push(item);
  const findings = [...new Set(texts.map(asText))].filter(Boolean).map(classifyFeedbackText);
  const status = errorReported ? 'failed' : (protocolObserved && displaysObserved ? 'observed' : 'incomplete');
  const repairSuggestions = [];
  if (!protocolObserved) repairSuggestions.push('先确认 Server MCP 的协议握手、端口与版本，再解释模型问题。');
  if (!displaysObserved) repairSuggestions.push('检查是否成功召唤实体、资源包是否加载、模型 ID 是否匹配，再检查几何。');
  if (errorReported) repairSuggestions.push('按日志修复后只在新的隔离环境中复测；不要自动重试未知结果的服务器写入。');
  for (const finding of findings) repairSuggestions.push(finding.suggestion);
  return {ok: true, status,
    checks: {protocolObserved, displaysObserved, errorReported, itemDisplayCount: Number.isFinite(Number(receipt.itemDisplayCount)) ? Number(receipt.itemDisplayCount) : null},
    findings, repairSuggestions: [...new Set(repairSuggestions)],
    verification: {serverVerified: false, visualVerified: false, runtimeVerified: false},
    note: 'Offline interpretation of supplied feedback only; no server connection was made and visual/runtime results remain unverified.'};
}
