import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, newClip } from '../../assets/bannerstudio/js/core/model.js';
import { ease, EASES } from '../../assets/bannerstudio/js/anim/eases.js';
import { INTROS, MOTIONS, CLIP_TRANSITIONS } from '../../assets/bannerstudio/js/anim/catalog.js';
import { blankState, clipState, pairState, dissolveHides } from '../../assets/bannerstudio/js/anim/state.js';
import { KEYABLE, keyValue } from '../../assets/bannerstudio/js/anim/keys.js';

function setup(over = {}) {
  const doc = newDoc();
  doc.durationMode = 'fixed';
  doc.duration = 4000;
  const clip = newClip(doc, 'text', { track: doc.tracks[0].id, start: 1000, end: 3000, ...over });
  doc.clips.push(clip);
  return { doc, clip };
}

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, a + ' vs ' + b);

test('steps eases quantise', () => {
  assert.equal(EASES.steps4(0.3), 0.25);
  assert.equal(EASES.steps4(1), 1);
  assert.equal(EASES.steps8(0.3), 0.25);
  assert.equal(ease('steps8', 0.49), 0.375);
});

test('catalog ids', () => {
  assert.ok(INTROS.some(x => x[0] === 'none') && INTROS.some(x => x[0] === 'fade'));
  const ids = MOTIONS.map(m => m[0]);
  assert.ok(ids.includes('spinZ') && ids.includes('turntable') && ids.includes('hover-rock'));
  assert.ok(!ids.includes('spin') && !ids.includes('turn') && !ids.includes('rock'));
  assert.equal(CLIP_TRANSITIONS.length, 10);
});

test('clipState window and fade intro', () => {
  const { doc, clip } = setup({ intro: { type: 'fade', dur: 500, ease: 'outBack', params: {} } });
  assert.equal(clipState(doc, clip, 999), null);
  assert.equal(clipState(doc, clip, 3000), null);
  near(clipState(doc, clip, 1250).alpha, Math.min(1, ease('outBack', 0.5)), 1e-9);
  assert.equal(clipState(doc, clip, 1500).alpha, 1);
  near(clipState(doc, clip, 1000).alpha, 0, 1e-9);
});

test('none intro and zero-dur intro are no-ops', () => {
  const a = setup();
  assert.deepEqual(clipState(a.doc, a.clip, 1000), blankState());
  const b = setup({ intro: { type: 'fade', dur: 0, ease: 'linear', params: {} } });
  assert.equal(clipState(b.doc, b.clip, 1000).alpha, 1);
  const c = setup({ intro: { type: 'bogus', dur: 500, ease: 'linear', params: {} } });
  assert.deepEqual(clipState(c.doc, c.clip, 1100), blankState());
});

test('outro fades toward the end', () => {
  const { doc, clip } = setup({ outro: { type: 'fade', dur: 400, ease: 'linear', params: {} } });
  assert.equal(clipState(doc, clip, 2500).alpha, 1);
  near(clipState(doc, clip, 2800).alpha, 0.5);
  assert.ok(clipState(doc, clip, 2999).alpha < 0.01);
});

test('overlapping intro and outro both apply', () => {
  const { doc, clip } = setup({
    end: 1300,
    intro: { type: 'fade', dur: 200, ease: 'linear', params: {} },
    outro: { type: 'fade', dur: 200, ease: 'linear', params: {} },
  });
  near(clipState(doc, clip, 1150).alpha, 0.75 * 0.75, 1e-9);
});

test('motion cycles round to an integer and phase uses doc duration', () => {
  const mk = cycles => {
    const s = setup({ motions: [{ type: 'float', params: { amp: 10 }, cycles }] });
    return clipState(s.doc, s.clip, 1500).dy;
  };
  assert.equal(mk(2.4), mk(2));
  near(mk(2), Math.sin(Math.PI * 2 * (1500 / 4000) * 2) * 10, 1e-9);
  assert.equal(mk(0), mk(1));
});

test('renamed motion ids drive state', () => {
  const s = setup({ motions: [{ type: 'spinZ', params: {}, cycles: 1 }, { type: 'turntable', params: {}, cycles: 1 }, { type: 'hover-rock', params: { amp: 25 }, cycles: 1 }, { type: 'nope', params: {}, cycles: 1 }] });
  const st = clipState(s.doc, s.clip, 2000);
  near(st.rot, 180);
  near(st.yaw, 180 + Math.sin(Math.PI) * 25);
});

