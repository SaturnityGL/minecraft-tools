import { h, modal, isModalOpen } from '../lib/kit.js';

const GROUPS = [
  ['Playback', [
    ['Space', 'Play or pause'],
    ['Home / End', 'Jump to start or end'],
  ]],
  ['Editing', [
    ['S', 'Split the selected clip at the playhead'],
    ['Delete', 'Remove the selected clip'],
    ['Ctrl+D', 'Duplicate the selected clip'],
    ['Ctrl+C / Ctrl+V', 'Copy and paste a clip, or paste an image'],
    ['Ctrl+Z / Ctrl+Y', 'Undo and redo'],
    ['Esc', 'Deselect'],
  ]],
  ['Canvas', [
    ['Arrow keys', 'Nudge by 1 px, or 10 px with Shift'],
    ['Shift + drag', 'Lock movement to one axis'],
    ['Alt + drag', 'Move without snapping'],
    ['Shift + corner', 'Scale evenly'],
    ['Shift + rotate', 'Rotate in 15 degree steps'],
    ['Ctrl or Cmd + click', 'Pick the clip underneath'],
    ['Ctrl + scroll', 'Zoom the canvas at the cursor'],
    ['Ctrl + = / - / 0', 'Zoom in, zoom out, fit'],
    ['Scroll or middle-drag', 'Pan around a zoomed canvas'],
    ['Drag the empty area', 'Also pans'],
    ['Drop or paste an image', 'Add it as a new clip'],
  ]],
  ['Help', [['?', 'Show this list']]],
];

export function mountHelp(app) {
  app.showHelp = () => {
    const body = h('div', { class: 'bs-keys' });
    for (const [title, rows] of GROUPS) {
      body.append(h('h3', { class: 'bs-keys-title' }, title));
      const dl = h('dl', { class: 'bs-keys-list' });
      for (const [k, what] of rows) dl.append(h('dt', null, h('kbd', null, k)), h('dd', null, what));
      body.append(dl);
    }
    modal('Keyboard shortcuts', body, { wide: true });
  };
  document.addEventListener('keydown', e => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || app.isTyping(e) || isModalOpen()) return;
    e.preventDefault();
    app.showHelp();
  });
}
