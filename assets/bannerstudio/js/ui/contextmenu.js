import { h } from '../lib/kit.js';

let current = null;

export function closeMenu() {
  if (!current) return;
  const m = current;
  current = null;
  document.removeEventListener('pointerdown', m.onDown, true);
  document.removeEventListener('keydown', m.onKey, true);
  window.removeEventListener('resize', m.close);
  window.removeEventListener('blur', m.close);
  m.el.remove();
}

export function openMenu(host, x, y, items) {
  closeMenu();
  const el = h('div', { class: 'bs-ctx', role: 'menu' });
  const buttons = [];
  for (const it of items) {
    if (it.sep) {
      el.append(h('div', { class: 'bs-ctx-sep', role: 'separator' }));
      continue;
    }
    const b = h('button', { type: 'button', role: 'menuitem', class: 'bs-ctx-item' + (it.danger ? ' danger' : ''), disabled: !!it.disabled }, it.label);
    b.addEventListener('click', () => {
      closeMenu();
      it.onclick();
    });
    el.append(b);
    if (!it.disabled) buttons.push(b);
  }
  host.append(el);
  const r = el.getBoundingClientRect();
  const left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4));
  const top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4));
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  const placed = el.getBoundingClientRect();
  if (Math.abs(placed.left - left) > 1) el.style.left = left - (placed.left - left) + 'px';
  if (Math.abs(placed.top - top) > 1) el.style.top = top - (placed.top - top) + 'px';
  const onDown = e => {
    if (!el.contains(e.target)) closeMenu();
  };
  const onKey = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const i = buttons.indexOf(document.activeElement);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next = buttons[(i + step + buttons.length) % buttons.length];
      if (next) next.focus();
    }
  };
  current = { el, onDown, onKey, close: closeMenu };
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', closeMenu);
  window.addEventListener('blur', closeMenu);
  if (buttons[0]) buttons[0].focus();
  return el;
}
