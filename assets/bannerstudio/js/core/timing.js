import { uid, newTrack } from './model.js';

const MIN_GAP = 100;

function find(doc, id) {
  return doc.clips.find(c => c.id === id) || null;
}

function others(doc, clip) {
  return doc.clips.filter(c => c.id !== clip.id && c.track === clip.track);
}

function int(n) {
  return Math.round(n);
}

export function minLen(clip) {
  return clip.intro.dur + clip.outro.dur + MIN_GAP;
}

export function docDuration(doc) {
  if (doc.durationMode === 'fixed') return doc.duration;
  let m = 500;
  for (const c of doc.clips) if (c.end > m) m = c.end;
  return m;
}

export function clampStill(doc) {
  const top = docDuration(doc);
  const v = Math.max(0, Math.min(top, Math.round(+doc.stillTime) || 0));
  if (v !== doc.stillTime) doc.stillTime = v;
  return v;
}

export function fitHandles(clip) {
  const len = clip.end - clip.start;
  const total = clip.intro.dur + clip.outro.dur;
  if (!(total > 0) || len >= total + MIN_GAP) return;
  const k = Math.max(0, len - MIN_GAP) / total;
  clip.intro.dur = Math.floor(clip.intro.dur * k);
  clip.outro.dur = Math.floor(clip.outro.dur * k);
}

export function trimClip(doc, clipId, edge, t) {
  const clip = find(doc, clipId);
  if (!clip) return null;
  const rest = others(doc, clip);
  t = int(t);
  if (edge === 'start') {
    let lo = 0;
    for (const o of rest) if (o.end <= clip.start && o.end > lo) lo = o.end;
    clip.start = Math.max(lo, Math.min(t, clip.end - MIN_GAP));
  } else {
    let hi = Infinity;
    for (const o of rest) if (o.start >= clip.end && o.start < hi) hi = o.start;
    clip.end = Math.min(hi, Math.max(t, clip.start + MIN_GAP));
  }
  fitHandles(clip);
  return clip;
}

export function setHandle(doc, clipId, which, dur) {
  const clip = find(doc, clipId);
  if (!clip) return null;
  const other = which === 'intro' ? clip.outro : clip.intro;
  const room = Math.max(0, clip.end - clip.start - MIN_GAP - other.dur);
  clip[which].dur = Math.max(0, Math.min(int(dur), room));
  return clip;
}

export function placeClip(doc, clipId, trackId, start) {
  const clip = find(doc, clipId);
  if (!clip) return null;
  const len = clip.end - clip.start;
  start = Math.max(0, int(start));
  const rest = others(doc, { id: clip.id, track: trackId }).sort((a, b) => a.start - b.start);
  let limit = Infinity;
  if (doc.durationMode === 'fixed') limit = doc.duration;
  else if (rest.length) {
    let end = 500;
    for (const c of doc.clips) if (c.id !== clip.id && c.end > end) end = c.end;
    if (start < end) limit = end;
  }
  const gaps = [];
  let cursor = 0;
  for (const o of rest) {
    if (o.start > cursor) gaps.push([cursor, o.start]);
    if (o.end > cursor) cursor = o.end;
  }
  gaps.push([cursor, limit]);
  let best = null;
  let bestDist = Infinity;
  for (const [g0, g1] of gaps) {
    if (g1 - g0 < len) continue;
    const pos = Math.max(g0, Math.min(start, g1 - len));
    const d = Math.abs(pos - start);
    if (d < bestDist || (d === bestDist && pos > best)) {
      best = pos;
      bestDist = d;
    }
  }
  if (best === null) {
    const track = newTrack(doc);
    const idx = Math.max(0, doc.tracks.findIndex(tr => tr.id === trackId));
    doc.tracks.splice(idx, 0, track);
    clip.track = track.id;
    best = start;
  } else {
    clip.track = trackId;
  }
  clip.start = best;
  clip.end = best + len;
  return clip;
}

export function splitClip(doc, clipId, t) {
  const clip = find(doc, clipId);
  if (!clip) return null;
  t = int(t);
  if (t - clip.start < MIN_GAP || clip.end - t < MIN_GAP) return null;
  const rel = t - clip.start;
  const right = JSON.parse(JSON.stringify(clip));
  right.id = uid();
  right.start = t;
  clip.end = t;
  clip.outro.type = 'none';
  clip.outro.dur = 0;
  right.intro.type = 'none';
  right.intro.dur = 0;
  right.keys = {};
  for (const prop of Object.keys(clip.keys)) {
    const all = clip.keys[prop];
    const kept = all.filter(k => k.t < rel);
    const moved = all.filter(k => k.t >= rel).map(k => Object.assign({}, k, { t: k.t - rel }));
    if (kept.length) clip.keys[prop] = kept;
    else delete clip.keys[prop];
    if (moved.length) right.keys[prop] = moved;
  }
  fitHandles(clip);
  fitHandles(right);
  doc.clips.splice(doc.clips.indexOf(clip) + 1, 0, right);
  for (const tr of doc.transitions) if (tr.a === clip.id) tr.a = right.id;
  return [clip, right];
}

export function addTransition(doc, aId, bId, type, dur) {
  const a = find(doc, aId);
  const b = find(doc, bId);
  if (!a || !b || a.track !== b.track || a.end !== b.start) return null;
  const cap = Math.floor(Math.min((a.end - a.start) / 2, (b.end - b.start) / 2));
  const d = Math.max(0, Math.min(dur === undefined ? 400 : int(dur), cap));
  const existing = doc.transitions.find(x => x.a === aId && x.b === bId);
  if (existing) {
    existing.type = type;
    existing.dur = d;
    return existing;
  }
  const tr = { id: uid(), track: a.track, a: aId, b: bId, type, dur: d, ease: 'inOutCubic' };
  doc.transitions.push(tr);
  return tr;
}

export function snapTime(t, targets, tolMs, disabled) {
  if (disabled) return t;
  let best = t;
  let bestDist = tolMs;
  for (const x of targets) {
    const d = Math.abs(x - t);
    if (d <= bestDist) {
      best = x;
      bestDist = d;
    }
  }
  return best;
}

export function repairTransitions(doc) {
  const byId = new Map(doc.clips.map(c => [c.id, c]));
  const seen = new Set();
  const kept = [];
  let changed = false;
  for (const tr of doc.transitions) {
    const a = byId.get(tr.a);
    const b = byId.get(tr.b);
    const key = tr.a + '>' + tr.b;
    if (!a || !b || a.track !== b.track || a.end !== b.start || seen.has(key)) {
      changed = true;
      continue;
    }
    seen.add(key);
    const cap = Math.floor(Math.min(a.end - a.start, b.end - b.start) / 2);
    const dur = Math.max(0, Math.min(Math.round(tr.dur), cap));
    if (dur !== tr.dur) {
      tr.dur = dur;
      changed = true;
    }
    if (tr.track !== a.track) {
      tr.track = a.track;
      changed = true;
    }
    kept.push(tr);
  }
  doc.transitions = kept;
  return changed;
}
