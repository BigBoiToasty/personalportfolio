/**
 * The ink-brush toolkit shared by the pond floor and the name's brush
 * stroke: seeded value noise, and Shan Shui's brush (a polyline thickened
 * into a tapered polygon whose width wobbles with noise).
 */
export type Pt = [number, number];

export const INK = "36,43,59"; // --color-mizu-cap #242b3b

const SEED = Math.floor(Math.random() * 1e6); // a new painting every visit

function hash(x: number, y: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + SEED * 1013;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** 2D value noise in [0, 1). */
export function noise(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Four octaves of noise, normalised back to [0, 1). Each octave is rotated
 * ~37° so the value-noise grid never lines up into visible squares. */
export function fbm(x: number, y: number) {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < 4; i++) {
    sum += amp * noise(x, y);
    [x, y] = [(0.8 * x - 0.6 * y) * 2, (0.6 * x + 0.8 * y) * 2];
    amp *= 0.5;
  }
  return sum / 0.9375;
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
/** The first `p` of a stroke: the brush is still travelling along it. */
export const upTo = (pts: Pt[], p: number) => pts.slice(0, Math.max(0, Math.ceil(pts.length * clamp01(p))));

export function fillPath(ctx: CanvasRenderingContext2D, pts: Pt[], alpha: number) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = `rgba(${INK},${alpha})`;
  ctx.fill();
}

/** Shan Shui's brush: a polyline thickened into a polygon, tapered at both
 * ends, its width wobbling with noise so it reads as ink, not vector. */
export function brush(ctx: CanvasRenderingContext2D, pts: Pt[], width: number, alpha: number, off: number) {
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    const [x0, y0] = pts[Math.max(i - 1, 0)];
    const [x1, y1] = pts[Math.min(i + 1, pts.length - 1)];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const t = i / (pts.length - 1);
    const w = width * Math.sqrt(Math.sin(Math.PI * t)) * (0.4 + 1.2 * noise(i * 0.35 + off, off));
    left.push([x - ((y1 - y0) / len) * w, y + ((x1 - x0) / len) * w]);
    right.push([x + ((y1 - y0) / len) * w, y - ((x1 - x0) / len) * w]);
  }
  if (pts.length > 1) fillPath(ctx, [...left, ...right.reverse()], alpha);
}
