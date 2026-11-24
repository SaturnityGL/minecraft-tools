import { ease, hash } from './eases.js';
import { docDuration } from '../core/timing.js';
import { keyValue } from './keys.js';

const TAU = Math.PI * 2;
const TEXT_INTROS = ['typewriter', 'scramble', 'countUp', 'charsUp', 'charsPop'];

export function blankState() {
  return { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, clip: null, blur: 0, chars: 1, scramble: 0, count: 1, charRise: null, glitch: 0, yaw: 0, pitch: 0, hue: 0, wave: null, jump: null, rainbow: null, pose: null };
}

const warned = new Set();
function warnOnce(kind, id) {
  const k = kind + ':' + id;
  if (warned.has(k)) return;
  warned.add(k);
  console.warn('bs2: unknown ' + kind + ' type', id);
}

function applyTransition(st, type, p, raw, layer, doc, entering) {
  const inv = 1 - p;
  const W = doc.w, H = doc.h;
  switch (type) {
    case 'fade': st.alpha *= p; break;
    case 'slideLeft': st.dx += inv * (entering ? 1 : -1) * W * 0.6; st.alpha *= Math.min(1, p * 3); break;
    case 'slideRight': st.dx -= inv * (entering ? 1 : -1) * W * 0.6; st.alpha *= Math.min(1, p * 3); break;
    case 'slideUp': st.dy += inv * (entering ? 1 : -1) * H * 0.9; st.alpha *= Math.min(1, p * 3); break;
    case 'slideDown': st.dy -= inv * (entering ? 1 : -1) * H * 0.9; st.alpha *= Math.min(1, p * 3); break;
    case 'zoom': st.sx *= p; st.sy *= p; st.alpha *= Math.min(1, p * 2); break;
    case 'pop': st.sx *= p; st.sy *= p; break;
    case 'shrink': st.sx *= 1 + inv * 2.5; st.sy *= 1 + inv * 2.5; st.alpha *= p; break;
    case 'drop': st.dy -= inv * H; break;
    case 'flip': st.sx *= Math.cos(inv * Math.PI / 2); break;
    case 'spin': st.rot += inv * 360 * (entering ? -1 : 1); st.sx *= p; st.sy *= p; break;
    case 'wipeRight': st.clip = { mode: 'right', p }; break;
    case 'wipeLeft': st.clip = { mode: 'left', p }; break;
    case 'wipeDown': st.clip = { mode: 'down', p }; break;
    case 'wipeUp': st.clip = { mode: 'up', p }; break;
    case 'iris': st.clip = { mode: 'iris', p }; break;
    case 'blur': st.blur += inv * 12; st.alpha *= p; break;
    case 'glitch': st.glitch = Math.max(st.glitch, inv); st.alpha *= raw < 0.15 ? (Math.floor(raw * 40) % 2) : 1; break;
    case 'typewriter': st.chars = Math.min(st.chars, raw); break;
    case 'scramble': st.scramble = Math.max(st.scramble, 1 - raw); break;
    case 'charsUp': st.charRise = { p: raw, mode: 'up', ease: layer }; break;
    case 'charsPop': st.charRise = { p: raw, mode: 'pop', ease: layer }; break;
    case 'countUp': st.count = Math.min(st.count, p); break;
    default: warnOnce('transition', type);
  }
}

function applyIntro(st, doc, intro, local) {
  if (!intro || !intro.type || intro.type === 'none') return;
  const d = intro.dur;
  if (!(d > 0) || local >= d) return;
  const r = Math.max(0, Math.min(1, local / d));
  const name = intro.ease || 'outBack';
  applyTransition(st, intro.type, ease(name, r), r, name, doc, true);
}

function applyOutro(st, doc, outro, local, len) {
  if (!outro || !outro.type || outro.type === 'none') return;
  const d = outro.dur;
  if (!(d > 0)) return;
  const startOut = len - d;
  if (local < startOut) return;
  const r = Math.max(0, Math.min(1, (local - startOut) / d));
  const p = 1 - ease(outro.ease || 'inCubic', r);
  if (outro.type === 'typewriter') st.chars = Math.min(st.chars, 1 - r);
  else if (outro.type === 'scramble') st.scramble = Math.max(st.scramble, r);
  else if (TEXT_INTROS.includes(outro.type)) applyTransition(st, 'fade', p, 1 - r, null, doc, false);
  else applyTransition(st, outro.type, p, 1 - r, null, doc, false);
}

