// Regenerate the public v2 API catalogue and old -> new mapping documentation.
import {mkdirSync, writeFileSync, readFileSync, renameSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as api from '../relay/api-v2.mjs';
import {VERSION, PROTOCOL_VERSION} from '../relay/protocol.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function writeDoc(path,value){
  const tmp=path+'.'+process.pid+'.tmp';
  writeFileSync(tmp,value,{flag:'wx'});renameSync(tmp,path);
}
const docs = resolve(root, 'docs');
mkdirSync(docs, {recursive: true});
const rows = api.v2MapRows();
const internalTargets = new Set(Object.values(api.INTERNAL_TARGETS));
const declared = api.V2_CATEGORIES.flatMap(category => category.tools);
const previous = JSON.parse(readFileSync(resolve(docs,'reports/baseline-routes.json'),'utf8'));
const ALL_TOOL_NAMES = Object.values(previous).flat();
const migration = rows.flatMap(({tool,action,targets}) =>
  (tool==='mc_tool_catalog' && action==='list' ? ['mc_tool_catalog'] : targets).map(legacy => ({
    legacy, tool, action, ...(targets.length>1 ? {provider:legacy.split('_')[0]} : {})
  })));
const mappedLegacy = new Set(migration.map(row => row.legacy));
const unmappedLegacy = ALL_TOOL_NAMES.filter(name => !mappedLegacy.has(name));
if (unmappedLegacy.length || mappedLegacy.size !== migration.length) throw Error('Missing or duplicate adapter');
const tools = declared.map(name => {
  const category = api.V2_CATEGORIES.find(item => item.tools.includes(name));
  const spec = api.toolSpec(name);
  const actions = rows.filter(row => row.tool === name).map(row => ({
    name: row.action, permissions: row.permissions, targets: row.targets,
    ...(row.internal ? {internal: true, target: api.INTERNAL_TARGETS[row.internal] ?? null} : {}),
  }));
  return {name, category: category.id, categoryTitle: category.title, description: spec?.description ?? '预留能力（显式 NOT_IMPLEMENTED，不伪装已实现）。', actions};
});
const map = {
  schema: 2, version: VERSION, protocolVersion: PROTOCOL_VERSION, apiVersion: api.API_VERSION,
  counts: {publicTools: declared.length, actions: rows.length, legacyMapped: migration.length, mappedLegacyUnique: mappedLegacy.size,
    oldCatalogNames: ALL_TOOL_NAMES.length, unmappedLegacy: unmappedLegacy.length},
  categories: api.V2_CATEGORIES.map(category => ({id: category.id, label: category.label, title: category.title, tools: category.tools})),
  tools, legacyCoverage: migration, unmappedLegacy,
};
writeDoc(resolve(docs, 'api-v2-map.json'), JSON.stringify(map, null, 2) + '\n');
writeDoc(resolve(docs, 'V2-COVERAGE.json'), JSON.stringify({schema: 1, version: VERSION, protocolVersion: PROTOCOL_VERSION,
  counts: map.counts, internalTargets: [...internalTargets], unmappedLegacy, verification: {staticVerified: true, editorVerified: false, runtimeVerified: false}}, null, 2) + '\n');

let md = `# API v2 工具目录 / Public tool catalogue\n\n`;
md += `版本 ${VERSION} · 协议 ${PROTOCOL_VERSION} · ${declared.length} 个公开工具 · ${rows.length} 个动作 · ${migration.length} 个旧工具映射\n\n`;
md += `> 本文件由 \`node scripts/generate-api-docs.mjs\` 自动生成，不要手工修改。默认入口是 \`/mcp\`。仅支持统一动作；表中内部实现不可作为 MCP 工具调用。\n\n`;
md += `统一调用格式：\`{"action":"<动作>","args":{...},"detail":"summary|minimal|full|debug","fields":["data.path"]}\`。\n\n`;
for (const category of api.V2_CATEGORIES) {
  md += `## ${category.label} — ${category.title}\n\n`;
  for (const tool of tools.filter(item => item.category === category.id)) {
    md += `### \`${tool.name}\`\n\n${tool.description}\n\n`;
    if (!tool.actions.length) { md += `_预留，未实现；调用返回 \`NOT_IMPLEMENTED\`。_\n\n`; continue; }
    md += `| action | permissions | private handler (not an MCP tool) |\n|---|---|---|\n`;
    for (const action of tool.actions) {
      const legacy = action.internal ? `internal → \`${action.target}\`` : action.targets.map(name => `\`${name}\``).join(', ');
      md += `| \`${action.name}\` | ${action.permissions.join(', ')} | ${legacy} |\n`;
    }
    md += `\n`;
  }
}
writeDoc(resolve(docs, 'TOOL-CATALOG-V2.md'), md.trimEnd() + '\n');

let mapping = `# 新旧 API 映射表 / Legacy → v2 mapping\n\n`;
mapping += `版本 ${VERSION} · 旧公开名称 ${migration.length} 个全部映射到 ${declared.length} 个公开工具（自动生成）。\n\n`;
mapping += `- 旧地址和旧动作别名已删除。请在 /mcp 使用右侧的工具、动作和可选 provider。\n- 默认 \`/mcp\` 只返回 v2 公开工具；高级动作由插件清单与客户端权限共同过滤。\n- \`mc2_animation_optimize\` / \`mc2_animation_transition\` 是 v2 新增内部能力，不计入 320 个旧工具。\n- 未覆盖旧目录名：${unmappedLegacy.length ? unmappedLegacy.join(', ') : '0'}。\n\n`;
mapping += `| legacy tool | v2 tool | v2 action | args.provider |\n|---|---|---|---|\n`;
for (const row of [...migration].sort((a, b) => a.legacy.localeCompare(b.legacy, 'en'))) {
  mapping += `| \`${row.legacy}\` | \`${row.tool}\` | \`${row.action}\` | ${row.provider ?? ""} |\n`;
}
writeDoc(resolve(docs, 'API-V2-MAP.md'), mapping);
console.log(JSON.stringify({tools: declared.length, actions: rows.length, legacyMapped: migration.length, unmappedLegacy: unmappedLegacy.length,
  outputs: ['docs/TOOL-CATALOG-V2.md', 'docs/API-V2-MAP.md', 'docs/api-v2-map.json', 'docs/V2-COVERAGE.json']}));
