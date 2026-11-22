const COLOR_STEPS = [256, 128, 64];
const FPS_STEPS = [50, 30, 25, 20, 10];

export function fitPlan(start) {
  const colors = COLOR_STEPS.filter(c => c <= start.colors);
  if (!colors.length) colors.push(start.colors);
  const plan = colors.map(c => ({ fps: start.fps, colors: c }));
  const floor = colors[colors.length - 1];
  for (const fps of FPS_STEPS) if (fps < start.fps) plan.push({ fps, colors: floor });
  return plan;
}

export function estimateGifBytes(w, h, frames, colors) {
  return (w * h * frames * Math.log2(colors)) / 8 * 0.55;
}
