import test from 'node:test';
import assert from 'node:assert/strict';
import { upsertIndex, removeFromIndex, pickBootSlot, foreignWrite, slotKey, newSlotId, CLAIM_MS } from '../../assets/bannerstudio/js/core/slots.js';

const e = (id, updated, tab = 't1') => ({ id, name: id, updated, tab, w: 10, h: 10 });

test('upsertIndex replaces by id and sorts newest first', () => {
  let idx = upsertIndex([], e('a', 10));
  idx = upsertIndex(idx, e('b', 20));
  idx = upsertIndex(idx, e('a', 30));
  assert.deepEqual(idx.map(x => x.id), ['a', 'b']);
  assert.equal(idx.length, 2);
});

test('removeFromIndex drops one slot', () => {
  const idx = removeFromIndex([e('a', 1), e('b', 2)], 'a');
  assert.deepEqual(idx.map(x => x.id), ['b']);
  assert.deepEqual(removeFromIndex(null, 'a'), []);
});

test('pickBootSlot prefers the session slot', () => {
  const idx = [e('b', 100, 'other'), e('a', 50, 'me')];
  assert.equal(pickBootSlot(idx, { sessionSlot: 'a', tabId: 'me', now: 101 }).id, 'a');
});

test('pickBootSlot restores the latest when nobody else is writing', () => {
  const idx = [e('b', 100, 'other')];
  assert.equal(pickBootSlot(idx, { sessionSlot: null, tabId: 'me', now: 100 + CLAIM_MS + 1 }).id, 'b');
});

test('pickBootSlot starts fresh when another tab saved very recently', () => {
  const idx = [e('b', 100, 'other')];
  const r = pickBootSlot(idx, { sessionSlot: null, tabId: 'me', now: 100 + 1000 });
  assert.equal(r.id, null);
  assert.equal(r.reason, 'busy');
});

test('pickBootSlot with no slots is empty', () => {
  assert.equal(pickBootSlot([], { sessionSlot: null, tabId: 'me', now: 1 }).reason, 'empty');
});

test('foreignWrite detects a newer write by another tab only', () => {
  const idx = [e('a', 200, 'other')];
  assert.ok(foreignWrite(idx, 'a', 'me', 100));
  assert.equal(foreignWrite(idx, 'a', 'me', 300), null);
  assert.equal(foreignWrite([e('a', 200, 'me')], 'a', 'me', 100), null);
  assert.equal(foreignWrite(idx, 'zzz', 'me', 0), null);
});

test('slot keys and ids', () => {
  assert.equal(slotKey('x'), 'slot:x');
  assert.notEqual(newSlotId(), newSlotId());
});

import { tabClash, docBaseName } from '../../assets/bannerstudio/js/core/slots.js';

test('tabClash detects a peer using the same tab id', () => {
  assert.equal(tabClash('t1', [{ type: 'here', id: 't1' }]), true);
  assert.equal(tabClash('t1', [{ type: 'here', id: 't2' }, { type: 'ping', id: 't1' }]), false);
  assert.equal(tabClash('t1', []), false);
  assert.equal(tabClash('t1', null), false);
});

test('docBaseName cleans the project name for filenames', () => {
  assert.equal(docBaseName({ name: '  My: Banner/v2 ' }), 'My-Bannerv2');
  assert.equal(docBaseName({ name: '' }), 'banner');
  assert.equal(docBaseName(null), 'banner');
  assert.equal(docBaseName({ name: '...hidden' }), 'hidden');
  assert.equal(docBaseName({ name: 'x'.repeat(100) }).length, 60);
});
