import { MOTION_MAP } from '../core/motionmap.js';

export const INTROS = [
  ['none', 'None'], ['fade', 'Fade'],
  ['slideLeft', 'Slide from right'], ['slideRight', 'Slide from left'], ['slideUp', 'Slide from below'], ['slideDown', 'Slide from above'],
  ['zoom', 'Zoom'], ['pop', 'Pop'], ['shrink', 'Shrink from big'], ['drop', 'Drop in'], ['flip', 'Flip'], ['spin', 'Spin'],
  ['wipeRight', 'Wipe right'], ['wipeLeft', 'Wipe left'], ['wipeDown', 'Wipe down'], ['wipeUp', 'Wipe up'], ['iris', 'Circle reveal'],
  ['blur', 'Blur'], ['glitch', 'Glitch'], ['typewriter', 'Typewriter (text)'], ['scramble', 'Scramble (text)'],
  ['charsUp', 'Letters rise (text)'], ['charsPop', 'Letters pop (text)'], ['countUp', 'Count up (numbers)'],
];

const V1_MOTIONS = [
  ['float', 'Float', { amp: 3, cycles: 2 }],
  ['sway', 'Sway', { amp: 6, cycles: 2 }],
  ['pulse', 'Pulse', { amp: 0.06, cycles: 2 }],
  ['spin', 'Spin', { cycles: 1 }],
  ['turn', '3D turn', { cycles: 1 }],
  ['rock', '3D rock', { amp: 25, cycles: 1 }],
  ['drift', 'Drift sideways', { amp: 6, cycles: 1 }],
  ['orbit', 'Orbit', { amp: 4, cycles: 1 }],
  ['shake', 'Shake', { amp: 1.5, cycles: 12 }],
  ['blink', 'Blink', { amp: 0.6, cycles: 2 }],
  ['hue', 'Hue cycle', { cycles: 1 }],
  ['heartbeat', 'Heartbeat', { amp: 0.1, cycles: 2 }],
  ['wave', 'Wavy letters (text)', { amp: 2, cycles: 2 }],
  ['jump', 'Jumping letters (text)', { amp: 3, cycles: 1 }],
  ['rainbow', 'Rainbow letters (text)', { cycles: 1 }],
  ['walk', 'Walk (player)', { amp: 30, cycles: 2 }],
  ['wave_arm', 'Wave hand (player)', { amp: 1, cycles: 2 }],
];

export const MOTIONS = V1_MOTIONS.map(([id, label, defaults]) => [MOTION_MAP[id] || id, label, defaults]);

export const CLIP_TRANSITIONS = [
  ['crossfade', 'Crossfade'], ['push', 'Push'], ['zoomThrough', 'Zoom through'], ['glitchCut', 'Glitch cut'], ['flash', 'Flash'],
  ['wipe', 'Wipe'], ['spinSwap', 'Spin swap'], ['flipSwap', 'Flip swap'], ['pixelate', 'Pixelate'], ['dissolve', 'Dissolve'],
];