function applyMotion(st, m, phase) {
  const params = m.params || {};
  if (params.off) return;
  const cyc = Math.max(1, Math.round(m.cycles || 1));
  const off = params.offset || 0;
  const a = TAU * (phase * cyc + off);
  const amp = params.amp ?? 1;
  const turns = (phase * cyc + off) * 360 * (params.reverse ? -1 : 1);
  switch (m.type) {
    case 'float': st.dy += Math.sin(a) * amp; break;
    case 'sway': st.rot += Math.sin(a) * amp; break;
    case 'pulse': { const k = 1 + Math.sin(a) * amp; st.sx *= k; st.sy *= k; break; }
    case 'spinZ': st.rot += turns; break;
    case 'turntable': st.yaw += turns; break;
    case 'hover-rock': st.yaw += Math.sin(a) * amp; break;
    case 'drift': st.dx += Math.sin(a) * amp; break;
    case 'orbit': st.dx += Math.cos(a) * amp; st.dy += Math.sin(a) * amp; break;
    case 'shake': {
      const k = Math.floor(phase * cyc * 4);
      st.dx += (hash(k * 2 + 1) - 0.5) * 2 * amp;
      st.dy += (hash(k * 2 + 7) - 0.5) * 2 * amp;
      break;
    }
    case 'blink': st.alpha *= 1 - amp * (0.5 - 0.5 * Math.cos(a)); break;
    case 'hue': st.hue += phase * cyc * 360; break;
    case 'heartbeat': {
      const f = (phase * cyc + off) % 1;
      const b = Math.exp(-Math.pow((f - 0.1) / 0.05, 2)) + 0.6 * Math.exp(-Math.pow((f - 0.28) / 0.05, 2));
      st.sx *= 1 + b * amp; st.sy *= 1 + b * amp;
      break;
    }
    case 'wave': st.wave = { phase: phase * cyc + off, amp }; break;
    case 'jump': st.jump = { phase: phase * cyc + off, amp }; break;
    case 'rainbow': st.rainbow = { phase: phase * cyc + off }; break;
    case 'walk': {
      const sw = Math.sin(a) * amp;
      st.pose = Object.assign(st.pose || {}, { rArm: sw, lArm: -sw, rLeg: -sw, lLeg: sw });
      break;
    }
    case 'wave_arm': {
      const sw = Math.sin(a) * 20 * amp;
      st.pose = Object.assign(st.pose || {}, { rArm: 180, rArmZ: -15 + sw });
      break;
    }
  }
}

function applyKeys(st, keys, local) {
  if (!keys) return;
  const x = keyValue(keys, 'x', local);
  if (x !== undefined) st.dx += x;
  const y = keyValue(keys, 'y', local);
  if (y !== undefined) st.dy += y;
  const scale = keyValue(keys, 'scale', local);
  if (scale !== undefined) { st.sx *= scale; st.sy *= scale; }
  const rot = keyValue(keys, 'rot', local);
  if (rot !== undefined) st.rot += rot;
  const opacity = keyValue(keys, 'opacity', local);
  if (opacity !== undefined) st.alpha *= opacity;
  const yaw = keyValue(keys, 'yaw', local);
  if (yaw !== undefined) st.yaw += yaw;
  const pitch = keyValue(keys, 'pitch', local);
  if (pitch !== undefined) st.pitch += pitch;
  const roll = keyValue(keys, 'roll', local);
  if (roll !== undefined) st.roll = (st.roll || 0) + roll;
  const fill = keyValue(keys, 'fill', local);
  if (fill !== undefined) st.fill = fill;
  const thickness = keyValue(keys, 'thickness', local);
  if (thickness !== undefined) st.thickness = thickness;
}

