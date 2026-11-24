export function docBaseName(doc) {
  const raw = String((doc && doc.name) || '').trim();
  const clean = raw.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, '-').replace(/^\.+/, '').slice(0, 60);
  return clean || 'banner';
}

export const CLAIM_MS = 30000;
export const INDEX_KEY = 'slots-index';
export const SLOT_PREFIX = 'slot:';

export function slotKey(id) {
  return SLOT_PREFIX + id;
}

export function newSlotId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function upsertIndex(index, entry) {
  const list = (Array.isArray(index) ? index : []).filter(e => e && e.id !== entry.id);
  list.push(entry);
  return list.sort((a, b) => b.updated - a.updated);
}

export function removeFromIndex(index, id) {
  return (Array.isArray(index) ? index : []).filter(e => e && e.id !== id);
}

export function pickBootSlot(index, ctx) {
  const list = Array.isArray(index) ? index : [];
  if (ctx.sessionSlot && list.some(e => e.id === ctx.sessionSlot)) return { id: ctx.sessionSlot, reason: 'session' };
  const latest = list[0];
  if (!latest) return { id: null, reason: 'empty' };
  if (latest.tab && latest.tab !== ctx.tabId && ctx.now - latest.updated < CLAIM_MS) return { id: null, reason: 'busy' };
  return { id: latest.id, reason: 'latest' };
}

export function foreignWrite(index, id, tabId, since) {
  const e = (Array.isArray(index) ? index : []).find(x => x.id === id);
  if (e && e.tab !== tabId && e.updated > since) return e;
  return null;
}

export const TAB_CHANNEL = 'bs2:tabs';

export function tabClash(myId, replies) {
  return (Array.isArray(replies) ? replies : []).some(r => r && r.type === 'here' && r.id === myId);
}
