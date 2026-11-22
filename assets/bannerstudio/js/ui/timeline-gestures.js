export const ZOOM_MIN = 20;
export const ZOOM_MAX = 400;
export const ZOOM_DEFAULT = 120;
export const EDGE_PX = 6;
export const HANDLE_PX = 5;

export function clampZoom(z) {
  const n = +z;
  if (!Number.isFinite(n)) return ZOOM_DEFAULT;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, n));
}

export function msToPx(ms, zoom) {
  return (ms * zoom) / 1000;
}

export function pxToMs(px, zoom) {
  return Math.round((px * 1000) / zoom);
}

export function hitClipPart(rect, x) {
  const half = HANDLE_PX / 2;
  if (rect.intro > 0 && Math.abs(x - (rect.x0 + rect.intro)) <= half) return 'intro-handle';
  if (rect.outro > 0 && Math.abs(x - (rect.x1 - rect.outro)) <= half) return 'outro-handle';
  if (x - rect.x0 < EDGE_PX) return 'start-edge';
  if (rect.x1 - x < EDGE_PX) return 'end-edge';
  return 'body';
}

export function snapTargets(doc, playhead, excludeClipId) {
  const set = new Set([Math.round(playhead)]);
  let end = 0;
  for (const c of doc.clips) {
    if (c.end > end) end = c.end;
    if (c.id === excludeClipId) continue;
    set.add(c.start);
    set.add(c.end);
  }
  const limit = Math.max(end, doc.durationMode === 'fixed' ? doc.duration : 0);
  for (let s = 0; s <= limit + 1000; s += 1000) set.add(s);
  return Array.from(set).sort((a, b) => a - b);
}

export function snapSpan(start, len, targets, tolMs, disabled) {
  if (disabled) return start;
  let best = start;
  let bestDist = tolMs;
  for (const x of targets) {
    const d1 = Math.abs(x - start);
    if (d1 <= bestDist) {
      best = x;
      bestDist = d1;
    }
    const d2 = Math.abs(x - (start + len));
    if (d2 <= bestDist) {
      best = x - len;
      bestDist = d2;
    }
  }
  return best;
}

export function rowAtY(rows, y) {
  if (!rows.length) return -1;
  for (let i = 0; i < rows.length; i++) if (y < rows[i].bottom) return i;
  return rows.length - 1;
}

export function reorderIndex(rows, y) {
  for (let i = 0; i < rows.length; i++) if (y < (rows[i].top + rows[i].bottom) / 2) return i;
  return rows.length;
}

export function moveItem(list, from, to) {
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(to > from ? to - 1 : to, 0, item);
  return out;
}

export function durFromEdge(cut, edgeMs) {
  return Math.max(0, Math.round(Math.abs(edgeMs - cut) * 2));
}

export function nextAdjacent(doc, clip) {
  return doc.clips.find(c => c.track === clip.track && c.id !== clip.id && c.start === clip.end) || null;
}

export function fmtTime(ms) {
  const t = Math.max(0, Math.round(ms));
  const s = Math.floor(t / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '.' + String(t % 1000).padStart(3, '0').slice(0, 2);
}

export function rulerStep(zoom) {
  const steps = [50, 100, 250, 500, 1000, 2000, 5000, 10000];
  for (const s of steps) if (msToPx(s, zoom) >= 56) return s;
  return 30000;
}
