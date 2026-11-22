import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { migrateV1, MOTION_MAP, FX_MAP } from '../../assets/bannerstudio/js/core/migrate.js';
import { newDoc, normalizeDoc } from '../../assets/bannerstudio/js/core/model.js';

const load = () => JSON.parse(readFileSync(new URL('./fixtures/v1-two-scenes.json', import.meta.url), 'utf8'));
const byName = (d, n) => d.clips.find(c => c.name === n);

test('maps', () => {
  assert.deepEqual(MOTION_MAP, { rock: 'hover-rock', turn: 'turntable', spin: 'spinZ' });
  assert.deepEqual(FX_MAP, {});
});

test('fixture becomes tracks and clips on scene windows', () => {
  const v1 = load();
  const d = migrateV1(v1);
  assert.equal(d.v, 2);
  assert.equal(d.tracks.length, 6);
  assert.equal(d.clips.length, 6);
  assert.equal(d.duration, 5500);
  assert.equal(d.durationMode, 'fixed');
  assert.equal(d.w, 468);
  assert.equal(d.h, 60);
  assert.equal(byName(d, 'Aurora').start, 0);
  assert.equal(byName(d, 'Aurora').end, 5500);
  assert.equal(byName(d, 'IP').start, 2500);
  assert.equal(byName(d, 'IP').end, 5500);
  assert.equal(byName(d, 'Grass block').end, 2500);
  assert.equal(d.tracks[0].name, v1.layers[5].name);
  assert.equal(d.tracks[5].name, v1.layers[0].name);
  assert.equal(d.clips.find(c => c.track === d.tracks[0].id).name, v1.layers[5].name);
});

test('enter delay shifts start, enter and exit become intro and outro', () => {
  const d = migrateV1(load());
  const title = byName(d, 'Title');
  assert.equal(title.start, 200);
  assert.deepEqual(title.intro, { type: 'charsPop', dur: 700, ease: 'outBack', params: {} });
  assert.equal(title.outro.type, 'fade');
  assert.equal(title.outro.dur, 300);
  assert.equal(byName(d, 'Modes').start, 2800);
});

test('motions and fx convert', () => {
  const d = migrateV1(load());
  assert.deepEqual(byName(d, 'Grass block').motions, [{ type: 'turntable', params: {}, cycles: 1 }]);
  assert.deepEqual(byName(d, 'Diamond ore').motions, [
    { type: 'hover-rock', params: { amp: 25 }, cycles: 1 },
    { type: 'spinZ', params: { reverse: true }, cycles: 2 },
  ]);
  assert.equal(byName(d, 'Title').fx[0].type, 'shine');
});

test('hidden layer hides its track, element props kept', () => {
  const d = migrateV1(load());
  const modes = byName(d, 'Modes');
  assert.equal(d.tracks.find(t => t.id === modes.track).hidden, true);
  assert.equal(byName(d, 'IP').props.cursor, true);
  assert.equal(byName(d, 'Title').props.text, '&6&lMY SERVER');
  assert.equal('scene' in byName(d, 'Title').props, false);
  assert.equal('enter' in byName(d, 'Title').props, false);
});

test('result survives normalizeDoc unchanged', () => {
  const d = migrateV1(load());
  assert.deepEqual(normalizeDoc(JSON.parse(JSON.stringify(d))), d);
});

test('rejects non-v1', () => {
  assert.throws(() => migrateV1(newDoc()), { name: 'TypeError', message: 'not a v1 doc' });
  assert.throws(() => migrateV1(null), TypeError);
});

test('partial v1 docs: no scenes, unknown scene, unknown type, no layers', () => {
  const raw = load();
  raw.scenes = [];
  raw.layers = raw.layers.slice(0, 3).concat([{ id: 'z', type: 'bogus' }]);
  raw.layers[1].scene = 'missing';
  const d = migrateV1(raw);
  assert.equal(d.duration, 3000);
  assert.equal(d.clips.length, 3);
  assert.equal(byName(d, 'Grass block').start, 0);
  assert.equal(byName(d, 'Grass block').end, 3000);
  const empty = migrateV1({ v: 1, scenes: [{ id: 'a', dur: 1000 }], layers: [] });
  assert.equal(empty.tracks.length, 1);
  assert.equal(empty.clips.length, 0);
  assert.equal(empty.duration, 1000);
  assert.equal(migrateV1({ layers: [] }).duration, 3000);
});
