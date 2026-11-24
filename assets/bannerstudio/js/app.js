import { h, iconBtn, toast, readFile, fmtBytes, isModalOpen } from './lib/kit.js';
import { newDoc, newTrack, newClip, clone, uid, addAsset, onAssetLoaded } from './core/model.js';
import { createHistory } from './core/history.js';
import { openStore, loadV1Autosave, SIZE_WARN_BYTES } from './core/store.js';
import { newSlotId, pickBootSlot, foreignWrite, TAB_CHANNEL, tabClash } from './core/slots.js';
import { docDuration, splitClip, repairTransitions, clampStill } from './core/timing.js';
import { renderFrame } from './render/frame.js';
import { loadCore, loadModels } from './lib/assets.js';
import { TYPES } from './elements/index.js';
import { mountTopbar } from './ui/topbar.js';
import { mountAddPanel } from './ui/addpanel.js';
import { mountStage } from './ui/stage.js';
import { mountInspector } from './ui/inspector.js';
import { mountTimeline } from './ui/timeline.js';
import { mountExport } from './ui/export.js';
import { mountProjects } from './ui/projects.js';
import { mountImport } from './ui/importer.js';
import { mountHelp } from './ui/help.js';

const SAVE_DELAY = 500;
const MAX_IMAGE = 6 * 1024 * 1024;
const MC_TYPES = ['block', 'item', 'head'];

