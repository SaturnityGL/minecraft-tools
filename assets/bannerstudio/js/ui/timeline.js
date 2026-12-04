import { h, iconBtn, toast, modal, ICONS } from '../lib/kit.js';
import { newTrack, clone, uid } from '../core/model.js';
import { TYPES, TYPE_ICONS, clipSummary } from '../elements/index.js';
import { docDuration, trimClip, setHandle, placeClip, splitClip, addTransition, snapTime, repairTransitions } from '../core/timing.js';
import { seamDiff, addSeamFade, SEAM_THRESHOLD } from '../core/seam.js';
import { renderFrame } from '../render/frame.js';
import { openMenu, closeMenu } from './contextmenu.js';
import {
  ZOOM_MIN, ZOOM_MAX, ZOOM_DEFAULT, clampZoom, msToPx, pxToMs, hitClipPart, snapTargets, snapSpan, rowAtY, reorderIndex, moveItem,
  durFromEdge, nextAdjacent, fmtTime, rulerStep,
} from './timeline-gestures.js';

const HEAD_W = 200;
const ROW_H = 46;
const RULER_H = 24;
const SNAP_PX = 8;
const TAIL_PX = 140;
const DRAG_MIN = 3;
const DEFAULT_TRANSITION = 'crossfade';
export const TRANSITION_MIME = 'text/x-bs-transition';

function hueOf(type) {
  let n = 0;
  for (let i = 0; i < type.length; i++) n = (n * 31 + type.charCodeAt(i)) % 360;
  return n;
}

