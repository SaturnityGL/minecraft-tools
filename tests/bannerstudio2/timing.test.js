import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, newClip } from '../../assets/bannerstudio/js/core/model.js';
import { minLen, docDuration, trimClip, setHandle, placeClip, splitClip, addTransition, snapTime } from '../../assets/bannerstudio/js/core/timing.js';

function mk(spans, over = {}) {
  const d = newDoc();
  d.clips = spans.map(([s, e]) => newClip(d, 'text', { track: d.tracks[0].id, start: s, end: e, ...over }));
  return d;
}

test('minLen and docDuration', () => {
  const d = mk([[0, 2000]]);
  assert.equal(minLen(d.clips[0]), 950);
  assert.equal(docDuration(d), 2000);
  assert.equal(docDuration(mk([[0, 100]])), 500);
  d.durationMode = 'fixed';
  d.duration = 7000;
  assert.equal(docDuration(d), 7000);
});

test('trimClip scales handles', () => {
  const d = mk([[0, 2000]]);
  const c = trimClip(d, d.clips[0].id, 'end', 600);
  assert.equal(c.end, 600);
  assert.equal(c.intro.dur, 294);
  assert.equal(c.outro.dur, 205);
  assert.ok(c.intro.dur + c.outro.dur <= 500);
});

test('trimClip floors at 100 with zero handles', () => {
  const d = mk([[0, 2000]]);
  const c = trimClip(d, d.clips[0].id, 'end', 50);
  assert.equal(c.end - c.start, 100);
  assert.equal(c.intro.dur, 0);
  assert.equal(c.outro.dur, 0);
});

test('trimClip clamps to neighbours and zero', () => {
  const d = mk([[0, 1000], [1000, 2000], [3000, 4000]]);
  const [a, b, c] = d.clips;
  assert.equal(trimClip(d, b.id, 'start', 400).start, 1000);
  assert.equal(trimClip(d, b.id, 'end', 9000).end, 3000);
  assert.equal(trimClip(d, c.id, 'start', -50).start, 3000);
  assert.equal(trimClip(d, a.id, 'start', -50).start, 0);
});

test('trimClip start edge scales handles', () => {
  const d = mk([[0, 2000]]);
  const c = trimClip(d, d.clips[0].id, 'start', 1400);
  assert.equal(c.start, 1400);
  assert.equal(c.intro.dur, 294);
});

test('setHandle clamps to length', () => {
  const d = mk([[0, 1000]]);
  const c = d.clips[0];
  assert.equal(setHandle(d, c.id, 'intro', 9999).intro.dur, 550);
  assert.equal(setHandle(d, c.id, 'outro', 9999).outro.dur, 350);
  assert.equal(setHandle(d, c.id, 'intro', -5).intro.dur, 0);
});

test('placeClip lands in nearest free gap', () => {
  const d = mk([[1500, 2500], [0, 1000]]);
  d.durationMode = 'fixed';
  d.duration = 5000;
  const c = placeClip(d, d.clips[1].id, d.tracks[0].id, 1600);
  assert.equal(c.start, 2500);
  assert.equal(c.end, 3500);
});

test('placeClip tie goes later', () => {
  const d = mk([[1000, 3000], [0, 1000]]);
  d.durationMode = 'fixed';
  d.duration = 4000;
  const c = placeClip(d, d.clips[1].id, d.tracks[0].id, 2000);
  assert.equal(c.start, 3000);
});

test('placeClip inserts a track above when nothing fits', () => {
  const d = mk([[0, 3000], [0, 1000]]);
  d.durationMode = 'fixed';
  d.duration = 3000;
  const base = d.tracks[0].id;
  const c = placeClip(d, d.clips[1].id, base, 1500);
  assert.equal(d.tracks.length, 2);
  assert.equal(d.tracks.findIndex(t => t.id === c.track), 0);
  assert.equal(d.tracks[1].id, base);
  assert.equal(c.start, 1500);
  assert.equal(c.end, 2500);
});

test('placeClip into free space keeps position', () => {
  const d = mk([[0, 1000]]);
  const c = placeClip(d, d.clips[0].id, d.tracks[0].id, 4000);
  assert.equal(c.start, 4000);
  assert.equal(c.end, 5000);
  assert.equal(d.tracks.length, 1);
});

test('splitClip divides range and keys', () => {
  const d = mk([[0, 2000]]);
  d.clips[0].keys = { x: [{ t: 500, v: 1, ease: 'linear' }, { t: 1500, v: 2, ease: 'linear' }] };
  d.clips[0].intro.type = 'fade';
  d.clips[0].outro.type = 'fade';
  const [l, r] = splitClip(d, d.clips[0].id, 1200);
  assert.deepEqual([l.start, l.end], [0, 1200]);
  assert.deepEqual([r.start, r.end], [1200, 2000]);
  assert.equal(l.intro.type, 'fade');
  assert.equal(l.outro.type, 'none');
  assert.equal(r.intro.type, 'none');
  assert.equal(r.outro.type, 'fade');
  assert.deepEqual(l.keys.x.map(k => k.t), [500]);
  assert.deepEqual(r.keys.x.map(k => k.t), [300]);
  assert.notEqual(l.id, r.id);
  assert.equal(d.clips.length, 2);
});

