import { clone } from './model.js';
import { docDuration } from './timing.js';

export const SEAM_THRESHOLD = 0.02;

export function seamDiff(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return 1;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / (a.length * 255);
}

export function addSeamFade(doc, ms = 250) {
  const out = clone(doc);
  const end = docDuration(out);
  for (const c of out.clips) {
    if (c.end === end && c.outro.type === 'none') {
      c.outro.type = 'fade';
      c.outro.dur = ms;
    }
    if (c.start === 0 && c.intro.type === 'none') {
      c.intro.type = 'fade';
      c.intro.dur = ms;
    }
  }
  return out;
}
