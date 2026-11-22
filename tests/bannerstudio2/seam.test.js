import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, newClip, clone } from '../../assets/bannerstudio/js/core/model.js';
import { minLen } from '../../assets/bannerstudio/js/core/timing.js';
import { seamDiff, addSeamFade, SEAM_THRESHOLD } from '../../assets/bannerstudio/js/core/seam.js';

function px(r, g, b, n = 4) {
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) out.set([r, g, b, 255], i * 4);
  return out;
}

test('seamDiff of identical buffers is 0', () => {
  assert.equal(seamDiff(px(10, 20, 30), px(10, 20, 30)), 0);
});

test('seamDiff of all-black vs all-white is 0.75', () => {
  assert.equal(seamDiff(px(0, 0, 0), px(255, 255, 255)), 0.75);
});

test('seamDiff returns 1 for mismatched or empty buffers', () => {
  assert.equal(seamDiff(px(0, 0, 0, 4), px(0, 0, 0, 2)), 1);
  assert.equal(seamDiff(new Uint8ClampedArray(0), new Uint8ClampedArray(0)), 1);
});

test('SEAM_THRESHOLD is 0.02', () => {
  assert.equal(SEAM_THRESHOLD, 0.02);
});

function docWith(spans) {
  const d = newDoc();
  d.clips = spans.map(([s, e]) => newClip(d, 'text', { track: d.tracks[0].id, start: s, end: e }));
  return d;
}

test('addSeamFade fades the first clip in and the last clip out, leaving middle clips alone', () => {
  const d = docWith([[0, 1000], [1000, 2000], [2000, 3000]]);
  const out = addSeamFade(d);
  const [first, middle, last] = out.clips;
  assert.equal(first.intro.type, 'fade');
  assert.equal(first.intro.dur, 250);
  assert.equal(first.outro.type, 'none');
  assert.equal(middle.intro.type, 'none');
  assert.equal(middle.outro.type, 'none');
  assert.equal(last.outro.type, 'fade');
  assert.equal(last.outro.dur, 250);
  assert.equal(last.intro.type, 'none');
});

test('addSeamFade gives a single full-length clip both handles', () => {
  const out = addSeamFade(docWith([[0, 2000]]));
  const c = out.clips[0];
  assert.equal(c.intro.type, 'fade');
  assert.equal(c.outro.type, 'fade');
});

test('addSeamFade honours a custom ms', () => {
  const out = addSeamFade(docWith([[0, 2000]]), 400);
  assert.equal(out.clips[0].intro.dur, 400);
  assert.equal(out.clips[0].outro.dur, 400);
});

test('addSeamFade does not overwrite handles that are already set', () => {
  const d = docWith([[0, 2000]]);
  d.clips[0].intro = { type: 'slide', dur: 300, ease: 'outBack', params: {} };
  const out = addSeamFade(d);
  assert.equal(out.clips[0].intro.type, 'slide');
  assert.equal(out.clips[0].intro.dur, 300);
  assert.equal(out.clips[0].outro.type, 'fade');
});

test('addSeamFade returns a new doc and leaves its input unchanged', () => {
  const d = docWith([[0, 1000], [1000, 2000]]);
  const before = clone(d);
  const out = addSeamFade(d);
  assert.notEqual(out, d);
  assert.deepEqual(d, before);
  assert.equal(out.clips[0].intro.type, 'fade');
});

test('addSeamFade keeps a short 400 ms clip within minLen', () => {
  const out = addSeamFade(docWith([[0, 400], [400, 1000]]));
  const c = out.clips[0];
  assert.equal(c.intro.type, 'fade');
  assert.ok(minLen(c) <= c.end - c.start);
});

test('addSeamFade keeps a full-span 800 ms clip within minLen with both fades', () => {
  const out = addSeamFade(docWith([[0, 800]]));
  const c = out.clips[0];
  assert.equal(c.intro.type, 'fade');
  assert.equal(c.outro.type, 'fade');
  assert.ok(minLen(c) <= c.end - c.start);
});