test('keyValue numbers', () => {
  const keys = { x: [{ t: 0, v: 0 }, { t: 1000, v: 100, ease: 'linear' }] };
  assert.equal(keyValue(keys, 'x', 500), 50);
  assert.equal(keyValue(keys, 'x', 1500), 100);
  assert.equal(keyValue(keys, 'x', -50), 0);
  assert.equal(keyValue(keys, 'y', 500), undefined);
  assert.equal(keyValue({}, 'x', 0), undefined);
  assert.equal(keyValue({ x: [] }, 'x', 0), undefined);
  assert.equal(keyValue({ x: [{ t: 100, v: 7 }] }, 'x', 0), 7);
});

test('keyValue colours interpolate in sRGB', () => {
  const keys = { fill: [{ t: 0, v: '#000000' }, { t: 1000, v: '#ffffff', ease: 'linear' }] };
  assert.equal(keyValue(keys, 'fill', 500), '#808080');
  assert.equal(keyValue(keys, 'fill', 0), '#000000');
  assert.equal(keyValue(keys, 'fill', 1000), '#ffffff');
  assert.ok(KEYABLE.includes('fill') && KEYABLE.length === 10);
});

test('keys apply onto clip state', () => {
  const s = setup({ keys: { x: [{ t: 0, v: 0 }, { t: 1000, v: 100, ease: 'linear' }], opacity: [{ t: 0, v: 1 }, { t: 1000, v: 0, ease: 'linear' }], fill: [{ t: 0, v: '#000000' }, { t: 1000, v: '#ffffff', ease: 'linear' }] } });
  const st = clipState(s.doc, s.clip, 1500);
  near(st.dx, 50);
  near(st.alpha, 0.5);
  assert.equal(st.fill, '#808080');
});

test('pairState crossfade', () => {
  const doc = newDoc();
  doc.durationMode = 'fixed';
  doc.duration = 4000;
  const tid = doc.tracks[0].id;
  const a = newClip(doc, 'text', { track: tid, start: 0, end: 2000 });
  const b = newClip(doc, 'text', { track: tid, start: 2000, end: 4000 });
  doc.clips.push(a, b);
  const tr = { id: 't1', track: tid, a: a.id, b: b.id, type: 'crossfade', dur: 400, ease: 'inOutCubic' };
  doc.transitions.push(tr);
  assert.equal(pairState(doc, tr, 1799), null);
  assert.equal(pairState(doc, tr, 2200), null);
  const s0 = pairState(doc, tr, 1800);
  near(s0.a.alpha, 1);
  near(s0.b.alpha, 0);
  const s1 = pairState(doc, tr, 2199);
  near(s1.a.alpha, 0);
  near(s1.b.alpha, 1);
  const sm = pairState(doc, tr, 2000);
  near(sm.a.alpha, 0.5);
  near(sm.b.alpha, 0.5);
  assert.equal(sm.mix, true);
  assert.equal(pairState(doc, { ...tr, type: 'push' }, 2000).mix, false);
  assert.equal(pairState(doc, { ...tr, type: 'dissolve' }, 2000).mix, false);
  for (const type of ['crossfade', 'pixelate', 'zoomThrough', 'spinSwap']) {
    const m = pairState(doc, { ...tr, type }, 1900);
    assert.equal(m.mix, true, type);
    near(m.a.alpha + m.b.alpha, 1);
  }
  for (const [type] of CLIP_TRANSITIONS) {
    const r = pairState(doc, { ...tr, type }, 2000);
    assert.ok(r && r.a && r.b, type);
  }
  assert.equal(pairState(doc, { ...tr, a: 'missing' }, 2000), null);
  assert.equal(pairState(doc, { ...tr, dur: 0 }, 2000), null);
});

