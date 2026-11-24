import { h, modal, toast, fmtBytes } from '../lib/kit.js';
import { renderFrame } from '../render/frame.js';
import { docDuration } from '../core/timing.js';
import { FPS } from '../core/presets.js';
import { fitPlan, estimateGifBytes } from '../core/fit.js';
import { docBaseName } from '../core/slots.js';
import { assetFontFamily } from '../core/model.js';
import { FONTS } from '../elements/text.js';

const STILL_FORMATS = [
  { id: 'png', label: 'PNG', mime: 'image/png', ext: 'png' },
  { id: 'jpg', label: 'JPG', mime: 'image/jpeg', ext: 'jpg' },
  { id: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp' },
];
const SCALES = [0.5, 1, 2];
const MAX_EDGE = 16384;

class ExportCancelled extends Error {}

let encoderPromise = null;
function loadEncoder() {
  if (!encoderPromise) {
    encoderPromise = import('../lib/encode.js').catch(e => {
      encoderPromise = null;
      console.warn('bs2: could not load the encoder', e);
      throw e;
    });
  }
  return encoderPromise;
}

async function loadMuxer() {
  try {
    return await import('../../vendor/mp4-muxer.js');
  } catch (e) {
    console.warn('bs2: MP4 muxer failed to load', e);
    return null;
  }
}

async function probeMp4(w, h) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const width = w - (w % 2);
  const height = h - (h % 2);
  if (width < 2 || height < 2) return null;
  const support = await VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width, height });
  if (!support || !support.supported) return null;
  return loadMuxer();
}

function fontSpecs(doc) {
  const specs = [];
  for (const c of doc.clips) {
    if (c.type !== 'text') continue;
    const p = c.props || {};
    const pixel = p.font === 'minecraft' && p.pixel !== false;
    let fam;
    if (p.font === 'custom') fam = p.fontAsset ? assetFontFamily(doc, p.fontAsset) : null;
    else {
      const f = FONTS.find(x => x[0] === p.font);
      fam = f ? f[2] : 'Minecraft';
    }
    if (!fam) continue;
    specs.push({
      fam,
      css: `${p.italic && !pixel ? 'italic ' : ''}${p.bold && !pixel ? '700 ' : '400 '}16px "${fam}", sans-serif`,
      custom: p.font === 'custom',
    });
  }
  return specs;
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

async function waitCustomFont(fam) {
  const end = performance.now() + 3000;
  while (performance.now() < end) {
    for (const f of document.fonts) {
      if (f.family.replace(/"/g, '') === fam && f.status === 'loaded') return;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}

export async function prepareFonts(doc) {
  const specs = fontSpecs(doc);
  for (const s of specs) if (s.custom) await waitCustomFont(s.fam);
  await document.fonts.ready;
  const seen = new Set();
  const loads = [];
  for (const s of specs) {
    if (seen.has(s.css)) continue;
    seen.add(s.css);
    loads.push(document.fonts.load(s.css, 'Aa0'));
  }
  await Promise.all(loads);
  await document.fonts.ready;
  await tick();
  await tick();
}

export function makeRenderer(doc, opts = {}) {
  const scale = opts.scale || 1;
  const w = Math.max(1, Math.round(doc.w * scale));
  const hgt = Math.max(1, Math.round(doc.h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = hgt;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const d = opts.transparent === undefined ? doc : Object.assign({}, doc, { transparent: opts.transparent });
  return {
    canvas,
    ctx,
    width: w,
    height: hgt,
    draw(t) {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      renderFrame(ctx, d, t, { still: !!opts.still });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    },
  };
}

function canvasBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('This browser could not encode ' + mime))), mime, quality);
  });
}

async function exportStill(app, cfg) {
  const doc = app.doc;
  const fmt = STILL_FORMATS.find(f => f.id === cfg.format);
  await prepareFonts(doc);
  const r = makeRenderer(doc, { scale: cfg.scale, still: true });
  r.draw(doc.stillTime);
  let canvas = r.canvas;
  if (fmt.id === 'jpg') {
    const flat = document.createElement('canvas');
    flat.width = r.width;
    flat.height = r.height;
    const fx = flat.getContext('2d');
    fx.fillStyle = '#fff';
    fx.fillRect(0, 0, r.width, r.height);
    fx.drawImage(canvas, 0, 0);
    canvas = flat;
  }
  const blob = await canvasBlob(canvas, fmt.mime, 0.92);
  if (blob.type !== fmt.mime) throw new Error('This browser cannot save ' + fmt.label);
  const enc = await loadEncoder();
  const name = `${docBaseName(doc)}-${r.width}x${r.height}.${fmt.ext}`;
  enc.downloadBytes(blob, name, fmt.mime);
  return { name, bytes: blob.size, note: '' };
}

function check(cfg) {
  if (cfg.cancelled) throw new ExportCancelled('cancelled');
}

function frameCount(doc, fps) {
  return Math.max(1, Math.round((docDuration(doc) * fps) / 1000));
}

async function grabFrames(doc, cfg, fps, setProgress, from, span) {
  const count = frameCount(doc, fps);
  const r = makeRenderer(doc, { transparent: cfg.transparent });
  const frames = [];
  for (let i = 0; i < count; i++) {
    check(cfg);
    r.draw((i * 1000) / fps);
    const img = r.ctx.getImageData(0, 0, r.width, r.height);
    frames.push({ width: r.width, height: r.height, data: img.data });
    setProgress(from + span * ((i + 1) / count));
    if (i % 6 === 5) await tick();
  }
  return frames;
}

function progressGuard(cfg, setProgress, from, span) {
  return f => {
    check(cfg);
    setProgress(from + span * f);
  };
}

async function exportMp4(doc, cfg, muxerMod, setProgress) {
  const width = doc.w - (doc.w % 2);
  const height = doc.h - (doc.h % 2);
  const { Muxer, ArrayBufferTarget } = muxerMod;
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: 'avc', width, height }, fastStart: 'in-memory' });
  let failure = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: e => { failure = e; },
  });
  encoder.configure({ codec: 'avc1.42001f', width, height, bitrate: 4000000, framerate: cfg.fps });
  const count = frameCount(doc, cfg.fps);
  const r = makeRenderer(doc, { transparent: false });
  try {
    for (let i = 0; i < count; i++) {
      check(cfg);
      if (failure) throw failure;
      r.draw((i * 1000) / cfg.fps);
      const frame = new VideoFrame(r.canvas, { timestamp: Math.round((i * 1e6) / cfg.fps), duration: Math.round(1e6 / cfg.fps) });
      encoder.encode(frame, { keyFrame: i % cfg.fps === 0 });
      frame.close();
      setProgress((i + 1) / count);
      if (encoder.encodeQueueSize > 8) await tick();
    }
    await encoder.flush();
    if (failure) throw failure;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  muxer.finalize();
  return { blob: new Blob([target.buffer], { type: 'video/mp4' }), ext: 'mp4', w: width, h: height };
}

