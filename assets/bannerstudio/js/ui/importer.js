import { toast, isModalOpen } from '../lib/kit.js';

function readDataUrl(file) {
  return new Promise(resolve => {
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name || 'Pasted image', size: file.size, data: r.result });
    r.onerror = () => {
      console.warn('bs2: dropped file could not be read', r.error);
      toast('That file could not be read.', 'bad');
      resolve(null);
    };
    r.readAsDataURL(file);
  });
}

async function importFiles(app, files) {
  const images = files.filter(f => /^image\//.test(f.type));
  if (!images.length) {
    toast('Only image files can be dropped or pasted here.', 'bad');
    return;
  }
  for (const f of images) {
    const rec = await readDataUrl(f);
    if (rec) await app.importImage(rec);
  }
}

export function mountImport(app) {
  const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  app.root.addEventListener('dragover', e => {
    if (!hasFiles(e) || isModalOpen()) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    app.root.classList.add('is-dropping');
  });
  app.root.addEventListener('dragleave', e => {
    if (e.target === app.root || !app.root.contains(e.relatedTarget)) app.root.classList.remove('is-dropping');
  });
  app.root.addEventListener('drop', e => {
    app.root.classList.remove('is-dropping');
    if (!hasFiles(e) || isModalOpen()) return;
    e.preventDefault();
    importFiles(app, [...e.dataTransfer.files]);
  });
  document.addEventListener('paste', e => {
    if (isModalOpen() || app.isTyping(e)) return;
    const files = [...((e.clipboardData && e.clipboardData.files) || [])];
    if (files.length) {
      e.preventDefault();
      importFiles(app, files);
      return;
    }
    e.preventDefault();
    app.paste();
  });
}
