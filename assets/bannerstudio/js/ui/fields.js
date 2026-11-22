import { h, iconBtn, texThumb, texturePicker, blockPicker, readFile, toast, fmtBytes } from '../lib/kit.js';
import { uid, addAsset, assetImage } from '../core/model.js';
import { prettyName, blockIcon } from '../lib/assets.js';
import { TYPES } from '../elements/index.js';

const MAX_UPLOAD = 6 * 1024 * 1024;

export const FX = [
  ['outline', 'Outline', { color: '#000000', width: 3 }],
  ['shadow', 'Drop shadow', { color: '#000000', dx: 4, dy: 4, blur: 0, opacity: 0.6 }],
  ['glow', 'Glow', { color: '#ffd84a', blur: 16, strength: 1, pulse: 0, cycles: 2 }],
  ['shine', 'Shine sweep', { color: '#ffffff', width: 40, angle: 20, cycles: 1, portion: 0.35, opacity: 0.85 }],
  ['glint', 'Enchant glint', { color: '#a35cff', strength: 0.55, cycles: 1, scale: 1 }],
  ['rgbsplit', 'RGB split', { amount: 3, jitter: 0, cycles: 4 }],
];

export const FX_FIELDS = {
  outline: [['color', 'color', 'Color'], ['width', 'range', 'Width', 1, 16, 1]],
  shadow: [['color', 'color', 'Color'], ['dx', 'range', 'Offset X', -30, 30, 1], ['dy', 'range', 'Offset Y', -30, 30, 1], ['blur', 'range', 'Blur', 0, 40, 1], ['opacity', 'range', 'Opacity', 0, 1, 0.05]],
  glow: [['color', 'color', 'Color'], ['blur', 'range', 'Size', 2, 60, 1], ['strength', 'range', 'Strength', 1, 4, 1], ['pulse', 'range', 'Pulse', 0, 1, 0.05], ['cycles', 'range', 'Pulses per loop', 1, 12, 1]],
  shine: [['color', 'color', 'Color'], ['width', 'range', 'Band width', 6, 200, 1], ['angle', 'range', 'Angle', -60, 60, 1], ['cycles', 'range', 'Sweeps per loop', 1, 8, 1], ['portion', 'range', 'Sweep speed', 0.1, 1, 0.05], ['opacity', 'range', 'Opacity', 0.1, 1, 0.05]],
  glint: [['color', 'color', 'Color'], ['strength', 'range', 'Strength', 0.1, 1.5, 0.05], ['cycles', 'range', 'Speed', 1, 8, 1], ['scale', 'range', 'Stripe size', 0.5, 4, 0.1]],
  rgbsplit: [['amount', 'range', 'Amount', 1, 20, 1], ['jitter', 'range', 'Jitter', 0, 1, 0.05], ['cycles', 'range', 'Jitter speed', 1, 24, 1]],
};

export function row(label, control, extra) {
  return h('label', { class: 'bs-row' + (extra ? ' ' + extra : '') }, h('span', { class: 'bs-lab' }, label), control);
}

export function gesture() {
  let id = uid();
  return { id: () => id, end: () => { id = uid(); } };
}

export function rangeCtl(get, set, min, max, step) {
  const g = gesture();
  const v0 = get();
  const r = h('input', { type: 'range', min, max, step, value: v0, class: 'bs-range' });
  const n = h('input', { type: 'number', min, max, step, value: v0, class: 'bs-num' });
  const dec = String(step).includes('.') ? String(step).split('.')[1].length : 0;
  const apply = (v, from, gid) => {
    v = Math.max(+min, Math.min(+max, +v));
    if (!Number.isFinite(v)) return;
    v = +v.toFixed(dec);
    if (from !== r) r.value = v;
    if (from !== n) n.value = v;
    set(v, gid);
  };
  r.addEventListener('input', () => apply(r.value, r, g.id()));
  r.addEventListener('change', g.end);
  n.addEventListener('change', () => apply(n.value, n, null));
  const wrap = h('div', { class: 'bs-rangewrap' }, r, n);
  wrap.sync = () => {
    const v = get();
    if (document.activeElement !== n) n.value = v;
    if (document.activeElement !== r) r.value = v;
  };
  return wrap;
}

export function numberCtl(get, set, min, max, step = 1) {
  const n = h('input', { type: 'number', class: 'bs-input', value: get(), min, max, step });
  n.addEventListener('change', () => {
    const v = +n.value;
    if (Number.isFinite(v)) set(Math.max(+min, Math.min(+max, v)));
  });
  n.sync = () => { if (document.activeElement !== n) n.value = get(); };
  return n;
}

