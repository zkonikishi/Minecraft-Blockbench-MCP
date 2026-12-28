import {z} from './schema.js';
import {zodTool} from './registry.js';
import {keyValues} from './animation-quality.js';

type Obj = Record<string, any>;
type Vec = [number, number, number];
const CHANNELS = ['rotation', 'position', 'scale'] as const;
const IDENTITY: Record<string, Vec> = {rotation: [0, 0, 0], position: [0, 0, 0], scale: [1, 1, 1]};

function keyTime(key: Obj): number | null {
  return Number.isFinite(key?.time) ? key.time : null;
}

function linearKeys(track: Obj, channel: string): Obj[] | null {
  const keys = (track?.keyframes ?? []).filter((k: Obj) => k.channel === channel);
  if (!keys.length) return null;
  if (keys.some((k: Obj) => keyTime(k) === null || !keyValues(k) || (k.interpolation !== undefined && k.interpolation !== 'linear') ||
      (Array.isArray(k.data_points) && k.data_points.length !== 1))) return null;
  return [...keys].sort((a: Obj, b: Obj) => a.time - b.time);
}

function chordError(a: Vec, b: Vec, p: Vec, t: number): number {
  let max = 0;
  for (let i = 0; i < 3; i++) max = Math.max(max, Math.abs(p[i] - (a[i] + (b[i] - a[i]) * t)));
  return max;
}

export function simplifiedIndices(keys: Obj[], tolerance: number): number[] {
  const n = keys.length;
  if (n <= 2) return Array.from({length: n}, (_, i) => i);
  // Iterative Ramer-Douglas-Peucker style split: linear tracks are handled in
  // one O(n) pass, and worst-case deep subdivisions use an explicit stack.
  const keep = new Set<number>([0, n - 1]);
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [start, end] = stack.pop()!;
    if (end <= start + 1) continue;
    const a = keyValues(keys[start])! as Vec, b = keyValues(keys[end])! as Vec;
    const span = keys[end].time - keys[start].time;
    let worst = -1, at = -1;
    for (let k = start + 1; k < end; k++) {
      const p = keyValues(keys[k])! as Vec;
      const t = span > 0 ? (keys[k].time - keys[start].time) / span : 0;
      const error = chordError(a, b, p, t);
      if (error > worst) { worst = error; at = k; }
    }
    if (worst > tolerance && at > start && at < end) {
      keep.add(at);
      stack.push([start, at], [at, end]);
    }
  }
  return [...keep].sort((a, b) => a - b);
}

/**
 * Remove interior linear numeric keyframes that lie on the chord between
 * surviving keys within `tolerance` value units. Non-linear/non-numeric keys,
 * duplicate times and locked tracks are never changed. Returns a new clip.
 */
