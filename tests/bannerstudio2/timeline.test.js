import test from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, newClip } from '../../assets/bannerstudio/js/core/model.js';
import { repairTransitions, addTransition, trimClip, placeClip, splitClip } from '../../assets/bannerstudio/js/core/timing.js';
import {
  msToPx, pxToMs, hitClipPart, snapTargets, snapSpan, rowAtY, reorderIndex, moveItem, durFromEdge, nextAdjacent, clampZoom, fmtTime, rulerStep,
} from '../../assets/bannerstudio/js/ui/timeline-gestures.js';

function mk(spans) {
  const d = newDoc();
  d.clips = spans.map(([s, e]) => newClip(d, 'text', { track: d.tracks[0].id, start: s, end: e }));
  return d;
}

test('px and ms round trip', () => {
  assert.equal(pxToMs(msToPx(1234, 120), 120), 1234);
  assert.equal(msToPx(1000, 120), 120);
  assert.equal(clampZoom(5), 20);
  assert.equal(clampZoom(900), 400);
  assert.equal(clampZoom('x'), 120);
});

test('hitClipPart', () => {
  const r = { x0: 0, x1: 200, intro: 60, outro: 0 };
  assert.equal(hitClipPart(r, 3), 'start-edge');
  assert.equal(hitClipPart(r, 60), 'intro-handle');
  assert.equal(hitClipPart(r, 100), 'body');
  assert.equal(hitClipPart(r, 197), 'end-edge');
  const o = { x0: 0, x1: 200, intro: 0, outro: 40 };
  assert.equal(hitClipPart(o, 160), 'outro-handle');
  assert.equal(hitClipPart(o, 2), 'start-edge');
});

test('snapTargets excludes the dragged clip', () => {
  const d = mk([[0, 1500], [2300, 3700]]);
  const t = snapTargets(d, 900, d.clips[1].id);
  assert.ok(t.includes(1500));
  assert.ok(t.includes(900));
  assert.ok(t.includes(2000));
  assert.ok(!t.includes(2300));
  assert.ok(!t.includes(3700));
  assert.ok(t.includes(0));
});

test('snapSpan snaps start or end, whichever is closer', () => {
  assert.equal(snapSpan(1010, 500, [1000, 2000], 30, false), 1000);
  assert.equal(snapSpan(1480, 500, [1000, 2000], 30, false), 1500);
  assert.equal(snapSpan(1200, 500, [1000, 2000], 30, false), 1200);
  assert.equal(snapSpan(1010, 500, [1000], 30, true), 1010);
});

test('row and reorder helpers', () => {
  const rows = [{ top: 0, bottom: 40 }, { top: 40, bottom: 80 }];
  assert.equal(rowAtY(rows, 10), 0);
  assert.equal(rowAtY(rows, 50), 1);
  assert.equal(rowAtY(rows, 500), 1);
  assert.equal(rowAtY(rows, -5), 0);
  assert.equal(reorderIndex(rows, 5), 0);
  assert.equal(reorderIndex(rows, 30), 1);
  assert.equal(reorderIndex(rows, 100), 2);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 0, 3), ['b', 'c', 'a']);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 0, 1), ['a', 'b', 'c']);
});

test('durFromEdge and nextAdjacent', () => {
  assert.equal(durFromEdge(2000, 2300), 600);
  assert.equal(durFromEdge(2000, 1700), 600);
  const d = mk([[0, 1000], [1000, 2000], [2500, 3000]]);
  assert.equal(nextAdjacent(d, d.clips[0]).id, d.clips[1].id);
  assert.equal(nextAdjacent(d, d.clips[1]), null);
});

test('fmtTime and rulerStep', () => {
  assert.equal(fmtTime(1200), '0:01.20');
  assert.equal(fmtTime(61500), '1:01.50');
  assert.ok(msToPx(rulerStep(120), 120) >= 56);
});

test('repairTransitions drops transitions whose clips stopped touching', () => {
  const d = mk([[0, 1000], [1000, 2000]]);
  addTransition(d, d.clips[0].id, d.clips[1].id, 'crossfade', 400);
  assert.equal(repairTransitions(d), false);
  assert.equal(d.transitions.length, 1);
  trimClip(d, d.clips[0].id, 'end', 900);
  assert.equal(repairTransitions(d), true);
  assert.equal(d.transitions.length, 0);
});

test('repairTransitions clamps dur to half of each clip', () => {
  const d = mk([[0, 1000], [1000, 3000]]);
  const tr = addTransition(d, d.clips[0].id, d.clips[1].id, 'wipe', 500);
  assert.equal(tr.dur, 500);
  d.clips[0].start = 600;
  assert.equal(repairTransitions(d), true);
  assert.equal(d.transitions[0].dur, 200);
});

test('repairTransitions drops transitions for moved or missing clips and duplicates', () => {
  const d = mk([[0, 1000], [1000, 2000], [2000, 3000]]);
  addTransition(d, d.clips[0].id, d.clips[1].id, 'wipe', 300);
  addTransition(d, d.clips[1].id, d.clips[2].id, 'push', 300);
  d.transitions.push(Object.assign({}, d.transitions[0], { id: 'dup' }));
  const other = { id: 'tr2', name: 'T2', hidden: false, locked: false };
  d.tracks.push(other);
  d.durationMode = 'fixed';
  d.duration = 6000;
  placeClip(d, d.clips[2].id, other.id, 2000);
  repairTransitions(d);
  assert.equal(d.transitions.length, 1);
  assert.equal(d.transitions[0].type, 'wipe');
  d.clips.splice(0, 1);
  repairTransitions(d);
  assert.equal(d.transitions.length, 0);
});

test('repairTransitions after split keeps valid pair and clamps', () => {
  const d = mk([[0, 1000], [1000, 2000]]);
  addTransition(d, d.clips[0].id, d.clips[1].id, 'crossfade', 500);
  splitClip(d, d.clips[1].id, 1200);
  repairTransitions(d);
  assert.equal(d.transitions.length, 1);
  assert.ok(d.transitions[0].dur <= 100);
  assert.equal(d.transitions[0].b, d.clips[1].id);
});
