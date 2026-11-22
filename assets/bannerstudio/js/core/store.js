import { isV1, normalizeDoc } from './model.js';
import { migrateV1 } from './migrate.js';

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
    return null;
  }
}

export function parseProject(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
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

const OFF = { available: false, save: () => Promise.resolve(null), load: () => Promise.resolve(null) };

export async function openStore() {
  let db;
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB) return OFF;
    db = await openDb();
  } catch (e) {
    return OFF;
  }
  return {
    available: true,
    async save(doc) {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const done = new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        tx.objectStore(STORE_NAME).put(doc, DOC_KEY);
        await done;
        const s = ls();
        if (s) {
          try {
            s.setItem(STAMP_KEY, String(Date.now()));
          } catch (e) {
            return true;
          }
        }
        return true;
      } catch (e) {
        return false;
      }
    },
    async load() {
      try {
        const raw = await idbRequest(db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(DOC_KEY));
        if (!raw || typeof raw !== 'object') return null;
        return normalizeDoc(raw);
      } catch (e) {
        return null;
      }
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
    return null;
  }
}
