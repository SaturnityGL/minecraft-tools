import { h, iconBtn, modal } from '../lib/kit.js';
import { PRESETS } from '../core/presets.js';
import { TYPES } from '../elements/index.js';
import { docDuration } from '../core/timing.js';

const GROUP_LABELS = { minecraft: 'Minecraft', discord: 'Discord', social: 'Social', video: 'YouTube and Twitch' };

function scaleContent(doc, nw, nh) {
  const kx = nw / doc.w;
  const ky = nh / doc.h;
  const k = Math.min(kx, ky);
  for (const c of doc.clips) {
    if (TYPES[c.type].full) continue;
    c.x = Math.round(c.x * kx);
    c.y = Math.round(c.y * ky);
    c.scale = Math.round(c.scale * k * 1000) / 1000;
    for (const key of c.keys.x || []) key.v *= kx;
    for (const key of c.keys.y || []) key.v *= ky;
  }
}

export function mountTopbar(app, el) {
  const presetSel = h('select', { class: 'bs-input bs-preset', 'aria-label': 'Banner size preset' });
  for (const g of Object.keys(GROUP_LABELS)) {
    const og = h('optgroup', { label: GROUP_LABELS[g] });
    for (const p of PRESETS.filter(x => x.group === g)) og.append(h('option', { value: p.id }, p.label + ' (' + p.w + 'x' + p.h + ')'));
    presetSel.append(og);
  }
  presetSel.append(h('option', { value: 'custom' }, 'Custom size'));
  const wIn = h('input', { type: 'number', class: 'bs-input bs-dim', min: 16, max: 4096, step: 1, 'aria-label': 'Width in pixels' });
  const hIn = h('input', { type: 'number', class: 'bs-input bs-dim', min: 16, max: 4096, step: 1, 'aria-label': 'Height in pixels' });
  const still = h('input', { type: 'checkbox', id: 'bs-still' });
  const stillAt = h('input', { type: 'number', class: 'bs-input bs-dim', min: 0, step: 50, 'aria-label': 'Still frame time in milliseconds' });
  const stillAtWrap = h('label', { class: 'bs-stillat' }, h('span', { class: 'bs-muted bs-small' }, 'Frame at'), stillAt, h('span', { class: 'bs-muted bs-small' }, 'ms'));
  const undoB = iconBtn('undo', 'Undo (Ctrl+Z)', () => app.undo());
  const redoB = iconBtn('redo', 'Redo (Ctrl+Y)', () => app.redo());
  const exportB = h('button', { type: 'button', class: 'bs-btn primary', onclick: () => app.exportDoc() }, 'Export');
  const nameIn = h('input', { type: 'text', class: 'bs-input bs-projname', maxlength: 60, placeholder: 'Untitled banner', 'aria-label': 'Project name' });
  const fileBtn = (label, title, fn) => h('button', { type: 'button', class: 'bs-btn sm', title, onclick: () => fn() }, label);
  const helpB = h('button', { type: 'button', class: 'bs-btn sm bs-help-btn', title: 'Keyboard shortcuts (?)', 'aria-label': 'Keyboard shortcuts', onclick: () => app.showHelp() }, '?');

  el.append(
    h('div', { class: 'bs-tb-group' }, nameIn,
      fileBtn('New', 'Start a new project', () => app.newProject()),
      fileBtn('Open', 'Open a .bannerstudio.json file', () => app.openFile()),
      fileBtn('Save', 'Save a .bannerstudio.json file', () => app.saveFile()),
      fileBtn('Projects', 'Saved projects in this browser', () => app.showProjects())),
    h('div', { class: 'bs-tb-group' }, presetSel, wIn, h('span', { class: 'bs-muted' }, 'x'), hIn),
    h('div', { class: 'bs-tb-group' }, h('label', { class: 'bs-check', for: 'bs-still' }, still, h('span', null, 'Still image')), stillAtWrap),
    h('div', { class: 'bs-tb-group bs-tb-end' }, undoB, redoB, helpB, exportB));

  function sync() {
    const d = app.doc;
    presetSel.value = PRESETS.some(p => p.id === d.preset) && PRESETS.find(p => p.id === d.preset).w === d.w && PRESETS.find(p => p.id === d.preset).h === d.h ? d.preset : 'custom';
    if (document.activeElement !== nameIn) nameIn.value = d.name || '';
    if (document.activeElement !== wIn) wIn.value = d.w;
    if (document.activeElement !== hIn) hIn.value = d.h;
    still.checked = d.still;
    stillAtWrap.hidden = !d.still;
    if (document.activeElement !== stillAt) stillAt.value = d.stillTime;
    undoB.disabled = !app.history.canUndo;
    redoB.disabled = !app.history.canRedo;
  }

  function apply(nw, nh, preset, mode) {
    const d = app.doc;
    if (mode === 'scale') scaleContent(d, nw, nh);
    d.w = nw;
    d.h = nh;
    d.preset = preset;
    app.commit(null, { rebuild: true, structure: true });
  }

  function ask(nw, nh, preset) {
    const d = app.doc;
    if (nw === d.w && nh === d.h) {
      if (preset !== d.preset) {
        d.preset = preset;
        app.commit(null, { rebuild: true });
      }
      sync();
      return;
    }
    if (!d.clips.length) {
      apply(nw, nh, preset, 'keep');
      return;
    }
    const decide = mode => {
      handle.close();
      apply(nw, nh, preset, mode);
    };
    const body = h('div', { class: 'bs-dialog' },
      h('p', null, 'Resize from ' + d.w + 'x' + d.h + ' to ' + nw + 'x' + nh + '. What should happen to what is already on the canvas?'),
      h('div', { class: 'bs-dialog-actions' },
        h('button', { type: 'button', class: 'bs-btn primary', onclick: () => decide('scale') }, 'Scale content'),
        h('button', { type: 'button', class: 'bs-btn', onclick: () => decide('keep') }, 'Keep positions'),
        h('button', { type: 'button', class: 'bs-btn ghost', onclick: () => handle.close() }, 'Cancel')),
      h('p', { class: 'bs-note' }, 'Scale content moves and sizes everything in proportion. Keep positions leaves every clip where it is.'));
    const handle = modal('Change banner size', body, { onClose: sync });
  }

  presetSel.addEventListener('change', () => {
    if (presetSel.value === 'custom') {
      sync();
      return;
    }
    const p = PRESETS.find(x => x.id === presetSel.value);
    ask(p.w, p.h, p.id);
  });

  function dimChange() {
    const nw = Math.max(16, Math.min(4096, Math.round(+wIn.value) || app.doc.w));
    const nh = Math.max(16, Math.min(4096, Math.round(+hIn.value) || app.doc.h));
    wIn.value = nw;
    hIn.value = nh;
    const match = PRESETS.find(p => p.w === nw && p.h === nh);
    ask(nw, nh, match ? match.id : 'custom');
  }
  wIn.addEventListener('change', dimChange);
  hIn.addEventListener('change', dimChange);

  still.addEventListener('change', () => {
    const d = app.doc;
    d.still = still.checked;
    if (d.still) {
      d.stillTime = Math.max(0, Math.min(docDuration(d), Math.round(app.t) || 0));
      app.playing = false;
    }
    app.commit(null, { rebuild: true, structure: true });
  });
  stillAt.addEventListener('change', () => {
    const top = Math.max(0, docDuration(app.doc));
    app.doc.stillTime = Math.max(0, Math.min(top, Math.round(+stillAt.value) || 0));
    stillAt.value = app.doc.stillTime;
    app.commit(null);
  });
  nameIn.addEventListener('input', () => {
    app.doc.name = nameIn.value.slice(0, 60);
    app.commit('docname', { source: 'topbar' });
  });
  nameIn.addEventListener('change', () => {
    app.doc.name = nameIn.value.trim().slice(0, 60) || 'Untitled banner';
    nameIn.value = app.doc.name;
    app.commit(null, { source: 'topbar' });
  });

  app.on('change', sync);
  app.on('doc', sync);
  sync();
}
