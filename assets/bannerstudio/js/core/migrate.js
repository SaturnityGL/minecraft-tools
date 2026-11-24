import { TYPES } from '../elements/index.js';
import { isV1, newDoc, newTrack, newClip, normalizeDoc } from './model.js';

export const MOTION_MAP = { rock: 'hover-rock', turn: 'turntable', spin: 'spinZ' };
export const FX_MAP = {};

const LAYER_KEYS = new Set(['id', 'type', 'name', 'scene', 'hidden', 'locked', 'x', 'y', 'rot', 'scale', 'opacity', 'blend', 'flipX', 'enter', 'exit', 'motion', 'fx']);
const ANIM_KEYS = new Set(['type', 'dur', 'ease']);

const num = (v, fb) => (Number.isFinite(+v) ? +v : fb);
const copy = o => JSON.parse(JSON.stringify(o));

function splitAnim(a, drop) {
  if (!a || typeof a !== 'object') return {};
  const out = {};
  const params = {};
  for (const [k, v] of Object.entries(a)) {
    if (ANIM_KEYS.has(k)) out[k] = v;
    else if (!drop.includes(k)) params[k] = copy(v);
  }
  out.params = params;
  return out;
}

function convertMotion(m) {
  const params = {};
  for (const [k, v] of Object.entries(m)) if (k !== 'type' && k !== 'cycles') params[k] = copy(v);
  return { type: MOTION_MAP[m.type] || m.type, params, cycles: num(m.cycles, 1) };
}

function convertFx(f) {
  const o = copy(f);
  o.type = FX_MAP[f.type] || f.type;
  return o;
}

export function migrateV1(raw) {
  if (!isV1(raw)) throw new TypeError('not a v1 doc');
  const doc = newDoc(raw.preset);
  for (const k of ['name', 'w', 'h', 'fps', 'bg', 'transparent', 'corner']) if (raw[k] !== undefined) doc[k] = raw[k];
  if (raw.assets && typeof raw.assets === 'object') doc.assets = copy(raw.assets);

  let scenes = Array.isArray(raw.scenes) ? raw.scenes.filter(s => s && typeof s === 'object') : [];
  if (!scenes.length) scenes = [{ id: null, dur: 3000 }];
  const windows = new Map();
  let t = 0;
  for (const s of scenes) {
    const dur = Math.max(200, Math.min(60000, num(s.dur, 3000)));
    if (s.id) windows.set(s.id, { start: t, end: t + dur });
    t += dur;
  }
  const total = Math.max(100, Math.round(t));
  doc.durationMode = 'fixed';
  doc.duration = total;

  doc.tracks = [];
  doc.clips = [];
  const layers = (Array.isArray(raw.layers) ? raw.layers : []).filter(l => l && TYPES[l.type]);
  for (const l of layers) {
    const scoped = l.scene ? windows.get(l.scene) : null;
    const win = scoped || { start: 0, end: total };
    const track = newTrack(doc, l.name);
    track.hidden = !!l.hidden;
    track.locked = !!l.locked;
    doc.tracks.unshift(track);

    const delay = scoped ? Math.max(0, num(l.enter && l.enter.delay, 0)) : 0;
    const start = Math.max(win.start, Math.min(Math.round(win.start + delay), win.end - 100));

    const props = {};
    for (const [k, v] of Object.entries(l)) if (!LAYER_KEYS.has(k)) props[k] = copy(v);
    const over = {
      track: track.id,
      name: l.name || TYPES[l.type].label,
      start,
      end: Math.round(win.end),
      intro: scoped ? splitAnim(l.enter, ['delay']) : {},
      outro: scoped ? splitAnim(l.exit, []) : {},
      motions: (Array.isArray(l.motion) ? l.motion : []).filter(m => m && typeof m === 'object' && m.type).map(convertMotion),
      fx: (Array.isArray(l.fx) ? l.fx : []).filter(f => f && typeof f === 'object' && f.type).map(convertFx),
      flipX: !!l.flipX,
    };
    for (const k of ['x', 'y', 'rot', 'scale', 'opacity', 'blend']) if (l[k] !== undefined) over[k] = l[k];
    if (l.id) over.id = String(l.id);
    const clip = newClip(doc, l.type, over);
    clip.props = Object.assign(clip.props, props);
    doc.clips.push(clip);
  }
  if (!doc.tracks.length) doc.tracks.push(newTrack(doc, 'Track 1'));
  return normalizeDoc(doc);
}
