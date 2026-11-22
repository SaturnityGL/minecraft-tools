import { ease } from './eases.js';

export const KEYABLE = ['x', 'y', 'scale', 'rot', 'opacity', 'fill', 'yaw', 'pitch', 'roll', 'thickness'];

const HEX = /^#([0-9a-f]{6})$/i;

function lerpColor(a, b, p) {
  const ma = HEX.exec(a);
  const mb = HEX.exec(b);
  if (!ma || !mb) return p < 1 ? a : b;
  const na = parseInt(ma[1], 16);
  const nb = parseInt(mb[1], 16);
  let out = '#';
  for (let shift = 16; shift >= 0; shift -= 8) {
    const ca = (na >> shift) & 255;
    const cb = (nb >> shift) & 255;
    out += Math.round(ca + (cb - ca) * p).toString(16).padStart(2, '0');
  }
  return out;
}

export function keyValue(keys, prop, tLocal) {
  const list = keys && keys[prop];
  if (!list || !list.length) return undefined;
  if (tLocal <= list[0].t) return list[0].v;
  const last = list[list.length - 1];
  if (tLocal >= last.t) return last.v;
  let i = 0;
  while (i < list.length - 2 && tLocal >= list[i + 1].t) i++;
  const a = list[i];
  const b = list[i + 1];
  const span = b.t - a.t;
  const p = span > 0 ? ease(b.ease || 'linear', (tLocal - a.t) / span) : 1;
  if (typeof a.v === 'string' || typeof b.v === 'string') return lerpColor(String(a.v), String(b.v), p);
  return a.v + (b.v - a.v) * p;
}
