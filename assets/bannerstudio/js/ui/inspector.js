import { h, iconBtn, toast } from '../lib/kit.js';
import { TYPES } from '../elements/index.js';
import { BLENDS, FPS } from '../core/presets.js';
import { INTROS, MOTIONS, CLIP_TRANSITIONS } from '../anim/catalog.js';
import { EASE_OPTIONS } from '../anim/eases.js';
import { KEYABLE, keyValue } from '../anim/keys.js';
import { setHandle } from '../core/timing.js';
import { ALIGNS, alignDelta, boxOfPoints } from '../core/guides.js';
import { clipCorners } from '../render/hit.js';
import { docDuration } from '../core/timing.js';
import { row, rangeCtl, numberCtl, selectCtl, colorCtl, checkCtl, fieldEl, FX, FX_FIELDS } from './fields.js';

const TABS = [['style', 'Style'], ['animate', 'Animate'], ['fx', 'Effects'], ['keys', 'Keys']];
const KEY_LABELS = { x: 'Move X', y: 'Move Y', scale: 'Scale', rot: 'Rotation', opacity: 'Opacity', yaw: 'Turn', pitch: 'Tilt', roll: 'Roll', thickness: 'Thickness' };
const KEY_NEUTRAL = { x: 0, y: 0, scale: 1, rot: 0, opacity: 1, yaw: 0, pitch: 0, roll: 0 };

function clipProp(clip, prop) {
  return ['x', 'y', 'scale', 'rot', 'opacity'].includes(prop);
}

function keyApplies(clip, prop) {
  const T = TYPES[clip.type];
  if (prop === 'fill') return false;
  if (clipProp(clip, prop)) return !(T.full && prop !== 'opacity');
  return prop in clip.props;
}

function colorLike(v) {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
}

function transformSection(app, clip, syncers) {
  const T = TYPES[clip.type];
  const d = app.doc;
  const out = h('div', { class: 'bs-fields' });
  const setc = (k, rebuild) => (v, gid) => {
    clip[k] = v;
    app.commit(gid || null, { rebuild: !!rebuild, source: 'inspector' });
  };
  const add = ctl => {
    if (ctl.sync) syncers.push(ctl.sync);
    return ctl;
  };
  if (!T.full) {
    const nx = add(numberCtl(() => Math.round(clip.x), v => setc('x')(Math.round(v)), -d.w * 2, d.w * 3));
    const ny = add(numberCtl(() => Math.round(clip.y), v => setc('y')(Math.round(v)), -d.h * 2, d.h * 3));
    out.append(h('div', { class: 'bs-pair' }, row('X', nx), row('Y', ny)));
    out.append(h('div', { class: 'bs-btnrow' },
      h('button', { type: 'button', class: 'bs-btn sm ghost', onclick: () => setc('x', true)(Math.round(d.w / 2)) }, 'Center X'),
      h('button', { type: 'button', class: 'bs-btn sm ghost', onclick: () => setc('y', true)(Math.round(d.h / 2)) }, 'Center Y')));
    const alignLabels = { left: 'Left', center: 'Center', right: 'Right', top: 'Top', middle: 'Middle', bottom: 'Bottom' };
    const alignTo = how => {
      const c = clipCorners(d, clip, app.t);
      if (!c) return;
      const mv = alignDelta(boxOfPoints(c), d.w, d.h, how);
      if (!mv.dx && !mv.dy) return;
      clip.x = Math.round(clip.x + mv.dx);
      clip.y = Math.round(clip.y + mv.dy);
      app.commit(null, { rebuild: true, source: 'inspector' });
    };
    out.append(h('div', { class: 'bs-muted bs-small' }, 'Align to canvas'),
      h('div', { class: 'bs-btnrow bs-align' }, ALIGNS.map(how =>
        h('button', { type: 'button', class: 'bs-btn sm ghost', title: 'Align ' + how + ' edge to the canvas', onclick: () => alignTo(how) }, alignLabels[how]))));
    const sc = add(rangeCtl(() => clip.scale, setc('scale'), 0.05, 6, 0.01));
    const rt = add(rangeCtl(() => clip.rot, setc('rot'), -180, 180, 1));
    const sx = add(rangeCtl(() => clip.sx, setc('sx'), 0.05, 6, 0.01));
    const sy = add(rangeCtl(() => clip.sy, setc('sy'), 0.05, 6, 0.01));
    out.append(row('Scale', sc), row('Rotation', rt), row('Stretch X', sx), row('Stretch Y', sy));
    out.append(h('div', { class: 'bs-btnrow' },
      checkCtl('Mirror horizontally', clip.flipX, v => setc('flipX')(v)),
      checkCtl('Mirror vertically', clip.flipY, v => setc('flipY')(v))));
  }
  out.append(
    row('Opacity', add(rangeCtl(() => clip.opacity, setc('opacity'), 0, 1, 0.01))),
    row('Blend', selectCtl(BLENDS, clip.blend, v => setc('blend')(v))));
  return out;
}