function createApp(root, doc) {
  const listeners = {};
  const notices = h('div', { class: 'bs-notices', role: 'status' });
  const noticeEls = new Map();
  let saveTimer = 0;
  let saveFailed = false;

  const app = {
    doc,
    sel: null,
    t: 0,
    playing: false,
    history: createHistory(100),
    store: null,
    dirty: true,
    canvas: null,
    layout: null,
    root,
    notices,
    edited: false,
    slotId: newSlotId(),
    tabId: null,
    lastSaved: 0,

    on(evt, fn) {
      (listeners[evt] = listeners[evt] || []).push(fn);
    },
    emit(evt, payload) {
      for (const fn of listeners[evt] || []) fn(payload);
    },
    selected() {
      return this.doc.clips.find(c => c.id === this.sel) || null;
    },
    isTyping(e) {
      const t = e.target;
      return !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    },

    notify(key, text, opts = {}) {
      this.clear(key);
      const el = h('div', { class: 'bs-notice' }, h('span', null, text));
      if (opts.dismissible) el.append(iconBtn('x', 'Dismiss', () => this.clear(key)));
      noticeEls.set(key, el);
      notices.append(el);
    },
    clear(key) {
      const el = noticeEls.get(key);
      if (el) el.remove();
      noticeEls.delete(key);
    },

    commit(gestureId = null, opts = {}) {
      clampStill(this.doc);
      this.history.push(this.doc, gestureId);
      this.edited = true;
      scheduleSave();
      this.dirty = true;
      this.emit('change', opts);
    },

    setDoc(next) {
      this.doc = next;
      this.history = createHistory(100);
      this.history.push(next);
      this.sel = null;
      this.t = 0;
      this.playing = false;
      this.dirty = true;
      this.edited = false;
      ensureAssets(next);
      checkMissing(next);
      this.checkSize();
      this.emit('doc');
      this.emit('select');
    },

    select(id) {
      if (this.sel === id) return;
      this.sel = id;
      this.dirty = true;
      this.emit('select');
    },

    restore(next) {
      if (!next) return;
      this.doc = next;
      if (!next.clips.some(c => c.id === this.sel)) this.sel = null;
      ensureAssets(next);
      scheduleSave();
      this.dirty = true;
      this.emit('doc');
      this.emit('select');
    },
    undo() {
      this.restore(this.history.undo());
    },
    redo() {
      this.restore(this.history.redo());
    },

    checkSize() {
      let n = 0;
      for (const a of Object.values(this.doc.assets)) n += (a.data || '').length;
      if (n > SIZE_WARN_BYTES) this.notify('size', 'This project is large (' + fmtBytes(n) + '). Saving may be slow or fail.', { dismissible: true });
      else this.clear('size');
    },

    async addClip(type) {
      if (type === 'image') return addImage();
      return placeNew(type, {});
    },

    clipLocked(clip) {
      const tr = this.doc.tracks.find(t => t.id === clip.track);
      if (tr && tr.locked) {
        toast('Unlock the track to edit its clips.');
        return true;
      }
      return false;
    },

    duplicate(id) {
      const src = this.doc.clips.find(c => c.id === id);
      if (!src || this.clipLocked(src)) return;
      const copy = clone(src);
      copy.id = uid();
      copy.name = (src.name || TYPES[src.type].label) + ' copy';
      if (!TYPES[src.type].full) {
        copy.x += 12;
        copy.y += 12;
      }
      const tr = newTrack(this.doc);
      const at = Math.max(0, this.doc.tracks.findIndex(t => t.id === src.track));
      this.doc.tracks.splice(at, 0, tr);
      copy.track = tr.id;
      this.doc.clips.push(copy);
      this.sel = copy.id;
      this.commit(null, { rebuild: true, structure: true });
      this.emit('select');
    },

    remove(id) {
      const d = this.doc;
      const clip = d.clips.find(c => c.id === id);
      if (!clip || this.clipLocked(clip)) return;
      d.clips.splice(d.clips.indexOf(clip), 1);
      d.transitions = d.transitions.filter(tr => tr.a !== id && tr.b !== id);
      repairTransitions(d);
      if (this.sel === id) this.sel = null;
      this.commit(null, { rebuild: true, structure: true });
      this.emit('select');
    },

    split() {
      const clip = this.selected();
      if (!clip || this.clipLocked(clip)) return;
      const pair = splitClip(this.doc, clip.id, this.t);
      if (!pair) {
        toast('Move the playhead inside the clip to split it.');
        return;
      }
      repairTransitions(this.doc);
      this.commit(null, { rebuild: true, structure: true });
    },
  };

  function scheduleSave() {
    if (!app.store || !app.store.available) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, SAVE_DELAY);
  }

  async function flush() {
    saveTimer = 0;
    if (!app.store || !app.store.available) return;
    let ok = false;
    try {
      ok = (await app.store.saveSlot(app.slotId, app.doc, app.doc.name, app.tabId)) === true;
    } catch (e) {
      console.warn('bs2: autosave threw', e);
      ok = false;
    }
    if (ok) {
      app.lastSaved = Date.now();
      saveFailed = false;
      app.clear('autosave');
    } else if (!saveFailed) {
      saveFailed = true;
      app.notify('autosave', 'Autosave failed', { dismissible: true });
    }
  }
  app.scheduleSave = scheduleSave;
  app.saveNow = () => {
    clearTimeout(saveTimer);
    saveTimer = 0;
    return flush();
  };
  app.flush = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      return flush();
    }
    return Promise.resolve();
  };

  function ensureAssets(d) {
    const kick = (p, what) => Promise.resolve(p).then(() => { app.dirty = true; }).catch(e => {
      console.warn('bs2: ' + what + ' failed to load', e);
      app.notify('assets-' + what, 'Could not load ' + what + '. Some previews may be missing. Reload the page to retry.', { dismissible: true });
    });
    kick(loadCore(), 'core assets');
    if (d.clips.some(c => MC_TYPES.includes(c.type))) kick(loadModels(), '3D models');
  }

  function checkMissing(d) {
    let missing = false;
    for (const c of d.clips) {
      const T = TYPES[c.type];
      for (const f of T.schema) {
        if (f.t !== 'image' && f.t !== 'font-upload') continue;
        if (f.show && !f.show(c.props)) continue;
        const id = c.props[f.k];
        if (id && !d.assets[id]) missing = true;
      }
    }
    if (missing) app.notify('missing', 'Some images or fonts are missing from this project', { dismissible: true });
    else app.clear('missing');
  }

  function newClipFor(type, over) {
    const d = app.doc;
    const first = d.clips.length === 0;
    const dur = first ? d.duration : docDuration(d);
    let trackId;
    if (first) {
      trackId = d.tracks[0].id;
    } else {
      const tr = newTrack(d);
      if (type === 'background') d.tracks.push(tr);
      else d.tracks.unshift(tr);
      trackId = tr.id;
    }
    return newClip(d, type, Object.assign({ track: trackId, start: 0, end: dur }, over));
  }

  function placeNew(type, over, propsOver) {
    const clip = newClipFor(type, over);
    if (propsOver) Object.assign(clip.props, propsOver);
    if (MC_TYPES.includes(type)) {
      Promise.resolve(loadModels()).then(() => { app.dirty = true; }).catch(e => {
        console.warn('bs2: 3D models failed to load', e);
        app.notify('assets-3D models', 'Could not load 3D models. Reload the page to retry.', { dismissible: true });
      });
    }
    app.doc.clips.push(clip);
    app.sel = clip.id;
    app.commit(null, { rebuild: true, structure: true });
    app.emit('select');
    return clip;
  }

  function naturalWidth(src) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth || 0);
      img.onerror = () => resolve(0);
      img.src = src;
    });
  }

  async function addImage() {
    const f = await readFile('image/*');
    if (!f) return null;
    return importImage(f);
  }

  async function importImage(f) {
    if (f.size > MAX_IMAGE) {
      toast('That image is over ' + fmtBytes(MAX_IMAGE) + '. Try a smaller file.', 'bad');
      return null;
    }
    const nat = await naturalWidth(f.data);
    if (!nat) {
      toast('That file could not be read as an image.', 'bad');
      return null;
    }
    const id = addAsset(app.doc, 'image', f.name, f.data);
    const clip = placeNew('image', { name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Image' }, { src: id, width: Math.max(16, Math.round(Math.min(nat, app.doc.w * 0.6))) });
    app.checkSize();
    return clip;
  }
  app.importImage = importImage;

  return app;
}

function buildShell(root) {
  root.textContent = '';
  const topbar = h('div', { class: 'bs-topbar' });
  const left = h('aside', { class: 'bs-left', 'aria-label': 'Add and clips' });
  const stage = h('section', { class: 'bs-stage', 'aria-label': 'Canvas' });
  const right = h('aside', { class: 'bs-right', 'aria-label': 'Inspector' });
  const timeline = h('section', { class: 'bs-timeline', 'aria-label': 'Timeline' });
  return { topbar, left, stage, right, timeline };
}

function mountKeyboard(app) {
  document.addEventListener('keydown', e => {
    if (isModalOpen()) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !app.isTyping(e)) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        app.undo();
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        app.redo();
      } else if (k === 'd' && app.sel) {
        e.preventDefault();
        app.duplicate(app.sel);
      } else if (k === 'c' && app.sel) {
        e.preventDefault();
        app.copy();
      }
      return;
    }
    if (app.isTyping(e) || mod || e.altKey) return;
    const onButton = e.target && e.target.tagName === 'BUTTON';
    if (e.key === ' ' && !onButton) {
      e.preventDefault();
      app.togglePlay();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && app.sel) {
      e.preventDefault();
      if (e.repeat) return;
      app.remove(app.sel);
    } else if (e.key === 'Escape') {
      app.select(null);
    } else if (e.key === 'Home' && !app.doc.still) {
      e.preventDefault();
      app.t = 0;
      app.dirty = true;
      app.paintTimeline();
    } else if (e.key === 'End' && !app.doc.still) {
      e.preventDefault();
      app.t = docDuration(app.doc);
      app.dirty = true;
      app.paintTimeline();
    } else if (e.key.toLowerCase() === 's' && app.sel && !app.doc.still) {
      app.split();
    }
  });
}