export function clipState(doc, clip, t, opts = {}) {
  let tc = t;
  const hold = opts.hold === 'a' || opts.hold === 'b' ? opts.hold : null;
  if (t < clip.start || t >= clip.end) {
    if (hold === 'a' && t >= clip.end) tc = clip.end - 1;
    else if (hold === 'b' && t < clip.start) tc = clip.start;
    else return null;
  }
  const st = blankState();
  const local = tc - clip.start;
  const len = clip.end - clip.start;
  if (!opts.static) {
    if (hold !== 'b') applyIntro(st, doc, clip.intro, local);
    if (hold !== 'a') applyOutro(st, doc, clip.outro, local, len);
  }
  const dd = docDuration(doc);
  const phase = t / (Number.isFinite(dd) && dd > 0 ? dd : 1);
  for (const m of clip.motions || []) applyMotion(st, m, phase);
  applyKeys(st, clip.keys, local);
  st.alpha = Math.max(0, Math.min(1, st.alpha));
  st.sx = Math.max(0, st.sx);
  st.sy = Math.max(0, st.sy);
  return st;
}

function mods() {
  return { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, blur: 0, clip: null, glitch: 0, flash: 0, pixel: 0, dissolve: 0, dissolveKeep: false };
}

export function dissolveHides(m, h) {
  return m.dissolveKeep ? h >= m.dissolve : h < m.dissolve;
}

const MIX_TYPES = new Set(['crossfade', 'zoomThrough', 'spinSwap', 'pixelate']);
const KNOWN = new Set(['crossfade', 'push', 'zoomThrough', 'glitchCut', 'flash', 'wipe', 'spinSwap', 'flipSwap', 'pixelate', 'dissolve']);

export function pairState(doc, tr, t) {
  const ca = doc.clips.find(c => c.id === tr.a);
  const cb = doc.clips.find(c => c.id === tr.b);
  if (!ca || !cb || !(tr.dur > 0)) return null;
  const cut = ca.end;
  const half = tr.dur / 2;
  if (t < cut - half || t >= cut + half) return null;
  const p = ease(tr.ease || 'inOutCubic', (t - (cut - half)) / tr.dur);
  const a = mods();
  const b = mods();
  const W = doc.w;
  switch (tr.type) {
    case 'push':
      a.dx = -p * W; b.dx = (1 - p) * W;
      break;
    case 'zoomThrough':
      a.sx = a.sy = 1 + p * 2; a.alpha = 1 - p;
      b.sx = b.sy = 0.3 + 0.7 * p; b.alpha = p;
      break;
    case 'glitchCut': {
      const g = Math.sin(p * Math.PI);
      a.glitch = b.glitch = g;
      a.alpha = p < 0.5 ? 1 : 0;
      b.alpha = p < 0.5 ? 0 : 1;
      a.dx = (hash(Math.floor(p * 12) * 2 + 1) - 0.5) * 2 * g * W * 0.04;
      b.dx = a.dx;
      break;
    }
    case 'flash': {
      const f = 1 - Math.abs(2 * p - 1);
      a.flash = b.flash = f;
      a.alpha = p < 0.5 ? 1 : 0;
      b.alpha = p < 0.5 ? 0 : 1;
      break;
    }
    case 'wipe':
      b.clip = { mode: 'right', p };
      break;
    case 'spinSwap':
      a.rot = -p * 180; a.sx = a.sy = 1 - p; a.alpha = 1 - p;
      b.rot = (1 - p) * 180; b.sx = b.sy = p; b.alpha = p;
      break;
    case 'flipSwap':
      a.sx = Math.cos(p * Math.PI / 2);
      b.sx = Math.sin(p * Math.PI / 2);
      a.alpha = p < 0.5 ? 1 : 0;
      b.alpha = p < 0.5 ? 0 : 1;
      break;
    case 'pixelate':
      a.pixel = p; a.alpha = 1 - p;
      b.pixel = 1 - p; b.alpha = p;
      break;
    case 'dissolve':
      a.dissolve = p;
      b.dissolve = p;
      b.dissolveKeep = true;
      break;
    default:
      warnOnce('pair transition', tr.type);
      a.alpha = 1 - p; b.alpha = p;
  }
  return { a, b, mix: MIX_TYPES.has(tr.type) || !KNOWN.has(tr.type) };
}
