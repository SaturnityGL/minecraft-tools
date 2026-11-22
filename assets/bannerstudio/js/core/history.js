export function createHistory(limit = 100) {
  const entries = [];
  let pos = -1;
  let gestureId = null;
  const assets = new Map();

  function snapshot(doc) {
    const src = doc.assets || {};
    const ids = Object.keys(src);
    for (const id of ids) if (!assets.has(id) || assets.get(id).data !== src[id].data) assets.set(id, src[id]);
    return JSON.stringify({ ...doc, assets: ids });
  }

  function parse(i) {
    const d = JSON.parse(entries[i]);
    const out = {};
    for (const id of d.assets) out[id] = assets.get(id);
    d.assets = out;
    return d;
  }

  return {
    push(doc, id = null) {
      const snap = snapshot(doc);
      const continuing = id !== null && id === gestureId && pos >= 0;
      gestureId = id;
      if (continuing) {
        entries[pos] = snap;
        return;
      }
      entries.length = pos + 1;
      entries.push(snap);
      pos = entries.length - 1;
      while (entries.length > limit) {
        entries.shift();
        pos--;
      }
    },
    undo() {
      gestureId = null;
      if (pos <= 0) return null;
      pos--;
      return parse(pos);
    },
    redo() {
      gestureId = null;
      if (pos >= entries.length - 1) return null;
      pos++;
      return parse(pos);
    },
    get canUndo() {
      return pos > 0;
    },
    get canRedo() {
      return pos >= 0 && pos < entries.length - 1;
    },
  };
}