export function selectCtl(opts, value, onChange) {
  const s = h('select', { class: 'bs-input' });
  for (const [v, label] of opts) {
    const o = h('option', { value: String(v) }, label);
    if (String(v) === String(value)) o.selected = true;
    s.append(o);
  }
  s.addEventListener('change', () => {
    const hit = opts.find(o => String(o[0]) === s.value);
    onChange(hit ? hit[0] : s.value);
  });
  return s;
}

export function normHex(v) {
  let s = String(v || '#000000').trim();
  if (!s.startsWith('#')) s = '#' + s;
  if (/^#[0-9a-f]{3}$/i.test(s)) s = '#' + s.slice(1).split('').map(ch => ch + ch).join('');
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : '#000000';
}

export function colorCtl(value, onInput) {
  const g = gesture();
  const c = h('input', { type: 'color', value: normHex(value), class: 'bs-color' });
  const t = h('input', { type: 'text', value: normHex(value), class: 'bs-input bs-hex', maxlength: 7, spellcheck: 'false' });
  c.addEventListener('input', () => { t.value = c.value; onInput(c.value, g.id()); });
  c.addEventListener('change', g.end);
  t.addEventListener('change', () => {
    const v = normHex(t.value);
    t.value = v;
    c.value = v;
    onInput(v, null);
  });
  return h('div', { class: 'bs-colorwrap' }, c, t);
}

export function checkCtl(label, checked, onChange) {
  const c = h('input', { type: 'checkbox', checked: !!checked });
  c.addEventListener('change', () => onChange(c.checked));
  return h('label', { class: 'bs-check' }, c, h('span', null, label));
}

async function uploadAsset(app, kind) {
  const f = await readFile(kind === 'font' ? '.ttf,.otf,.woff,.woff2' : 'image/png,image/gif,image/jpeg,image/webp,image/svg+xml');
  if (!f) return null;
  if (f.size > MAX_UPLOAD) {
    toast(`That file is ${fmtBytes(f.size)}. Keep uploads under 6 MB.`, 'bad');
    return null;
  }
  const id = addAsset(app.doc, kind, f.name, f.data);
  app.checkSize();
  return id;
}

export { uploadAsset };

function imageField(app, props, f, set) {
  const id = props[f.k];
  const a = id && app.doc.assets[id];
  const thumb = h('div', { class: 'bs-imgthumb' });
  if (a) thumb.append(h('img', { src: a.data, alt: '' }));
  else thumb.append(h('span', { class: 'bs-muted bs-small' }, id ? 'Missing' : 'No image'));
  const others = Object.entries(app.doc.assets).filter(([, x]) => x.kind === 'image');
  const btns = h('div', { class: 'bs-btnrow' },
    h('button', { type: 'button', class: 'bs-btn sm', onclick: async () => {
      const nid = await uploadAsset(app, 'image');
      if (!nid) return;
      assetImage(app.doc, nid);
      set(nid, true);
    } }, a ? 'Replace' : 'Upload'),
    id ? h('button', { type: 'button', class: 'bs-btn sm ghost', onclick: () => set(f.k === 'src' ? '' : null, true) }, 'Remove') : null);
  const wrap = h('div', { class: 'bs-imgfield' }, thumb, h('div', null, a ? h('div', { class: 'bs-small bs-ellip' }, a.name) : null, btns));
  if (others.length > 1 || (others.length === 1 && !a)) {
    wrap.append(selectCtl([['', 'Use an image already in this banner...'], ...others.map(([k, x]) => [k, x.name])], '', v => {
      if (v) set(v, true);
    }));
  }
  return row(f.label, wrap, 'col');
}

function colorsField(app, props, f, set) {
  const list = Array.isArray(props[f.k]) ? props[f.k] : (props[f.k] = ['#ffffff', '#000000']);
  const wrap = h('div', { class: 'bs-colors' });
  list.forEach((c, i) => {
    const g = gesture();
    const sw = h('input', { type: 'color', value: normHex(c), class: 'bs-color', title: 'Color ' + (i + 1) });
    sw.addEventListener('input', () => { list[i] = sw.value; app.commit(g.id()); });
    sw.addEventListener('change', g.end);
    const item = h('div', { class: 'bs-swatch' }, sw);
    if (list.length > 2) item.append(iconBtn('x', 'Remove color', () => { list.splice(i, 1); app.commit(null, { rebuild: true }); }, { class: 'bs-ib tiny' }));
    wrap.append(item);
  });
  if (list.length < 8) wrap.append(iconBtn('plus', 'Add color', () => { list.push(list[list.length - 1] || '#ffffff'); app.commit(null, { rebuild: true }); }));
  return row(f.label, wrap, 'col');
}

export function fieldEl(app, clip, f) {
  const props = clip.props;
  if (f.show && !f.show(props)) return null;
  const set = (v, rebuild, gid) => {
    props[f.k] = v;
    app.commit(gid || null, { rebuild: rebuild === true });
  };
  switch (f.t) {
    case 'heading': return h('h4', { class: 'bs-h' }, f.label);
    case 'note': return h('p', { class: 'bs-note' }, f.label);
    case 'range': return row(f.label, rangeCtl(() => props[f.k] ?? f.min, (v, gid) => set(v, false, gid), f.min, f.max, f.step || 1));
    case 'number': {
      const n = numberCtl(() => props[f.k] ?? 0, v => set(v), f.min ?? -1e9, f.max ?? 1e9, f.step || 1);
      return row(f.label, n);
    }
    case 'color': return row(f.label, colorCtl(props[f.k], (v, gid) => set(v, false, gid)));
    case 'colors': return colorsField(app, props, f, set);
    case 'select': return row(f.label, selectCtl(f.opts, props[f.k], v => set(v, true)));
    case 'font': {
      const s = selectCtl(f.opts, props[f.k], v => set(v, true));
      const fam = v => (v === 'minecraft' ? 'Minecraft' : `"${v}"`);
      for (const o of s.options) if (o.value !== 'custom') o.style.fontFamily = fam(o.value);
      if (props[f.k] !== 'custom') s.style.fontFamily = fam(props[f.k]);
      return row(f.label, s);
    }
    case 'font-upload': {
      const a = props[f.k] && app.doc.assets[props[f.k]];
      const fonts = Object.entries(app.doc.assets).filter(([, x]) => x.kind === 'font');
      const wrap = h('div', { class: 'bs-col' },
        h('div', { class: 'bs-btnrow' },
          h('span', { class: 'bs-small bs-ellip' }, a ? a.name : (props[f.k] ? 'Missing font file' : 'No font file yet')),
          h('button', { type: 'button', class: 'bs-btn sm', onclick: async () => {
            const id = await uploadAsset(app, 'font');
            if (id) set(id, true);
          } }, a ? 'Replace' : 'Upload .ttf / .otf / .woff')));
      if (fonts.length > 1) wrap.append(selectCtl(fonts.map(([k, x]) => [k, x.name]), props[f.k], v => set(v, true)));
      return row(f.label, wrap, 'col');
    }
    case 'check': return checkCtl(f.label, props[f.k], v => set(v, true));
    case 'text': {
      const g = gesture();
      const i = h('input', { type: 'text', class: 'bs-input', value: props[f.k] ?? '', spellcheck: 'false' });
      const status = f.status ? h('div', { class: 'bs-status bs-small' }) : null;
      const upd = () => { if (status) status.textContent = f.status(props); };
      i.addEventListener('input', () => { set(i.value, false, g.id()); setTimeout(upd, 400); setTimeout(upd, 1500); });
      i.addEventListener('change', g.end);
      upd();
      return row(f.label, h('div', { class: 'bs-col' }, i, status), 'col');
    }
    case 'textarea': {
      const g = gesture();
      const ta = h('textarea', { class: 'bs-input bs-ta', rows: Math.min(5, Math.max(2, String(props[f.k] || '').split('\n').length + 1)), spellcheck: 'false' }, props[f.k] ?? '');
      ta.addEventListener('input', () => set(ta.value, false, g.id()));
      ta.addEventListener('change', g.end);
      return row(f.label, ta, 'col');
    }
    case 'texture': {
      const btn = h('button', { type: 'button', class: 'bs-texbtn', onclick: () => texturePicker(f.prefix || 'block/', props[f.k], v => set(v, true)) },
        texThumb(props[f.k], 28), h('span', null, props[f.k] ? prettyName(props[f.k]) : 'Pick...'), h('span', { class: 'bs-muted bs-small' }, 'Change'));
      return row(f.label, btn, 'col');
    }
    case 'block': {
      const pick = v => {
        const autoNamed = clip.name === TYPES[clip.type].label || clip.name === prettyName(props[f.k] || '');
        if (autoNamed) clip.name = prettyName(v);
        set(v, true);
      };
      const btn = h('button', { type: 'button', class: 'bs-texbtn', onclick: () => blockPicker(props[f.k], pick) },
        texThumb(blockIcon(props[f.k]), 28), h('span', null, props[f.k] ? prettyName(props[f.k]) : 'Pick...'), h('span', { class: 'bs-muted bs-small' }, 'Change'));
      return row(f.label, btn, 'col');
    }
    case 'image': return imageField(app, props, f, set);
  }
  return null;
}
