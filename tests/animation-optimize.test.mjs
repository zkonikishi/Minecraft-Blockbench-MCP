import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime} from './helpers.mjs';
const {simplifyClip, transitionClip, animationOptimizationTools} = runtime;

const clip = (name, keysByBone, extra = {}) => ({
  name, uuid: 'uuid-' + name, length: 1, loop: 'once', override: false,
  animators: Object.fromEntries(Object.entries(keysByBone).map(([bone, keys]) => [bone, {type: 'bone', name: bone, keyframes: keys}])),
  ...extra,
});
const key = (channel, time, x, y = 0, z = 0, extra = {}) => ({channel, time, interpolation: 'linear', data_points: [{x, y, z}], ...extra});

test('v2 internal animation capabilities are registered under explicit internal names', () => {
  const names = animationOptimizationTools().map(tool => tool.name);
  assert.deepEqual(names, ['mc2_animation_optimize', 'mc2_animation_transition']);
  const all = runtime.createRuntime({desktop: true}).list().map(tool => tool.name);
  assert(all.includes('mc2_animation_optimize') && all.includes('mc2_animation_transition'));
  assert(!all.includes('mc2_animation_optimize '));
});

test('keyframe compression removes only redundant numeric linear interior keys and preserves the source', () => {
  const source = clip('walk', {body: [
    key('rotation', 0, 0), key('rotation', .25, 10), key('rotation', .5, 20), key('rotation', .75, 30), key('rotation', 1, 40),
    key('position', 0, 0, 0, 0), key('position', .5, 5, 0, 0), key('position', 1, 0, 0, 0),
  ]});
  const before = JSON.stringify(source);
  const {clip: next, report} = simplifyClip(source, {tolerance: .01});
  assert.equal(JSON.stringify(source), before, 'dry-run must not mutate the source');
  assert.equal(report.changed, true); assert.equal(report.dryRun, true);
  assert.equal(report.keysBefore, 8); assert.equal(report.keysAfter, 5); assert.equal(report.removed, 3);
  assert.equal(next.animators.body.keyframes.filter(k => k.channel === 'rotation').length, 2);
  assert.equal(next.animators.body.keyframes.filter(k => k.channel === 'position').length, 3);
  assert.deepEqual(next.animators.body.keyframes.filter(k => k.channel === 'rotation').map(k => k.time), [0, 1]);
  assert.equal(report.originalPreserved, true); assert.equal(report.runtimeVerified, false);
  // A non-zero curvature is preserved when tolerance is below the deviation.
  const curved = clip('arc', {body: [key('rotation', 0, 0), key('rotation', .5, 10), key('rotation', 1, 0)]});
  const strict = simplifyClip(curved, {tolerance: .01});
  assert.equal(strict.report.removed, 0); assert.equal(strict.clip.animators.body.keyframes.length, 3);
  const loose = simplifyClip(curved, {tolerance: 10});
  assert.equal(loose.report.removed, 1);
});

test('non-linear, expression, duplicate-time and locked tracks are skipped rather than rewritten', () => {
  const source = clip('mixed', {
    bezier: [key('rotation', 0, 0, 0, 0, {interpolation: 'bezier'}), key('rotation', .5, 5), key('rotation', 1, 10)],
    expr: [key('rotation', 0, 0), key('rotation', .5, 'math.sin(q.anim_time)'), key('rotation', 1, 10)],
    duplicate: [key('rotation', 0, 0), key('rotation', .5, 5), key('rotation', .5, 6), key('rotation', 1, 10)],
    good: [key('rotation', 0, 0), key('rotation', .5, 5), key('rotation', 1, 10)],
  });
  const {clip: next, report} = simplifyClip(source, {tolerance: .01});
  assert.equal(report.skipped, 3); assert.equal(report.removed, 1);
  assert.equal(next.animators.bezier.keyframes.length, 3);
  assert.equal(next.animators.expr.keyframes.length, 3);
  assert.equal(next.animators.duplicate.keyframes.length, 4);
  assert.equal(next.animators.good.keyframes.length, 2);
});