export function mountTimeline(app, el) {
  let zoom = ZOOM_DEFAULT;
  let drag = null;
  let gestureN = 0;
  let clipboard = null;
  let seamTimer = 0;
  let seamOn = false;
  let rowEls = [];
  let playheadEl = null;
  let stripEl = null;
  let reorderMark = null;

  const playB = iconBtn('play', 'Play or pause (Space)', () => togglePlay());
  const timeLab = h('span', { class: 'bs-time bs-muted' }, '0:00.00 / 0:00.00');
  const zoomIn = h('input', { type: 'range', class: 'bs-tl-zoom', min: ZOOM_MIN, max: ZOOM_MAX, step: 1, value: zoom, 'aria-label': 'Timeline zoom' });
  const snapChk = h('input', { type: 'checkbox', id: 'bs-snap', checked: true });
  app.snapOn = () => snapChk.checked;
  const loopSel = h('select', { class: 'bs-input bs-tl-loop', 'aria-label': 'Loop length' },
    h('option', { value: 'auto' }, 'Loop: auto'), h('option', { value: 'fixed' }, 'Loop: fixed'));
  const secIn = h('input', { type: 'number', class: 'bs-input bs-tl-secs', min: 0.1, max: 600, step: 0.1, 'aria-label': 'Loop length in seconds' });
  const seamBadge = h('span', { class: 'bs-tl-seam', hidden: true },
    h('span', null, 'Loop seam'),
    h('button', { type: 'button', class: 'bs-btn sm', onclick: () => fixSeam() }, 'Fix seam'));
  const addTrackB = iconBtn('plus', 'Add track', () => addTrackAt(0), { class: 'bs-ib bs-tl-add' });
  const bar = h('div', { class: 'bs-tl-bar' },
    playB, timeLab,
    h('label', { class: 'bs-check bs-tl-zoomlab' }, h('span', { class: 'bs-muted bs-small' }, 'Zoom'), zoomIn),
    h('label', { class: 'bs-check', for: 'bs-snap' }, snapChk, h('span', null, 'Snap')),
    loopSel, secIn, seamBadge, addTrackB);
  const resizer = h('div', { class: 'bs-tl-resize', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': 'Resize timeline', title: 'Drag to resize' });
  const inner = h('div', { class: 'bs-tl-inner' });
  const scroll = h('div', { class: 'bs-tl-scroll' }, inner);
  el.append(resizer, bar, scroll);

  function dur() {
    return docDuration(app.doc);
  }

  function snapOff(e) {
    return !!(e && e.altKey) || !snapChk.checked;
  }

  function tolMs() {
    return pxToMs(SNAP_PX, zoom);
  }

  function guard(clip) {
    const tr = app.doc.tracks.find(t => t.id === clip.track);
    if (tr && tr.locked) {
      toast('Unlock the track to edit its clips.');
      return false;
    }
    return true;
  }

  function edit(fn, opts) {
    fn(app.doc);
    repairTransitions(app.doc);
    app.commit(null, Object.assign({ rebuild: true, structure: true }, opts));
  }

  function togglePlay() {
    if (app.doc.still) return;
    app.playing = !app.playing;
    app.dirty = true;
    paint();
  }
  app.togglePlay = togglePlay;

  function paint() {
    const d = dur();
    timeLab.textContent = fmtTime(app.t) + ' / ' + fmtTime(d);
    playB.innerHTML = app.playing ? ICONS.pause : ICONS.play;
    playB.setAttribute('aria-pressed', app.playing ? 'true' : 'false');
    if (playheadEl) {
      const x = HEAD_W + msToPx(app.t, zoom);
      playheadEl.style.left = x + 'px';
      if (app.playing) {
        const vw = scroll.clientWidth;
        if (x < scroll.scrollLeft + HEAD_W || x > scroll.scrollLeft + vw - 16) scroll.scrollLeft = Math.max(0, x - HEAD_W - 24);
      }
    }
  }
  app.paintTimeline = paint;

  function syncControls() {
    const d = app.doc;
    loopSel.value = d.durationMode;
    secIn.hidden = d.durationMode !== 'fixed';
    if (document.activeElement !== secIn) secIn.value = +(d.duration / 1000).toFixed(2);
    zoomIn.value = zoom;
  }

  loopSel.addEventListener('change', () => {
    const d = app.doc;
    d.durationMode = loopSel.value;
    if (d.durationMode === 'fixed') d.duration = Math.max(100, docDuration(Object.assign({}, d, { durationMode: 'auto' })));
    app.commit(null, { rebuild: true, structure: true });
  });
  secIn.addEventListener('change', () => {
    const v = +secIn.value;
    if (!Number.isFinite(v)) return;
    app.doc.duration = Math.round(Math.max(0.1, Math.min(600, v)) * 1000);
    app.commit(null, { rebuild: true, structure: true });
  });

  function anchoredZoom(next, clientX) {
    const rect = scroll.getBoundingClientRect();
    const cx = clientX == null ? rect.left + HEAD_W + (rect.width - HEAD_W) / 2 : clientX;
    const rel = cx - rect.left;
    const ms = pxToMs(scroll.scrollLeft + rel - HEAD_W, zoom);
    zoom = clampZoom(next);
    render();
    scroll.scrollLeft = Math.max(0, msToPx(ms, zoom) + HEAD_W - rel);
  }

  zoomIn.addEventListener('input', () => anchoredZoom(+zoomIn.value, null));
  scroll.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    anchoredZoom(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX);
    zoomIn.value = zoom;
  }, { passive: false });

  let resizing = null;
  resizer.addEventListener('pointerdown', e => {
    e.preventDefault();
    resizing = { y: e.clientY, h: scroll.getBoundingClientRect().height };
    const move = ev => {
      const next = Math.max(96, Math.min(window.innerHeight * 0.7, resizing.h - (ev.clientY - resizing.y)));
      scroll.style.height = next + 'px';
    };
    const up = () => {
      resizing = null;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });

  function trackIndex(id) {
    return app.doc.tracks.findIndex(t => t.id === id);
  }

  function addTrackAt(i) {
    edit(d => {
      d.tracks.splice(Math.max(0, Math.min(i, d.tracks.length)), 0, newTrack(d));
    });
  }

  function deleteTrack(id) {
    const d = app.doc;
    if (d.tracks.length < 2) {
      toast('A banner needs at least one track.');
      return;
    }
    const doIt = () => {
      edit(doc => {
        doc.clips = doc.clips.filter(c => c.track !== id);
        doc.tracks = doc.tracks.filter(t => t.id !== id);
      });
      if (!app.selected()) {
        app.sel = null;
        app.emit('select');
      }
    };
    const n = d.clips.filter(c => c.track === id).length;
    if (!n) return doIt();
    const handle = modal('Delete track',
      h('div', { class: 'bs-confirm' },
        h('p', null, 'This track has ' + n + (n === 1 ? ' clip' : ' clips') + '. Deleting the track deletes them too. You can undo this.'),
        h('div', { class: 'bs-btnrow' },
          h('button', { type: 'button', class: 'bs-btn ghost', onclick: () => handle.close() }, 'Cancel'),
          h('button', { type: 'button', class: 'bs-btn primary', onclick: () => { handle.close(); doIt(); } }, 'Delete track'))));
    return null;
  }

  function startRename(nameEl, tr) {
    const input = h('input', { type: 'text', class: 'bs-input bs-tl-rename', value: tr.name, maxlength: 40, 'aria-label': 'Track name' });
    let done = false;
    const finish = save => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (save && v && v !== tr.name) {
        tr.name = v;
        app.commit(null, { names: true });
      } else render();
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
    nameEl.replaceWith(input);
    input.focus();
    input.select();
  }

  function headEl(tr, i) {
    const grip = h('span', { class: 'bs-tl-grip', title: 'Drag to reorder', 'aria-hidden': 'true' });
    grip.addEventListener('pointerdown', e => beginReorder(e, tr.id));
    const own = app.doc.clips.filter(c => c.track === tr.id).sort((a, b) => a.start - b.start);
    const first = own[0];
    const auto = /^Track \d+$/.test(tr.name) && first;
    const shown = auto ? clipSummary(first) + (own.length > 1 ? ' +' + (own.length - 1) : '') : tr.name;
    const name = h('span', { class: 'bs-tl-name bs-ellip', tabindex: 0, title: shown + (auto ? ' (' + tr.name + ')' : '') + ', double-click to rename' }, shown);
    const ico = first ? h('span', { class: 'bs-tl-ico', 'aria-hidden': 'true', html: TYPE_ICONS[first.type] || '' }) : null;
    if (ico) ico.style.setProperty('--hue', hueOf(first.type));
    name.addEventListener('dblclick', () => startRename(name, tr));
    name.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === 'F2') {
        e.preventDefault();
        startRename(name, tr);
      }
    });
    const tiny = { class: 'bs-ib tiny' };
    return h('div', { class: 'bs-tl-head' },
      h('div', { class: 'bs-tl-head1' }, grip, ico, name),
      h('div', { class: 'bs-tl-head2' },
        iconBtn(tr.hidden ? 'eyeOff' : 'eye', tr.hidden ? 'Show track' : 'Hide track', () => { tr.hidden = !tr.hidden; app.commit(null, { rebuild: true }); }, tiny),
        iconBtn(tr.locked ? 'lock' : 'unlock', tr.locked ? 'Unlock track' : 'Lock track', () => { tr.locked = !tr.locked; app.commit(null, { rebuild: true }); }, tiny),
        iconBtn('plus', 'Add track below', () => addTrackAt(i + 1), tiny),
        iconBtn('trash', 'Delete track', () => deleteTrack(tr.id), tiny)));
  }

  function effHandle(h2) {
    return h2.type === 'none' ? 0 : h2.dur;
  }

  function clipEl(c, tr) {
    const sel = app.sel === c.id;
    const px = msToPx(c.end - c.start, zoom);
    const el2 = h('div', {
      class: 'bs-tl-clip' + (sel ? ' sel' : '') + (tr.locked ? ' locked' : ''),
      'data-id': c.id,
      title: clipSummary(c) + ', ' + fmtTime(c.start) + ' to ' + fmtTime(c.end),
      style: { left: msToPx(c.start, zoom) + 'px', width: Math.max(4, px) + 'px' },
    });
    el2.style.setProperty('--hue', hueOf(c.type));
    const inD = effHandle(c.intro);
    const outD = effHandle(c.outro);
    if (inD > 0) el2.append(h('span', { class: 'bs-tl-zone in', style: { width: msToPx(inD, zoom) + 'px' } }), h('span', { class: 'bs-tl-handle', style: { left: msToPx(inD, zoom) - 2.5 + 'px' } }));
    if (outD > 0) el2.append(h('span', { class: 'bs-tl-zone out', style: { width: msToPx(outD, zoom) + 'px' } }), h('span', { class: 'bs-tl-handle', style: { right: msToPx(outD, zoom) - 2.5 + 'px' } }));
    el2.append(h('span', { class: 'bs-tl-label bs-ellip' }, h('span', { class: 'bs-tl-lico', 'aria-hidden': 'true', html: TYPE_ICONS[c.type] || '' }), clipSummary(c)));
    if (sel) {
      const times = new Set();
      for (const list of Object.values(c.keys)) for (const k of list) times.add(k.t);
      for (const t of times) {
        el2.append(h('span', { class: 'bs-tl-key', 'data-t': t, title: 'Keyframe at ' + t + ' ms', style: { left: msToPx(t, zoom) + 'px' } }));
      }
    }
    return el2;
  }

  function transEl(tr, a) {
    const w = Math.max(14, msToPx(tr.dur, zoom));
    const el2 = h('div', {
      class: 'bs-tl-trans',
      'data-id': tr.id,
      title: 'Transition: ' + tr.type + ', ' + tr.dur + ' ms',
      style: { left: msToPx(a.end, zoom) - w / 2 + 'px', width: w + 'px' },
    }, h('span', { class: 'bs-tl-tedge l', 'data-side': 'l' }), h('span', { class: 'bs-tl-tedge r', 'data-side': 'r' }));
    return el2;
  }

  function cutEl(a, b) {
    return h('div', { class: 'bs-tl-cut', 'data-a': a.id, 'data-b': b.id, style: { left: msToPx(a.end, zoom) - 14 + 'px' } });
  }

  function render() {
    const d = app.doc;
    const total = dur();
    const keepL = scroll.scrollLeft;
    const keepT = scroll.scrollTop;
    const laneW = Math.max(msToPx(total, zoom) + TAIL_PX, 0);
    inner.textContent = '';
    inner.style.minWidth = HEAD_W + laneW + 'px';
    rowEls = [];

    const strip = h('div', { class: 'bs-tl-strip', style: { minWidth: laneW + 'px' } });
    const step = rulerStep(zoom);
    for (let t = 0; msToPx(t, zoom) < laneW; t += step) {
      strip.append(h('span', { class: 'bs-tl-tick', style: { left: msToPx(t, zoom) + 'px' } }, h('span', null, fmtTime(t).replace(/\.00$/, ''))));
    }
    strip.append(h('span', { class: 'bs-tl-endmark', style: { left: msToPx(total, zoom) + 'px' } }));
    stripEl = strip;
    strip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      app.playing = false;
      drag = { kind: 'scrub' };
      scrubTo(e);
      addDocListeners();
    });
    inner.append(h('div', { class: 'bs-tl-ruler' }, h('div', { class: 'bs-tl-corner' }), strip));

    d.tracks.forEach((tr, i) => {
      const lane = h('div', { class: 'bs-tl-lane', style: { minWidth: laneW + 'px' } });
      const clips = d.clips.filter(c => c.track === tr.id);
      for (const c of clips) lane.append(clipEl(c, tr));
      for (const x of d.transitions) {
        if (x.track !== tr.id) continue;
        const a = clips.find(c => c.id === x.a);
        if (a) lane.append(transEl(x, a));
      }
      for (const c of clips) {
        const nx = nextAdjacent(d, c);
        if (nx) lane.append(cutEl(c, nx));
      }
      if (d.durationMode === 'fixed') lane.append(h('div', { class: 'bs-tl-beyond', style: { left: msToPx(total, zoom) + 'px' } }));
      const row = h('div', { class: 'bs-tl-row' + (tr.hidden ? ' off' : '') + (tr.locked ? ' locked' : ''), 'data-track': tr.id, style: { height: ROW_H + 'px' } }, headEl(tr, i), lane);
      rowEls.push(row);
      inner.append(row);
    });
    inner.append(h('div', { class: 'bs-tl-foot' }, h('button', { type: 'button', class: 'bs-btn sm ghost', onclick: () => addTrackAt(0) }, '+ Add track')));

    playheadEl = h('div', { class: 'bs-tl-playhead' }, h('span', { class: 'bs-tl-phead' }));
    inner.append(playheadEl);
    syncControls();
    paint();
    scroll.scrollLeft = keepL;
    scroll.scrollTop = keepT;
  }

  scroll.addEventListener('pointermove', e => {
    if (drag) return;
    const c = e.target.closest('.bs-tl-clip');
    if (!c || c.classList.contains('locked')) {
      if (c) c.style.cursor = 'not-allowed';
      return;
    }
    if (e.target.closest('.bs-tl-key')) {
      c.style.cursor = 'ew-resize';
      return;
    }
    const part = partAt(c, e.clientX);
    c.style.cursor = part === 'body' ? 'grab' : 'ew-resize';
  });

  function partAt(clipDom, clientX) {
    const r = clipDom.getBoundingClientRect();
    const clip = app.doc.clips.find(c => c.id === clipDom.dataset.id);
    return hitClipPart({
      x0: 0,
      x1: r.width,
      intro: msToPx(effHandle(clip.intro), zoom),
      outro: msToPx(effHandle(clip.outro), zoom),
    }, clientX - r.left);
  }

  scroll.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const keyEl = e.target.closest('.bs-tl-key');
    const tEdge = e.target.closest('.bs-tl-tedge');
    const clipDom = e.target.closest('.bs-tl-clip');
    if (tEdge) {
      const tr = app.doc.transitions.find(x => x.id === tEdge.parentElement.dataset.id);
      if (!tr) return;
      startDrag(e, { kind: 'tedge', id: tr.id, side: tEdge.dataset.side });
      return;
    }
    if (e.target.closest('.bs-tl-trans')) return;
    if (!clipDom) {
      if (e.target.closest('.bs-tl-lane')) app.select(null);
      return;
    }
    const clip = app.doc.clips.find(c => c.id === clipDom.dataset.id);
    if (!clip) return;
    const part = keyEl ? 'key' : partAt(clipDom, e.clientX);
    const keyT = keyEl ? +keyEl.dataset.t : 0;
    app.select(clip.id);
    const tr = app.doc.tracks.find(t => t.id === clip.track);
    if (tr && tr.locked) return;
    if (keyEl) {
      startDrag(e, { kind: 'key', id: clip.id, t: keyT });
      return;
    }
    const kind = part === 'body' ? 'move' : part === 'start-edge' || part === 'end-edge' ? 'trim' : 'handle';
    startDrag(e, { kind, id: clip.id, part });
  });

  scroll.addEventListener('contextmenu', e => {
    const tDom = e.target.closest('.bs-tl-trans');
    if (tDom) {
      e.preventDefault();
      const tr = app.doc.transitions.find(x => x.id === tDom.dataset.id);
      if (tr) openMenu(app.root, e.clientX, e.clientY, [{ label: 'Remove transition', danger: true, onclick: () => edit(d => { d.transitions = d.transitions.filter(x => x.id !== tr.id); }) }]);
      return;
    }
    const clipDom = e.target.closest('.bs-tl-clip');
    if (!clipDom) return;
    e.preventDefault();
    const clip = app.doc.clips.find(c => c.id === clipDom.dataset.id);
    if (!clip) return;
    app.select(clip.id);
    clipMenu(clip, e.clientX, e.clientY);
  });

  function clipMenu(clip, x, y) {
    const d = app.doc;
    const idx = trackIndex(clip.track);
    const locked = !!d.tracks[idx] && d.tracks[idx].locked;
    const next = nextAdjacent(d, clip);
    const existing = next && d.transitions.find(t => t.a === clip.id && t.b === next.id);
    const canSplit = app.t - clip.start >= 100 && clip.end - app.t >= 100;
    openMenu(app.root, x, y, [
      { label: 'Move to track above', disabled: locked || idx <= 0 || d.tracks[idx - 1].locked, onclick: () => moveToTrack(clip.id, idx - 1) },
      { label: 'Move to track below', disabled: locked || idx >= d.tracks.length - 1 || d.tracks[idx + 1].locked, onclick: () => moveToTrack(clip.id, idx + 1) },
      { label: 'Move to new track', disabled: locked, onclick: () => moveToNewTrack(clip.id) },
      { sep: true },
      { label: 'Duplicate', onclick: () => app.duplicate(clip.id) },
      { label: 'Split at playhead', disabled: locked || !canSplit, onclick: () => app.split() },
      { label: existing ? 'Remove transition to next' : 'Add transition to next', disabled: locked || !next, onclick: () => (existing ? app.setTransition(clip.id, '') : app.setTransition(clip.id, DEFAULT_TRANSITION)) },
      { sep: true },
      { label: 'Delete', danger: true, disabled: locked, onclick: () => app.remove(clip.id) },
    ]);
  }

  function moveToTrack(id, i) {
    const d = app.doc;
    const clip = d.clips.find(c => c.id === id);
    const target = d.tracks[i];
    if (!clip || !target) return;
    edit(doc => {
      placeClip(doc, id, target.id, clip.start);
    });
  }

  function moveToNewTrack(id) {
    edit(d => {
      const clip = d.clips.find(c => c.id === id);
      if (!clip) return;
      const at = Math.max(0, trackIndex(clip.track));
      const tr = newTrack(d);
      d.tracks.splice(at, 0, tr);
      clip.track = tr.id;
    });
  }

  app.setTransition = (aId, type) => {
    const d = app.doc;
    const a = d.clips.find(c => c.id === aId);
    if (!a || !guard(a)) return false;
    const b = nextAdjacent(d, a);
    if (!type) {
      if (!b) return false;
      edit(doc => { doc.transitions = doc.transitions.filter(x => !(x.a === aId && x.b === b.id)); });
      return true;
    }
    if (!b) {
      toast('Put another clip right after this one on the same track first.');
      return false;
    }
    edit(doc => { addTransition(doc, aId, b.id, type); });
    return true;
  };

  app.transitionAfter = aId => {
    const d = app.doc;
    const a = d.clips.find(c => c.id === aId);
    if (!a) return { next: null, tr: null };
    const next = nextAdjacent(d, a);
    return { next, tr: next ? d.transitions.find(t => t.a === a.id && t.b === next.id) || null : null };
  };

  app.copy = () => {
    const c = app.selected();
    if (c) clipboard = clone(c);
  };

  app.paste = () => {
    if (!clipboard || app.clipLocked(clipboard)) return;
    edit(d => {
      const copy = clone(clipboard);
      copy.id = uid();
      let tr = d.tracks.find(t => t.id === clipboard.track);
      if (!tr) {
        tr = newTrack(d);
        d.tracks.unshift(tr);
      }
      copy.track = tr.id;
      d.clips.push(copy);
      placeClip(d, copy.id, tr.id, app.t);
      app.sel = copy.id;
    });
    app.emit('select');
  };

  function addDocListeners() {
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  }

  function removeDocListeners() {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
  }

  function snapshotDoc(d) {
    return { clips: clone(d.clips), tracks: clone(d.tracks), transitions: clone(d.transitions) };
  }

  function startDrag(e, info) {
    e.preventDefault();
    closeMenu();
    const d = app.doc;
    const base = snapshotDoc(d);
    drag = Object.assign({}, info, {
      base,
      sig: JSON.stringify(base),
      gid: 'tl:' + (++gestureN),
      x0: e.clientX,
      y0: e.clientY,
      moved: false,
    });
    addDocListeners();
  }

  function scrubTo(e) {
    if (!stripEl) return;
    const r = stripEl.getBoundingClientRect();
    app.t = Math.max(0, Math.min(dur(), Math.round(pxToMs(e.clientX - r.left, zoom))));
    app.dirty = true;
    paint();
  }

  function onMove(e) {
    if (!drag) return;
    if (drag.kind === 'scrub') {
      scrubTo(e);
      return;
    }
    if (drag.kind === 'reorder') {
      drag.y = e.clientY;
      showReorder(e.clientY);
      return;
    }
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_MIN) return;
    drag.moved = true;
    const d = app.doc;
    d.clips = clone(drag.base.clips);
    d.tracks = clone(drag.base.tracks);
    d.transitions = clone(drag.base.transitions);
    applyDrag(d, drag, pxToMs(dx, zoom), e);
    repairTransitions(d);
    const sig = JSON.stringify(snapshotDoc(d));
    if (sig !== drag.sig) {
      drag.sig = sig;
      app.commit(drag.gid, { rebuild: true, structure: true });
    }
  }

  function applyDrag(d, g, dms, e) {
    const free = snapOff(e);
    const baseClip = g.base.clips.find(c => c.id === g.id);
    if (g.kind === 'move') {
      const len = baseClip.end - baseClip.start;
      const targets = snapTargets(d, app.t, g.id);
      const start = Math.max(0, snapSpan(baseClip.start + dms, len, targets, tolMs(), free));
      let trackId = baseClip.track;
      const rects = rowEls.map(r => r.getBoundingClientRect());
      const hit = rowAtY(rects, e.clientY);
      if (hit >= 0) {
        const id = rowEls[hit].dataset.track;
        const tr = d.tracks.find(t => t.id === id);
        if (tr && !tr.locked) trackId = id;
      }
      placeClip(d, g.id, trackId, start);
    } else if (g.kind === 'trim') {
      const targets = snapTargets(d, app.t, g.id);
      const edge = g.part === 'start-edge' ? 'start' : 'end';
      const t = (edge === 'start' ? baseClip.start : baseClip.end) + dms;
      trimClip(d, g.id, edge, snapTime(t, targets, tolMs(), free));
    } else if (g.kind === 'handle') {
      const targets = snapTargets(d, app.t, g.id);
      const which = g.part === 'intro-handle' ? 'intro' : 'outro';
      if (which === 'intro') {
        const at = snapTime(baseClip.start + effHandle(baseClip.intro) + dms, targets, tolMs(), free);
        setHandle(d, g.id, 'intro', at - baseClip.start);
      } else {
        const at = snapTime(baseClip.end - effHandle(baseClip.outro) + dms, targets, tolMs(), free);
        setHandle(d, g.id, 'outro', baseClip.end - at);
      }
    } else if (g.kind === 'tedge') {
      const tr = d.transitions.find(x => x.id === g.id);
      const a = tr && d.clips.find(c => c.id === tr.a);
      if (!tr || !a) return;
      const half = tr.dur / 2;
      const edge = g.side === 'r' ? a.end + half + dms : a.end - half + dms;
      tr.dur = durFromEdge(a.end, edge);
    } else if (g.kind === 'key') {
      const clip = d.clips.find(c => c.id === g.id);
      if (!clip) return;
      const len = clip.end - clip.start;
      const targets = snapTargets(d, app.t, g.id).map(x => x - clip.start);
      const nt = Math.max(0, Math.min(len, Math.round(snapTime(g.t + dms, targets, tolMs(), free))));
      for (const prop of Object.keys(clip.keys)) {
        const list = clip.keys[prop];
        const moving = list.filter(k => k.t === g.t);
        if (!moving.length) continue;
        const rest = list.filter(k => k.t !== g.t && k.t !== nt);
        for (const k of moving) k.t = nt;
        clip.keys[prop] = rest.concat(moving).sort((p, q) => p.t - q.t);
      }
    }
  }

  function onUp(e) {
    const g = drag;
    drag = null;
    removeDocListeners();
    clearReorder();
    if (!g) return;
    if (g.kind === 'reorder') {
      const rects = rowEls.map(r => r.getBoundingClientRect());
      const to = reorderIndex(rects, e.clientY);
      const from = trackIndex(g.id);
      if (from >= 0 && to !== from && to !== from + 1) {
        edit(d => { d.tracks = moveItem(d.tracks, from, to); });
      }
      return;
    }
    if (g.kind === 'key' && !g.moved) {
      const clip = app.doc.clips.find(c => c.id === g.id);
      if (clip) {
        app.t = clip.start + g.t;
        app.playing = false;
        app.dirty = true;
        paint();
      }
    }
    render();
  }

  function beginReorder(e, id) {
    if (e.button !== 0) return;
    e.preventDefault();
    drag = { kind: 'reorder', id, y: e.clientY };
    addDocListeners();
    showReorder(e.clientY);
  }

  function showReorder(y) {
    clearReorder();
    const rects = rowEls.map(r => r.getBoundingClientRect());
    const to = reorderIndex(rects, y);
    reorderMark = to >= rowEls.length ? rowEls[rowEls.length - 1] : rowEls[to];
    if (reorderMark) reorderMark.classList.add(to >= rowEls.length ? 'drop-after' : 'drop-before');
  }

  function clearReorder() {
    if (reorderMark) reorderMark.classList.remove('drop-before', 'drop-after');
    reorderMark = null;
  }

  document.addEventListener('dragstart', e => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes(TRANSITION_MIME)) el.classList.add('is-tdrag');
  });
  document.addEventListener('dragend', () => el.classList.remove('is-tdrag'));
  const hasT = e => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes(TRANSITION_MIME);
  scroll.addEventListener('dragover', e => {
    const cut = e.target.closest('.bs-tl-cut');
    document.querySelectorAll('.bs-tl-cut.over').forEach(n => n.classList.remove('over'));
    if (!cut || !hasT(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    cut.classList.add('over');
  });
  scroll.addEventListener('drop', e => {
    const cut = e.target.closest('.bs-tl-cut');
    el.classList.remove('is-tdrag');
    if (!cut || !hasT(e)) return;
    e.preventDefault();
    app.setTransition(cut.dataset.a, e.dataTransfer.getData(TRANSITION_MIME));
  });

  function seamCheck() {
    seamTimer = 0;
    const d = app.doc;
    let on = false;
    try {
      on = seamProbe(d);
    } catch (e) {
      console.warn('bs2: loop seam check failed', e);
    }
    seamOn = on;
    seamBadge.hidden = !on;
    app.dirty = true;
  }

  function seamProbe(d) {
    let on = false;
    if (!d.still && d.clips.length) {
      const k = Math.min(1, 160 / d.w);
      const w = Math.max(8, Math.round(d.w * k));
      const hh = Math.max(8, Math.round(d.h * k));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = hh;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.setTransform(k, 0, 0, k, 0, 0);
      const frames = Math.max(1, Math.round((dur() * d.fps) / 1000));
      renderFrame(ctx, d, 0, {});
      const first = ctx.getImageData(0, 0, w, hh).data;
      renderFrame(ctx, d, ((frames - 1) * 1000) / d.fps, {});
      const last = ctx.getImageData(0, 0, w, hh).data;
      on = seamDiff(first, last) > SEAM_THRESHOLD;
    }
    return on;
  }

  function scheduleSeam() {
    clearTimeout(seamTimer);
    seamTimer = setTimeout(seamCheck, 350);
  }

  function fixSeam() {
    const d = app.doc;
    const before = JSON.stringify(d.clips);
    const next = addSeamFade(d);
    if (JSON.stringify(next.clips) === before) {
      toast('Nothing to fade here. End the clips at the loop point or add an intro and outro.');
      return;
    }
    edit(doc => {
      doc.clips = next.clips;
    });
  }

  app.fixSeam = fixSeam;
  app.seamVisible = () => seamOn;

  app.on('doc', () => { render(); scheduleSeam(); });
  app.on('select', render);
  app.on('change', e => {
    render();
    if (!e || !e.names) scheduleSeam();
  });
  render();
  scheduleSeam();
}