async function exportGif(doc, cfg, enc, setProgress) {
  const limit = cfg.fit ? cfg.maxMb * 1024 * 1024 : Infinity;
  const plan = cfg.fit ? fitPlan({ fps: cfg.fps, colors: cfg.colors }) : [{ fps: cfg.fps, colors: cfg.colors }];
  let cache = null;
  let bytes = null;
  let used = null;
  for (let i = 0; i < plan.length; i++) {
    const step = plan[i];
    const lo = i / plan.length;
    const span = 1 / plan.length;
    if (!cache || cache.fps !== step.fps) cache = { fps: step.fps, frames: await grabFrames(doc, cfg, step.fps, setProgress, lo, span * 0.4) };
    bytes = await enc.encodeGif(
      cache.frames,
      { colors: step.colors, delayCs: Math.max(1, Math.round(100 / step.fps)), transparent: cfg.transparent, loop: 0, dither: cfg.dither },
      progressGuard(cfg, setProgress, lo + span * 0.4, span * 0.6),
    );
    used = step;
    if (bytes.length <= limit) break;
  }
  let note = '';
  if (cfg.fit) {
    note = bytes.length > limit
      ? 'Could not get under ' + cfg.maxMb + ' MB. Saved the smallest attempt (' + used.fps + ' fps, ' + used.colors + ' colours).'
      : 'Fit at ' + used.fps + ' fps, ' + used.colors + ' colours.';
  }
  return { blob: new Blob([bytes], { type: 'image/gif' }), ext: 'gif', note };
}

