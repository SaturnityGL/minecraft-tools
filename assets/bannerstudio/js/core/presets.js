export const PRESETS = [
  { id: 'serverlist', group: 'minecraft', label: 'Server list banner', w: 468, h: 60, note: 'The classic size most Minecraft server list sites ask for.' },
  { id: 'leaderboard', group: 'minecraft', label: 'Wide server banner', w: 728, h: 90, note: 'Leaderboard size used by some server lists and forums.' },
  { id: 'discord-banner', group: 'discord', label: 'Discord server banner', w: 960, h: 540, note: 'Shown at the top of your channel list. Animated needs Boost level 3.' },
  { id: 'discord-profile', group: 'discord', label: 'Discord profile banner', w: 680, h: 240, note: 'Animated profile banners need Nitro.' },
  { id: 'discord-splash', group: 'discord', label: 'Discord invite splash', w: 1920, h: 1080, note: 'Background behind your invite link. Discord shows it as a still image.' },
  { id: 'x-header', group: 'social', label: 'X / Twitter header', w: 1500, h: 500, note: 'Profile header. X shows the first frame of a GIF.' },
  { id: 'youtube', group: 'video', label: 'YouTube banner', w: 2048, h: 1152, note: 'Keep text inside the middle 1235x338 safe area.' },
  { id: 'sig', group: 'social', label: 'Forum signature', w: 500, h: 150, note: 'Fits most forum signature limits.' },
  { id: 'twitch', group: 'social', label: 'Twitch panel', w: 320, h: 160, note: 'About section panel.' },
  { id: 'square', group: 'social', label: 'Square post', w: 512, h: 512, note: 'Socials, Discord announcements, store art.' },
  { id: 'icon', group: 'minecraft', label: 'Server icon', w: 64, h: 64, note: 'server-icon.png is 64x64 and must be a still PNG.' },
];

export const FPS = [10, 20, 25, 30, 50];

export const BLENDS = [
  ['source-over', 'Normal'], ['screen', 'Screen'], ['lighter', 'Add (glow)'], ['multiply', 'Multiply'], ['overlay', 'Overlay'],
  ['soft-light', 'Soft light'], ['color-dodge', 'Color dodge'], ['difference', 'Difference'], ['hue', 'Hue'], ['color', 'Color'], ['luminosity', 'Luminosity'],
];
