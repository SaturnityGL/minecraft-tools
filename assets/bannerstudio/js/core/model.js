export function uid() {
  return Math.random().toString(36).slice(2, 9);
}

export function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

const assetImgs = new Map();
const assetFonts = new Map();
let assetListener = null;

export function onAssetLoaded(fn) {
  assetListener = fn;
}

export function notifyAsset(id) {
  if (assetListener) assetListener(id);
}

export function assetImage(doc, id) {
  if (!id || !doc.assets[id]) return null;
  const a = doc.assets[id];
  const cached = assetImgs.get(id);
  if (cached && cached.src === a.data) return cached.img;
  if (cached && cached.loading === a.data) return null;
  const img = new Image();
  const rec = { loading: a.data, img: null, src: null };
  assetImgs.set(id, rec);
  img.onload = () => {
    rec.img = img;
    rec.src = a.data;
    rec.loading = null;
    if (assetListener) assetListener(id);
  };
  img.src = a.data;
  return null;
}

export function assetFontFamily(doc, id) {
  const a = doc.assets[id];
  if (!a) return null;
  const fam = 'bsfont-' + id;
  if (!assetFonts.has(id)) {
    assetFonts.set(id, 'loading');
    const ff = new FontFace(fam, `url(${a.data})`);
    ff.load().then(f => {
      document.fonts.add(f);
      assetFonts.set(id, 'ok');
      if (assetListener) assetListener(id);
    }).catch(() => assetFonts.set(id, 'bad'));
  }
  return fam;
}

export function addAsset(doc, kind, name, data) {
  for (const [id, a] of Object.entries(doc.assets)) if (a.data === data) return id;
  const id = uid();
  doc.assets[id] = { kind, name, data };
  return id;
}

export function pruneAssets(doc) {
  const used = new Set();
  const s = JSON.stringify(doc.layers);
  for (const id of Object.keys(doc.assets)) if (s.includes('"' + id + '"')) used.add(id);
  for (const id of Object.keys(doc.assets)) if (!used.has(id)) delete doc.assets[id];
}