test('loop smoothing only closes explicit seams within the requested tolerance', () => {
  const seam = clip('loop', {body: [key('rotation', 0, 0), key('rotation', .5, 10), key('rotation', 1, .2)]}, {loop: 'loop'});
  const closed = simplifyClip(seam, {closeLoopTolerance: .5});
  assert.equal(closed.report.loopClosed, 1);
  assert.deepEqual(closed.clip.animators.body.keyframes.at(-1).data_points[0], {x: 0, y: 0, z: 0});
  assert.equal(closed.report.removed, 0, 'closing a seam does not count as removing a key');
  assert.equal(closed.clip.animators.body.keyframes.length, 3);
  const untouched = simplifyClip(seam, {closeLoopTolerance: .1});
  assert.equal(untouched.report.loopClosed, 0);
  assert.equal(untouched.clip.animators.body.keyframes.at(-1).data_points[0].x, .2);
  const nonLoop = simplifyClip({...seam, loop: 'once'}, {closeLoopTolerance: .5});
  assert.equal(nonLoop.report.loopClosed, 0);
});

test('transition clips blend shared numeric tracks without mutating sources and report skipped tracks', () => {
  const from = clip('idle', {
    body: [key('rotation', 0, 0), key('rotation', 1, 10)],
    extra: [key('rotation', 0, 0), key('rotation', 1, 5)],
  });
  const to = clip('run', {body: [key('rotation', 0, 20), key('rotation', 1, 30)]});
  const before = [JSON.stringify(from), JSON.stringify(to)];
  const {variant, report} = transitionClip(from, to, {name: 'idle_to_run', duration: .5, fps: 4, easing: 'linear'});
  assert.deepEqual([JSON.stringify(from), JSON.stringify(to)], before);
  assert.equal(variant.name, 'idle_to_run'); assert.equal(variant.length, .5); assert.equal(variant.loop, 'once');
  assert.equal(report.tracks, 1); assert.equal(report.skipped, 1); assert.equal(report.samples, 3);
  assert.equal(report.keys, 3); assert.equal(report.originalPreserved, true); assert.equal(report.runtimeVerified, false);
  const keys = variant.animators.body.keyframes;
  assert.deepEqual(keys.map(k => k.data_points[0].x), [10, 15, 20]);
  assert.deepEqual(keys.map(k => k.time), [0, .25, .5]);
  assert(keys.every(k => k.channel === 'rotation' && k.interpolation === 'linear'));
  assert.equal(variant.animators.extra, undefined, 'unshared tracks must not be guessed');
  // Missing scale keys are identity in source clips, but only shared tracks are included.
  assert.equal(transitionClip(from, to, {name: 'smooth', duration: .25, fps: 8, includeScale: false}).variant.name, 'smooth');
  assert.throws(() => transitionClip(from, clip('none', {other: [key('rotation', 0, 1), key('rotation', 1, 2)]}), {name: 'bad'}), /No shared/);
  assert.throws(() => transitionClip(from, to, {name: 'Bad Name'}), /Invalid/);
  assert.throws(() => transitionClip(from, to, {name: 'fine', duration: 3}), /duration/);
});

