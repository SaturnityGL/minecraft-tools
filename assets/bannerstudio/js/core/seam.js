import { clone } from './model.js';
import { docDuration, minLen, setHandle } from './timing.js';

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
    const sides = [];
    if (c.end === end && c.outro && c.outro.type === 'none') sides.push('outro');
    if (c.start === 0 && c.intro && c.intro.type === 'none') sides.push('intro');
    if (!sides.length) continue;
    for (const which of sides) {
      c[which].type = 'fade';
      setHandle(out, c.id, which, ms);
    }
    if (minLen(c) > c.end - c.start) {
      for (const which of ['intro', 'outro']) if (c[which] && c[which].type === 'none') setHandle(out, c.id, which, 0);
      for (const which of sides) setHandle(out, c.id, which, ms);
    }
  }
  return out;
}