test('splitClip key at split goes right, rejects tiny halves', () => {
  const d = mk([[0, 2000]]);
  d.clips[0].keys = { x: [{ t: 1200, v: 1, ease: 'linear' }] };
  const [l, r] = splitClip(d, d.clips[0].id, 1200);
  assert.equal(l.keys.x, undefined);
  assert.equal(r.keys.x[0].t, 0);
  assert.equal(splitClip(d, l.id, 50), null);
});

test('splitClip re-points outgoing transitions to the right half', () => {
  const d = mk([[0, 2000], [2000, 4000]]);
  const tr = addTransition(d, d.clips[0].id, d.clips[1].id, 'fade');
  const [, r] = splitClip(d, d.clips[0].id, 1000);
  assert.equal(tr.a, r.id);
});

test('addTransition rules', () => {
  const d = mk([[0, 1000], [1000, 2000], [3000, 4000]]);
  const [a, b, c] = d.clips;
  assert.equal(addTransition(d, a.id, c.id, 'fade'), null);
  const t = addTransition(d, a.id, b.id, 'fade');
  assert.equal(t.dur, 400);
  assert.equal(t.ease, 'inOutCubic');
  assert.equal(t.track, a.track);
  assert.equal(d.transitions.length, 1);
  assert.equal(addTransition(d, a.id, b.id, 'wipe', 9000).dur, 500);
  assert.equal(d.transitions.length, 1);
});

test('snapTime', () => {
  assert.equal(snapTime(1037, [1000, 2000], 50, false), 1000);
  assert.equal(snapTime(1037, [1000, 2000], 50, true), 1037);
  assert.equal(snapTime(1500, [1000, 2000], 50, false), 1500);
});

test('placeClip in auto mode does not leave an unbounded trailing gap', async () => {
  const { placeClip } = await import('../../assets/bannerstudio/js/core/timing.js');
  const { newDoc, newClip } = await import('../../assets/bannerstudio/js/core/model.js');
  const d = newDoc();
  const t1 = d.tracks[0].id;
  const a = Object.assign(newClip(d, 'text', { track: t1 }), { start: 0, end: 4000 });
  const b = Object.assign(newClip(d, 'text', { track: t1 }), { start: 4000, end: 5000 });
  const c = Object.assign(newClip(d, 'text', { track: t1 }), { start: 0, end: 800 });
  d.clips = [a, b, c];
  d.durationMode = 'auto';
  placeClip(d, c.id, t1, 1000);
  assert.notEqual(c.track, t1);
  assert.equal(c.start, 1000);
});

test('placeClip in auto mode allows dropping past the end', async () => {
  const { placeClip } = await import('../../assets/bannerstudio/js/core/timing.js');
  const { newDoc, newClip } = await import('../../assets/bannerstudio/js/core/model.js');
  const d = newDoc();
  const t1 = d.tracks[0].id;
  const a = Object.assign(newClip(d, 'text', { track: t1 }), { start: 0, end: 1000 });
  const c = Object.assign(newClip(d, 'text', { track: t1 }), { start: 0, end: 500 });
  d.clips = [a, c];
  placeClip(d, c.id, t1, 1500);
  assert.equal(c.track, t1);
  assert.equal(c.start, 1500);
});

test('fitHandles handles zero handle totals', async () => {
  const { fitHandles } = await import('../../assets/bannerstudio/js/core/timing.js');
  const clip = { start: 0, end: 50, intro: { dur: 0 }, outro: { dur: 0 } };
  fitHandles(clip);
  assert.equal(clip.intro.dur, 0);
  assert.equal(clip.outro.dur, 0);
});

test('placeClip onto an empty track in auto mode keeps the clip on that track', async () => {
  const { placeClip } = await import('../../assets/bannerstudio/js/core/timing.js');
  const { newDoc, newClip, newTrack } = await import('../../assets/bannerstudio/js/core/model.js');
  const d = newDoc();
  const t2 = newTrack(d, 'Track 2');
  d.tracks.push(t2);
  const a = Object.assign(newClip(d, 'text', { track: d.tracks[0].id }), { start: 0, end: 1000 });
  const c = Object.assign(newClip(d, 'text', { track: d.tracks[0].id }), { start: 0, end: 3000 });
  d.clips = [a, c];
  placeClip(d, c.id, t2.id, 0);
  assert.equal(c.track, t2.id);
});

import { clampStill } from '../../assets/bannerstudio/js/core/timing.js';

test('clampStill clamps to the auto duration and the fixed duration', () => {
  const auto = { durationMode: 'auto', duration: 5000, stillTime: 9000, clips: [{ end: 2000 }] };
  assert.equal(clampStill(auto), 2000);
  assert.equal(auto.stillTime, 2000);
  const fixed = { durationMode: 'fixed', duration: 3000, stillTime: 9000, clips: [{ end: 8000 }] };
  assert.equal(clampStill(fixed), 3000);
  const neg = { durationMode: 'fixed', duration: 3000, stillTime: -5, clips: [] };
  assert.equal(clampStill(neg), 0);
});
