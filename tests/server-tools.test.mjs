import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {packageVariants, validateHandoff, feedbackFromReceipt, classifyFeedbackText, SERVER_TARGETS} from '../relay/server-tools.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const model = target => ({meta: {model_format: 'free'}, name: target + '_model',
  elements: [{uuid: 'cube-' + target, type: 'cube', from: [0, 0, 0], to: [1, 1, 1], faces: {}}],
  animations: [{name: 'idle'}], textures: [{name: 'skin'}]});
const exported = () => ({variants: SERVER_TARGETS.map(target => ({target, model: model(target), report: {ok: true, errors: {}, warnings: {}, remappedFaces: target === 'bettermodel' ? 3 : 0}}))});

test('server package builds the same pretty-JSON SHA-256 handoff manifest as the CLI and refuses invalid exports', () => {
  const result = packageVariants(exported());
  assert.equal(result.ok, true); assert.deepEqual(result.issues, []);
  assert.equal(result.manifest.schema, 1); assert.equal(result.manifest.source, 'live-blockbench-mcp');
  for (const target of SERVER_TARGETS) {
    const expected = sha(JSON.stringify(model(target), null, 2));
    assert.equal(result.manifest.models[target], expected);
    const file = result.files.find(item => item.target === target);
    assert.equal(file.elements, 1); assert.equal(file.animations, 1); assert.equal(file.textures, 1); assert.equal(file.sha256, expected);
  }
  assert.equal(result.verification.serverVerified, false); assert.equal(result.verification.runtimeVerified, false);
  assert.equal(packageVariants({variants: []}).ok, false);
  const failed = exported(); failed.variants[0].report.ok = false;
  assert.match(packageVariants(failed).issues.join(' '), /not ok/);
  const empty = exported(); empty.variants[1].model.elements = [];
  assert.match(packageVariants(empty).issues.join(' '), /empty/);
  assert.equal(packageVariants({}).ok, false);
});

test('server validate checks manifest schema, exact hashes, raw base64 bytes and non-empty model JSON', () => {
  const packed = packageVariants(exported());
  const valid = validateHandoff({manifest: packed.manifest, models: Object.fromEntries(SERVER_TARGETS.map(t => [t, model(t)]))});
  assert.equal(valid.ok, true); assert.equal(valid.hashesMatch, true); assert.equal(valid.modelsValid, true);
  assert.equal(valid.files.length, 2); assert.equal(valid.verification.serverVerified, false);
  const tampered = {...model('bettermodel'), name: 'changed'};
  const badHash = validateHandoff({manifest: packed.manifest, models: {bettermodel: tampered, modelengine: model('modelengine')}});
  assert.equal(badHash.ok, false); assert.equal(badHash.hashesMatch, false); assert.match(badHash.issues.join(' '), /SHA-256/);
  const raw = Object.fromEntries(SERVER_TARGETS.map(t => [t, Buffer.from(JSON.stringify(model(t), null, 2)).toString('base64')]));
  const base64 = validateHandoff({manifest: packed.manifest, filesBase64: raw});
  assert.equal(base64.ok, true); assert.equal(base64.hashesMatch, true);
  const noElements = JSON.parse(JSON.stringify(model('modelengine'))); noElements.elements = [];
  const badModel = validateHandoff({manifest: packed.manifest, models: {bettermodel: model('bettermodel'), modelengine: noElements}});
  assert.equal(badModel.ok, false); assert.equal(badModel.modelsValid, false);
  assert.equal(validateHandoff({manifest: {schema: 2, models: {}}, models: {}}).ok, false);
  assert.equal(validateHandoff({manifest: packed.manifest, models: {}}).ok, false);
});

test('server feedback classifies observation without claiming visual or runtime success', () => {
  const empty = feedbackFromReceipt({receipt: {}});
  assert.equal(empty.ok, true); assert.equal(empty.status, 'incomplete'); assert.equal(empty.checks.protocolObserved, false);
  assert(empty.repairSuggestions.length >= 2); assert.equal(empty.verification.runtimeVerified, false);
  const observed = feedbackFromReceipt({receipt: {protocolObserved: true, itemDisplayCount: 2, entities: '- id=1 item_display'}});
  assert.equal(observed.status, 'observed'); assert.equal(observed.checks.displaysObserved, true);
  assert.equal(observed.verification.visualVerified, false); assert.equal(observed.verification.serverVerified, false);
  const failed = feedbackFromReceipt({receipt: {protocolObserved: true, itemDisplayCount: 0, error: 'Unknown model id', engineErrors: [
    'bone left_arm missing', 'texture atlas UV out of bounds', 'entity height mismatch hitbox', 'animation idle clip length',
  ]}});
  assert.equal(failed.status, 'failed'); assert.equal(failed.verification.runtimeVerified, false);
  for (const area of ['dependencies', 'bones', 'texture', 'hitbox', 'animation']) assert(failed.findings.some(item => item.area === area), area);
  assert(failed.repairSuggestions.some(text => text.includes('mc_bone_query')));
  assert.equal(classifyFeedbackText('unknown export manifest').area, 'export');
  assert.equal(classifyFeedbackText('unclassified issue').area, 'general');
  assert.equal(feedbackFromReceipt({receipt: 'bad'}).ok, false);
});
