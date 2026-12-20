import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runtime} from './helpers.mjs';
import * as api from '../relay/api-v2.mjs';
import {catalogTool} from '../relay/tool-catalog.mjs';
import {ysmTools} from '../relay/ysm-tools.mjs';
import {preflightTool} from '../relay/server-link.mjs';

const ALL = ['read', 'edit', 'export', 'filesystem', 'advanced', 'admin'];
const editorTools = runtime.createRuntime({desktop: true, advanced: true}).list();
const localTools = [catalogTool, ...ysmTools, preflightTool];
const allTools = [...editorTools, ...localTools];

test('v2 catalogue has 57 declared public tools and maps all 320 legacy capabilities exactly once', () => {
  const names = api.V2_CATEGORIES.flatMap(category => category.tools);
  assert.equal(names.length, 57);
  assert.equal(new Set(names).size, 57);
  assert.ok(api.LEGACY_COVERAGE.length >= 320);
  assert.equal(new Set(api.LEGACY_COVERAGE.map(row => row.legacy)).size, api.LEGACY_COVERAGE.length);
  const source = readFileSync(new URL('../relay/tool-catalog.mjs', import.meta.url), 'utf8');
  const legacyNames = new Set();
  for (const match of source.matchAll(/^  (\w+): \{label:[^\n]*names:`([\s\S]*?)`/gm)) {
    for (const name of match[2].trim().split(/\s+/)) if (name) legacyNames.add(name);
  }
  // The two v2-only internal animation tools are classified by the old task
  // catalog too, but they are new capabilities rather than legacy aliases.
  for (const internal of Object.values(api.INTERNAL_TARGETS)) legacyNames.delete(internal);
  assert.equal(legacyNames.size, 320);
  for (const legacy of legacyNames) assert.ok(api.legacyLookup(legacy), 'missing mapping: ' + legacy);
  assert.equal(api.LEGACY_COVERAGE.length, legacyNames.size);
  // Every actual offline editor tool, and every relay-local legacy tool, is covered.
  assert.ok(editorTools.length >= 315);
  for (const tool of allTools) {
    if (Object.values(api.INTERNAL_TARGETS).includes(tool.name)) continue;
    assert.ok(api.legacyLookup(tool.name), 'runtime tool not mapped: ' + tool.name);
  }
  for (const row of api.v2MapRows()) {
    assert.ok(api.V2_CATEGORIES.some(category => category.tools.includes(row.tool)), row.tool);
    if (row.legacy.length) for (const legacy of row.legacy) assert.equal(legacy, legacy.trim());
  }
});

test('default v2 inventory is far smaller than legacy schemas (target: at least 65% fewer schema chars)', () => {
  const v2 = api.buildV2Tools(allTools, ALL);
  assert.ok(v2.length >= 50 && v2.length <= 70, String(v2.length));
  assert.ok(v2.length <= 57);
  assert.equal(v2.some(tool => tool.name === 'studio_list_outline'), false);
  assert.equal(v2.some(tool => tool.name === 'studio_risky_eval'), false);
  const legacySerialized = JSON.stringify(allTools);
  const v2Serialized = JSON.stringify(v2);
  const reduction = 1 - v2Serialized.length / legacySerialized.length;
  assert.ok(reduction >= 0.65, `schema character reduction was only ${(reduction * 100).toFixed(1)}%`);
  for (const tool of v2) {
    assert.equal(tool.inputSchema.properties.action.type, 'string');
    assert.equal(tool.inputSchema.properties.detail.default, 'summary');
    assert.ok(tool.description.length < 360, tool.name + ' description too long');
  }
});

test('permissions filter public tools and actions without hiding read-only capabilities', () => {
  const readOnly = api.buildV2Tools(allTools, ['read']);
  assert.equal(readOnly.some(tool => tool.name === 'mc_project_create'), false);
  assert.equal(readOnly.some(tool => tool.name === 'mc_model_create'), false);
  assert.equal(readOnly.some(tool => tool.name === 'mc_validate_project'), true);
  const reviewVisual = readOnly.some(tool => tool.name === 'mc_review_visual');
  assert.equal(reviewVisual, true);
  for (const tool of readOnly) {
    for (const action of api.availableActions(tool.name, allTools, ['read'])) {
      assert.ok(action.permission.length === 0 || (action.permission.length === 1 && action.permission[0] === 'read'), `${tool.name}.${action.name}`);
    }
  }
  const pbrRead = api.availableActions('mc_material_pbr', allTools, ['read']).map(a => a.name);
  assert(pbrRead.includes('get_material_info') && pbrRead.includes('list_materials'));
  assert(!pbrRead.includes('create_pbr_material'));
  assert.equal(api.availableActions('mc_project_create', allTools, ['read']).length, 0);
  assert(api.availableActions('mc_project_create', allTools, ['read', 'edit']).some(a => a.name === 'create'));
  const exportActions = api.availableActions('mc_export_model', allTools, ['read', 'export']);
  assert(exportActions.some(a => a.name === 'export_bbmodel'));
  assert.deepEqual(exportActions.find(a => a.name === 'export_bbmodel').permission, ['export']);
  assert.equal(api.hasPermissions(['admin'], ['edit', 'filesystem']), true);
  // Internal capabilities are only advertised when an editor actually supplies them.
  const withoutInternal = allTools.filter(tool => !Object.values(api.INTERNAL_TARGETS).includes(tool.name));
  assert.equal(api.availableActions('mc_animation_optimize', withoutInternal, ALL).length, 0);
  assert(api.availableActions('mc_animation_optimize', allTools, ALL).some(a => a.name === 'optimize'));
  assert(api.buildV2Tools(allTools, ALL).some(tool => tool.name === 'mc_animation_transition'));
});

test('unified create selects the implementation matching the supplied fields or provider', () => {
  const action = api.actionMeta('mc_project_create', 'create');
  assert.equal(api.chooseTarget(action, {}, allTools), null);
  assert.equal(api.chooseTarget(action, {name: 'hero'}, allTools), 'mc_create_project');
  assert.equal(api.chooseTarget(action, {name: 'hero', format: 'java_block', texture_width: 64, texture_height: 64}, allTools), 'anim_new_project');
  assert.equal(api.chooseTarget(action, {name: 'hero', provider: 'craft', format: 'java_block'}, allTools), 'craft_create_project');
  assert.equal(api.chooseTarget(action, {name: 'hero', provider: 'studio', format: 'free'}, allTools), 'studio_create_project');
  assert.equal(api.chooseTarget(action, {provider: 'nope', name: 'hero'}, allTools), null);
  assert.equal(api.chooseTarget(api.actionMeta('mc_project_save', 'save'), {provider: 'craft', path: 'scoped/x.bbmodel', overwrite: true}, allTools), 'craft_save_project');
});

test('v2 envelopes are uniform, summary-sized, field-selectable and never upgrade runtime verification', () => {
  const legacy = {content: [{type: 'text', text: JSON.stringify({created: 3, updated: 2, deleted: 1, warnings: ['a warning'],
    model: {elements: Array.from({length: 100}, (_, i) => ({i}))}, runtimeVerified: true, status: 'passed', nested: {a: 1, b: 2}})},
  {type: 'image', mimeType: 'image/png', data: 'aGVsbG8='}]};
  const summary = api.legacyToEnvelope(legacy, {tool: 'mc_model_create', action: 'cube', detail: 'summary', target: 'studio_place_cube'});
  assert.equal(summary.ok, true); assert.equal(summary.code, 'OK'); assert.equal(summary.runtimeVerified, false);
  assert.deepEqual(summary.changes, {created: 3, updated: 2, deleted: 1});
  assert.deepEqual(summary.warnings, ['a warning']);
  assert.equal(summary.data.model.elements._omitted, true);
  assert.deepEqual(summary.next, ['mc_validate_project', 'mc_project_save']);
  const full = api.legacyToEnvelope(legacy, {tool: 'mc_model_create', action: 'cube', detail: 'full'});
  assert.equal(full.data.model.elements.length, 100);
  assert.equal(full.runtimeVerified, false);
  assert.equal(full.data.runtimeVerified, undefined); // duplicated inner flags are lifted/removed
  const fields = api.legacyToEnvelope(legacy, {tool: 'mc_model_create', action: 'cube', detail: 'full', fields: ['status', 'nested.a', 'missing']});
  assert.deepEqual(fields.data, {status: 'passed', nested: {a: 1}});
  const minimal = api.legacyToEnvelope(legacy, {tool: 'mc_model_create', action: 'cube', detail: 'minimal'});
  assert.equal(minimal.data.model, undefined);
  assert.equal(minimal.data.status, 'passed');
  assert.equal(minimal.next, undefined);
  const failed = api.legacyToEnvelope({isError: true, content: [{type: 'text', text: 'Tool response timed out'}]}, {tool: 'mc_model_create', action: 'cube'});
  assert.equal(failed.ok, false); assert.equal(failed.code, 'EDITOR_TIMEOUT');
  assert.equal(failed.changes, undefined);
  assert.equal(failed.runtimeVerified, false);
  const result = api.mcpResult(summary, [{type: 'image', mimeType: 'image/png', data: 'aGVsbG8='}]);
  assert.equal(result.isError, undefined); assert.equal(result.content.length, 2); assert.equal(result.structuredContent, undefined);
});

test('summary projection avoids raw resource payloads and handles null in short arrays', () => {
  const data = {flags:[null,true,0,1],model:{elements:Array.from({length:400},(_,id)=>({id}))},
    preview:'data:image/png;base64,'+'A'.repeat(10000), scenes:[{values:[null,true,0,1]}]};
  const result = {content:[{type:'text',text:JSON.stringify(data)}]};
  const summary=api.legacyToEnvelope(result);
  assert.deepEqual(summary.data.flags,data.flags);
  assert.equal(summary.data.preview._resource,true);
  assert.ok(JSON.stringify(summary).length<800);
  const filtered=api.legacyToEnvelope(result,{fields:['model.elements.310.id']});
  assert.deepEqual(filtered.data,{model:{elements:{310:{id:310}}}});
  assert.equal(api.legacyToEnvelope(result,{detail:'full'}).data.preview,data.preview);
});

test('brief quality summaries omit empty count maps only; retain findings and selected fields', () => {
  const data={brief:true,geometry:{uv:{total:0,counts:{}},shape:{total:1,counts:{overlap:1}}}};
  const result={content:[{type:'text',text:JSON.stringify(data)}]};
  const env = opts=>api.legacyToEnvelope(result,{target:'mc_quality_pass',tool:'mc_quality_pass',...opts});
  assert.deepEqual(env().data.geometry,{uv:{total:0},shape:data.geometry.shape});
  assert.deepEqual(env({detail:'full'}).data,data);
  const selected=env({fields:['geometry.uv']});
  assert.deepEqual(selected.data.geometry.uv,data.geometry.uv);
  assert.equal(selected.next,undefined);
});
