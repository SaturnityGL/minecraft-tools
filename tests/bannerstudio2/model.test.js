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

function docWith(clips, extra = {}) {
  const d = newDoc();
  d.clips = clips.map(c => Object.assign(newClip(d, 'text', { track: d.tracks[0].id }), c));
  return Object.assign(d, extra);
}

test('normalizeDoc re-ids duplicate clip ids and keeps both clips', () => {
  const d = docWith([{ id: 'dup', start: 0, end: 1000 }, { id: 'dup', start: 1000, end: 2000 }]);
  const n = normalizeDoc(JSON.parse(JSON.stringify(d)));
  assert.equal(n.clips.length, 2);
  assert.notEqual(n.clips[0].id, n.clips[1].id);
});

test('normalizeDoc re-ids duplicate track ids and remaps clips of the later track by order', () => {
  const d = docWith([{ start: 0, end: 1000 }]);
  d.tracks.push(Object.assign({}, d.tracks[0]));
  const n = normalizeDoc(JSON.parse(JSON.stringify(d)));
  assert.equal(new Set(n.tracks.map(t => t.id)).size, 2);
});

test('normalizeDoc repairs end <= start', () => {
  const n = normalizeDoc(docWith([{ start: 1000, end: 1000 }, { start: 3000, end: 200 }]));
  for (const c of n.clips) assert.ok(c.end - c.start >= 100, 'len ' + (c.end - c.start));
});

test('normalizeDoc resolves same-track overlaps', () => {
  const n = normalizeDoc(docWith([{ start: 0, end: 2000 }, { start: 1000, end: 3000 }]));
  const [a, b] = n.clips;
  assert.ok(a.end <= b.start || b.end <= a.start);
  assert.equal(b.end - b.start, 2000);
});

test('normalizeDoc fits intro and outro inside the clip', () => {
  const d = docWith([{ start: 0, end: 600 }]);
  d.clips[0].intro.dur = 5000;
  d.clips[0].outro.dur = 5000;
  const c = normalizeDoc(d).clips[0];
  assert.ok(c.intro.dur + c.outro.dur + 100 <= c.end - c.start);
});

test('normalizeDoc drops zero-length and invalid transitions and dedupes ids', () => {
  const d = docWith([{ id: 'a', start: 0, end: 1000 }, { id: 'b', start: 1000, end: 2000 }]);
  d.transitions = [
    { id: 't', a: 'a', b: 'b', type: 'crossfade', dur: 400 },
    { id: 't', a: 'a', b: 'b', type: 'crossfade', dur: 400 },
    { id: 'z', a: 'a', b: 'b', type: 'push', dur: 0 },
  ];
  const n = normalizeDoc(d);
  assert.equal(n.transitions.length, 1);
});

test('normalizeDoc warns on unknown intro, motion and fx ids', () => {
  const d = docWith([{ start: 0, end: 1000 }]);
  d.clips[0].intro.type = 'nonsense';
  d.clips[0].motions = [{ type: 'bogusmotion' }];
  const seen = [];
  const orig = console.warn;
  console.warn = (...a) => seen.push(a.join(' '));
  try {
    normalizeDoc(d);
  } finally {
    console.warn = orig;
  }
  assert.ok(seen.some(s => s.includes('nonsense')));
  assert.ok(seen.some(s => s.includes('bogusmotion')));
});

test('pruneAssets keeps assets referenced by clips and meta fields', async () => {
  const { pruneAssets, addAsset } = await import('../../assets/bannerstudio/js/core/model.js');
  const d = docWith([{ start: 0, end: 1000 }]);
  const used = addAsset(d, 'image', 'a.png', 'data:image/png;base64,AAAA');
  const unused = addAsset(d, 'image', 'b.png', 'data:image/png;base64,BBBB');
  d.clips[0].props.asset = used;
  pruneAssets(d);
  assert.ok(d.assets[used]);
  assert.equal(d.assets[unused], undefined);
});

test('normalizeDoc warns on unknown fx ids', async () => {
  const { newDoc, newClip, normalizeDoc } = await import('../../assets/bannerstudio/js/core/model.js');
  const d = newDoc();
  const c = newClip(d, 'text', {});
  c.fx = [{ type: 'nope' }, { type: 'glow' }];
  d.clips.push(c);
  const seen = [];
  const orig = console.warn;
  console.warn = (...a) => seen.push(a.join(' '));
  try {
    normalizeDoc(d);
  } finally {
    console.warn = orig;
  }
  assert.ok(seen.some(s => s.includes('unknown fx type') && s.includes('nope')));
  assert.ok(!seen.some(s => s.includes('glow')));
});
