import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, newClip, newTrack } from '../../assets/bannerstudio/js/core/model.js';
import { addTransition } from '../../assets/bannerstudio/js/core/timing.js';
import { env, drawOrder, renderFrame } from '../../assets/bannerstudio/js/render/frame.js';
import { clipCorners, hitTest } from '../../assets/bannerstudio/js/render/hit.js';

function threeTracks() {
  const doc = newDoc();
  doc.durationMode = 'fixed';
  doc.duration = 4000;
  doc.tracks.push(newTrack(doc), newTrack(doc));
  const clips = doc.tracks.map(tr => newClip(doc, 'shape', { track: tr.id, start: 0, end: 4000 }));
  doc.clips.push(...clips);
  return { doc, clips };
}

test('drawOrder runs last track first, track 0 on top', () => {
  const { doc, clips } = threeTracks();
  assert.deepEqual(drawOrder(doc, 1000), [clips[2].id, clips[1].id, clips[0].id]);
});

test('drawOrder skips hidden tracks', () => {
  const { doc, clips } = threeTracks();
  doc.tracks[1].hidden = true;
  assert.deepEqual(drawOrder(doc, 1000), [clips[2].id, clips[0].id]);
});

test('drawOrder skips clips outside their window', () => {
  const { doc, clips } = threeTracks();
  clips[1].start = 2000;
  clips[2].end = 500;
  assert.deepEqual(drawOrder(doc, 1000), [clips[0].id]);
  assert.deepEqual(drawOrder(doc, 2500), [clips[1].id, clips[0].id]);
});

test('drawOrder keeps both clips of a transition across the cut', () => {
  const doc = newDoc();
  doc.durationMode = 'fixed';
  doc.duration = 4000;
  const tid = doc.tracks[0].id;
  const a = newClip(doc, 'shape', { track: tid, start: 0, end: 2000 });
  const b = newClip(doc, 'shape', { track: tid, start: 2000, end: 4000 });
  doc.clips.push(a, b);
  addTransition(doc, a.id, b.id, 'push', 600);
  assert.deepEqual(drawOrder(doc, 1000), [a.id]);
  assert.deepEqual(drawOrder(doc, 1800), [a.id, b.id]);
  assert.deepEqual(drawOrder(doc, 2200), [a.id, b.id]);
  assert.deepEqual(drawOrder(doc, 2500), [b.id]);
});

test('env loops on docDuration', () => {
  const doc = newDoc();
  doc.durationMode = 'fixed';
  doc.duration = 4000;
  const E = env(doc, 5000);
  assert.equal(E.loop, 4000);
  assert.equal(E.t, 1000);
  assert.equal(E.phase, 0.25);
});

test('hitTest returns the front-most unlocked clip', () => {
  const { doc, clips } = threeTracks();
  const [x, y] = [clips[0].x, clips[0].y];
  assert.equal(hitTest(doc, x, y, 1000), clips[0].id);
  doc.tracks[0].locked = true;
  assert.equal(hitTest(doc, x, y, 1000), clips[1].id);
  doc.tracks[0].hidden = true;
  doc.tracks[1].hidden = true;
  doc.tracks[2].locked = true;
  assert.equal(hitTest(doc, x, y, 1000), null);
  assert.equal(hitTest(doc, -9999, -9999, 1000), null);
});

test('clipCorners returns four points around the clip', () => {
  const { doc, clips } = threeTracks();
  const pts = clipCorners(doc, clips[0], 1000);
  assert.equal(pts.length, 4);
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4;
  const cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  assert.ok(Math.abs(cx - clips[0].x) < 1e-6);
  assert.ok(Math.abs(cy - clips[0].y) < 1e-6);
});

test('renderFrame on an empty doc clears and fills the background', () => {
  const doc = newDoc();
  const calls = [];
  const ctx = new Proxy({ canvas: { width: doc.w, height: doc.h }, getTransform: () => ({ a: 1, e: 0, f: 0 }) }, {
    get(t, k) { return k in t ? t[k] : (...a) => calls.push([k, ...a]); },
    set(t, k, v) { t[k] = v; return true; },
  });
  renderFrame(ctx, doc, 0, {});
  assert.ok(calls.some(c => c[0] === 'clearRect'));
  assert.ok(calls.some(c => c[0] === 'fillRect' && c[3] === doc.w));
});
