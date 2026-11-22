import { TYPES } from '../elements/index.js';
import { asLayer } from '../core/model.js';
import { env, drawOrder } from './frame.js';

const DEG = Math.PI / 180;

export function clipCorners(doc, clip, t) {
  const T = TYPES[clip.type];
  if (!T || T.full) return null;
  const layer = asLayer(clip);
  const E = env(doc, t);
  const b = T.bounds(layer, E);
  const r = layer.rot * DEG, s = layer.scale;
  const c = Math.cos(r), sn = Math.sin(r);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([ux, uy]) => {
    const x = ux * b.w / 2 * s * (layer.flipX ? -1 : 1), y = uy * b.h / 2 * s;
    return [layer.x + x * c - y * sn, layer.y + x * sn + y * c];
  });
}

export function hitTest(doc, x, y, t) {
  const E = env(doc, t);
  const order = drawOrder(doc, E.t);
  for (let i = order.length - 1; i >= 0; i--) {
    const clip = doc.clips.find(c => c.id === order[i]);
    const track = clip && doc.tracks.find(tr => tr.id === clip.track);
    if (!track || track.locked) continue;
    const T = TYPES[clip.type];
    if (!T || T.full) continue;
    const l = asLayer(clip);
    const b = T.bounds(l, E);
    const r = -l.rot * DEG;
    const dx = x - l.x, dy = y - l.y;
    const lx = (dx * Math.cos(r) - dy * Math.sin(r)) / l.scale;
    const ly = (dx * Math.sin(r) + dy * Math.cos(r)) / l.scale;
    if (Math.abs(lx) <= b.w / 2 + 2 && Math.abs(ly) <= b.h / 2 + 2) return clip.id;
  }
  return null;
}
