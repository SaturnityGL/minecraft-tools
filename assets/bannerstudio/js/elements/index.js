import text from './text.js';
import { block, item, head } from './mc.js';
import { image, shape } from './shapes.js';
import { background, particles, border } from './fill.js';

export const TYPES = { text, block, item, head, image, shape, background, particles, border };

export const ADD_MENU = [
  ['text', 'Text', 'Title, IP, tagline, Minecraft color codes'],
  ['block', '3D block', 'Any Minecraft block, spinning or posed'],
  ['item', 'Item', 'Swords, tools, food, any item, flat or 3D'],
  ['head', 'Player', 'Skin head, bust or full body by username or upload'],
  ['image', 'Image', 'Your logo or any picture'],
  ['shape', 'Shape', 'Panels, buttons, ribbons, stars, badges'],
  ['background', 'Background', 'Gradients, block textures, aurora, rays, stars'],
  ['particles', 'Particles', 'Leaves, snow, sparkles, XP, hearts, embers'],
  ['border', 'Border', 'Solid, RGB, marching, glow, pixel frame'],
];

const P = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
export const TYPE_ICONS = {
  text: `<svg viewBox="0 0 24 24" ${P}><path d="M5 6V4h14v2M12 4v16M9 20h6"/></svg>`,
  block: `<svg viewBox="0 0 24 24" ${P}><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>`,
  item: `<svg viewBox="0 0 24 24" ${P}><path d="M19 3l-9 9M14 3h5v5M6 14l4 4M4 20l4-4"/></svg>`,
  head: `<svg viewBox="0 0 24 24" ${P}><rect x="6" y="3" width="12" height="12" rx="1"/><path d="M4 21c1-3 4-5 8-5s7 2 8 5"/></svg>`,
  image: `<svg viewBox="0 0 24 24" ${P}><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/></svg>`,
  shape: `<svg viewBox="0 0 24 24" ${P}><circle cx="8" cy="8" r="5"/><rect x="11" y="11" width="10" height="10" rx="1"/></svg>`,
  background: `<svg viewBox="0 0 24 24" ${P}><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15l5-4 4 3 4-5 5 4"/></svg>`,
  particles: `<svg viewBox="0 0 24 24" ${P}><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><circle cx="6" cy="6" r="1"/><circle cx="18" cy="18" r="1"/><circle cx="18" cy="6" r="1"/></svg>`,
  border: `<svg viewBox="0 0 24 24" ${P}><rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="10" height="10" rx="1" stroke-dasharray="2 2"/></svg>`,
};

function words(v) {
  return String(v || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, m => m.toUpperCase());
}

export function clipSummary(c) {
  const label = TYPES[c.type] ? TYPES[c.type].label : c.type;
  if (c.name && c.name !== label) return c.name;
  const p = c.props || {};
  let d = '';
  switch (c.type) {
    case 'text': d = String(p.text || '').replace(/&#[0-9a-f]{6}|&[0-9a-fk-or]/gi, '').split('\n').map(x => x.trim()).filter(Boolean).join(' / '); break;
    case 'block': case 'item': d = p.name || words(String(p.block || p.tex || '').split('/').pop()); break;
    case 'head': d = p.skinSource === 'username' ? p.username : p.name; break;
    case 'shape': case 'background': case 'particles': d = words(p.kind); break;
    case 'border': d = words(p.style); break;
    default: d = '';
  }
  return d ? label + ': ' + d : label;
}
