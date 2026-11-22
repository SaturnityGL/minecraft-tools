import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory } from '../../assets/bannerstudio/js/core/history.js';

function doc(tag) {
  return { v: 2, tag, layers: [{ name: tag }] };
}

test('three pushes then undo twice returns the earlier states', () => {
  const h = createHistory();
  h.push(doc('A'));
  h.push(doc('B'));
  h.push(doc('C'));
  assert.equal(h.undo().tag, 'B');
  assert.equal(h.undo().tag, 'A');
});

test('a third undo after the first state returns null', () => {
  const h = createHistory();
  h.push(doc('A'));
  h.push(doc('B'));
  h.push(doc('C'));
  h.undo();
  h.undo();
  assert.equal(h.undo(), null);
  assert.equal(h.canUndo, false);
});

test('redo walks forward and stops at the top', () => {
  const h = createHistory();
  h.push(doc('A'));
  h.push(doc('B'));
  h.push(doc('C'));
  h.undo();
  h.undo();
  assert.equal(h.redo().tag, 'B');
  assert.equal(h.redo().tag, 'C');
  assert.equal(h.redo(), null);
  assert.equal(h.canRedo, false);
});

test('canUndo and canRedo are boolean getter properties', () => {
  const h = createHistory();
  assert.equal(h.canUndo, false);
  assert.equal(h.canRedo, false);
  h.push(doc('A'));
  assert.equal(h.canUndo, false);
  h.push(doc('B'));
  assert.equal(h.canUndo, true);
  assert.equal(h.canRedo, false);
  h.undo();
  assert.equal(h.canRedo, true);
});

test('one gesture of ten pushes undoes back to the state before the gesture', () => {
  const h = createHistory();
  h.push(doc('base'));
  for (let i = 1; i <= 10; i++) h.push(doc(`drag${i}`), 'g1');
  assert.equal(h.undo().tag, 'base');
  assert.equal(h.undo(), null);
});

test('a gesture replaces the top entry instead of adding one', () => {
  const h = createHistory();
  h.push(doc('base'));
  h.push(doc('d1'), 'g1');
  h.push(doc('d2'), 'g1');
  assert.equal(h.redo(), null);
  assert.equal(h.undo().tag, 'base');
  assert.equal(h.undo(), null);
  assert.equal(h.redo().tag, 'd2');
});

test('a push with a different gesture id ends the gesture', () => {
  const h = createHistory();
  h.push(doc('A'));
  h.push(doc('B'), 'g1');
  h.push(doc('C'), 'g1');
  h.push(doc('D'), 'g2');
  assert.equal(h.undo().tag, 'C');
  assert.equal(h.undo().tag, 'A');
});

test('a push with a null gesture id ends the gesture', () => {
  const h = createHistory();
  h.push(doc('A'));
  h.push(doc('B'), 'g1');
  h.push(doc('C'));
  h.push(doc('D'), 'g1');
  assert.equal(h.undo().tag, 'C');
  assert.equal(h.undo().tag, 'B');
  assert.equal(h.undo().tag, 'A');
});

test('pushing after undo clears redo', () => {
  const h = createHistory();
  h.push(doc('A'));
  h.push(doc('B'));
  assert.equal(h.undo().tag, 'A');
  h.push(doc('C'));
  assert.equal(h.canRedo, false);
  assert.equal(h.redo(), null);
  assert.equal(h.undo().tag, 'A');
});

test('a gesture push right after undo clears redo and starts a new entry', () => {
  const h = createHistory();
  h.push(doc('A'));
  h.push(doc('B'));
  h.push(doc('C'), 'g');
  h.push(doc('D'), 'g');
  assert.equal(h.undo().tag, 'B');
  h.push(doc('E'), 'g');
  assert.equal(h.canRedo, false);
  assert.equal(h.undo().tag, 'B');
  assert.equal(h.undo().tag, 'A');
  assert.equal(h.undo(), null);
});

test('limit drops the oldest entries so undo walks back at most two steps', () => {
  const h = createHistory(3);
  h.push(doc('A'));
  h.push(doc('B'));
  h.push(doc('C'));
  h.push(doc('D'));
  h.push(doc('E'));
  assert.equal(h.undo().tag, 'D');
  assert.equal(h.undo().tag, 'C');
  assert.equal(h.undo(), null);
});

test('default limit keeps the most recent 100 entries', () => {
  const h = createHistory();
  for (let i = 0; i < 101; i++) h.push(doc(`s${i}`));
  let steps = 0;
  while (h.undo() !== null) steps++;
  assert.equal(steps, 99);
});

test('returned docs are fresh objects that do not share references', () => {
  const h = createHistory();
  const a = doc('A');
  h.push(a);
  h.push(doc('B'));
  a.layers[0].name = 'mutated';
  const first = h.undo();
  first.layers[0].name = 'changed by caller';
  h.redo();
  const again = h.undo();
  assert.notEqual(again, first);
  assert.equal(again.tag, 'A');
  assert.equal(again.layers[0].name, 'A');
});
