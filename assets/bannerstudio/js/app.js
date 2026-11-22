import { h, iconBtn, toast, readFile, fmtBytes, isModalOpen, ICONS } from './lib/kit.js';
import { newDoc, newTrack, newClip, clone, uid, addAsset, onAssetLoaded } from './core/model.js';
import { createHistory } from './core/history.js';
import { openStore, loadV1Autosave, SIZE_WARN_BYTES } from './core/store.js';
import { docDuration, splitClip } from './core/timing.js';
import { renderFrame } from './render/frame.js';
import { loadCore, loadModels } from './lib/assets.js';
import { TYPES } from './elements/index.js';
import { mountTopbar } from './ui/topbar.js';
import { mountAddPanel } from './ui/addpanel.js';
import { mountStage } from './ui/stage.js';
import { mountInspector } from './ui/inspector.js';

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
      this.history.push(this.doc, gestureId);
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

    duplicate(id) {
      const src = this.doc.clips.find(c => c.id === id);
      if (!src) return;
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
      if (!clip) return;
      d.clips.splice(d.clips.indexOf(clip), 1);
      d.transitions = d.transitions.filter(tr => tr.a !== id && tr.b !== id);
      if (d.tracks.length > 1 && !d.clips.some(c => c.track === clip.track)) d.tracks = d.tracks.filter(t => t.id !== clip.track);
      if (this.sel === id) this.sel = null;
      this.commit(null, { rebuild: true, structure: true });
      this.emit('select');
    },

    split() {
      const clip = this.selected();
      if (!clip) return;
      const pair = splitClip(this.doc, clip.id, this.t);
      if (!pair) {
        toast('Move the playhead inside the clip to split it.');
        return;
      }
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
      ok = (await app.store.save(app.doc)) === true;
    } catch (e) {
      ok = false;
    }
    if (ok) {
      saveFailed = false;
      app.clear('autosave');
    } else if (!saveFailed) {
      saveFailed = true;
      app.notify('autosave', 'Autosave failed', { dismissible: true });
    }
  }
  app.scheduleSave = scheduleSave;
  app.flush = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      return flush();
    }
    return Promise.resolve();
  };

  function ensureAssets(d) {
    const kick = p => Promise.resolve(p).then(() => { app.dirty = true; }).catch(() => {});
    kick(loadCore());
    if (d.clips.some(c => MC_TYPES.includes(c.type))) kick(loadModels());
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
    if (MC_TYPES.includes(type)) Promise.resolve(loadModels()).then(() => { app.dirty = true; }).catch(() => {});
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

function mountTimeline(app, el) {
  const playB = iconBtn('play', 'Play or pause (Space)', () => togglePlay());
  const scrub = h('input', { type: 'range', class: 'bs-scrub', min: 0, max: 1000, step: 1, value: 0, 'aria-label': 'Playhead' });
  const label = h('span', { class: 'bs-time bs-muted' }, '0 / 0 ms');
  const lane = h('div', { class: 'bs-timeline-lanes', id: 'bs-timeline-lanes' });
  el.append(h('div', { class: 'bs-transport' }, playB, scrub, label), lane);

  function togglePlay() {
    if (app.doc.still) return;
    app.playing = !app.playing;
    app.dirty = true;
    paint();
  }
  app.togglePlay = togglePlay;

  scrub.addEventListener('input', () => {
    app.playing = false;
    app.t = +scrub.value;
    app.dirty = true;
    paint();
  });

  function paint() {
    const dur = docDuration(app.doc);
    scrub.max = dur;
    scrub.value = Math.round(app.t);
    label.textContent = Math.round(app.t) + ' / ' + dur + ' ms';
    playB.innerHTML = app.playing ? ICONS.pause : ICONS.play;
  }
  app.paintTimeline = paint;
  app.on('doc', paint);
  app.on('change', paint);
  paint();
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
    } else if (e.key === 'Home') {
      app.t = 0;
      app.dirty = true;
      app.paintTimeline();
    } else if (e.key === 'End') {
      app.t = docDuration(app.doc);
      app.dirty = true;
      app.paintTimeline();
    } else if (e.key.toLowerCase() === 's' && app.sel) {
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
    document.fonts.load('16px Minecraft').then(() => { app.dirty = true; }).catch(() => {});
  }
  window.addEventListener('pagehide', () => app.flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') app.flush();
  });

  app.setDoc(app.doc);
  startLoop(app);

  let store = null;
  try {
    store = await openStore();
  } catch (e) {
    store = null;
  }
  app.store = store;
  if (!store || !store.available) app.notify('store', 'Autosave off in this browser', { dismissible: true });

  let doc = null;
  let migrated = false;
  if (store && store.available) {
    try {
      doc = await store.load();
    } catch (e) {
      doc = null;
    }
  }
  if (!doc) {
    doc = loadV1Autosave();
    migrated = !!doc;
  }
  if (doc) {
    app.setDoc(doc);
    if (migrated) {
      app.scheduleSave();
      app.flush();
    }
  }
  return app;
}
