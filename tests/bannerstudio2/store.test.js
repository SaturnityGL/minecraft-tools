import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseProject, serializeProject, openStore, loadV1Autosave, SIZE_WARN_BYTES } from '../../assets/bannerstudio/js/core/store.js';
import { newDoc, normalizeDoc } from '../../assets/bannerstudio/js/core/model.js';

const fixtureText = readFileSync(new URL('./fixtures/v1-two-scenes.json', import.meta.url), 'utf8');

function stubStorage(initial) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    map: m,
  };
}

function withStorage(stub, fn) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: stub, configurable: true, writable: true });
  try {
    return fn();
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
}

test('parseProject rejects garbage and unknown versions', () => {
  assert.equal(parseProject('nope').ok, false);
  assert.equal(parseProject('{"v":3}').ok, false);
  for (const t of ['null', '5', '[]']) {
    const r = parseProject(t);
    assert.equal(r.ok, false);
    assert.equal(typeof r.error, 'string');
    assert.ok(!r.error.includes('\u2014'));
  }
  assert.equal(parseProject('{"v":2}').ok, false);
});

test('parseProject migrates a v1 fixture', () => {
  const r = parseProject(fixtureText);
  assert.equal(r.ok, true);
  assert.equal(r.doc.v, 2);
});

test('serialize then parse round trips', () => {
  const doc = newDoc();
  const r = parseProject(serializeProject(doc));
  assert.equal(r.ok, true);
  assert.deepEqual(r.doc, normalizeDoc(doc));
});

test('size warning constant', () => {
  assert.equal(SIZE_WARN_BYTES, 20 * 1024 * 1024);
});

test('openStore resolves unavailable without indexedDB', async () => {
  assert.equal(typeof indexedDB, 'undefined');
  const s = await openStore();
  assert.equal(s.available, false);
  assert.equal(await s.save(newDoc()), null);
  assert.equal(await s.load(), null);
});

test('loadV1Autosave migrates and backs up once', () => {
  const stub = stubStorage({ 'blockforge-banner-studio-v1': fixtureText });
  withStorage(stub, () => {
    const doc = loadV1Autosave();
    assert.equal(doc.v, 2);
    assert.equal(stub.getItem('bs2:v1-backup'), fixtureText);
    stub.setItem('bs2:v1-backup', 'kept');
    assert.equal(loadV1Autosave().v, 2);
    assert.equal(stub.getItem('bs2:v1-backup'), 'kept');
  });
});

test('loadV1Autosave returns null for missing or broken data', () => {
  withStorage(stubStorage({}), () => assert.equal(loadV1Autosave(), null));
  const bad = stubStorage({ 'blockforge-banner-studio-v1': '{oops' });
  withStorage(bad, () => {
    assert.equal(loadV1Autosave(), null);
    assert.equal(bad.getItem('bs2:v1-backup'), null);
  });
  withStorage(stubStorage({ 'blockforge-banner-studio-v1': '{"v":2}' }), () => assert.equal(loadV1Autosave(), null));
});
