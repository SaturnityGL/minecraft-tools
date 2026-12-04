import { h, isModalOpen } from '../lib/kit.js';
import { TYPES } from '../elements/index.js';
import { hitTest, clipCorners } from '../render/hit.js';
import { boxOfPoints, buildTargets, snapBox, lockAxis, roundShift, visibleBoxes } from '../core/guides.js';
import { uid } from '../core/model.js';

const HANDLE_R = 9;
const ROT_GAP = 26;
const PAD = 40;
const SNAP_PX = 6;
const ZOOMS = [['fit', 'Fit'], ['0.25', '25%'], ['0.5', '50%'], ['1', '100%'], ['2', '200%'], ['4', '400%'], ['8', '800%']];
const ZOOM_MIN = 0.05;
const ZOOM_MAX = 16;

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
  overlay.style.cssText = 'left:' + -PAD + 'px;top:' + -PAD + 'px;width:calc(100% + ' + 2 * PAD + 'px);height:calc(100% + ' + 2 * PAD + 'px);pointer-events:auto;touch-action:none';
  const wrap = h('div', { class: 'bs-canvaswrap' }, canvas, overlay);
  const view = h('div', { class: 'bs-viewport' }, wrap);
  const sizeLab = h('span', { class: 'bs-muted bs-small bs-sizelab' });
  const customOpt = h('option', { value: 'custom', hidden: true }, '');
  const zoomSel = h('select', { class: 'bs-input bs-zoom', 'aria-label': 'Zoom', title: 'Ctrl + scroll to zoom at the cursor. Scroll or middle-drag to pan.' }, ZOOMS.map(([v, l]) => h('option', { value: v }, l)), customOpt);
  const safeChk = h('input', { type: 'checkbox', id: 'bs-safe' });
  const bar = h('div', { class: 'bs-stagebar' }, zoomSel, h('label', { class: 'bs-check', for: 'bs-safe' }, safeChk, h('span', null, 'Safe area')), sizeLab);
  el.append(bar, view);
  app.canvas = canvas;

  zoomSel.addEventListener('change', () => {
    if (zoomSel.value === 'custom') return;
    zoom = zoomSel.value;
    customOpt.hidden = true;
    app.dirty = true;
  });

  function showZoom(s) {
    const hit = ZOOMS.find(([v]) => v !== 'fit' && Math.abs(+v - s) < 1e-6);
    if (hit) {
      customOpt.hidden = true;
      zoomSel.value = hit[0];
      return;
    }
    customOpt.hidden = false;
    customOpt.textContent = Math.round(s * 100) + '%';
    zoomSel.value = 'custom';
  }

  function zoomAt(next, cx, cy) {
    const r0 = canvas.getBoundingClientRect();
    const fx = r0.width ? (cx - r0.left) / r0.width : 0.5;
    const fy = r0.height ? (cy - r0.top) / r0.height : 0.5;
    zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next));
    showZoom(zoom);
    layout();
    const r1 = canvas.getBoundingClientRect();
    view.scrollLeft += r1.left + fx * r1.width - cx;
    view.scrollTop += r1.top + fy * r1.height - cy;
    app.dirty = true;
  }

  view.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const f = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.deltaMode === 1 ? 0.05 : 0.0025));
    zoomAt(scaleFor() * f, e.clientX, e.clientY);
  }, { passive: false });

  let pan = null;
  function panStart(e) {
    const onBlank = e.button === 0 && !overlay.contains(e.target);
    if (e.button !== 1 && !onBlank) return false;
    pan = { id: e.pointerId, x: e.clientX, y: e.clientY, sl: view.scrollLeft, st: view.scrollTop };
    view.setPointerCapture(e.pointerId);
    view.classList.add('bs-panning');
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  view.addEventListener('pointerdown', panStart, true);
  view.addEventListener('pointermove', e => {
    if (!pan || e.pointerId !== pan.id) return;
    view.scrollLeft = pan.sl - (e.clientX - pan.x);
    view.scrollTop = pan.st - (e.clientY - pan.y);
  });
  const panEnd = e => {
    if (!pan || e.pointerId !== pan.id) return;
    pan = null;
    if (view.hasPointerCapture(e.pointerId)) view.releasePointerCapture(e.pointerId);
    view.classList.remove('bs-panning');
  };
  view.addEventListener('pointerup', panEnd);
  view.addEventListener('pointercancel', panEnd);
  view.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });

  document.addEventListener('keydown', e => {
    if (app.isTyping(e) || isModalOpen() || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const r = view.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (e.key === '=' || e.key === '+') zoomAt(scaleFor() * 1.25, cx, cy);
    else if (e.key === '-') zoomAt(scaleFor() / 1.25, cx, cy);
    else if (e.key === '0') {
      zoom = 'fit';
      customOpt.hidden = true;
      zoomSel.value = 'fit';
      app.dirty = true;
    } else return;
    e.preventDefault();
  });
  safeChk.addEventListener('change', () => {
    safe = safeChk.checked;
    app.dirty = true;
  });
  new ResizeObserver(() => { app.dirty = true; }).observe(view);

  function scaleFor() {
    const d = app.doc;
    if (zoom !== 'fit') return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, +zoom));
    const aw = Math.max(80, view.clientWidth - 2 * PAD);
    const ah = Math.max(80, view.clientHeight - 2 * PAD);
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
    const ow = Math.round((cw + 2 * PAD) * dpr);
    const oh = Math.round((ch + 2 * PAD) * dpr);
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

  function boxOf(clip) {
    const c = clipCorners(app.doc, clip, app.t);
    return c ? boxOfPoints(c) : null;
  }

  function moveTargets(clip) {
    const boxes = visibleBoxes(app.doc, clip.id, app.t, boxOf, o => TYPES[o.type].full);
    return buildTargets(app.doc.w, app.doc.h, boxes);
  }

  function snapEnabled(e) {
    return !e.altKey && !(app.snapOn && !app.snapOn());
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
      const id = hitTest(d, p[0], p[1], app.t, { prefer: app.sel, cycle: e.ctrlKey || e.metaKey });
      app.select(id);
      const c = app.selected();
      if (c && editable(c)) drag = { mode: 'move', gid, clip: c, p0: p, x0: c.x, y0: c.y, targets: moveTargets(c), box0: boxOf(c), guides: [] };
    }
    if (drag) {
      overlay.setPointerCapture(e.pointerId);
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
      let dx = p[0] - drag.p0[0];
      let dy = p[1] - drag.p0[1];
      if (e.shiftKey) [dx, dy] = lockAxis(dx, dy);
      dx = roundShift(dx);
      dy = roundShift(dy);
      drag.guides = [];
      if (drag.box0 && snapEnabled(e)) {
        const k = canvas.getBoundingClientRect().width / app.doc.w || 1;
        const b = drag.box0;
        const moved = { l: b.l + dx, r: b.r + dx, cx: b.cx + dx, t: b.t + dy, b: b.b + dy, cy: b.cy + dy };
        const sn = snapBox(moved, drag.targets, SNAP_PX / k);
        if (!e.shiftKey || dx !== 0) dx += roundShift(sn.dx);
        if (!e.shiftKey || dy !== 0) dy += roundShift(sn.dy);
        drag.guides = sn.guides.filter(g => (g.axis === 'x' ? !e.shiftKey || dx !== 0 : !e.shiftKey || dy !== 0));
      }
      clip.x = Math.round(drag.x0 + dx);
      clip.y = Math.round(drag.y0 + dy);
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
    app.dirty = true;
    if (before.every((v, i) => v === [clip.x, clip.y, clip.rot, clip.scale, clip.sx, clip.sy][i])) return;
    commitStage(drag.gid);
  }

  function end(e) {
    if (!drag) return;
    drag = null;
    if (overlay.hasPointerCapture(e.pointerId)) overlay.releasePointerCapture(e.pointerId);
    overlay.style.cursor = '';
    app.dirty = true;
  }

  let hoverRaf = 0;
  let hoverEvt = null;
  function hover(e) {
    hoverEvt = { clientX: e.clientX, clientY: e.clientY };
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      if (!drag && hoverEvt) hoverNow(hoverEvt);
    });
  }

  function hoverNow(e) {
    const hd = pickHandle(e);
    if (hd) {
      overlay.style.cursor = hd.kind === 'rot' ? 'grab' : 'nwse-resize';
      return;
    }
    const p = toDoc(e);
    overlay.style.cursor = hitTest(app.doc, p[0], p[1], app.t) ? 'move' : 'default';
  }

  overlay.addEventListener('pointerdown', begin);
  overlay.addEventListener('pointermove', move);
  overlay.addEventListener('pointerup', end);
  overlay.addEventListener('pointercancel', end);

  document.addEventListener('keydown', e => {
    if (app.isTyping(e) || isModalOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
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

  function drawGuides(ctx, guides, k) {
    ctx.save();
    ctx.strokeStyle = '#ff4fa3';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (const g of guides) {
      if (g.axis === 'x') {
        ctx.moveTo(g.v * k + 0.5, g.a * k);
        ctx.lineTo(g.v * k + 0.5, g.b * k);
      } else {
        ctx.moveTo(g.a * k, g.v * k + 0.5);
        ctx.lineTo(g.b * k, g.v * k + 0.5);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawOverlay() {
    const d = app.doc;
    const dpr = window.devicePixelRatio || 1;
    const ctx = overlay.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    ctx.scale(dpr, dpr);
    ctx.translate(PAD, PAD);
    const k = (overlay.width / dpr - 2 * PAD) / d.w;
    if (safe) drawSafe(ctx, k);
    if (drag && drag.guides && drag.guides.length) drawGuides(ctx, drag.guides, k);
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
