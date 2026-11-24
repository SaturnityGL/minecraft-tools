import { TYPES } from '../elements/index.js';
import { PRESETS, FPS } from './presets.js';
import { fitHandles, repairTransitions, clampStill } from './timing.js';
import { INTROS, MOTIONS } from '../anim/catalog.js';

export const FX_IDS = new Set(['outline', 'shadow', 'glow', 'shine', 'glint', 'rgbsplit']);

export function uid() {
  return Math.random().toString(36).slice(2, 9);
}

export function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

const clampInt = (v, lo, hi, fb) => {
  const n = Math.round(+v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb;
};

const nearestFps = v => {
  const n = +v;
  if (!Number.isFinite(n)) return 25;
  let best = FPS[0];
  for (const f of FPS) {
    const d = Math.abs(f - n), bd = Math.abs(best - n);
    if (d < bd || (d === bd && f > best)) best = f;
  }
  return best;
};

export function isV1(raw) {
  return !!raw && raw.v !== 2 && (Array.isArray(raw.scenes) || Array.isArray(raw.layers));
}

export function newTrack(doc, name) {
  const n = doc && Array.isArray(doc.tracks) ? doc.tracks.length + 1 : 1;
  return { id: uid(), name: name || 'Track ' + n, hidden: false, locked: false };
}

export function newDoc(presetId = 'discord-banner') {
  const p = PRESETS.find(x => x.id === presetId) || PRESETS.find(x => x.id === 'discord-banner');
  const doc = {
    v: 2,
    name: 'Untitled banner',
    preset: p.id,
    w: p.w,
    h: p.h,
    fps: 25,
    bg: '#16141f',
    transparent: false,
    corner: 0,
    duration: 5000,
    durationMode: 'auto',
    still: false,
    stillTime: 0,
    tracks: [],
    clips: [],
    transitions: [],
    meta: { template: null, fields: [] },
    assets: {},
  };
  doc.tracks.push(newTrack(doc, 'Track 1'));
  return doc;
}

export function newClip(doc, type, over = {}) {
  const T = TYPES[type];
  const base = {
    id: uid(),
    track: doc.tracks && doc.tracks[0] ? doc.tracks[0].id : null,
    type,
    name: T.label,
    start: 0,
    end: doc.duration,
    x: Math.round(doc.w / 2),
    y: Math.round(doc.h / 2),
    rot: 0,
    scale: 1,
    sx: 1,
    sy: 1,
    opacity: 1,
    blend: 'source-over',
    flipX: false,
    flipY: false,
    intro: { type: 'none', dur: 500, ease: 'outBack', params: {} },
    outro: { type: 'none', dur: 350, ease: 'inCubic', params: {} },
    motions: [],
    fx: [],
    depth: null,
    keys: {},
    props: T.defaults(doc),
  };
  const c = Object.assign(base, over);
  if (over.intro) c.intro = Object.assign({}, base.intro, over.intro);
  if (over.outro) c.outro = Object.assign({}, base.outro, over.outro);
  return c;
}

export function asLayer(clip) {
  return Object.assign({}, clip.props, {
    id: clip.id,
    type: clip.type,
    x: clip.x,
    y: clip.y,
    rot: clip.rot,
    scale: clip.scale,
    opacity: clip.opacity,
    blend: clip.blend,
    flipX: clip.flipX,
    hidden: false,
  });
}

export function normalizeDoc(raw) {
  const d = Object.assign(newDoc(), raw || {});
  d.v = 2;
  d.w = clampInt(d.w, 16, 4096, 960);
  d.h = clampInt(d.h, 16, 4096, 540);
  d.fps = nearestFps(d.fps);
  d.duration = clampInt(d.duration, 100, 600000, 5000);
  d.durationMode = d.durationMode === 'fixed' ? 'fixed' : 'auto';
  d.still = !!d.still;
  d.stillTime = clampInt(d.stillTime, 0, d.duration, 0);
  d.assets = d.assets && typeof d.assets === 'object' ? d.assets : {};
  d.meta = Object.assign({ template: null, fields: [] }, d.meta);
  if (!Array.isArray(d.meta.fields)) d.meta.fields = [];
  if (!Array.isArray(d.tracks) || !d.tracks.length) d.tracks = [newTrack({ tracks: [] }, 'Track 1')];
  d.tracks = d.tracks.map(t => Object.assign(newTrack(d), t, { hidden: !!t.hidden, locked: !!t.locked }));
  const trackIds = new Set();
  for (const t of d.tracks) {
    if (!t.id || trackIds.has(t.id)) t.id = uid();
    trackIds.add(t.id);
  }
  const introIds = new Set(INTROS.map(x => x[0]));
  const motionIds = new Set(MOTIONS.map(x => x[0]));
  const clips = [];
  const clipIds = new Set();
  const rawTrackIds = new Set((Array.isArray(raw && raw.tracks) ? raw.tracks : []).map(t => t && t.id));
  for (const c of Array.isArray(d.clips) ? d.clips : []) {
    if (!c || !TYPES[c.type] || !(trackIds.has(c.track) || rawTrackIds.has(c.track))) continue;
    const fresh = newClip(d, c.type, { track: c.track });
    const m = Object.assign(fresh, c);
    m.intro = Object.assign({}, fresh.intro, c.intro);
    m.outro = Object.assign({}, fresh.outro, c.outro);
    m.props = Object.assign({}, fresh.props, c.props);
    m.motions = Array.isArray(c.motions) ? clone(c.motions) : [];
    m.fx = Array.isArray(c.fx) ? clone(c.fx) : [];
    m.keys = {};
    if (c.keys && typeof c.keys === 'object') {
      for (const [prop, list] of Object.entries(c.keys)) {
        if (!Array.isArray(list)) continue;
        m.keys[prop] = clone(list).filter(k => k && typeof k === 'object').map(k => Object.assign(k, { t: Math.round(+k.t) || 0 }));
      }
    }
    if (!m.id || clipIds.has(m.id)) m.id = uid();
    clipIds.add(m.id);
    m.start = clampInt(m.start, 0, 600000, 0);
    m.end = Math.max(m.start + 100, clampInt(m.end, 0, 600000, d.duration));
    m.intro.dur = clampInt(m.intro.dur, 0, 600000, 500);
    m.outro.dur = clampInt(m.outro.dur, 0, 600000, 350);
    fitHandles(m);
    if (m.intro.type && !introIds.has(m.intro.type)) console.warn('bs2: unknown intro type', m.intro.type, 'on clip', m.id);
    if (m.outro.type && !introIds.has(m.outro.type)) console.warn('bs2: unknown outro type', m.outro.type, 'on clip', m.id);
    for (const mo of m.motions) if (!mo || !motionIds.has(mo.type)) console.warn('bs2: unknown motion type', mo && mo.type, 'on clip', m.id);
    for (const f of m.fx) if (!f || !FX_IDS.has(f.type)) console.warn('bs2: unknown fx type', f && f.type, 'on clip', m.id);
    clips.push(m);
  }
  const seenTrackIds = new Set(d.tracks.map(t => t.id));
  for (const m of clips) if (!seenTrackIds.has(m.track)) m.track = d.tracks[0].id;
  const byTrack = new Map();
  for (const m of clips) {
    if (!byTrack.has(m.track)) byTrack.set(m.track, []);
    byTrack.get(m.track).push(m);
  }
  for (const list of byTrack.values()) {
    list.slice().sort((x, y) => x.start - y.start).reduce((cursor, m) => {
      if (m.start < cursor) {
        const len = m.end - m.start;
        m.start = cursor;
        m.end = cursor + len;
      }
      return m.end;
    }, 0);
  }
  d.clips = clips;
  const tids = new Set();
  d.transitions = (Array.isArray(d.transitions) ? d.transitions : []).filter(t => t && typeof t === 'object').map(t => {
    const o = Object.assign({ ease: 'inOutCubic' }, t);
    o.dur = clampInt(t.dur, 0, 600000, 500);
    delete o.from;
    delete o.to;
    return o;
  });
  repairTransitions(d);
  d.transitions = d.transitions.filter(t => t.dur > 0);
  for (const t of d.transitions) {
    if (!t.id || tids.has(t.id)) t.id = uid();
    tids.add(t.id);
  }
  clampStill(d);
  return d;
}

const assetImgs = new Map();
const assetFonts = new Map();
let assetListener = null;

export function onAssetLoaded(fn) {
  assetListener = fn;
}

export function notifyAsset(id) {
  if (assetListener) assetListener(id);
}

export function assetImage(doc, id) {
  if (!id || !doc.assets[id]) return null;
  const a = doc.assets[id];
  const cached = assetImgs.get(id);
  if (cached && cached.src === a.data) return cached.img;
  if (cached && cached.loading === a.data) return null;
  const img = new Image();
  const rec = { loading: a.data, img: null, src: null };
  assetImgs.set(id, rec);
  img.onload = () => {
    rec.img = img;
    rec.src = a.data;
    rec.loading = null;
    if (assetListener) assetListener(id);
  };
  img.src = a.data;
  return null;
}

export function assetFontFamily(doc, id) {
  const a = doc.assets[id];
  if (!a) return null;
  const fam = 'bsfont-' + id;
  if (!assetFonts.has(id)) {
    assetFonts.set(id, 'loading');
    const ff = new FontFace(fam, `url(${a.data})`);
    ff.load().then(f => {
      document.fonts.add(f);
      assetFonts.set(id, 'ok');
      if (assetListener) assetListener(id);
    }).catch(e => {
      console.warn('bs2: font asset failed to load', id, e);
      assetFonts.set(id, 'bad');
    });
  }
  return fam;
}

export function addAsset(doc, kind, name, data) {
  for (const [id, a] of Object.entries(doc.assets)) if (a.data === data) return id;
  const id = uid();
  doc.assets[id] = { kind, name, data };
  return id;
}

export function pruneAssets(doc) {
  const s = JSON.stringify([doc.clips, doc.meta && doc.meta.fields]);
  for (const id of Object.keys(doc.assets)) if (!s.includes('"' + id + '"')) delete doc.assets[id];
}
