import { h, iconBtn } from '../lib/kit.js';
import { ADD_MENU, TYPES } from '../elements/index.js';

const GROUPS = [
  ['Text', ['text']],
  ['Pictures', ['image', 'shape']],
  ['Backgrounds', ['background']],
  ['Effects', ['particles', 'border']],
  ['Minecraft', ['block', 'item', 'head']],
];

function orderedClips(doc) {
  const rank = new Map(doc.tracks.map((t, i) => [t.id, i]));
  return doc.clips.slice().sort((a, b) => (rank.get(a.track) ?? 99) - (rank.get(b.track) ?? 99) || a.start - b.start);
}

export function mountAddPanel(app, el) {
  const addBox = h('div', { class: 'bs-addgroups' });
  for (const [title, types] of GROUPS) {
    const grp = h('div', { class: 'bs-addgroup' }, h('h4', { class: 'bs-h' }, title));
    const grid = h('div', { class: 'bs-addgrid' });
    for (const type of types) {
      const entry = ADD_MENU.find(m => m[0] === type);
      if (!entry) continue;
      grid.append(h('button', { type: 'button', class: 'bs-addbtn', title: entry[2], onclick: () => app.addClip(type) },
        h('strong', null, entry[1]), h('span', null, entry[2])));
    }
    grp.append(grid);
    addBox.append(grp);
  }
  const list = h('div', { class: 'bs-cliplist', role: 'listbox', 'aria-label': 'Clips' });
  el.append(h('h3', { class: 'bs-panelhead' }, 'Add'), addBox, h('h3', { class: 'bs-panelhead' }, 'Clips, front to back'), list);

  function build() {
    list.textContent = '';
    const clips = orderedClips(app.doc);
    if (!clips.length) {
      list.append(h('p', { class: 'bs-note' }, 'Nothing here yet. Add a background, then some text.'));
      return;
    }
    for (const c of clips) {
      const T = TYPES[c.type];
      const on = app.sel === c.id;
      const item = h('div', { class: 'bs-clipitem' + (on ? ' on' : ''), role: 'option', 'aria-selected': on ? 'true' : 'false' },
        h('button', { type: 'button', class: 'bs-clipsel', onclick: () => app.select(c.id) },
          h('span', { class: 'bs-tag' }, T.label), h('span', { class: 'bs-clipname' }, c.name || T.label)),
        iconBtn('copy', 'Duplicate', () => app.duplicate(c.id)),
        iconBtn('trash', 'Delete', () => app.remove(c.id)));
      list.append(item);
    }
  }

  app.on('doc', build);
  app.on('select', build);
  app.on('change', e => {
    if (e && (e.structure || e.names)) build();
  });
  build();
}