export function simplifyClip(source: Obj, {tolerance = 0.01, closeLoopTolerance = 0, apply = false}: {
  tolerance?: number; closeLoopTolerance?: number; apply?: boolean;
} = {}) {
  if (!source || !Number.isFinite(source.length) || source.length < 0) throw new Error('Invalid animation clip');
  if (!(tolerance >= 0 && tolerance <= 10)) throw new Error('tolerance must be in 0..10');
  if (!(closeLoopTolerance >= 0 && closeLoopTolerance <= 5)) throw new Error('closeLoopTolerance must be in 0..5');
  const clip = structuredClone(source);
  const changes: Obj[] = [];
  let skipped = 0, tracks = 0, loopClosed = 0;
  let keysBefore = 0;
  for (const animator of Object.values(clip.animators ?? {}) as Obj[]) keysBefore += (animator.keyframes ?? []).length;
  for (const [bone, animator] of Object.entries(clip.animators ?? {}) as [string, Obj][]) {
    if (!animator || animator.type !== 'bone' || !Array.isArray(animator.keyframes) || animator.locked) continue;
    for (const channel of CHANNELS) {
      if (!animator.keyframes.some((k: Obj) => k.channel === channel)) continue;
      const keys = linearKeys(animator, channel);
      if (!keys) { skipped++; continue; }
      if (keys.some((k: Obj) => k.locked) || animator.locked) { skipped++; continue; }
      tracks++;
      let current = keys;
      // Optional loop smoothing: move the last key to the first key's numeric
      // value only when the seam is already small and endpoints are explicit.
      if (closeLoopTolerance > 0 && clip.loop === 'loop' && current.length >= 2 &&
          current[0].time === 0 && Math.abs(current[current.length - 1].time - clip.length) < 1e-7) {
        const first = keyValues(current[0])!, lastKey = current[current.length - 1], last = keyValues(lastKey)!;
        const delta = Math.max(...first.map((v, i) => Math.abs(v - last[i])));
        if (delta > 0 && delta <= closeLoopTolerance) {
          Object.assign(lastKey.data_points[0], {x: first[0], y: first[1], z: first[2]});
          loopClosed++;
          changes.push({bone, channel, kind: 'close_loop', time: lastKey.time, delta});
        }
      }
      // Do not touch tracks with duplicate times (ambiguous interpolation).
      if (new Set(current.map((k: Obj) => k.time)).size !== current.length) { skipped++; continue; }
      const keep = simplifiedIndices(current, tolerance);
      if (keep.length < current.length) {
        const keepSet = new Set(keep.map(i => current[i]));
        const removed = current.filter((k: Obj) => !keepSet.has(k));
        animator.keyframes = animator.keyframes.filter((k: Obj) => k.channel !== channel || keepSet.has(k));
        changes.push({bone, channel, kind: 'compress', removed: removed.length, times: removed.slice(0, 20).map((k: Obj) => k.time)});
      }
    }
  }
  let keysAfter = 0;
  for (const animator of Object.values(clip.animators ?? {}) as Obj[]) keysAfter += (animator.keyframes ?? []).length;
  const changed = changes.length > 0;
  return {
    clip, report: {
      animation: clip.name, length: clip.length, tracks, skipped, keysBefore, keysAfter,
      removed: keysBefore - keysAfter, loopClosed, changes: changes.slice(0, 100),
      changedCount: changes.length, tolerance, closeLoopTolerance, dryRun: !apply,
      originalPreserved: true, changed, runtimeVerified: false, visualVerified: false,
    },
  };
}

function cleanKeys(clip: Obj) {
  delete clip.uuid; clip.selected = false;
  for (const animator of Object.values(clip.animators ?? {}) as Obj[]) {
    if (!Array.isArray(animator.keyframes)) continue;
    for (const key of animator.keyframes) delete key.uuid;
  }
  return clip;
}

export function sampleLinear(keys: Obj[], time: number): Vec {
  if (!keys.length) throw new Error('Empty sampled track');
  const t = Math.max(keys[0].time, Math.min(keys[keys.length - 1].time, time));
  const end = keys.findIndex(k => k.time >= t);
  if (end < 0) return keyValues(keys[keys.length - 1])! as Vec;
  if (end === 0) return keyValues(keys[0])! as Vec;
  const a = keys[end - 1], b = keys[end];
  const span = b.time - a.time;
  const f = span > 0 ? (t - a.time) / span : 0;
  const av = keyValues(a)!, bv = keyValues(b)!;
  return av.map((v, i) => v + (bv[i] - v) * f) as Vec;
}

/**
 * Build a new transition clip between two shared numeric-linear tracks. It
 * never edits either source; unsupported/mismatched tracks are skipped rather
 * than guessed. `apply` is false by default in the MCP wrapper.
 */