async function exportAnimated(app, cfg, avail, setProgress) {
  const doc = app.doc;
  const enc = await loadEncoder();
  await prepareFonts(doc);
  let out;
  if (cfg.format === 'gif') {
    out = await exportGif(doc, cfg, enc, setProgress);
  } else if (cfg.format === 'apng') {
    const frames = await grabFrames(doc, cfg, cfg.fps, setProgress, 0, 0.4);
    const bytes = await enc.encodeApng(frames, { delayMs: Math.round(1000 / cfg.fps), loop: 0 }, progressGuard(cfg, setProgress, 0.4, 0.6));
    out = { blob: new Blob([bytes], { type: 'image/png' }), ext: 'png' };
  } else if (cfg.format === 'webp') {
    const r = makeRenderer(doc, { transparent: cfg.transparent });
    const getCanvas = async i => {
      check(cfg);
      r.draw((i * 1000) / cfg.fps);
      if (i % 6 === 5) await tick();
      return r.canvas;
    };
    const bytes = await enc.encodeWebp(getCanvas, frameCount(doc, cfg.fps), { delayMs: Math.round(1000 / cfg.fps), loop: 0 }, progressGuard(cfg, setProgress, 0, 1));
    if (!bytes) throw new Error('This browser cannot encode animated WebP');
    out = { blob: new Blob([bytes], { type: 'image/webp' }), ext: 'webp' };
  } else if (cfg.format === 'webm') {
    const r = makeRenderer(doc, { transparent: false });
    const blob = await enc.recordWebm(r.canvas, async i => {
      check(cfg);
      r.draw((i * 1000) / cfg.fps);
    }, frameCount(doc, cfg.fps), cfg.fps, progressGuard(cfg, setProgress, 0, 1));
    if (!blob) throw new Error('This browser cannot record video');
    out = { blob, ext: blob.type.includes('mp4') ? 'mp4' : 'webm' };
  } else if (cfg.format === 'mp4') {
    out = await exportMp4(doc, cfg, avail.mp4, setProgress);
  } else {
    throw new Error('Unknown format ' + cfg.format);
  }
  const name = `${docBaseName(doc)}-${out.w || doc.w}x${out.h || doc.h}.${out.ext}`;
  enc.downloadBytes(out.blob, name, out.blob.type);
  return { name, bytes: out.blob.size, note: out.note || '' };
}