function styleTab(app, clip, syncers) {
  const T = TYPES[clip.type];
  const out = h('div', { class: 'bs-fields' });
  const fields = h('div', { class: 'bs-fields' });
  for (const f of T.schema) {
    const el = fieldEl(app, clip, f);
    if (el) fields.append(el);
  }
  out.append(fields, h('h4', { class: 'bs-h' }, 'Placement'), transformSection(app, clip, syncers));
  return out;
}

function handleBlock(app, clip, which) {
  const a = clip[which];
  const box = h('div', { class: 'bs-sub' });
  box.append(row(which === 'intro' ? 'Intro' : 'Outro', selectCtl(INTROS, a.type, v => {
    a.type = v;
    app.commit(null, { rebuild: true });
  })));
  if (a.type !== 'none') {
    const len = rangeCtl(() => a.dur, (v, gid) => {
      setHandle(app.doc, clip.id, which, v);
      len.sync();
      app.commit(gid || null, { source: 'inspector' });
    }, 0, 4000, 50);
    box.append(row('Length (ms)', len));
    box.append(row('Easing', selectCtl(EASE_OPTIONS, a.ease, v => { a.ease = v; app.commit(null); })));
  }
  return box;
}

function motionBlock(app, clip, m, i) {
  const def = MOTIONS.find(x => x[0] === m.type) || [m.type, m.type, {}];
  m.params = m.params || {};
  const box = h('div', { class: 'bs-sub' + (m.params.off ? ' off' : '') });
  box.append(h('div', { class: 'bs-subhead' }, h('strong', null, def[1]),
    checkCtl('On', !m.params.off, v => { m.params.off = !v; app.commit(null, { rebuild: true }); }),
    iconBtn('trash', 'Remove motion', () => { clip.motions.splice(i, 1); app.commit(null, { rebuild: true }); })));
  if ('amp' in def[2]) {
    const base = def[2].amp;
    const small = base <= 1.5;
    const max = small ? 1 : base <= 10 ? 30 : 90;
    box.append(row('Amount', rangeCtl(() => m.params.amp ?? base, (v, gid) => { m.params.amp = v; app.commit(gid || null); }, 0, max, small ? 0.01 : 0.5)));
  }
  box.append(row('Times per loop', rangeCtl(() => m.cycles ?? 1, (v, gid) => { m.cycles = Math.max(1, Math.round(v)); app.commit(gid || null); }, 1, 24, 1)));
  box.append(row('Offset', rangeCtl(() => m.params.offset || 0, (v, gid) => { m.params.offset = v; app.commit(gid || null); }, 0, 1, 0.05)));
  box.append(checkCtl('Reverse direction', m.params.reverse, v => { m.params.reverse = v; app.commit(null); }));
  return box;
}

