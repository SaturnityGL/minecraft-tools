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
  assert.deepEqual(await s.load(), { status: 'unavailable', doc: null });
  assert.deepEqual(await s.listSlots(), []);
  assert.equal(await s.saveSlot('a', newDoc(), 'x', 't'), null);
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

function fakeIndexedDB(plan) {
  const state = { opens: 0, puts: 0, data: new Map() };
  state.api = {
    open() {
      const n = state.opens++;
      const req = {};
      const behaviour = plan[Math.min(n, plan.length - 1)];
      const db = {
        objectStoreNames: { contains: () => true },
        close() {},
        transaction() {
          if (behaviour === 'closed') {
            const e = new Error('closed');
            e.name = 'InvalidStateError';
            throw e;
          }
          const tx = {
            objectStore: () => ({
              put(v, k) {
                state.puts++;
                state.data.set(k, JSON.parse(JSON.stringify(v)));
                setTimeout(() => tx.oncomplete && tx.oncomplete(), 0);
              },
              delete(k) {
                state.data.delete(k);
                setTimeout(() => tx.oncomplete && tx.oncomplete(), 0);
              },
              get(k) {
                const req = {};
                setTimeout(() => {
                  if (state.corrupt && state.corrupt.has(k)) {
                    req.result = state.corrupt.get(k);
                  } else {
                    req.result = state.data.has(k) ? JSON.parse(JSON.stringify(state.data.get(k))) : undefined;
                  }
                  req.onsuccess && req.onsuccess();
                }, 0);
                return req;
              },
            }),
          };
          return tx;
        },
      };
      state.dbs = (state.dbs || []).concat(db);
      setTimeout(() => {
        req.result = db;
        req.onsuccess && req.onsuccess();
      }, 0);
      return req;
    },
  };
  return state;
}

async function withFakeIdb(plan, fn) {
  const state = fakeIndexedDB(plan);
  const had = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { value: state.api, configurable: true, writable: true });
  try {
    return await fn(state);
  } finally {
    if (had) Object.defineProperty(globalThis, 'indexedDB', had);
    else delete globalThis.indexedDB;
  }
}

test('save reopens a closed db once and succeeds', async () => {
  await withFakeIdb(['closed', 'ok'], async state => {
    const s = await openStore();
    assert.equal(s.available, true);
    assert.equal(state.opens, 1);
    assert.equal(await s.save(newDoc()), true);
    assert.equal(state.opens, 2);
    assert.equal(state.puts, 1);
    assert.equal(await s.save(newDoc()), true);
    assert.equal(state.opens, 2);
  });
});

test('two consecutive failures resolve false without a third open', async () => {
  await withFakeIdb(['closed'], async state => {
    const s = await openStore();
    assert.equal(await s.save(newDoc()), false);
    assert.equal(state.opens, 2);
  });
});

test('onversionchange and onclose drop the cached handle', async () => {
  await withFakeIdb(['ok', 'ok'], async state => {
    const s = await openStore();
    state.dbs[0].onversionchange();
    assert.equal(await s.save(newDoc()), true);
    assert.equal(state.opens, 2);
    state.dbs[1].onclose();
    assert.equal(await s.save(newDoc()), true);
    assert.equal(state.opens, 3);
  });
});

test('load reports empty, ok and error distinctly', async () => {
  await withFakeIdb(['ok'], async state => {
    const s = await openStore();
    assert.equal((await s.load()).status, 'empty');
    await s.save(newDoc());
    const ok = await s.load();
    assert.equal(ok.status, 'ok');
    assert.equal(ok.doc.v, 2);
    state.corrupt = new Map([['last', 'not an object']]);
    const bad = await s.load();
    assert.equal(bad.status, 'error');
    assert.equal(bad.doc, null);
  });
});

test('load reports error when the db keeps failing', async () => {
  await withFakeIdb(['closed'], async () => {
    const s = await openStore();
    assert.equal((await s.load()).status, 'error');
  });
});

test('load reports error when normalize throws', async () => {
  await withFakeIdb(['ok'], async state => {
    const s = await openStore();
    state.corrupt = new Map([['last', { get w() { throw new Error('boom'); } }]]);
    const warn = console.warn;
    console.warn = () => {};
    try {
      const r = await s.load();
      assert.equal(r.status, 'error');
    } finally {
      console.warn = warn;
    }
  });
});

test('slots: save, list, load, rename and delete', async () => {
  await withFakeIdb(['ok'], async () => {
    const s = await openStore();
    const d1 = newDoc();
    d1.w = 300;
    assert.equal(await s.saveSlot('a', d1, 'Alpha', 'tab1'), true);
    assert.equal(await s.saveSlot('b', newDoc(), 'Beta', 'tab2'), true);
    const list = await s.listSlots();
    assert.equal(list.length, 2);
    assert.deepEqual(new Set(list.map(x => x.id)), new Set(['a', 'b']));
    const a = list.find(x => x.id === 'a');
    assert.equal(a.name, 'Alpha');
    assert.equal(a.tab, 'tab1');
    assert.equal(a.w, 300);
    const loaded = await s.loadSlot('a');
    assert.equal(loaded.status, 'ok');
    assert.equal(loaded.doc.w, 300);
    assert.equal((await s.loadSlot('missing')).status, 'empty');
    assert.equal(await s.saveSlot('a', d1, 'Alpha 2', 'tab1'), true);
    assert.equal((await s.listSlots()).length, 2);
    assert.equal((await s.listSlots()).find(x => x.id === 'a').name, 'Alpha 2');
    assert.equal(await s.deleteSlot('a'), true);
    assert.deepEqual((await s.listSlots()).map(x => x.id), ['b']);
    assert.equal((await s.loadSlot('a')).status, 'empty');
  });
});

test('slots from different tabs do not overwrite each other', async () => {
  await withFakeIdb(['ok'], async () => {
    const s = await openStore();
    const one = newDoc();
    one.w = 111;
    const two = newDoc();
    two.w = 222;
    await s.saveSlot('s1', one, 'One', 'tabA');
    await s.saveSlot('s2', two, 'Two', 'tabB');
    await s.saveSlot('s1', one, 'One', 'tabA');
    assert.equal((await s.loadSlot('s1')).doc.w, 111);
    assert.equal((await s.loadSlot('s2')).doc.w, 222);
  });
});
