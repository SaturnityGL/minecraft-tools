import { h } from '../lib/kit.js';
import { TYPES } from '../elements/index.js';
import { hitTest, clipCorners } from '../render/hit.js';
import { uid } from '../core/model.js';

const HANDLE_R = 9;
const ROT_GAP = 26;
const ZOOMS = [['fit', 'Fit'], ['0.5', '50%'], ['1', '100%'], ['2', '200%'], ['4', '400%']];

function mid(pts) {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
  }
  return [x / pts.length, y / pts.length];
}

function norm(v) {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

export function mountStage(app, el) {
  let zoom = 'fit';
  let safe = false;
  let drag = null;
  let nudgeGid = null;
  let nudgeTimer = 0;

  const canvas = h('canvas', { class: 'bs-canvas', 'aria-label': 'Banner preview' });
  const overlay = h('canvas', { class: 'bs-overlay' });
  const wrap = h('div', { class: 'bs-canvaswrap' }, canvas, overlay);
  const view = h('div', { class: 'bs-viewport' }, wrap);
  const sizeLab = h('span', { class: 'bs-muted bs-small bs-sizelab' });
  const zoomSel = h('select', { class: 'bs-input bs-zoom', 'aria-label': 'Zoom' }, ZOOMS.map(([v, l]) => h('option', { value: v }, l)));
  const safeChk = h('input', { type: 'checkbox', id: 'bs-safe' });
  const bar = h('div', { class: 'bs-stagebar' }, zoomSel, h('label', { class: 'bs-check', for: 'bs-safe' }, safeChk, h('span', null, 'Safe area')), sizeLab);
  el.append(bar, view);
  app.canvas = canvas;

  zoomSel.addEventListener('change', () => {
    zoom = zoomSel.value;
    app.dirty = true;
  });
  safeChk.addEventListener('change', () => {
    safe = safeChk.checked;
    app.dirty = true;
  });
  new ResizeObserver(() => { app.dirty = true; }).observe(view);

  function scaleFor() {
    const d = app.doc;
    if (zoom !== 'fit') return +zoom;
    const aw = Math.max(80, view.clientWidth - 24);
    const ah = Math.max(80, view.clientHeight - 24);
    return Math.max(0.05, Math.min(aw / d.w, ah / d.h, 4));
  }

  function layout() {
    const d = app.doc;
    if (canvas.width !== d.w) canvas.width = d.w;
    if (canvas.height !== d.h) canvas.height = d.h;
    const s = scaleFor();
    const cw = Math.round(d.w * s);
    const ch = Math.round(d.h * s);
    const dpr = window.devicePixelRatio || 1;
    wrap.style.width = cw + 'px';
    wrap.style.height = ch + 'px';
    const ow = Math.round(cw * dpr);
    const oh = Math.round(ch * dpr);
    if (overlay.width !== ow) overlay.width = ow;
    if (overlay.height !== oh) overlay.height = oh;
    sizeLab.textContent = d.w + ' x ' + d.h + ' px';
    return { s, cw, ch, dpr };
  }
  app.layout = layout;

  function toDoc(e) {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) * app.doc.w / r.width, (e.clientY - r.top) * app.doc.h / r.height];
  }

  function toScreen(p, k) {
    return [p[0] * k, p[1] * k];
  }

  function editable(clip) {
    if (!clip) return false;
    const tr = app.doc.tracks.find(x => x.id === clip.track);
    return !!tr && !tr.locked && !TYPES[clip.type].full;
  }

  function handleSet(clip) {
    if (!editable(clip)) return null;
    const c = clipCorners(app.doc, clip, app.t);
    if (!c) return null;
    const cen = mid(c);
    const topMid = [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2];
    return { c, cen, topMid, up: norm([topMid[0] - cen[0], topMid[1] - cen[1]]) };
  }

  function rotPoint(hs, k) {
    const tm = toScreen(hs.topMid, k);
    return [tm[0] + hs.up[0] * ROT_GAP, tm[1] + hs.up[1] * ROT_GAP];
  }

  function pickHandle(e) {
    const clip = app.selected();
    const hs = handleSet(clip);
    if (!hs) return null;
    const r = canvas.getBoundingClientRect();
    const k = r.width / app.doc.w;
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const rp = rotPoint(hs, k);
    if (Math.hypot(rp[0] - mx, rp[1] - my) <= HANDLE_R + 3) return { kind: 'rot' };
    for (let i = 0; i < 4; i++) {
      const p = toScreen(hs.c[i], k);
      if (Math.hypot(p[0] - mx, p[1] - my) <= HANDLE_R + 2) return { kind: 'scale', i };
    }
    return null;
  }

  function commitStage(gid) {
    app.commit(gid, { source: 'stage' });
  }

  function begin(e) {
    if (e.button !== 0) return;
    const d = app.doc;
    const gid = uid();
    const hd = pickHandle(e);
    const clip = app.selected();
    const p = toDoc(e);
    if (hd && clip) {
      const hs = handleSet(clip);
      drag = { mode: hd.kind, gid, clip, i: hd.i, p0: p, hs, x0: clip.x, y0: clip.y, rot0: clip.rot, sc0: clip.scale, sx0: clip.sx, sy0: clip.sy, a0: Math.atan2(p[1] - hs.cen[1], p[0] - hs.cen[0]) };
    } else {
      const id = hitTest(d, p[0], p[1], app.t);
      app.select(id);
      const c = app.selected();
      if (c && editable(c)) drag = { mode: 'move', gid, clip: c, p0: p, x0: c.x, y0: c.y };
    }
    if (drag) {
      canvas.setPointerCapture(e.pointerId);
      overlay.style.cursor = 'grabbing';
    }
    e.preventDefault();
  }

  function move(e) {
    if (!drag) {
      hover(e);
      return;
    }
    const clip = drag.clip;
    const p = toDoc(e);
    const before = [clip.x, clip.y, clip.rot, clip.scale, clip.sx, clip.sy];
    if (drag.mode === 'move') {
      clip.x = Math.round(drag.x0 + p[0] - drag.p0[0]);
      clip.y = Math.round(drag.y0 + p[1] - drag.p0[1]);
    } else if (drag.mode === 'rot') {
      const a = Math.atan2(p[1] - drag.hs.cen[1], p[0] - drag.hs.cen[0]);
      let r = drag.rot0 + (a - drag.a0) * 180 / Math.PI;
      if (e.shiftKey) r = Math.round(r / 15) * 15;
      r = ((r + 180) % 360 + 360) % 360 - 180;
      clip.rot = Math.round(r * 10) / 10;
    } else {
      const c = drag.hs.c;
      const cen = drag.hs.cen;
      const u = norm([c[1][0] - c[0][0], c[1][1] - c[0][1]]);
      const v = norm([c[3][0] - c[0][0], c[3][1] - c[0][1]]);
      const hu = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / 2 || 1;
      const hv = Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]) / 2 || 1;
      const rel = [p[0] - cen[0], p[1] - cen[1]];
      if (e.shiftKey) {
        const k = Math.hypot(rel[0], rel[1]) / Math.hypot(hu, hv);
        clip.scale = Math.round(Math.max(0.05, Math.min(20, drag.sc0 * k)) * 1000) / 1000;
        clip.sx = drag.sx0;
        clip.sy = drag.sy0;
      } else {
        const ru = Math.abs(rel[0] * u[0] + rel[1] * u[1]) / hu;
        const rv = Math.abs(rel[0] * v[0] + rel[1] * v[1]) / hv;
        clip.sx = Math.round(Math.max(0.02, Math.min(20, drag.sx0 * ru)) * 1000) / 1000;
        clip.sy = Math.round(Math.max(0.02, Math.min(20, drag.sy0 * rv)) * 1000) / 1000;
      }
    }
    if (before.every((v, i) => v === [clip.x, clip.y, clip.rot, clip.scale, clip.sx, clip.sy][i])) return;
    commitStage(drag.gid);
  }

  function end(e) {
    if (!drag) return;
    drag = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    overlay.style.cursor = '';
    app.dirty = true;
  }

  function hover(e) {
    const hd = pickHandle(e);
    if (hd) {
      canvas.style.cursor = hd.kind === 'rot' ? 'grab' : 'nwse-resize';
      return;
    }
    const p = toDoc(e);
    canvas.style.cursor = hitTest(app.doc, p[0], p[1], app.t) ? 'move' : 'default';
  }

  canvas.addEventListener('pointerdown', begin);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.style.touchAction = 'none';

  document.addEventListener('keydown', e => {
    if (app.isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const dv = dirs[e.key];
    const clip = app.selected();
    if (!dv || !editable(clip)) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    clip.x += dv[0] * step;
    clip.y += dv[1] * step;
    if (!nudgeGid) nudgeGid = uid();
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => { nudgeGid = null; }, 400);
    commitStage(nudgeGid);
  });

  function drawSafe(ctx, k) {
    const d = app.doc;
    let x;
    let y;
    let w;
    let hh;
    if (d.preset === 'youtube') {
      w = Math.min(1235, d.w);
      hh = Math.min(338, d.h);
      x = (d.w - w) / 2;
      y = (d.h - hh) / 2;
    } else {
      x = d.w * 0.05;
      y = d.h * 0.05;
      w = d.w * 0.9;
      hh = d.h * 0.9;
    }
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.rect(0, 0, d.w * k, d.h * k);
    ctx.rect(x * k, y * k, w * k, hh * k);
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1;
    ctx.strokeRect(x * k + 0.5, y * k + 0.5, w * k, hh * k);
    ctx.restore();
  }

  function dot(ctx, p, round) {
    ctx.beginPath();
    if (round) ctx.arc(p[0], p[1], 6, 0, Math.PI * 2);
    else ctx.rect(p[0] - 5, p[1] - 5, 10, 10);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#2d8cff';
    ctx.stroke();
  }

  function drawOverlay() {
    const d = app.doc;
    const dpr = window.devicePixelRatio || 1;
    const ctx = overlay.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    ctx.scale(dpr, dpr);
    const k = overlay.width / dpr / d.w;
    if (safe) drawSafe(ctx, k);
    const clip = app.selected();
    if (!clip) return;
    const active = app.t >= clip.start && app.t <= clip.end;
    const c = clipCorners(d, clip, app.t);
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#2d8cff';
    if (!active) ctx.setLineDash([5, 4]);
    if (!c) {
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(1, 1, d.w * k - 2, d.h * k - 2);
      ctx.restore();
      return;
    }
    const pts = c.map(p => toScreen(p, k));
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    const hs = handleSet(clip);
    if (!hs) return;
    const tm = toScreen(hs.topMid, k);
    const rp = rotPoint(hs, k);
    ctx.save();
    ctx.strokeStyle = '#2d8cff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tm[0], tm[1]);
    ctx.lineTo(rp[0], rp[1]);
    ctx.stroke();
    ctx.restore();
    for (const p of pts) dot(ctx, p, false);
    dot(ctx, rp, true);
  }

  app.on('rendered', drawOverlay);
  app.on('select', () => { app.dirty = true; });
  app.on('doc', () => { app.dirty = true; });
}
