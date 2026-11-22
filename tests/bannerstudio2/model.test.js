import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, newTrack, newClip, normalizeDoc, asLayer, isV1 } from '../../assets/bannerstudio/js/core/model.js';
import { PRESETS, FPS } from '../../assets/bannerstudio/js/core/presets.js';

test('newDoc serverlist', () => {
  const d = newDoc('serverlist');
  assert.equal(d.v, 2);
  assert.equal(d.w, 468);
  assert.equal(d.h, 60);
  assert.equal(d.tracks.length, 1);
  assert.equal(d.tracks[0].name, 'Track 1');
  assert.equal(d.clips.length, 0);
  assert.equal(d.duration, 5000);
  assert.equal(d.durationMode, 'auto');
  assert.equal(d.fps, 25);
  assert.deepEqual(d.meta, { template: null, fields: [] });
});

test('presets and fps', () => {
  assert.deepEqual(FPS, [10, 20, 25, 30, 50]);
  assert.ok(PRESETS.every(p => ['minecraft', 'discord', 'video', 'social', 'custom'].includes(p.group)));
});

test('normalizeDoc clamps and snaps', () => {
  const d = normalizeDoc({ w: 99999, fps: 24 });
  assert.equal(d.w, 4096);
  assert.equal(d.fps, 25);
  assert.equal(normalizeDoc({ fps: 15 }).fps, 20);
  assert.equal(normalizeDoc({ h: 1 }).h, 16);
});

test('normalizeDoc drops orphan and unknown clips', () => {
  const d = newDoc();
  const ok = newClip(d, 'text', { track: d.tracks[0].id });
  const orphan = newClip(d, 'text', { track: 'nope' });
  const unknown = Object.assign(newClip(d, 'text', { track: d.tracks[0].id }), { type: 'bogus' });
  d.clips = [ok, orphan, unknown];
  const n = normalizeDoc(JSON.parse(JSON.stringify(d)));
  assert.equal(n.clips.length, 1);
  assert.equal(n.clips[0].id, ok.id);
});

test('normalizeDoc rounds times and prunes transitions', () => {
  const d = newDoc();
  const t = d.tracks[0].id;
  const a = newClip(d, 'text', { track: t, start: 0, end: 1000.6 });
  const b = newClip(d, 'text', { track: t, start: 1001, end: 2000 });
  const c = newClip(d, 'text', { track: t, start: 3000, end: 4000 });
  d.clips = [a, b, c];
  d.transitions = [
    { id: 'ok', a: a.id, b: b.id, type: 'fade', dur: 300 },
    { id: 'far', a: b.id, b: c.id, type: 'fade', dur: 300 },
    { id: 'gone', a: a.id, b: 'x', type: 'fade', dur: 300 },
  ];
  const n = normalizeDoc(JSON.parse(JSON.stringify(d)));
  assert.equal(n.clips[0].end, 1001);
  assert.deepEqual(n.transitions.map(x => x.id), ['ok']);
  assert.equal(n.transitions[0].track, t);
  assert.equal(n.transitions[0].ease, 'inOutCubic');
});

test('normalizeDoc survives malformed keys and strips legacy transition fields', () => {
  const d = newDoc();
  const t = d.tracks[0].id;
  const a = newClip(d, 'text', { track: t, start: 0, end: 1000 });
  const b = newClip(d, 'text', { track: t, start: 1000, end: 2000 });
  a.keys = { x: [null, { t: 1.4, v: 2 }], y: 'bad' };
  d.clips = [a, b];
  d.transitions = [{ id: 'tr', a: a.id, b: b.id, from: a.id, to: b.id, type: 'fade', dur: 300 }];
  const n = normalizeDoc(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(n.clips[0].keys, { x: [{ t: 1, v: 2 }] });
  assert.equal('from' in n.transitions[0], false);
  assert.equal('to' in n.transitions[0], false);
});

test('durationMode values', () => {
  assert.equal(normalizeDoc({ durationMode: 'fixed' }).durationMode, 'fixed');
  assert.equal(normalizeDoc({ durationMode: 'manual' }).durationMode, 'auto');
});

test('normalizeDoc rounds key times and clones nested data', () => {
  const d = newDoc();
  const c = newClip(d, 'text', { track: d.tracks[0].id });
  c.keys = { x: [{ t: 100.4, v: 1, ease: 'linear' }, { t: 250.6, v: 2, ease: 'linear' }] };
  c.motions = [{ type: 'bob', params: {}, cycles: 1 }];
  d.clips = [c];
  const n = normalizeDoc(d);
  assert.deepEqual(n.clips[0].keys.x.map(k => k.t), [100, 251]);
  assert.notEqual(n.clips[0].keys.x, c.keys.x);
  assert.notEqual(n.clips[0].motions, c.motions);
  assert.equal(c.keys.x[0].t, 100.4);
});

test('asLayer', () => {
  const d = newDoc();
  const c = newClip(d, 'text', { track: d.tracks[0].id });
  const before = JSON.stringify(c);
  const l = asLayer(c);
  assert.equal(l.text, 'My Server');
  assert.equal(l.x, d.w / 2);
  assert.equal(l.type, 'text');
  assert.equal(l.hidden, false);
  assert.equal(JSON.stringify(c), before);
});

test('newClip defaults and newTrack', () => {
  const d = newDoc();
  const t = newTrack(d);
  assert.deepEqual([t.hidden, t.locked], [false, false]);
  const c = newClip(d, 'shape');
  assert.equal(c.end, d.duration);
  assert.equal(c.intro.ease, 'outBack');
  assert.equal(c.outro.dur, 350);
  assert.equal(c.depth, null);
  assert.deepEqual(c.keys, {});
});

test('isV1', () => {
  assert.equal(isV1({ scenes: [], layers: [] }), true);
  assert.equal(isV1(newDoc()), false);
});
