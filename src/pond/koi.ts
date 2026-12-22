/**
 * The koi's shape, and the canvas renderer for the swimming ones. Each fish
 * redraws its own small canvas per frame instead of re-styling a live SVG:
 * ten SVGs with six animated groups each cost most of a frame in style and
 * paint. `FishIcon` (the dock's still koi) draws the same paths as SVG.
 * The box is 44×24, facing right; one unit = one CSS px.
 */
import type { FishSim } from "./types";

export const KOI_PATHS = {
  // flowing fan tail: two soft lobes with rippled edges, and its rays
  tail: "M14 12C11 10.8 9 9 7.5 6.5C6.5 4.8 5 3.2 3 3C1.6 3 1.4 4.4 2.4 5.2C1 5.6 0.6 7 2 7.6C3.4 9 4 10.6 3.6 12C4 13.4 3.4 15 2 16.4C0.6 17 1 18.4 2.4 18.8C1.4 19.6 1.6 21 3 21C5 20.8 6.5 19.2 7.5 17.5C9 15 11 13.2 14 12Z",
  rays: "M12 12C9.5 11.6 7 10.4 4.8 8.2M12 12C9.5 12.4 7 13.6 4.8 15.8",
  // rear body, tapering to a narrow tail root; filled and outlined
  // separately so the joint with the front never draws a seam
  rear: "M25.5 8.1C20.5 8.5 16.5 9.7 13 10.7L13 13.3C16.5 14.3 20.5 15.5 25.5 15.9Z",
  rearLine: "M25.5 8.1C20.5 8.5 16.5 9.7 13 10.7M25.5 15.9C20.5 15.5 16.5 14.3 13 13.3",
  // front body + head: long and slim, open at the back (no seam)
  front: "M43 12C43 9.8 40 8 36 7.6C31 7.2 26 7.6 21.5 8.3L21.5 15.7C26 16.4 31 16.8 36 16.4C40 16 43 14.2 43 12Z",
  frontLine: "M21.5 8.3C26 7.6 31 7.2 36 7.6C40 8 43 9.8 43 12C43 14.2 40 16 36 16.4C31 16.8 26 16.4 21.5 15.7",
  highlight: "M23.5 10C28 9.2 32.5 9 36.5 9.4", // along the back
  // large swept-back pectoral fins with soft rounded tips
  finTop: "M31.5 7.7C31 5.2 29 2.8 25.8 2.3C24.3 2.1 23.9 3.2 25 4.3C26.1 5.4 26.8 6.6 26.9 7.9Z",
  finBottom: "M31.5 16.3C31 18.8 29 21.2 25.8 21.7C24.3 21.9 23.9 20.8 25 19.7C26.1 18.6 26.8 17.4 26.9 16.1Z",
  // long barbels sweeping back past the head
  barbels: "M42.6 10.6C44 9.6 43.6 7.4 41 5.6C39.6 4.6 38 4.2 36.5 4M42.6 13.4C44 14.4 43.6 16.6 41 18.4C39.6 19.4 38 19.8 36.5 20",
};

const LIGHT = "#6e90b0"; // --color-koi-light
const DEEP = "#242b3b"; // --color-koi-deep
const W = 44;
const H = 24;
export const KOI_PAD = 12; // px of room around the box for the tail's sweep and a leap's bend
const SHARP = 1.5; // drawn larger than shown, so it stays crisp when rotated

let paths: Record<keyof typeof KOI_PATHS, Path2D> | null = null;

/** Redraw a fish in its current pose (f.rear / f.tail / f.fin / f.arch, degrees). */
export function drawKoi(f: FishSim) {
  const ctx = f.ctx;
  if (!ctx) return;
  paths ??= Object.fromEntries(Object.entries(KOI_PATHS).map(([k, d]) => [k, new Path2D(d)])) as Record<keyof typeof KOI_PATHS, Path2D>;
  const p = paths;
  const scale = (window.devicePixelRatio || 1) * SHARP;
  const cw = Math.round((W + KOI_PAD * 2) * scale);
  const ch = Math.round((H + KOI_PAD * 2) * scale);
  if (ctx.canvas.width !== cw || ctx.canvas.height !== ch) {
    ctx.canvas.width = cw;
    ctx.canvas.height = ch;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  ctx.setTransform(scale, 0, 0, scale, KOI_PAD * scale, KOI_PAD * scale);
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.strokeStyle = LIGHT;
  const body = f.rare ? DEEP : "#fff";
  const fill = (path: Path2D) => {
    ctx.fillStyle = body;
    ctx.fill(path);
  };
  const line = (path: Path2D, width = 0.8) => {
    ctx.lineWidth = width;
    ctx.stroke(path);
  };
  const turn = (deg: number, x: number, y: number) => {
    ctx.translate(x, y);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.translate(-x, -y);
  };
  const dot = (x: number, y: number, rx: number, ry: number) => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = LIGHT;
    ctx.fill();
  };

  // the back half bends as a whole (leap + swim sway); the tail, hinged on
  // it, lags behind
  ctx.save();
  turn(f.arch + f.rear, 24, 12);
  ctx.save();
  turn(f.tail, 13, 12);
  fill(p.tail);
  line(p.tail);
  line(p.rays, 0.5);
  ctx.restore();
  fill(p.rear);
  line(p.rearLine);
  ctx.restore();

  fill(p.front);
  line(p.frontLine);
  line(p.highlight, 0.5);
  dot(36.3, 12, 2.8, 2.3);
  for (const [fin, deg, y] of [[p.finTop, f.fin, 7.6], [p.finBottom, -f.fin, 16.4]] as const) {
    ctx.save();
    turn(deg, 31, y);
    fill(fin);
    line(fin);
    ctx.restore();
  }
  line(p.barbels, 0.5);
  dot(40.2, 9.9, 0.7, 0.7);
  dot(40.2, 14.1, 0.7, 0.7);
}