test('hold sides keep clips alive across a transition window', () => {
  const doc = newDoc();
  doc.durationMode = 'fixed';
  doc.duration = 4000;
  const tid = doc.tracks[0].id;
  const a = newClip(doc, 'text', { track: tid, start: 1000, end: 2000, outro: { type: 'fade', dur: 350, ease: 'linear', params: {} } });
  const b = newClip(doc, 'text', { track: tid, start: 2000, end: 3000, intro: { type: 'fade', dur: 500, ease: 'linear', params: {} } });
  doc.clips.push(a, b);
  assert.equal(clipState(doc, a, 2100), null);
  assert.equal(clipState(doc, b, 1900), null);
  assert.equal(clipState(doc, a, 2100, { hold: 'b' }), null);
  assert.equal(clipState(doc, b, 1900, { hold: 'a' }), null);
  assert.equal(clipState(doc, a, 2100, { hold: true }), null);
  assert.equal(clipState(doc, a, 2100, { hold: 'a' }).alpha, 1);
  assert.equal(clipState(doc, b, 1900, { hold: 'b' }).alpha, 1);
  assert.equal(clipState(doc, a, 1900, { hold: 'a' }).alpha, 1);
  assert.equal(clipState(doc, b, 2100, { hold: 'b' }).alpha, 1);
  a.motions = [{ type: 'float', params: { amp: 10 }, cycles: 1 }];
  assert.notEqual(clipState(doc, a, 2100, { hold: 'a' }).dy, clipState(doc, a, 2200, { hold: 'a' }).dy);
});

test('overshoot eases never leave alpha outside 0..1 or scale negative', () => {
  const { doc, clip } = setup({
    intro: { type: 'zoom', dur: 500, ease: 'outBack', params: {} },
    outro: { type: 'zoom', dur: 500, ease: 'outBack', params: {} },
  });
  for (let t = 1000; t < 3000; t += 7) {
    const st = clipState(doc, clip, t);
    assert.ok(st.alpha >= 0 && st.alpha <= 1, 'alpha ' + t);
    assert.ok(st.sx >= 0 && st.sy >= 0, 'scale ' + t);
  }
});

test('bad doc duration does not produce NaN phase', () => {
  const { doc, clip } = setup({ motions: [{ type: 'float', params: { amp: 10 }, cycles: 1 }] });
  doc.duration = 0;
  assert.ok(Number.isFinite(clipState(doc, clip, 1500).dy));
  doc.duration = 'x';
  assert.ok(Number.isFinite(clipState(doc, clip, 1500).dy));
});

test('keyValue handles unsorted keys and mixed types', () => {
  const keys = { x: [{ t: 1000, v: 100, ease: 'linear' }, { t: 0, v: 0 }] };
  assert.equal(keyValue(keys, 'x', 500), 50);
  const fill = { fill: [{ t: 0, v: 'red' }, { t: 1000, v: '#ffffff', ease: 'linear' }] };
  assert.equal(keyValue(fill, 'fill', 500), 'red');
  const bad = { x: [{ t: 0, v: 'abc' }, { t: 100, v: 10 }] };
  assert.equal(keyValue(bad, 'x', 0), 10);
  assert.ok(Number.isFinite(keyValue(bad, 'x', 50)));
  assert.equal(keyValue({ x: [{ t: 0, v: 'abc' }] }, 'x', 0), undefined);
  const bad2 = { x: [{ t: 0, v: 4 }, { t: 1000, v: 'abc', ease: 'linear' }] };
  assert.equal(keyValue(bad2, 'x', 500), 4);
  assert.equal(keyValue(bad2, 'x', 2000), 4);
});

test('dissolve is complementary: every cell flips from A to B exactly once', () => {
  const doc = newDoc();
  doc.durationMode = 'fixed';
  doc.duration = 4000;
  const tid = doc.tracks[0].id;
  const a = newClip(doc, 'text', { track: tid, start: 0, end: 2000 });
  const b = newClip(doc, 'text', { track: tid, start: 2000, end: 4000 });
  doc.clips.push(a, b);
  const tr = { id: 't1', track: tid, a: a.id, b: b.id, type: 'dissolve', dur: 800, ease: 'inOutCubic' };
  doc.transitions.push(tr);
  const cells = [];
  for (let i = 0; i < 400; i++) cells.push(i / 400);
  const seen = cells.map(() => []);
  for (let t = 1600; t < 2400; t += 20) {
    const s = pairState(doc, tr, t);
    cells.forEach((h, i) => {
      const aShown = !dissolveHides(s.a, h);
      const bShown = !dissolveHides(s.b, h);
      assert.ok(aShown !== bShown, 'exactly one side at t=' + t + ' h=' + h);
      seen[i].push(bShown);
    });
  }
  seen.forEach(list => {
    let flips = 0;
    for (let i = 1; i < list.length; i++) if (list[i] !== list[i - 1]) flips++;
    assert.ok(flips <= 1);
    assert.equal(list[0], false);
    assert.equal(list[list.length - 1], true);
  });
});