function transitionBlock(app, clip) {
  const box = h('div', { class: 'bs-sub' });
  const { next, tr } = app.transitionAfter(clip.id);
  if (!next) {
    box.append(h('p', { class: 'bs-note' }, 'Put another clip right after this one on the same track, then pick a transition here or drag one onto the cut in the timeline.'));
  } else {
    box.append(row('Type', selectCtl([['', 'None'], ...CLIP_TRANSITIONS], tr ? tr.type : '', v => app.setTransition(clip.id, v))));
    if (tr) {
      const cap = Math.floor(Math.min(clip.end - clip.start, next.end - next.start) / 2);
      box.append(row('Length (ms)', numberCtl(() => tr.dur, v => { tr.dur = Math.round(Math.min(cap, v)); app.commit(null, { rebuild: true }); }, 0, cap, 10)));
    }
  }
  box.append(h('div', { class: 'bs-chips' }, ...CLIP_TRANSITIONS.map(([id, label]) => {
    const chip = h('span', { class: 'bs-chip', draggable: 'true', title: 'Drag onto a cut in the timeline' }, label);
    chip.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/x-bs-transition', id);
      e.dataTransfer.effectAllowed = 'copy';
    });
    return chip;
  })));
  return box;
}

function animateTab(app, clip) {
  const out = h('div', { class: 'bs-fields' });
  out.append(h('h4', { class: 'bs-h' }, 'Intro and outro'),
    h('p', { class: 'bs-note' }, 'Intro plays when the clip starts and outro just before it ends. Lengths share the clip with a 100 ms minimum.'),
    handleBlock(app, clip, 'intro'), handleBlock(app, clip, 'outro'));
  out.append(h('h4', { class: 'bs-h' }, 'Transition to next clip'), transitionBlock(app, clip));
  out.append(h('h4', { class: 'bs-h' }, 'Looping motion'));
  out.append(h('p', { class: 'bs-note' }, 'Motions repeat a whole number of times per loop, so the GIF loops with no jump.'));
  clip.motions.forEach((m, i) => out.append(motionBlock(app, clip, m, i)));
  out.append(selectCtl([['', '+ Add motion...'], ...MOTIONS.map(m => [m[0], m[1]])], '', v => {
    if (!v) return;
    const def = MOTIONS.find(m => m[0] === v);
    const params = {};
    if ('amp' in def[2]) params.amp = def[2].amp;
    clip.motions.push({ type: v, params, cycles: def[2].cycles || 1 });
    app.commit(null, { rebuild: true });
  }));
  return out;
}

function fxTab(app, clip) {
  const out = h('div', { class: 'bs-fields' });
  if (!clip.fx.length) out.append(h('p', { class: 'bs-note' }, 'Effects stack on top of the clip: outlines, glow, shine sweeps, the enchanted glint and more.'));
  clip.fx.forEach((fx, i) => {
    const def = FX.find(x => x[0] === fx.type);
    if (!def) return;
    const box = h('div', { class: 'bs-sub' + (fx.off ? ' off' : '') });
    box.append(h('div', { class: 'bs-subhead' }, h('strong', null, def[1]),
      checkCtl('On', !fx.off, v => { fx.off = !v; app.commit(null, { rebuild: true }); }),
      i > 0 ? iconBtn('up', 'Move up', () => { clip.fx.splice(i - 1, 0, clip.fx.splice(i, 1)[0]); app.commit(null, { rebuild: true }); }) : null,
      iconBtn('trash', 'Remove effect', () => { clip.fx.splice(i, 1); app.commit(null, { rebuild: true }); })));
    for (const [k, t, label, min, max, step] of FX_FIELDS[fx.type] || []) {
      if (t === 'color') box.append(row(label, colorCtl(fx[k] ?? def[2][k], (v, gid) => { fx[k] = v; app.commit(gid || null); })));
      else box.append(row(label, rangeCtl(() => fx[k] ?? def[2][k], (v, gid) => { fx[k] = v; app.commit(gid || null); }, min, max, step)));
    }
    out.append(box);
  });
  out.append(selectCtl([['', '+ Add effect...'], ...FX.map(f => [f[0], f[1]])], '', v => {
    if (!v) return;
    const def = FX.find(f => f[0] === v);
    clip.fx.push(Object.assign({ type: v }, JSON.parse(JSON.stringify(def[2]))));
    app.commit(null, { rebuild: true });
  }));
  return out;
}

