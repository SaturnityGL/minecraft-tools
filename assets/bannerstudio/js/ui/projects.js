import { h, modal, toast, readFile, fmtBytes } from '../lib/kit.js';
import { newDoc } from '../core/model.js';
import { parseProject, serializeProject, SIZE_WARN_BYTES } from '../core/store.js';
import { newSlotId, docBaseName } from '../core/slots.js';

const FILE_EXT = '.bannerstudio.json';

export function fileNameFor(doc) {
  return docBaseName(doc) + FILE_EXT;
}

function when(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return new Date(ms).toLocaleDateString();
}

export function mountProjects(app) {
  const sessionSlot = id => {
    try {
      sessionStorage.setItem('bs2:slot', id);
    } catch (e) {
      console.warn('bs2: sessionStorage blocked', e);
    }
  };

  async function switchTo(doc, slotId, announce, discard) {
    if (!discard) await app.flush();
    app.slotId = slotId;
    sessionSlot(slotId);
    app.setDoc(doc);
    app.lastSaved = Date.now();
    await app.saveNow();
    if (announce) toast(announce);
  }

  app.newProject = async () => {
    await switchTo(newDoc(), newSlotId(), 'New project started. The previous one is saved under Projects.');
  };

  app.openSlot = async (id, discard) => {
    if (!app.store || !app.store.available) return;
    const r = await app.store.loadSlot(id);
    if (r.status !== 'ok') {
      toast('That project could not be opened.', 'bad');
      return;
    }
    await switchTo(r.doc, id, null, discard);
  };

  app.saveFile = () => {
    const text = serializeProject(app.doc);
    if (text.length > SIZE_WARN_BYTES) toast('This project is large (' + fmtBytes(text.length) + '). The file may be slow to open.');
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = h('a', { href: url, download: fileNameFor(app.doc), style: { display: 'none' } });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('Project file saved.');
  };

  app.openFile = async () => {
    const f = await readFile('.json,' + FILE_EXT + ',application/json', true);
    if (!f) return;
    const r = parseProject(f.data);
    if (!r.ok) {
      toast(r.error, 'bad');
      return;
    }
    const name = f.name.replace(/\.bannerstudio\.json$|\.json$/i, '');
    if (!r.doc.name || r.doc.name === 'Untitled banner') r.doc.name = name.slice(0, 60) || r.doc.name;
    await switchTo(r.doc, newSlotId(), 'Opened ' + f.name + '.');
    app.scheduleSave();
  };

  app.showProjects = async () => {
    if (!app.store || !app.store.available) {
      toast('Project list needs browser storage, which is off here. Use Save and Open to keep files.', 'bad');
      return;
    }
    await app.flush();
    const slots = await app.store.listSlots();
    const body = h('div', { class: 'bs-dialog' });
    let handle = null;
    const render = list => {
      body.textContent = '';
      if (!list.length) body.append(h('p', { class: 'bs-muted' }, 'No saved projects yet.'));
      const ul = h('ul', { class: 'bs-slots' });
      for (const s of list) {
        const here = s.id === app.slotId;
        ul.append(h('li', { class: 'bs-slot' + (here ? ' is-here' : '') },
          h('div', { class: 'bs-slot-info' },
            h('strong', null, s.name || 'Untitled'),
            h('span', { class: 'bs-muted bs-small' }, s.w + 'x' + s.h + ', ' + when(s.updated) + (here ? ', open now' : ''))),
          h('div', { class: 'bs-slot-actions' },
            here ? null : h('button', { type: 'button', class: 'bs-btn sm', onclick: async () => { handle.close(); await app.openSlot(s.id); } }, 'Open'),
            here ? null : h('button', { type: 'button', class: 'bs-btn sm ghost', onclick: async () => {
              let ok = false;
              try {
                ok = (await app.store.deleteSlot(s.id)) === true;
              } catch (e) {
                console.warn('bs2: delete project threw', e);
              }
              if (!ok) toast('That project could not be deleted.', 'bad');
              render(await app.store.listSlots());
            } }, 'Delete'))));
      }
      body.append(ul);
    };
    render(slots);
    handle = modal('Projects', body, { wide: true });
  };

  app.askConflict = () => {
    const body = h('div', { class: 'bs-dialog' },
      h('p', null, 'This project was changed in another tab. Which version do you want to keep?'),
      h('div', { class: 'bs-dialog-actions' },
        h('button', { type: 'button', class: 'bs-btn primary', onclick: async () => {
          handle.close();
          await app.openSlot(app.slotId, true);
        } }, 'Use the other tab\'s version'),
        h('button', { type: 'button', class: 'bs-btn', onclick: () => {
          handle.close();
          app.lastSaved = Date.now();
          app.scheduleSave();
        } }, 'Keep this tab\'s version')));
    const handle = modal('Project changed elsewhere', body, { sticky: true });
  };
}