export function transitionClip(from: Obj, to: Obj, options: {
  name: string; duration?: number; fps?: number; fromTime?: number; toTime?: number;
  easing?: 'linear' | 'smoothstep'; includeScale?: boolean;
}) {
  const {name} = options;
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(name)) throw new Error('Invalid transition animation name');
  const duration = options.duration ?? 0.25, fps = options.fps ?? 24;
  if (!(duration > 0 && duration <= 2)) throw new Error('duration must be in (0, 2]');
  if (!Number.isInteger(fps) || fps < 4 || fps > 60) throw new Error('fps must be an integer in 4..60');
  const easing = options.easing ?? 'smoothstep';
  if (!['linear', 'smoothstep'].includes(easing)) throw new Error('Unsupported easing');
  const fromTime = options.fromTime ?? from.length, toTime = options.toTime ?? 0;
  const channels = options.includeScale === false ? ['rotation', 'position'] : [...CHANNELS];
  const animators: Obj = {};
  let tracks = 0, skipped = 0;
  const samples = Math.max(2, Math.ceil(duration * fps) + 1);
  for (const [bone, fromAnim] of Object.entries(from.animators ?? {}) as [string, Obj][]) {
    const toAnim = to.animators?.[bone];
    if (!toAnim) { skipped++; continue; }
    for (const channel of channels) {
      const a = linearKeys(fromAnim, channel), b = linearKeys(toAnim, channel);
      if (!a && !b) continue;
      if (!a || !b) { skipped++; continue; }
      const av = sampleLinear(a, fromTime), bv = sampleLinear(b, toTime);
      const keys = Array.from({length: samples}, (_, i) => {
        const t = i / (samples - 1);
        const w = easing === 'smoothstep' ? t * t * (3 - 2 * t) : t;
        const value = av.map((v, k) => v + (bv[k] - v) * w);
        return {time: duration * t, channel, interpolation: 'linear',
          data_points: [{x: Number(value[0].toFixed(6)), y: Number(value[1].toFixed(6)), z: Number(value[2].toFixed(6))}]};
      });
      const animator = animators[bone] ??= {type: 'bone', name: fromAnim.name ?? toAnim.name ?? bone, keyframes: []};
      animator.keyframes.push(...keys);
      tracks++;
    }
  }
  if (!tracks) throw new Error('No shared numeric-linear tracks to transition');
  const variant = cleanKeys({name, length: duration, loop: 'once', override: false, animators});
  return {variant, report: {
    name, from: from.name, to: to.name, duration, fps, samples, tracks, skipped,
    fromTime, toTime, easing, includeScale: options.includeScale !== false,
    originalPreserved: true, keys: tracks * samples, runtimeVerified: false, visualVerified: false,
    note: 'Numeric-linear channels only; expression, Bezier, pre/post and non-shared tracks are not baked.',
  }};
}

function clipByName(g: any, id: string) {
  const found = (g.Animation?.all ?? []).filter((a: Obj) => a.uuid === id || a.name === id);
  if (found.length !== 1) throw new Error('Animation missing or ambiguous: ' + id);
  return found[0];
}

