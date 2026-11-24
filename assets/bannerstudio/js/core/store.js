import { isV1, normalizeDoc } from './model.js';
import { migrateV1 } from './migrate.js';
import { INDEX_KEY, slotKey, upsertIndex, removeFromIndex } from './slots.js';

export const SIZE_WARN_BYTES = 20 * 1024 * 1024;

const DB_NAME = 'bs2';
const STORE_NAME = 'projects';
const DOC_KEY = 'last';
const STAMP_KEY = 'bs2:last';
const V1_KEY = 'blockforge-banner-studio-v1';
const V1_BACKUP_KEY = 'bs2:v1-backup';

function ls() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch (e) {
    console.warn('bs2: localStorage blocked', e);
    return null;
  }
}

export function parseProject(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    console.warn('bs2: project JSON parse failed', e);
    return { ok: false, error: 'This file is not valid JSON.' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'This file is not a Banner Studio project.' };
  }
  try {
    if (isV1(raw)) return { ok: true, doc: migrateV1(raw) };
    if (raw.v !== 2) return { ok: false, error: 'Unsupported project version.' };
    if (!Array.isArray(raw.tracks) || !Array.isArray(raw.clips)) {
      return { ok: false, error: 'This project is missing its tracks or clips.' };
    }
    return { ok: true, doc: normalizeDoc(raw) };
  } catch (e) {
    console.warn('bs2: project could not be read', e);
    return { ok: false, error: 'This project could not be read.' };
  }
}

export function serializeProject(doc) {
  return JSON.stringify(doc);
}

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) req.result.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
}

const UNAVAILABLE = { status: 'unavailable', doc: null };
const OFF = {
  available: false,
  save: () => Promise.resolve(null),
  load: () => Promise.resolve(UNAVAILABLE),
  saveSlot: () => Promise.resolve(null),
  loadSlot: () => Promise.resolve(UNAVAILABLE),
  deleteSlot: () => Promise.resolve(null),
  listSlots: () => Promise.resolve([]),
};

function toDoc(value, label) {
  if (value === undefined || value === null) return { status: 'empty', doc: null };
  if (typeof value !== 'object') {
    console.warn('bs2: stored project is not an object', label);
    return { status: 'error', doc: null };
  }
  try {
    return { status: 'ok', doc: normalizeDoc(value) };
  } catch (e) {
    console.warn('bs2: stored project could not be normalized', label, e);
    return { status: 'error', doc: null };
  }
}

function metaFor(id, doc, name, tab) {
  return { id, name: name || 'Untitled', updated: Date.now(), tab, w: doc.w, h: doc.h };
}

export async function openStore() {
  let db = null;
  const connect = async () => {
    const next = await openDb();
    next.onversionchange = () => {
      if (db === next) db = null;
      try {
        next.close();
      } catch (e) {
        console.warn('bs2: closing stale db failed', e);
      }
    };
    next.onclose = () => {
      if (db === next) db = null;
    };
    db = next;
    return next;
  };
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB) return OFF;
    await connect();
  } catch (e) {
    console.warn('bs2: indexedDB unavailable', e);
    return OFF;
  }
  const withDb = async op => {
    if (db) {
      try {
        return { ok: true, value: await op(db) };
      } catch (e) {
        console.warn('bs2: indexedDB operation failed, reopening', e);
        db = null;
      }
    }
    try {
      return { ok: true, value: await op(await connect()) };
    } catch (e) {
      console.warn('bs2: indexedDB operation failed', e);
      db = null;
      return { ok: false };
    }
  };
  const putDoc = async (handle, doc) => {
    const tx = handle.transaction(STORE_NAME, 'readwrite');
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    tx.objectStore(STORE_NAME).put(doc, DOC_KEY);
    await done;
    return true;
  };
  const stamp = () => {
    const s = ls();
    if (!s) return;
    try {
      s.setItem(STAMP_KEY, String(Date.now()));
    } catch (e) {
      console.warn('bs2: could not write autosave stamp', e);
    }
  };
  const readKey = async key => {
    const r = await withDb(handle => idbRequest(handle.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key)));
    if (!r.ok) return { status: 'error', doc: null };
    return toDoc(r.value, key);
  };
  const touchIndex = (handle, mutate, extra) => new Promise((resolve, reject) => {
    const tx = handle.transaction(STORE_NAME, 'readwrite');
    const os = tx.objectStore(STORE_NAME);
    const g = os.get(INDEX_KEY);
    g.onsuccess = () => {
      const idx = Array.isArray(g.result) ? g.result : [];
      if (extra) extra(os);
      os.put(mutate(idx), INDEX_KEY);
    };
    g.onerror = () => reject(g.error);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return {
    available: true,
    async save(doc) {
      const r = await withDb(handle => putDoc(handle, doc));
      if (!r.ok) return false;
      stamp();
      return true;
    },
    load: () => readKey(DOC_KEY),
    loadSlot: id => readKey(slotKey(id)),
    async saveSlot(id, doc, name, tab) {
      const entry = metaFor(id, doc, name, tab);
      const r = await withDb(handle => touchIndex(handle, idx => upsertIndex(idx, entry), os => os.put(doc, slotKey(id))));
      if (r.ok) stamp();
      return r.ok;
    },
    async deleteSlot(id) {
      const r = await withDb(handle => touchIndex(handle, idx => removeFromIndex(idx, id), os => os.delete(slotKey(id))));
      return r.ok;
    },
    async listSlots() {
      const r = await withDb(handle => idbRequest(handle.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(INDEX_KEY)));
      if (!r.ok || !Array.isArray(r.value)) return [];
      return r.value.filter(e => e && typeof e.id === 'string').sort((x, y) => y.updated - x.updated);
    },
  };
}

export function loadV1Autosave() {
  const s = ls();
  if (!s) return null;
  try {
    const text = s.getItem(V1_KEY);
    if (!text) return null;
    const doc = migrateV1(JSON.parse(text));
    if (s.getItem(V1_BACKUP_KEY) === null) s.setItem(V1_BACKUP_KEY, text);
    return doc;
  } catch (e) {
    console.warn('bs2: v1 autosave could not be migrated', e);
    return null;
  }
}
