import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const jsDir = join(root, 'assets/bannerstudio/js');

function walk(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (n.endsWith('.js')) out.push(p);
  }
  return out;
}

test('import map versions every module except the entry', () => {
  const html = readFileSync(join(root, 'banner-studio-next/index.html'), 'utf8');
  const m = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  assert.ok(m, 'import map present');
  const map = JSON.parse(m[1]).imports;
  const version = html.match(/app\.js\?v=([\d.]+)/)[1];
  const keys = Object.keys(map);
  for (const f of walk(jsDir)) {
    const rel = f.slice(jsDir.length + 1).split('\\').join('/');
    if (rel === 'app.js') continue;
    const key = keys.find(k => k.endsWith('/assets/bannerstudio/js/' + rel));
    assert.ok(key, 'mapped: ' + rel);
    assert.ok(map[key].endsWith('?v=' + version), 'versioned: ' + rel);
  }
});
