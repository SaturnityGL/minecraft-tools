import { ease } from './eases.js';

export const KEYABLE = ['x', 'y', 'scale', 'rot', 'opacity', 'fill', 'yaw', 'pitch', 'roll', 'thickness'];

const HEX = /^#([0-9a-f]{6})$/i;

function lerpColor(a, b, p) {
  const na = parseInt(HEX.exec(a)[1], 16);
  const nb = parseInt(HEX.exec(b)[1], 16);
  let out = '#';
  for (let shift = 16; shift >= 0; shift -= 8) {
    const ca = (na >> shift) & 255;
    const cb = (nb >> shift) & 255;
    out += Math.round(ca + (cb - ca) * p).toString(16).padStart(2, '0');
  }
  return out;
}

const isColor = v => typeof v === 'string' && HEX.test(v);

export function keyValue(keys, prop, tLocal) {
  const raw = keys && keys[prop];
  if (!raw || !raw.length) return undefined;
  const list = raw.slice().sort((a, b) => a.t - b.t);
  if (tLocal <= list[0].t) return list[0].v;
  const last = list[list.length - 1];
  if (tLocal >= last.t) return last.v;
  let i = 0;
  while (i < list.length - 2 && tLocal >= list[i + 1].t) i++;
  const a = list[i];
  const b = list[i + 1];
  const span = b.t - a.t;
  const p = span > 0 ? ease(b.ease || 'linear', (tLocal - a.t) / span) : 1;
  if (prop === 'fill') return isColor(a.v) && isColor(b.v) ? lerpColor(a.v, b.v, p) : a.v;
  const na = Number(a.v);
  const nb = Number(b.v);
  if (Number.isNaN(na)) return a.v;
  if (Number.isNaN(nb)) return na;
  return na + (nb - na) * p;
}
