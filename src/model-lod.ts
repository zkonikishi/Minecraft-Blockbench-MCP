import { z } from './schema.js';
import { zodTool, type ToolDefinition } from './registry.js';
import { compileProject } from './creature-tools.js';

type Obj = Record<string, any>;
const are = (n: any) => Array.isArray(n) ? n : [];
const volume = (element: Obj) => {
  const f = are(element.from), t = are(element.to);
  if (f.length < 3 || t.length < 3 || ![...f, ...t].every(Number.isFinite)) return 0;
  return Math.abs((t[0] - f[0]) * (t[1] - f[1]) * (t[2] - f[2]));
};
const filterOutliner = (nodes: any[], dropped: Set<string>): any[] => are(nodes).flatMap(node => {
  if (typeof node === 'string') return dropped.has(node) ? [] : [node];
  if (!node || typeof node !== 'object') return [];
  const children = filterOutliner(node.children ?? [], dropped);
  // Keep groups/bones even when their cubes are dropped: animation tracks may
  // still reference these bones, and their hierarchy remains valid.
  return [{...node, children}];
});

/**
 * Produce deterministic, independent lower-detail copies of a bbmodel. Smallest
 * cube volumes are dropped first while bones/outliner nodes are retained so
 * existing animation tracks remain addressable. This is geometric LOD planning,
 * not a texture/rig/animation retargeter and never touches the live project.
 */
export function generateLodVariants(source: Obj, options: {ratios?: number[]; minElements?: number; preserve?: string[]} = {}) {
  if (!source || !Array.isArray(source.elements) || !source.elements.length) throw new Error('Model has no elements to build LOD copies from');
  const ratios = options.ratios ?? [0.75, 0.5, 0.25];
  if (!Array.isArray(ratios) || ratios.length < 1 || ratios.length > 5) throw new Error('ratios must contain 1–5 values');
  if (ratios.some(r => typeof r !== 'number' || !Number.isFinite(r) || r <= 0 || r > 1)) throw new Error('Each ratio must be >0 and <=1');
  const minElements = options.minElements ?? 1;
  if (!Number.isInteger(minElements) || minElements < 1 || minElements > source.elements.length) throw new Error('minElements must be an integer within the source element count');
  const preserve = options.preserve ?? ['hitbox'];
  const preserveRe = preserve.length ? new RegExp(preserve.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i') : null;
  const base = structuredClone(source);
  const candidates = base.elements.map((element: Obj, index: number) => ({
    id: String(element?.uuid ?? `index:${index}`), name: String(element?.name ?? element?.uuid ?? `element ${index}`),
    volume: volume(element), type: String(element?.type ?? 'cube'), locked: element?.locked === true || element?.visibility === false || !!preserveRe?.test(String(element?.name ?? '')),
  })).filter((item: any) => item.type === 'cube' && !item.locked)
    .sort((a: any, b: any) => a.volume - b.volume || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const levels = ratios.map((ratio, index) => {
    const target = Math.max(minElements, Math.ceil(base.elements.length * ratio));
    const dropCount = Math.min(candidates.length, Math.max(0, base.elements.length - target));
    const drop = candidates.slice(0, dropCount);
    const dropped = new Set<string>(drop.map((d: any) => String(d.id)));
    const model = structuredClone(base);
    model.name = `${base.name ?? 'model'}_lod${index}_${Math.round(ratio * 100)}`;
    model.elements = model.elements.filter((element: Obj, i: number) => !dropped.has(String(element?.uuid ?? `index:${i}`)));
    if (model.outliner) model.outliner = filterOutliner(model.outliner, dropped);
    return {level: index, ratio, targetElements: target, keptElements: model.elements.length,
      droppedElements: drop.map((d: any) => ({name: d.name, volume: Number(d.volume.toFixed(4))})),
      achievedRatio: Number((model.elements.length / base.elements.length).toFixed(4)),
      model};
  });
  return {sourceElements: base.elements.length, sourceName: base.name ?? null,
    preservedRule: preserve.length ? `name matches /${preserveRe?.source}/i, non-cube or locked/visibility=false elements are never dropped` : 'only cube elements are candidates',
    note: 'Each level is an independent bbmodel copy. Groups/bones and animation tracks are retained; dropped cubes may leave empty groups. No live project edit, file write, texture re-encode, rig simplification or visual acceptance is implied.',
    levels};
}

export function modelLodTools(): ToolDefinition[] {
  return [zodTool('mc2_model_lod', 'Generate deterministic multi-level LOD bbmodel copies by dropping the smallest non-preserved cubes; returns independent model copies without editing the live project.', z.object({
    ratios: z.array(z.number().gt(0).max(1)).min(1).max(5).default([0.75, 0.5, 0.25]),
    minElements: z.number().int().min(1).max(100000).optional(),
    preserve: z.array(z.string().min(1).max(64)).max(20).default(['hitbox']),
  }).strict(), (a: any) => {
    const result = generateLodVariants(compileProject(false), {ratios: a.ratios, minElements: a.minElements, preserve: a.preserve});
    return {...result, applied: false, copiesReturned: result.levels.length};
  })];
}