function keyDefault(clip, prop, local) {
  const cur = keyValue(clip.keys, prop, local);
  if (cur !== undefined) return cur;
  if (prop in KEY_NEUTRAL) return KEY_NEUTRAL[prop];
  return clip.props[prop];
}

function addKey(app, clip, prop) {
  const len = clip.end - clip.start;
  const local = Math.round(app.t - clip.start);
  if (local < 0 || local > len) {
    toast('Move the playhead inside this clip to add a key.');
    return;
  }
  const list = clip.keys[prop] || (clip.keys[prop] = []);
  const v = keyDefault(clip, prop, local);
  const hit = list.find(k => k.t === local);
  if (hit) hit.v = v;
  else list.push({ t: local, v, ease: 'linear' });
  list.sort((a, b) => a.t - b.t);
  app.commit(null, { rebuild: true });
}

function keyRow(app, clip, prop, k, list) {
  const len = clip.end - clip.start;
  const val = colorLike(k.v) || typeof k.v === 'string'
    ? colorCtl(k.v, (v, gid) => { k.v = v; app.commit(gid || null); })
    : numberCtl(() => k.v, v => { k.v = v; app.commit(null); }, -1e6, 1e6, 'any');
  const time = numberCtl(() => k.t, v => {
    k.t = Math.round(Math.max(0, Math.min(len, v)));
    list.sort((a, b) => a.t - b.t);
    app.commit(null, { rebuild: true });
  }, 0, len, 10);
  return h('div', { class: 'bs-keyrow' },
    h('span', { class: 'bs-keylab' }, 'At'), time, h('span', { class: 'bs-keylab' }, 'ms'),
    val,
    selectCtl(EASE_OPTIONS, k.ease || 'linear', v => { k.ease = v; app.commit(null); }),
    iconBtn('x', 'Remove key', () => {
      list.splice(list.indexOf(k), 1);
      if (!list.length) delete clip.keys[prop];
      app.commit(null, { rebuild: true });
    }, { class: 'bs-ib tiny' }));
}

function keysTab(app, clip) {
  const out = h('div', { class: 'bs-fields' });
  out.append(h('p', { class: 'bs-note' }, 'Move the playhead, then press the key button to pin a value at that moment. Values blend between keys.'));
  for (const prop of KEYABLE) {
    if (!keyApplies(clip, prop)) continue;
    const list = clip.keys[prop] || [];
    const box = h('div', { class: 'bs-sub' });
    box.append(h('div', { class: 'bs-subhead' }, h('strong', null, KEY_LABELS[prop] || prop),
      h('button', { type: 'button', class: 'bs-btn sm', onclick: () => addKey(app, clip, prop) }, 'Add key at playhead')));
    for (const k of list) box.append(keyRow(app, clip, prop, k, list));
    out.append(box);
  }
  return out;
}

let docNameEl = null;

