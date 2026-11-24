import { TEMPLATES } from '/assets/js/bannerstudio/templates.js';
import { renderFrame as renderV1 } from '/assets/js/bannerstudio/render.js';
import { loopMs } from '/assets/js/bannerstudio/anim.js';
import * as assets1 from '/assets/js/bannerstudio/assets.js';
import * as assets2 from '/assets/bannerstudio/js/lib/assets.js';
import { migrateV1 } from '/assets/bannerstudio/js/core/migrate.js';
import { renderFrame as renderV2 } from '/assets/bannerstudio/js/render/frame.js';
import { docDuration } from '/assets/bannerstudio/js/core/timing.js';
import { seamDiff } from '/assets/bannerstudio/js/core/seam.js';

const THRESHOLD = 0.01;
const FRAMES = 10;

const tbody = document.querySelector('#results tbody');
const summary = document.getElementById('summary');

function pixels(canvas) {
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function row(id, frame, t, diff, ok) {
  const tr = document.createElement('tr');
  tr.className = ok ? 'pass' : 'fail';
  for (const v of [id, frame, t, diff, ok ? 'pass' : 'fail']) {
    const td = document.createElement('td');
    td.textContent = String(v);
    tr.appendChild(td);
  }
  tbody.appendChild(tr);
}

async function run() {
  await document.fonts.ready;
  await Promise.all([assets1.loadCore(), assets2.loadCore(), assets1.loadModels(), assets2.loadModels()]);
  await document.fonts.load('16px Minecraft');
  let passed = 0;
  for (const tpl of TEMPLATES) {
    const v1 = tpl.make();
    const v2 = migrateV1(v1);
    const a = makeCanvas(v1.w, v1.h);
    const b = makeCanvas(v1.w, v1.h);
    const ca = a.getContext('2d');
    const cb = b.getContext('2d');
    const loop = loopMs(v1);
    renderV1(ca, v1, 0);
    renderV2(cb, v2, 0);
    await document.fonts.ready;
    await new Promise(r => setTimeout(r, 300));
    await document.fonts.ready;
    let ok = docDuration(v2) === loop;
    if (!ok) row(tpl.id, '-', '-', 'duration ' + docDuration(v2) + ' vs ' + loop, false);
    for (let i = 0; i < FRAMES; i++) {
      const t = Math.round((loop * i) / FRAMES);
      renderV1(ca, v1, t);
      renderV2(cb, v2, t);
      const d = seamDiff(pixels(a), pixels(b));
      const pass = d < THRESHOLD;
      ok = ok && pass;
      row(tpl.id, i, t, d.toFixed(5), pass);
    }
    if (ok) passed++;
  }
  summary.textContent = 'PARITY: ' + passed + '/' + TEMPLATES.length + ' templates pass';
  window.PARITY = { passed, total: TEMPLATES.length };
}

run().catch(err => {
  summary.textContent = 'PARITY: error ' + (err && err.stack ? err.stack : err);
});
