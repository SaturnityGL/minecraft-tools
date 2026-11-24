import { TYPES } from '../elements/index.js';
import { asLayer } from '../core/model.js';
import { blankState } from '../anim/state.js';
import { env, drawOrder, placement } from './frame.js';
import { pickFromHits } from '../core/guides.js';

const DEG = Math.PI / 180;

function geometry(doc, clip, t) {
  const T = TYPES[clip.type];
  if (!T || T.full) return null;
  const E = env(doc, t);
  const place = placement(doc, clip, t) || { st: null, mods: null };
  const st = place.st || blankState();
  const layer = asLayer(clip);
  const b = T.bounds(layer, E);
  return {
    b,
    mods: place.mods,
    cx: layer.x + st.dx,
    cy: layer.y + st.dy,
    rot: (layer.rot + st.rot) * DEG,
    kx: layer.scale * (clip.sx ?? 1) * st.sx * (layer.flipX ? -1 : 1),
    ky: layer.scale * (clip.sy ?? 1) * st.sy * (clip.flipY ? -1 : 1),
  };
}

function applyMods(doc, m, x, y) {
  if (!m) return [x, y];
  const ox = doc.w / 2, oy = doc.h / 2;
  const r = m.rot * DEG, c = Math.cos(r), s = Math.sin(r);
  const px = (x - ox) * m.sx, py = (y - oy) * m.sy;
  return [ox + m.dx + px * c - py * s, oy + m.dy + px * s + py * c];
}

function unapplyMods(doc, m, x, y) {
  if (!m) return [x, y];
  if (!m.sx || !m.sy) return null;
  const ox = doc.w / 2, oy = doc.h / 2;
  const r = -m.rot * DEG, c = Math.cos(r), s = Math.sin(r);
  const px = x - ox - m.dx, py = y - oy - m.dy;
  return [ox + (px * c - py * s) / m.sx, oy + (px * s + py * c) / m.sy];
}

export function clipCorners(doc, clip, t) {
  const g = geometry(doc, clip, t);
  if (!g) return null;
  const c = Math.cos(g.rot), sn = Math.sin(g.rot);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([ux, uy]) => {
    const x = ux * g.b.w / 2 * g.kx, y = uy * g.b.h / 2 * g.ky;
    return applyMods(doc, g.mods, g.cx + x * c - y * sn, g.cy + x * sn + y * c);
  });
}

export function hitAll(doc, x, y, t) {
  const order = drawOrder(doc, env(doc, t).t);
  const hits = [];
  for (let i = order.length - 1; i >= 0; i--) {
    const clip = doc.clips.find(c => c.id === order[i]);
    const track = clip && doc.tracks.find(tr => tr.id === clip.track);
    if (!track || track.locked) continue;
    const g = geometry(doc, clip, t);
    if (!g || !g.kx || !g.ky) continue;
    const q = unapplyMods(doc, g.mods, x, y);
    if (!q) continue;
    const r = -g.rot;
    const dx = q[0] - g.cx, dy = q[1] - g.cy;
    const lx = (dx * Math.cos(r) - dy * Math.sin(r)) / g.kx;
    const ly = (dx * Math.sin(r) + dy * Math.cos(r)) / g.ky;
    if (Math.abs(lx) <= g.b.w / 2 + 2 && Math.abs(ly) <= g.b.h / 2 + 2) hits.push(clip.id);
  }
  return hits;
}

export function hitTest(doc, x, y, t, opts = {}) {
  return pickFromHits(hitAll(doc, x, y, t), opts.prefer || null, !!opts.cycle);
}