function sel(options, value, onChange, label) {
  const s = h('select', { class: 'bs-input', 'aria-label': label });
  for (const [v, text] of options) s.append(h('option', { value: v }, text));
  s.value = String(value);
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

function field(label, control) {
  return h('label', { class: 'bs-exp-row' }, h('span', { class: 'bs-muted' }, label), control);
}

async function detectFormats(doc) {
  const enc = await loadEncoder();
  const list = [
    { id: 'gif', label: 'GIF' },
    { id: 'apng', label: 'APNG' },
  ];
  if (enc.canEncodeWebp()) list.push({ id: 'webp', label: 'WebP (animated)' });
  if (enc.webmMimeType()) list.push({ id: 'webm', label: 'WebM video' });
  const mp4 = await probeMp4(doc.w, doc.h);
  if (mp4) list.push({ id: 'mp4', label: 'MP4 video' });
  return { list, mp4 };
}

function openPanel(app, formats) {
  const doc = app.doc;
  const still = !!doc.still;
  const cfg = {
    format: still ? 'png' : formats.list[0].id,
    fps: FPS.includes(doc.fps) ? doc.fps : 25,
    transparent: !!doc.transparent,
    colors: 256,
    dither: 'none',
    fit: false,
    maxMb: 1,
    scale: 1,
    cancelled: false,
  };
  const body = h('div', { class: 'bs-exp' });
  const fmtList = still ? STILL_FORMATS : formats.list;
  const fmtSel = sel(fmtList.map(f => [f.id, f.label]), cfg.format, v => { cfg.format = v; refresh(); }, 'Format');
  const fpsSel = sel(FPS.map(f => [f, f + ' fps']), cfg.fps, v => { cfg.fps = +v; refresh(); }, 'Frame rate');
  const scaleSel = sel(SCALES.map(s => [s, s + 'x']), cfg.scale, v => { cfg.scale = +v; refresh(); }, 'Scale');
  const colorSel = sel([[256, '256'], [128, '128'], [64, '64'], [32, '32']], cfg.colors, v => { cfg.colors = +v; refresh(); }, 'Colours');
  const ditherBox = h('input', { type: 'checkbox', 'aria-label': 'Dither colours' });
  ditherBox.addEventListener('change', () => { cfg.dither = ditherBox.checked ? 'floyd' : 'none'; });
  const transBox = h('input', { type: 'checkbox', 'aria-label': 'Transparent background' });
  transBox.checked = cfg.transparent;
  transBox.addEventListener('change', () => { cfg.transparent = transBox.checked; });
  const fitBox = h('input', { type: 'checkbox', 'aria-label': 'Fit under a size limit' });
  fitBox.addEventListener('change', () => { cfg.fit = fitBox.checked; refresh(); });
  const mbIn = h('input', { type: 'number', class: 'bs-input', min: 0.01, step: 0.05, value: cfg.maxMb, 'aria-label': 'Size limit in megabytes' });
  mbIn.addEventListener('change', () => { cfg.maxMb = Math.max(0.01, +mbIn.value || 1); mbIn.value = cfg.maxMb; });
  const info = h('p', { class: 'bs-note' });
  const bar = h('progress', { class: 'bs-exp-bar', max: 1, value: 0, hidden: true });
  const goBtn = h('button', { type: 'button', class: 'bs-btn primary' }, 'Export');
  const cancelBtn = h('button', { type: 'button', class: 'bs-btn ghost' }, 'Close');
  const rows = {
    scale: field('Scale', scaleSel),
    fps: field('Frame rate', fpsSel),
    colors: field('Colours', colorSel),
    dither: field('Dither colours', ditherBox),
    trans: field('Transparent background', transBox),
    fit: field('Fit under a size limit', fitBox),
    mb: field('Limit (MB)', mbIn),
  };
  body.append(field('Format', fmtSel), rows.scale, rows.fps, rows.colors, rows.dither, rows.trans, rows.fit, rows.mb, info, bar, h('div', { class: 'bs-dialog-actions' }, goBtn, cancelBtn));

  function refresh() {
    const f = cfg.format;
    const anim = !still;
    rows.scale.hidden = !still;
    rows.fps.hidden = !anim;
    rows.colors.hidden = !(anim && f === 'gif');
    rows.dither.hidden = !(anim && f === 'gif');
    rows.trans.hidden = !(anim && (f === 'gif' || f === 'apng' || f === 'webp'));
    rows.fit.hidden = !(anim && f === 'gif');
    rows.mb.hidden = !(anim && f === 'gif' && cfg.fit);
    if (still) {
      const ow = Math.round(doc.w * cfg.scale);
      const oh = Math.round(doc.h * cfg.scale);
      const big = ow > MAX_EDGE || oh > MAX_EDGE;
      info.textContent = `Output: ${ow} x ${oh} px, frame at ${doc.stillTime} ms.` + (big ? ' Too large for most browsers.' : '');
      goBtn.disabled = big;
    } else {
      const frames = frameCount(doc, cfg.fps);
      let text = `${frames} frames, ${doc.w} x ${doc.h} px.`;
      if (f === 'gif') text += ` Estimate about ${fmtBytes(Math.round(estimateGifBytes(doc.w, doc.h, frames, cfg.colors)))}. This is a rough guide only; busy art can be several times bigger.`;
      info.textContent = text;
    }
  }

  let running = false;
  const m = modal('Export', body, { onClose: () => { cfg.cancelled = true; } });
  cancelBtn.addEventListener('click', () => {
    if (running) {
      cfg.cancelled = true;
      cancelBtn.disabled = true;
    } else m.close();
  });
  goBtn.addEventListener('click', async () => {
    running = true;
    cfg.cancelled = false;
    goBtn.disabled = true;
    cancelBtn.textContent = 'Cancel';
    bar.hidden = false;
    bar.value = 0;
    try {
      const res = still ? await exportStill(app, cfg) : await exportAnimated(app, cfg, formats, f => { bar.value = Math.min(1, f); });
      toast('Saved ' + res.name + ' (' + fmtBytes(res.bytes) + ')' + (res.note ? '. ' + res.note : ''));
      m.close();
    } catch (e) {
      if (e instanceof ExportCancelled) toast('Export cancelled');
      else {
        console.warn('bs2: export failed', e);
        toast('Export failed: ' + (e && e.message ? e.message : e), 'error');
      }
    } finally {
      running = false;
      goBtn.disabled = false;
      cancelBtn.disabled = false;
      cancelBtn.textContent = 'Close';
      bar.hidden = true;
    }
  });
  refresh();
}

export function mountExport(app) {
  let opening = false;
  app.exportDoc = async () => {
    if (opening) return;
    opening = true;
    try {
      if (app.doc.still) openPanel(app, null);
      else openPanel(app, await detectFormats(app.doc));
    } finally {
      opening = false;
    }
  };
}
