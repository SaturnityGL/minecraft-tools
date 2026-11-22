export function createHistory(limit = 100) {
  const entries = [];
  let pos = -1;
  let gestureId = null;

  function parse(i) {
    return JSON.parse(entries[i]);
  }

  return {
    push(doc, id = null) {
      const snap = JSON.stringify(doc);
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
