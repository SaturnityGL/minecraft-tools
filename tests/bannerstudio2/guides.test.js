import test from 'node:test';
import assert from 'node:assert/strict';
import { boxOfPoints, buildTargets, snapBox, lockAxis, alignDelta, pickFromHits, ALIGNS } from '../../assets/bannerstudio/js/core/guides.js';

const box = (l, t, r, b) => ({ l, t, r, b, cx: (l + r) / 2, cy: (t + b) / 2 });

test('boxOfPoints bounds a rotated quad', () => {
  const b = boxOfPoints([[10, 0], [20, 10], [10, 20], [0, 10]]);
  assert.deepEqual([b.l, b.t, b.r, b.b, b.cx, b.cy], [0, 0, 20, 20, 10, 10]);
});

test('buildTargets has canvas edges and centres plus element edges and centres', () => {
  const t = buildTargets(100, 50, [box(10, 5, 30, 25)]);
  assert.deepEqual(t.xs.slice(0, 3).map(x => x.v), [0, 50, 100]);
  assert.deepEqual(t.ys.slice(0, 3).map(x => x.v), [0, 25, 50]);
  assert.deepEqual(t.xs.slice(3).map(x => x.v), [10, 20, 30]);
  assert.deepEqual(t.ys.slice(3).map(x => x.v), [5, 15, 25]);
});

test('snapBox snaps centre to the canvas centre within tolerance', () => {
  const t = buildTargets(100, 100, []);
  const r = snapBox(box(30, 10, 66, 30), t, 4);
  assert.equal(r.dx, 2);
  assert.equal(r.guides.find(g => g.axis === 'x').v, 50);
});

test('snapBox snaps edges to canvas edges on both axes', () => {
  const t = buildTargets(100, 100, []);
  const r = snapBox(box(2, 3, 40, 40), t, 4);
  assert.equal(r.dx, -2);
  assert.equal(r.dy, -3);
  assert.equal(r.guides.length, 2);
});

test('snapBox does nothing outside tolerance', () => {
  const t = buildTargets(100, 100, []);
  const r = snapBox(box(20, 20, 30, 30), t, 4);
  assert.equal(r.dx, 0);
  assert.equal(r.dy, 0);
  assert.deepEqual(r.guides, []);
});

test('snapBox aligns to another element edge and centre', () => {
  const other = box(60, 60, 80, 80);
  const t = buildTargets(1000, 1000, [other]);
  const r = snapBox(box(10, 59, 30, 79), t, 3);
  assert.equal(r.dy, 1);
  const g = r.guides.find(x => x.axis === 'y');
  assert.equal(g.v, 60);
  const c = snapBox(box(61, 200, 85, 220), t, 3);
  assert.equal(c.dx, -1);
});

test('snapBox picks the closest of several candidates', () => {
  const t = { xs: [{ v: 10, a: 0, b: 1 }, { v: 12, a: 0, b: 1 }], ys: [] };
  const r = snapBox(box(11.5, 0, 20, 5), t, 3);
  assert.equal(r.dx, 0.5);
});

test('lockAxis keeps the dominant axis', () => {
  assert.deepEqual(lockAxis(10, 3), [10, 0]);
  assert.deepEqual(lockAxis(-2, 9), [0, 9]);
  assert.deepEqual(lockAxis(5, 5), [5, 0]);
});

test('alignDelta moves a box flush to canvas sides and centres', () => {
  const b = box(10, 20, 30, 40);
  assert.deepEqual(alignDelta(b, 100, 80, 'left'), { dx: -10, dy: 0 });
  assert.deepEqual(alignDelta(b, 100, 80, 'right'), { dx: 70, dy: 0 });
  assert.deepEqual(alignDelta(b, 100, 80, 'center'), { dx: 30, dy: 0 });
  assert.deepEqual(alignDelta(b, 100, 80, 'top'), { dx: 0, dy: -20 });
  assert.deepEqual(alignDelta(b, 100, 80, 'bottom'), { dx: 0, dy: 40 });
  assert.deepEqual(alignDelta(b, 100, 80, 'middle'), { dx: 0, dy: 10 });
  assert.deepEqual(alignDelta(b, 100, 80, 'nope'), { dx: 0, dy: 0 });
  assert.equal(ALIGNS.length, 6);
});

test('pickFromHits keeps the selection, cycles on request, falls back to the top hit', () => {
  assert.equal(pickFromHits([], 'a', false), null);
  assert.equal(pickFromHits(['top', 'a', 'low'], 'a', false), 'a');
  assert.equal(pickFromHits(['top', 'a', 'low'], 'a', true), 'low');
  assert.equal(pickFromHits(['top', 'a'], 'a', true), 'top');
  assert.equal(pickFromHits(['top', 'a'], 'zzz', false), 'top');
  assert.equal(pickFromHits(['top', 'a'], null, false), 'top');
});

import { roundShift, visibleBoxes } from '../../assets/bannerstudio/js/core/guides.js';

test('roundShift gives integers and never negative zero', () => {
  assert.equal(roundShift(2.5), 3);
  assert.equal(roundShift(-0.4), 0);
  assert.ok(Object.is(roundShift(-0.4), 0));
  assert.equal(roundShift(-2.6), -3);
});

test('visibleBoxes skips hidden tracks, self, off-time and skipped clips', () => {
  const doc = {
    tracks: [{ id: 'a', hidden: false }, { id: 'b', hidden: true }],
    clips: [
      { id: 1, track: 'a', start: 0, end: 100, type: 'x' },
      { id: 2, track: 'b', start: 0, end: 100, type: 'x' },
      { id: 3, track: 'a', start: 0, end: 100, type: 'x' },
      { id: 4, track: 'a', start: 200, end: 300, type: 'x' },
      { id: 5, track: 'a', start: 0, end: 100, type: 'full' },
    ],
  };
  const out = visibleBoxes(doc, 1, 50, c => ({ id: c.id }), c => c.type === 'full');
  assert.deepEqual(out.map(b => b.id), [3]);
});
