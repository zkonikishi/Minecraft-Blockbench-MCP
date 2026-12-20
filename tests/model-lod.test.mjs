import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime} from './helpers.mjs';
import {v2MapRows} from '../relay/api-v2.mjs';
const {generateLodVariants} = runtime;

const box = (uuid, name, size) => ({uuid, name, type: 'cube', from: [0, 0, 0], to: [size, size, size], faces: {}});
const model = () => ({
  name: 'creature', elements: [
    box('big', 'torso', 10), box('mid', 'head', 6), box('small', 'tail_tip', 1),
    box('tiny', 'toe', 0.5), box('hitbox', 'hitbox', 0.1),
  ],
  outliner: [{uuid: 'root', name: 'root', children: ['big', 'mid', 'tail_bone']},
    {uuid: 'tail_bone', name: 'tail', children: ['small', 'tiny']}],
  animations: [{name: 'idle', animators: {tail_bone: {keyframes: [{time: 0}]}}}],
});

test('LOD generates independent multi-level copies dropping smallest cubes and retaining rig bones/textures/animation references', () => {
  const source = model(), before = structuredClone(source);
  const result = generateLodVariants(source, {ratios: [0.8, 0.4], minElements: 2});
  assert.equal(result.sourceElements, 5); assert.equal(result.levels.length, 2);
  const [hi, lo] = result.levels;
  assert.equal(hi.keptElements, 4); assert.equal(lo.keptElements, 2); assert.equal(lo.targetElements, 2);
  assert.deepEqual(hi.model.elements.map(e => e.uuid).sort(), ['big', 'hitbox', 'mid', 'small']);
  assert.deepEqual(lo.model.elements.map(e => e.uuid).sort(), ['big', 'hitbox']);
  assert(Object.hasOwn(lo.model, 'outliner') && lo.model.outliner.length === 2, 'bones stay addressable');
  assert.equal(lo.model.outliner[1].children.length, 0); assert.equal(lo.model.animations[0].animators.tail_bone.keyframes[0].time, 0);
  assert.deepEqual(lo.droppedElements.map(d => d.name), ['toe', 'tail_tip', 'head']);
  assert.equal(lo.achievedRatio, 0.4); assert.match(lo.model.name, /_lod1_40$/);
  assert.deepEqual(source, before, 'live source must not be mutated'); assert.notEqual(result.levels[0].model, result.levels[1].model);
});

test('LOD respects preserved names, refuses impossible input and never drops non-cube or hidden/locked elements', () => {
  const custom = model(); custom.elements[2].locked = true; custom.elements[3].visibility = false;
  const r = generateLodVariants(custom, {ratios: [0.2], minElements: 1, preserve: ['hitbox', 'toe']});
  assert.deepEqual(r.levels[0].model.elements.map(e => e.uuid).sort(), ['hitbox', 'small', 'tiny']);
  assert.throws(() => generateLodVariants({elements: []}), /no elements/);
  assert.throws(() => generateLodVariants(model(), {ratios: []}), /1–5/);
  assert.throws(() => generateLodVariants(model(), {ratios: [0]}), />0/);
  assert.throws(() => generateLodVariants(model(), {ratios: [1], minElements: 99}), /minElements/);
});

test('mc2_model_lod is registered as an internal edit tool and generated docs mapping includes the lod action', () => {
  const host = runtime.createRuntime();
  assert(host.list().some(tool => tool.name === 'mc2_model_lod'));
  const rows = v2MapRows().filter(row => row.tool === 'mc_model_optimize' && row.action === 'lod');
  assert.equal(rows.length, 1); assert.equal(rows[0].internal, 'lod'); assert.deepEqual(rows[0].permissions, ['edit']);
});
