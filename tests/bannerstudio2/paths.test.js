import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { assetBase } from '../../assets/bannerstudio/js/lib/assets.js';

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

test('assetBase resolves to the bundled mc folder', () => {
  assert.ok(assetBase().endsWith('/assets/bannerstudio/mc/'));
});

test('bundle js has no references to v1 paths', () => {
  const root = new URL('../../assets/bannerstudio/js', import.meta.url);
  for (const file of walk(root.pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!text.includes('/assets/deepslate-resources/'), file);
    assert.ok(!text.includes('/assets/js/bannerstudio/'), file);
  }
});