export function animationOptimizationTools() {
  const g = () => globalThis as any;
  const id = z.string().min(1).max(128);
  return [
    zodTool('mc2_animation_optimize',
      'Compress numeric linear keyframes of an existing animation by removing redundant interior keys within tolerance; optionally close a tiny loop seam. Dry-run by default; apply:true writes one undo step. Non-linear/non-numeric/duplicate-time tracks are skipped, not rewritten.',
      z.object({animation: id, tolerance: z.number().min(0).max(10).default(0.01),
        closeLoopTolerance: z.number().min(0).max(5).default(0), apply: z.boolean().default(false)}).strict(),
      a => {
        if (!g().Project) throw new Error('Open a project first');
        const clip = clipByName(g(), String(a.animation));
        if (clip.locked) throw new Error('Animation is locked');
        const base = clip.getUndoCopy?.() ?? structuredClone(clip);
        const {clip: next, report} = simplifyClip(base, a as any);
        if (a.apply && report.changed) {
          if (!g().Undo || g().Undo.current_save) throw new Error('Finish current edit first');
          g().Undo.initEdit({animations: [clip]});
          try {
            // Animators expose a read-only keyframes getter. Remove obsolete
            // keys and insert changed values through the native key API so
            // live Animator instances and undo snapshots stay valid.
            for (const [bone, nextAnimator] of Object.entries(next.animators ?? {}) as [string, Obj][]) {
              const live = clip.animators?.[bone];
              if (!live) continue;
              const wanted = new Map<string, Obj>();
              for (const key of nextAnimator.keyframes ?? []) wanted.set(`${key.channel}\u0000${key.time}`, key);
              for (const liveKey of [...(live.keyframes ?? [])] as Obj[]) {
                const id = `${liveKey.channel}\u0000${liveKey.time}`;
                const wantedKey = wanted.get(id);
                if (!wantedKey) {
                  if (typeof liveKey.remove !== 'function') throw new Error('Animation keyframe cannot be removed');
                  liveKey.remove();
                  continue;
                }
                const before = liveKey.data_points?.[0], after = wantedKey.data_points?.[0];
                if (before && after && (before.x !== after.x || before.y !== after.y || before.z !== after.z)) {
                  if (typeof liveKey.remove !== 'function' || typeof live.addKeyframe !== 'function')
                    throw new Error('Animation keyframe cannot be updated');
                  liveKey.remove();
                  if (!live.addKeyframe({time: wantedKey.time, channel: wantedKey.channel,
                    interpolation: wantedKey.interpolation ?? 'linear', data_points: structuredClone(wantedKey.data_points)}))
                    throw new Error('Animation keyframe update was rejected');
                }
              }
            }
            g().Undo.finishEdit('Compress animation keyframes');
          } catch (error) {
            try { g().Undo.cancelEdit(true); } catch { try { g().Undo.cancelEdit(); } catch {} }
            throw error;
          }
          g().Timeline?.vue?.$forceUpdate?.();
        }
        return report;
      }),
    zodTool('mc2_animation_transition',
      'Create a new transition clip blending two existing clips at one chosen time each. Uses only shared numeric linear rotation/position/scale tracks; unsupported tracks are reported as skipped. Dry-run by default; apply:true creates a new animation with one undo step.',
      z.object({from: id, to: id, name: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
        duration: z.number().positive().max(2).default(0.25), fps: z.number().int().min(4).max(60).default(24),
        fromTime: z.number().nonnegative().optional(), toTime: z.number().nonnegative().optional(),
        easing: z.enum(['linear', 'smoothstep']).default('smoothstep'), includeScale: z.boolean().default(true),
        apply: z.boolean().default(false)}).strict(),
      a => {
        if (!g().Project) throw new Error('Open a project first');
        const from = clipByName(g(), String(a.from)), to = clipByName(g(), String(a.to));
        if (g().Animation.all.some((c: Obj) => c.name === a.name)) throw new Error('Destination animation name exists');
        const {variant, report} = transitionClip(from.getUndoCopy?.() ?? from, to.getUndoCopy?.() ?? to, a as any);
        if (!a.apply) return report;
        if (!g().Undo || g().Undo.current_save) throw new Error('Finish current edit first');
        g().Undo.initEdit({animations: []});
        try {
          const created = new (g().Animation)({...variant, animators: {}}).add(false);
          const nodes: Obj[] = [...(g().Group?.all ?? []), ...(g().Outliner?.elements ?? [])];
          for (const [bone, plain] of Object.entries(variant.animators ?? {}) as [string, Obj][]) {
            const node = nodes.find(candidate => candidate.uuid === bone);
            if (!node) throw new Error('Transition bone is missing from the project: ' + bone);
            const animator = created.getBoneAnimator(node);
            if (!animator) throw new Error('Transition bone cannot be animated: ' + bone);
            animator.rotation_global = plain.rotation_global ?? false;
            for (const key of plain.keyframes ?? []) {
              const {time, channel, data_points, interpolation, ...rest} = key;
              if (!animator.addKeyframe({time, channel, data_points: structuredClone(data_points), interpolation: interpolation ?? 'linear', ...rest}))
                throw new Error('Transition keyframe was rejected: ' + bone + '.' + channel);
            }
          }
          g().Undo.finishEdit('Create transition animation', {animations: [created]});
          return {...report, uuid: created.uuid, dryRun: false};
        } catch (error) {
          try { g().Undo.cancelEdit(true); } catch { try { g().Undo.cancelEdit(); } catch {} }
          throw error;
        }
      })
  ];
}
