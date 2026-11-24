export function boxOfPoints(pts) {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const [x, y] of pts) {
    if (x < l) l = x;
    if (x > r) r = x;
    if (y < t) t = y;
    if (y > b) b = y;
  }
  return { l, t, r, b, cx: (l + r) / 2, cy: (t + b) / 2 };
}

export function buildTargets(w, h, boxes) {
  const xs = [
    { v: 0, a: 0, b: h, canvas: true },
    { v: w / 2, a: 0, b: h, canvas: true },
    { v: w, a: 0, b: h, canvas: true },
  ];
  const ys = [
    { v: 0, a: 0, b: w, canvas: true },
    { v: h / 2, a: 0, b: w, canvas: true },
    { v: h, a: 0, b: w, canvas: true },
  ];
  for (const o of boxes) {
    for (const v of [o.l, o.cx, o.r]) xs.push({ v, a: o.t, b: o.b });
    for (const v of [o.t, o.cy, o.b]) ys.push({ v, a: o.l, b: o.r });
  }
  return { xs, ys };
}

function best(anchors, targets, tol) {
  let hit = null;
  for (const a of anchors) {
    for (const t of targets) {
      const d = t.v - a;
      if (Math.abs(d) <= tol && (!hit || Math.abs(d) < Math.abs(hit.d))) hit = { d, t };
    }
  }
  return hit;
}

export function snapBox(box, targets, tol) {
  const hx = best([box.l, box.cx, box.r], targets.xs, tol);
  const hy = best([box.t, box.cy, box.b], targets.ys, tol);
  const dx = hx ? hx.d : 0;
  const dy = hy ? hy.d : 0;
  const guides = [];
  if (hx) {
    const a = Math.min(hx.t.a, box.t + dy);
    const b = Math.max(hx.t.b, box.b + dy);
    guides.push({ axis: 'x', v: hx.t.v, a, b });
  }
  if (hy) {
    const a = Math.min(hy.t.a, box.l + dx);
    const b = Math.max(hy.t.b, box.r + dx);
    guides.push({ axis: 'y', v: hy.t.v, a, b });
  }
  return { dx, dy, guides };
}

export function lockAxis(dx, dy) {
  return Math.abs(dx) >= Math.abs(dy) ? [dx, 0] : [0, dy];
}

export const ALIGNS = ['left', 'center', 'right', 'top', 'middle', 'bottom'];

export function alignDelta(box, w, h, how) {
  switch (how) {
    case 'left': return { dx: -box.l, dy: 0 };
    case 'center': return { dx: w / 2 - box.cx, dy: 0 };
    case 'right': return { dx: w - box.r, dy: 0 };
    case 'top': return { dx: 0, dy: -box.t };
    case 'middle': return { dx: 0, dy: h / 2 - box.cy };
    case 'bottom': return { dx: 0, dy: h - box.b };
    default: return { dx: 0, dy: 0 };
  }
}

export function pickFromHits(hits, prefer, cycle) {
  if (!hits.length) return null;
  const at = prefer ? hits.indexOf(prefer) : -1;
  if (at < 0) return hits[0];
  if (cycle) return hits[(at + 1) % hits.length];
  return prefer;
}

export function roundShift(v) {
  return Math.round(v) || 0;
}

export function visibleBoxes(doc, clipId, t, boxOf, skip) {
  const hidden = new Set(doc.tracks.filter(tr => tr.hidden).map(tr => tr.id));
  const boxes = [];
  for (const o of doc.clips) {
    if (o.id === clipId || hidden.has(o.track)) continue;
    if (t < o.start || t > o.end) continue;
    if (skip && skip(o)) continue;
    const b = boxOf(o);
    if (b) boxes.push(b);
  }
  return boxes;
}