function startLoop(app) {
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = last ? Math.min(now - last, 100) : 0;
    last = now;
    const d = app.doc;
    if (d.still) {
      if (app.t !== d.stillTime) {
        app.t = d.stillTime;
        app.dirty = true;
      }
      app.playing = false;
    } else if (app.playing) {
      const dur = docDuration(d);
      app.t = (app.t + dt) % dur;
      app.paintTimeline();
    }
    if (!app.playing && !app.dirty) return;
    app.dirty = false;
    if (!app.canvas || !app.layout) return;
    app.layout();
    const ctx = app.canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, app.canvas.width, app.canvas.height);
    renderFrame(ctx, d, app.t, { editor: true, still: d.still });
    app.emit('rendered');
  }
  requestAnimationFrame(frame);
}

export default async function boot(root, opts = {}) {
  const parts = buildShell(root);
  const app = createApp(root, newDoc());
  root.dataset.site = opts.site || 'blockforge';
  root.append(parts.topbar, app.notices, parts.left, parts.stage, parts.right, parts.timeline);

  const syncMode = () => root.classList.toggle('is-still', !!app.doc.still);
  app.on('change', syncMode);
  app.on('doc', syncMode);

  mountExport(app);
  mountTopbar(app, parts.topbar);
  mountAddPanel(app, parts.left);
  mountStage(app, parts.stage);
  mountInspector(app, parts.right);
  mountTimeline(app, parts.timeline);
  mountKeyboard(app);
  syncMode();

  onAssetLoaded(() => { app.dirty = true; });
  if (document.fonts) {
    document.fonts.addEventListener('loadingdone', () => { app.dirty = true; });
    document.fonts.load('16px Minecraft').then(() => { app.dirty = true; }).catch(e => console.warn('bs2: Minecraft font failed to load', e));
  }
  window.addEventListener('pagehide', () => app.flush());

  mountProjects(app);
  mountImport(app);
  mountHelp(app);

  app.setDoc(app.doc);
  startLoop(app);

  let store = null;
  try {
    store = await openStore();
  } catch (e) {
    console.warn('bs2: could not open the project store', e);
  }
  app.store = store;
  app.tabId = await uniqueTabId();
  if (!store || !store.available) app.notify('store', 'Autosave off in this browser', { dismissible: true });
  await restoreSession(app, store);
  watchOtherTabs(app);
  return app;
}