function docPanel(app) {
  const d = app.doc;
  const out = h('div', { class: 'bs-fields' });
  const name = h('input', { type: 'text', class: 'bs-input', value: d.name || '', maxlength: 60 });
  docNameEl = name;
  name.addEventListener('input', () => { d.name = name.value.slice(0, 60); app.commit('docname', { source: 'inspector' }); });
  name.addEventListener('change', () => {
    d.name = name.value.trim().slice(0, 60) || 'Untitled banner';
    name.value = d.name;
    app.commit(null, { source: 'inspector' });
  });
  out.append(row('Banner name', name, 'col'));
  out.append(h('p', { class: 'bs-note' }, 'Click anything on the canvas to edit it. Drag to move, drag a corner to resize, drag the top dot to rotate. Shift keeps the ratio or snaps rotation.'));
  out.append(h('h4', { class: 'bs-h' }, 'Canvas'));
  out.append(row('Base color', colorCtl(d.bg, (v, gid) => { d.bg = v; app.commit(gid || null); })));
  out.append(checkCtl('Transparent background', d.transparent, v => { d.transparent = v; app.commit(null); }));
  out.append(row('Corner rounding', rangeCtl(() => d.corner || 0, (v, gid) => { d.corner = v; app.commit(gid || null); }, 0, Math.round(Math.min(d.w, d.h) / 2), 1)));
  out.append(h('h4', { class: 'bs-h' }, 'Timing'));
  out.append(row('Frame rate', selectCtl(FPS.map(f => [f, f + ' fps']), d.fps, v => { d.fps = +v; app.commit(null); })));
  out.append(row('Length', selectCtl([['auto', 'Follow the clips'], ['fixed', 'Fixed length']], d.durationMode, v => {
    d.durationMode = v;
    if (v === 'fixed') d.duration = Math.max(100, docDuration(Object.assign({}, d, { durationMode: 'auto' })));
    app.commit(null, { rebuild: true });
  })));
  if (d.durationMode === 'fixed') {
    out.append(row('Seconds', numberCtl(() => +(d.duration / 1000).toFixed(2), v => { d.duration = Math.round(Math.max(0.1, v) * 1000); app.commit(null); }, 0.1, 600, 0.1)));
  }
  return out;
}

export function mountInspector(app, el) {
  let tab = 'style';
  let syncers = [];
  const body = h('div', { class: 'bs-insp-body' });
  el.append(body);

  function build() {
    const keep = body.scrollTop;
    body.textContent = '';
    syncers = [];
    const clip = app.selected();
    if (!clip) {
      body.append(h('div', { class: 'bs-insp-head' }, h('span', { class: 'bs-tag' }, 'Banner'), h('span', { class: 'bs-muted bs-small' }, 'Nothing selected')), docPanel(app));
      return;
    }
    const T = TYPES[clip.type];
    const name = h('input', { type: 'text', class: 'bs-input bs-lname', value: clip.name || T.label, maxlength: 60, 'aria-label': 'Clip name' });
    name.addEventListener('input', () => { clip.name = name.value; app.commit('clipname:' + clip.id, { source: 'inspector', names: true }); });
    name.addEventListener('change', () => app.commit(null, { names: true }));
    body.append(h('div', { class: 'bs-insp-head' }, h('span', { class: 'bs-tag' }, T.label), name));
    const tabs = h('div', { class: 'bs-tabs', role: 'tablist' });
    for (const [id, label] of TABS) {
      tabs.append(h('button', { type: 'button', role: 'tab', class: 'bs-tab' + (id === tab ? ' on' : ''), 'aria-selected': id === tab ? 'true' : 'false', onclick: () => { tab = id; build(); } }, label));
    }
    body.append(tabs);
    const panel = tab === 'style' ? styleTab(app, clip, syncers) : tab === 'animate' ? animateTab(app, clip) : tab === 'fx' ? fxTab(app, clip) : keysTab(app, clip);
    body.append(panel);
    body.scrollTop = keep;
  }

  app.on('select', build);
  app.on('doc', build);
  app.on('change', e => {
    if (docNameEl && docNameEl.isConnected && document.activeElement !== docNameEl && docNameEl.value !== app.doc.name) docNameEl.value = app.doc.name || '';
    if (e && e.rebuild) build();
    else if (e && e.source === 'stage') for (const fn of syncers) fn();
  });
  build();
}