test('v2 animation tools apply through live read-only Animator instances and pass Blockbench undo snapshots', async () => {
  let serial = 0;
  class MockKey {
    constructor(data, animator) { Object.assign(this, data); this.animator = animator; }
    remove() { const i = this.animator._keys.indexOf(this); if (i >= 0) this.animator._keys.splice(i, 1); }
  }
  class MockAnimator {
    constructor(node) { this.type = 'bone'; this.name = node.name; this.rotation_global = false; this._keys = []; }
    get keyframes() { return this._keys; }
    addKeyframe(data) { const key = new MockKey(structuredClone(data), this); this._keys.push(key); return key; }
    getUndoCopy() { return {type: 'bone', name: this.name, keyframes: this._keys.map(({animator, ...rest}) => structuredClone(rest))}; }
  }
  class MockAnimation {
    static all = [];
    constructor(data) {
      this.uuid = data.uuid ?? 'anim-' + (++serial); this.name = data.name; this.length = data.length ?? 1;
      this.loop = data.loop ?? 'once'; this.override = false; this.animators = {};
      for (const [bone, animator] of Object.entries(data.animators ?? {})) {
        const live = new MockAnimator({uuid: bone, name: animator.name ?? bone});
        for (const key of animator.keyframes ?? []) live.addKeyframe(key);
        this.animators[bone] = live;
      }
    }
    add() { MockAnimation.all.push(this); return this; }
    getBoneAnimator(node) { return this.animators[node.uuid] ??= new MockAnimator(node); }
    getUndoCopy() {
      const out = {uuid: this.uuid, name: this.name, length: this.length, loop: this.loop, animators: {}};
      for (const [bone, animator] of Object.entries(this.animators)) out.animators[bone] = animator.getUndoCopy();
      return out;
    }
  }
  const history = [];
  const Undo = {
    current_save: null,
    initEdit(aspects) { if (this.current_save) throw new Error('Nested undo'); this.current_save = {aspects}; },
    finishEdit(label, aspects) {
      const animations = aspects?.animations ?? this.current_save?.aspects?.animations ?? [];
      for (const animation of animations) {
        animation.getUndoCopy();
        for (const animator of Object.values(animation.animators)) {
          // This is the exact post-state assertion that caught the original
          // plain-object animators bug in real Blockbench 5.2.4.
          if (typeof animator.getUndoCopy !== 'function') throw new TypeError('o.getUndoCopy is not a function');
        }
      }
      history.push(label); this.current_save = null;
    },
    cancelEdit(revert) { this.current_save = null; },
  };
  const bone = {uuid: 'body', name: 'body'};
  const Group = {all: [bone]};
  const saved = Object.fromEntries(['Project', 'Undo', 'Animation', 'Group', 'Outliner'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  try {
    const walk = new MockAnimation({uuid: 'walk', name: 'walk', length: 1}).add();
    const idle = new MockAnimation({uuid: 'idle', name: 'idle', length: 1}).add();
    for (const [clip, values] of [[walk, [0, 10, 20, 30, 40]], [idle, [50, 40, 30, 20, 10]]]) {
      const animator = clip.getBoneAnimator(bone);
      values.forEach((x, i) => animator.addKeyframe({time: i / 4, channel: 'rotation', interpolation: 'linear', data_points: [{x, y: 0, z: 0}]}));
    }
    Object.assign(globalThis, {Project: {name: 'mock'}, Undo, Animation: MockAnimation, Group, Outliner: {elements: []}});
    const tools = Object.fromEntries(animationOptimizationTools().map(tool => [tool.name, tool]));
    const opt = await tools['mc2_animation_optimize'].execute({animation: 'walk', tolerance: .01, closeLoopTolerance: 0, apply: true});
    assert.equal(opt.changed, true); assert.equal(opt.keysBefore, 5); assert.equal(opt.keysAfter, 2);
    assert.equal(walk.animators.body.keyframes.length, 2, 'live Animator keyframes must be mutated through its API');
    assert.equal(typeof walk.animators.body.getUndoCopy, 'function');
    assert.deepEqual(history, ['Compress animation keyframes']);
    const dry = await tools['mc2_animation_optimize'].execute({animation: 'walk', tolerance: .01, closeLoopTolerance: 0, apply: false});
    assert.equal(dry.keysBefore, 2); assert.equal(dry.changed, false);
    const mix = await tools['mc2_animation_transition'].execute({from: 'walk', to: 'idle', name: 'walk_to_idle', duration: .5, fps: 8,
      fromTime: 1, toTime: 0, easing: 'smoothstep', includeScale: true, apply: true});
    assert.equal(mix.tracks, 1); assert.equal(mix.keys, 5); assert(mix.uuid);
    const created = MockAnimation.all.find(clip => clip.uuid === mix.uuid);
    assert(created); assert.equal(created.animators.body.keyframes.length, 5);
    assert.equal(typeof created.animators.body.getUndoCopy, 'function');
    assert.deepEqual(history, ['Compress animation keyframes', 'Create transition animation']);
  } finally {
    for (const [key, desc] of Object.entries(saved)) {
      if (desc) Object.defineProperty(globalThis, key, desc); else delete globalThis[key];
    }
  }
});