function sessionGet(k) {
  try {
    return sessionStorage.getItem(k);
  } catch (e) {
    console.warn('bs2: sessionStorage blocked', e);
    return null;
  }
}

function sessionSet(k, v) {
  try {
    sessionStorage.setItem(k, v);
  } catch (e) {
    console.warn('bs2: sessionStorage blocked', e);
  }
}

function tabId() {
  let id = sessionGet('bs2:tab');
  if (!id) {
    id = newSlotId();
    sessionSet('bs2:tab', id);
  }
  return id;
}

function uniqueTabId() {
  const mine = tabId();
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(mine);
  let ch = null;
  try {
    ch = new BroadcastChannel(TAB_CHANNEL);
  } catch (e) {
    console.warn('bs2: tab channel unavailable', e);
    return Promise.resolve(mine);
  }
  return new Promise(resolve => {
    const replies = [];
    let current = mine;
    ch.onmessage = e => {
      const m = e.data;
      if (!m || typeof m !== 'object') return;
      if (m.type === 'ping' && m.id === current) ch.postMessage({ type: 'here', id: current });
      else if (m.type === 'here') replies.push(m);
    };
    ch.postMessage({ type: 'ping', id: mine });
    setTimeout(() => {
      if (tabClash(mine, replies)) {
        current = newSlotId();
        sessionSet('bs2:tab', current);
        try {
          sessionStorage.removeItem('bs2:slot');
        } catch (e) {
          console.warn('bs2: sessionStorage blocked', e);
        }
      }
      resolve(current);
    }, 120);
  });
}

function stampPresent() {
  try {
    return localStorage.getItem('bs2:last') !== null;
  } catch (e) {
    console.warn('bs2: localStorage blocked', e);
    return false;
  }
}

const CORRUPT = 'Your last project could not be read. It was left untouched in storage. This is a new project.';

async function restoreSession(app, store) {
  let doc = null;
  let slotId = null;
  let migrated = false;
  if (store && store.available) {
    const index = await store.listSlots();
    const pick = pickBootSlot(index, { sessionSlot: sessionGet('bs2:slot'), tabId: app.tabId, now: Date.now() });
    if (pick.id) {
      const r = await store.loadSlot(pick.id);
      if (r.status === 'ok') {
        doc = r.doc;
        slotId = pick.id;
      } else if (r.status === 'error') {
        app.notify('corrupt', CORRUPT, { dismissible: true });
      }
    } else if (pick.reason === 'busy') {
      app.notify('busy', 'Another tab saved a project a moment ago, so this tab started a new one. Earlier projects are under Projects.', { dismissible: true });
    } else if (!index.length) {
      const r = await store.load();
      if (r.status === 'ok') {
        doc = r.doc;
        migrated = true;
      } else if (r.status === 'error') {
        app.notify('corrupt', CORRUPT, { dismissible: true });
      } else if (!stampPresent()) {
        doc = loadV1Autosave();
        migrated = !!doc;
      }
    }
  } else {
    doc = loadV1Autosave();
    migrated = !!doc;
  }
  if (doc) {
    if (app.edited) {
      app.notify('late', 'A saved project was found after you started editing. Open it from Projects.', { dismissible: true });
    } else {
      if (slotId) app.slotId = slotId;
      app.setDoc(doc);
      if (migrated) {
        app.scheduleSave();
        app.flush();
      }
    }
  }
  sessionSet('bs2:slot', app.slotId);
  app.lastSaved = Date.now();
  if (app.edited && store && store.available) await app.saveNow();
}

function watchOtherTabs(app) {
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') {
      app.flush();
      return;
    }
    if (!app.store || !app.store.available || isModalOpen()) return;
    let index = [];
    try {
      index = await app.store.listSlots();
    } catch (e) {
      console.warn('bs2: could not check other tabs', e);
      return;
    }
    if (foreignWrite(index, app.slotId, app.tabId, app.lastSaved)) app.askConflict();
  });
}
