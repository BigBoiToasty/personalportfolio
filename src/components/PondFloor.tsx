import { useEffect, useRef } from "react";
import { usePondCtx } from "../pond/PondContext";
import { RIPPLE_VISUAL_MS } from "../pond/constants";
import type { Ripple } from "../pond/types";
import { useReducedMotion } from "../pond/useReducedMotion";
import { brush, clamp01, easeOut, fbm, fillPath, noise, upTo, type Pt } from "./ink";

/**
 * The pond floor, borrowed from Shan Shui's math: fbm value noise shades the
 * case water into deeper and shallower patches, and ink-wash rocks + reeds sit
 * at two corners, drawn the Shan Shui way — layered translucent washes, then
 * tapered brush strokes whose width wobbles with noise. The depth is painted
 * once per resize. The ink paints itself in on load (washes bleed, then the
 * brush lays its strokes); after that the rocks are kept as a finished picture
 * and only the reeds, which sway, are redrawn. Every ripple ring erases
 * the ink it sweeps over (a coarse "wash field" used as an eraser), and the
 * ink drifts back a few seconds later; wash a corner almost entirely away and
 * a brand-new composition is painted there. Each visit composes its own
 * paintings in a random diagonal pair of corners. Reduced motion gets the
 * finished painting, still.
 * The centre is kept slightly *lighter* so navy text on it gains contrast.
 */
const BASE = [95, 120, 147]; // --color-mizu-abyss #5f7893
const DEPTH_RES = 4; // depth canvas is 1/4 size; CSS upscaling smooths it

function paintDepth(canvas: HTMLCanvasElement, w: number, h: number) {
  const cw = Math.ceil(w / DEPTH_RES);
  const ch = Math.ceil(h / DEPTH_RES);
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(cw, ch);
  for (let py = 0; py < ch; py++) {
    for (let px = 0; px < cw; px++) {
      // noise scale in screen px, so the patches are the same size on any screen
      const n = fbm((px * DEPTH_RES) / 380, (py * DEPTH_RES) / 380) - 0.5;
      const r = Math.min(1, Math.hypot(px / cw - 0.5, py / ch - 0.5) * 1.6); // 0 centre → 1 corners
      // centre: a touch lighter, calm; edges: deeper, more varied
      const shade = 1 + 0.035 - 0.1 * r * r + n * (0.05 + 0.1 * r);
      const i = (py * cw + px) * 4;
      img.data[i] = BASE[0] * shade;
      img.data[i + 1] = BASE[1] * shade;
      img.data[i + 2] = BASE[2] * shade;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** `t` is seconds since load (drives the refraction); `local` is seconds
 * since this rock started painting (drives the intro). */
function rock(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, off: number, t: number, local: number) {
  const N = 64;
  if (local <= 0) return;
  // the heavy side: roughly lower-right, varied per rock. The outline is
  // pressed flatter there, the wash pools there, and the darkest strokes go
  // there, so the rock has weight instead of reading as a round blob
  const heavy = Math.PI / 4 + (noise(off, 1.7) - 0.5) * 1.4;
  // outline: noise sampled on a circle, so the shape closes seamlessly; the
  // drifting refraction term is the surface moving over the rock
  const at = (a: number, k = 1, wobble = 0): Pt => {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const press = 1 - 0.22 * Math.max(0, Math.cos(a - heavy)) ** 4;
    const r =
      R * k * press * (0.7 + 0.55 * fbm(ca * 1.3 + off, sa * 1.3 + off)) +
      R * wobble * (noise(ca * 2 + off * 7 + k * 31, sa * 2) - 0.5) +
      R * 0.025 * (noise(ca * 1.5 + t * 0.22 + off, sa * 1.5 - t * 0.17) - 0.5);
    return [cx + ca * r, cy + sa * r * 0.8];
  };
  const ring = (k: number) => Array.from({ length: N }, (_, i) => at((i / N) * Math.PI * 2, k, 0.35));
  const arc = (from: number, span: number, k = 1, n = 28) => Array.from({ length: n }, (_, i) => at(from + (i / (n - 1)) * span, k));
  const [hx, hy] = [Math.cos(heavy), Math.sin(heavy)];

  // wash: shrinking translucent layers drifting toward the heavy side, so the
  // ink pools there; on load it bleeds outward from the centre
  const bleed = easeOut(local / 1.6);
  for (let k = 0; k < 10; k++) {
    const s = (1 - k * 0.08) * (0.7 + 0.3 * bleed);
    const d = (1 - s) * R * 0.3;
    fillPath(ctx, ring(s).map(([x, y]) => [x + hx * d, y + hy * d]), 0.035 * bleed);
  }
  // two small deep pools on the heavy side: the darkest wash
  for (const k of [0.42, 0.28]) {
    const d = R * (0.75 - k);
    fillPath(ctx, ring(k).map(([x, y]) => [x + hx * d, y + hy * d]), 0.06 * bleed);
  }
  // outline: four strokes of varied length with the brush lifted between,
  // laid down one after another
  let a = off;
  for (let j = 0; j < 4; j++) {
    const span = 1.15 + 0.8 * noise(j * 3.1, off);
    brush(ctx, upTo(arc(a, span), easeOut((local - 0.4 - j * 0.28) / 0.6)), R * 0.032, 0.38, off + j * 10);
    a += span + 0.12 + 0.3 * noise(j * 5.7, off + 3);
  }
  // the accent: one heavy, near-opaque stroke along the heavy side, the
  // darkest note in the painting
  brush(ctx, upTo(arc(heavy - 0.7, 1.4), easeOut((local - 1.3) / 0.5)), R * 0.075, 0.72, off + 50);
  // dry brush: thin broken streaks just inside the heavy side
  for (let j = 0; j < 4; j++) {
    const pts = arc(heavy - 0.5 + j * 0.06, 0.95, 0.9 - j * 0.03, 24);
    const p = clamp01((local - 1.6 - j * 0.1) / 0.4);
    for (let seg = 0; seg < 3; seg++) {
      if (noise(j * 7 + seg, off) < 0.35) continue; // the brush skipping
      brush(ctx, upTo(pts.slice(seg * 8, seg * 8 + 7), p), R * 0.012, 0.35, off + j * 4 + seg);
    }
  }
  // cun: short texture strokes following the contour, dabbed in last, each a
  // different strength
  for (let j = 0; j < 7; j++) {
    const k = 0.45 + 0.4 * noise(j, off);
    brush(ctx, upTo(arc(off * 3 + j * 1.9, 0.54, k, 10), (local - 1.8 - j * 0.12) / 0.3), R * 0.02, 0.14 + 0.24 * noise(j, off + 9), off + j * 3);
  }
}

/** A reed blade growing from (x, y) at the pond edge into the water (`dir`
 * -1 = up from the bottom edge, 1 = down from the top) and bending over; it
 * grows in, then sways with two out-of-phase swells so it never ticks. */
function reed(ctx: CanvasRenderingContext2D, x: number, y: number, dir: number, len: number, lean: number, off: number, t: number, local: number, alpha: number) {
  const grow = easeOut(local / 1.3);
  if (grow <= 0) return;
  const sway = lean + 0.06 * Math.sin(t * 0.55 + off * 2.1) + 0.03 * Math.sin(t * 1.2 + off * 5.3);
  const pts = Array.from({ length: 20 }, (_, i): Pt => {
    const u = i / 19;
    return [x + sway * len * u * u, y + dir * (len * u - len * 0.25 * u * u * u)];
  });
  brush(ctx, upTo(pts, grow), len * 0.018, alpha, off);
}

/** mulberry32: a tiny seeded RNG, so a composition survives resizes. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

type Corner = "tl" | "tr" | "bl" | "br";

interface InkItem {
  kind: "rock" | "reed";
  x: number; // rock: centre; reed: root
  y: number;
  dir: number; // reed only: -1 grows up, 1 grows down
  size: number; // rock: radius; reed: length
  lean: number;
  off: number; // noise seed
  delay: number; // intro stagger within the cluster, seconds
  alpha: number; // reed only: ink strength, one reed per cluster is the dark one
}

interface Cluster {
  corner: Corner;
  major: boolean; // the bigger of the two
  seed: number;
  start: number; // t when this painting began (or will begin)
  items: InkItem[];
  box: [number, number, number, number]; // field cells: x0, y0, x1, y1
  cells: number[]; // field cells that have ink, for the "fully washed" check
  still: HTMLCanvasElement | null; // its finished rocks, painted once (they're the expensive part)
  fading: { items: InkItem[]; box: Cluster["box"]; still: Cluster["still"]; at: number } | null; // the old painting, fading out under the new one
}

/** A fresh composition hugging one corner: a main rock, a few smaller ones
 * strung along an edge, and (usually) reeds. Corners are the only places the
 * ink can't collide with the name, the subtitle or the dock. */
function compose(corner: Corner, major: boolean, seed: number, w: number, h: number): InkItem[] {
  const r = rng(seed);
  const between = (a: number, b: number) => a + (b - a) * r();
  const s = Math.min(w, h);
  const sx = corner[1] === "l" ? 1 : -1;
  const sy = corner[0] === "t" ? 1 : -1;
  // a bottom corner the dock reaches across (phones, tablets) keeps its ink
  // in the strip below the dock: nothing taller than the room it has
  const reach = sy < 0 && w / 2 - DOCK_HALF_W < s * 0.55 ? Math.max(40, dockBottom(w, h) - DOCK_GAP) : Infinity;
  // (dx, dy) in units of s, measured inward from the corner
  const at = (dx: number, dy: number): Pt => [(sx > 0 ? 0 : w) + sx * dx * s, (sy > 0 ? 0 : h) + sy * dy * s];
  const items: InkItem[] = [];
  const rock = (dx: number, dy: number, size: number, delay: number) => {
    const [x, y] = at(dx, dy);
    items.push({ kind: "rock", x, y, dir: 0, size: Math.min(size * s, reach * 0.45), lean: 0, off: r() * 1000, delay, alpha: 0 });
  };

  const reeds = major || r() < 0.4 ? Math.floor(between(2, 5)) : 0;
  const reedFrom = between(0.08, 0.16);
  const dark = Math.floor(r() * reeds); // one reed carries the strong ink
  for (let i = 0; i < reeds; i++) {
    const [x, y] = at(reedFrom + i * between(0.03, 0.07), -0.005);
    const size = Math.min(s * between(0.25, 0.5) * (major ? 1 : 0.75), reach * 0.95);
    items.push({ kind: "reed", x, y, dir: sy, size, lean: sx * between(0.1, 0.5), off: r() * 1000, delay: between(1.3, 1.8), alpha: i === dark ? 0.55 : between(0.26, 0.36) });
  }
  rock(between(0, 0.07), between(0, reach < Infinity ? 0.02 : 0.06), major ? between(0.13, 0.19) : between(0.1, 0.15), 0);
  // the rest trail off along one edge or the other (along the bottom when
  // the dock caps how far up it can go)
  const alongX = reach < Infinity || r() < 0.5;
  const extra = Math.floor(between(1, major ? 4 : 3));
  for (let i = 0; i < extra; i++) {
    const d = 0.18 + i * between(0.08, 0.13);
    const side = between(-0.02, 0.05);
    rock(alongX ? d : side, alongX ? side : d, between(0.045, 0.1) * (1 - i * 0.15), 0.3 + i * 0.25);
  }
  return items;
}

// where the dock floats on the home screen (a pill about 320px wide), so a
// bottom painting can keep clear of it: its bottom edge, px up from the bottom.
// Mirrors the home `bottom-[…]` classes in Dock.tsx
const dockBottom = (w: number, h: number) => Math.max(12, Math.min(h * 0.2, h / 2 - (w < 640 ? 250 : 210)));
const DOCK_HALF_W = 170; // half its width, px, with a little margin
const DOCK_GAP = 14; // px of clear water between the ink and the dock

// the wash field: a coarse grid of how washed each spot is. Ripple rings
// stamp it as they sweep past, it drains back to 0, and it's drawn over the
// ink as an eraser (upscaled, so its edges come out soft)
const CELL = 8; // px per field cell
const DRAIN = 0.35; // field units per second
const STAMP = { small: 1.2, normal: 1.7, big: 1.7 } as const; // above 1 = held fully washed for a while
const RING_SCALE = { small: 0.55, normal: 1, big: 1.3 } as const; // FishLayer's RIPPLE_SCALE
const RESET_AT = 0.9; // this much of a cluster washed ⇒ it's gone; paint a new one
const NEW_DELAY = 1.5; // seconds of clean water before the new painting starts
const OLD_FADE = 1.2; // what's left of the old painting fades out over this long (< NEW_DELAY)
const CLOUD_FADE = 1.5; // suspended ink fades fully out over its last seconds before being cleared

// washed-off ink isn't deleted: it's lifted into a low-res "suspended ink"
// layer that the wave carries outward and that diffuses as it fades, like
// ink lifting off stone into water; a faint stain stays where it was
const CLOUD = 4; // px per suspended-ink pixel; low res is what makes it diffuse
const CLOUD_LIFE = 1.3; // seconds for the suspended ink to fade to ~37%
const CLOUD_IDLE = 5; // seconds after the last lift before the layer is cleared outright
const PUSH = 0.6; // how fast the wave carries it outward (scale per second)
const CURL = 0.25; // a slight swirl as it goes, radians per second
const STAIN = 0; // how much of washed ink stays behind as a stain (0 = washes clean)
const CLOUD_LAYERS = 4; // independent bodies of suspended ink at once
const MERGE_PX = 120; // ripples closer together than this carry the same ink

/** One body of suspended ink, spreading from a centre that never moves once
 * set, so ink already in the water can't jump when another ripple arrives. */
interface InkCloud {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tmp: HTMLCanvasElement;
  tmpCtx: CanvasRenderingContext2D;
  fresh: Float32Array; // ink each field cell lost to this layer this frame
  freshAny: boolean;
  ripples: Set<number>; // the ripple ids feeding it
  x: number; // the centre it spreads from, in cloud px
  y: number;
  at: number; // t of its latest push
  curl: number;
  lastLiftAt: number;
  clear: boolean;
}

function makeCloud(): InkCloud {
  const canvas = document.createElement("canvas");
  const tmp = document.createElement("canvas");
  return {
    canvas,
    ctx: canvas.getContext("2d")!,
    tmp,
    tmpCtx: tmp.getContext("2d")!,
    fresh: new Float32Array(0),
    freshAny: false,
    ripples: new Set(),
    x: 0,
    y: 0,
    at: -99,
    curl: 0,
    lastLiftAt: -99,
    clear: true,
  };
}

/** A ripple ring's radius, matching the CSS: 480px across by RIPPLE_VISUAL_MS,
 * fast then crawling. */
function ringRadius(r: Ripple, now: number) {
  const x = clamp01((now - r.t) / RIPPLE_VISUAL_MS);
  return 240 * RING_SCALE[r.size] * (1 - (1 - x) ** 2.5);
}

function drawCluster(ctx: CanvasRenderingContext2D, c: Cluster, t: number) {
  const local = t - c.start;
  if (c.still) {
    const [x0, y0, x1, y1] = c.box;
    ctx.drawImage(c.still, x0 * CELL, y0 * CELL, (x1 - x0 + 1) * CELL, (y1 - y0 + 1) * CELL);
  }
  for (const it of c.items) {
    if (it.kind === "rock" && c.still) continue;
    if (it.kind === "rock") rock(ctx, it.x, it.y, it.size, it.off, t, local - it.delay);
    else reed(ctx, it.x, it.y, it.dir, it.size, it.lean, it.off, t, local - it.delay, it.alpha);
  }
}

const FRAME_MS = 1000 / 30; // the ink drifts slowly; 30fps is plenty and halves the cost
const CALM_MS = 1000 / 15; // nothing but reeds swaying a few px a second: half that again
const INTRO = 4; // seconds until a cluster's last stroke is down (rock() and reed() plus their delays)
const SETTLED = 60; // any t past the intro: the finished painting

export default function PondFloor() {
  const depthRef = useRef<HTMLCanvasElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  const { ripples } = usePondCtx();
  const ripplesRef = useRef(ripples);
  useEffect(() => {
    ripplesRef.current = ripples;
  }, [ripples]);

  useEffect(() => {
    const depth = depthRef.current!;
    const ink = inkRef.current!;
    const ctx = ink.getContext("2d")!;
    const mask = document.createElement("canvas");
    const maskCtx = mask.getContext("2d")!;
    let w = 0;
    let h = 0;
    let fw = 0;
    let fh = 0;
    let field = new Float32Array(0);
    let maskData = maskCtx.createImageData(1, 1);
    // suspended ink: `lift` cuts washed ink out of the painting, and each
    // nearby group of ripples carries its share in its own layer
    const liftMask = document.createElement("canvas");
    const liftMaskCtx = liftMask.getContext("2d")!;
    let liftData = liftMaskCtx.createImageData(1, 1);
    const lift = document.createElement("canvas");
    const liftCtx = lift.getContext("2d")!;
    const clouds = Array.from({ length: CLOUD_LAYERS }, makeCloud);
    let raf = 0;
    let last = 0;
    let needFull = true;
    let washed = false; // any ink currently washed away? (if not, there's nothing to drain or erase)
    const t0 = performance.now();
    const ringPrev = new Map<number, number>(); // ripple id → radius last frame

    // a random diagonal pair of corners; the bottom one is the bigger cluster
    const corners: Corner[] = Math.random() < 0.5 ? ["bl", "tr"] : ["br", "tl"];
    const clusters: Cluster[] = corners.map((corner) => ({
      corner,
      major: corner[0] === "b",
      seed: (Math.random() * 2 ** 32) | 0,
      start: 0,
      items: [],
      box: [0, 0, 0, 0],
      cells: [],
      still: null,
      fading: null,
    }));

    /** (Re)build a cluster's items, its field box and its inked cells. */
    const build = (c: Cluster) => {
      c.still = null;
      c.items = compose(c.corner, c.major, c.seed, w, h);
      // inked cells: paint the finished cluster small, keep the cells with ink
      const probe = document.createElement("canvas");
      probe.width = fw;
      probe.height = fh;
      const p = probe.getContext("2d")!;
      p.scale(1 / CELL, 1 / CELL);
      drawCluster(p, { ...c, start: -60 }, 60);
      const px = p.getImageData(0, 0, fw, fh).data;
      c.cells = [];
      let [x0, y0, x1, y1] = [fw, fh, 0, 0];
      for (let i = 0; i < fw * fh; i++) {
        if (px[i * 4 + 3] < 24) continue;
        c.cells.push(i);
        const x = i % fw;
        const y = (i / fw) | 0;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      // pad the box so the soft eraser edge and the reed sway stay inside it
      // (it's also the only area redrawn while the water is calm)
      c.box = [Math.max(0, x0 - 8), Math.max(0, y0 - 8), Math.min(fw - 1, x1 + 8), Math.min(fh - 1, y1 + 8)];
    };

    /** Keep a finished cluster's rocks as a picture, at full resolution. */
    const keep = (c: Cluster) => {
      const [x0, y0, x1, y1] = c.box;
      const dpr = window.devicePixelRatio || 1;
      const still = document.createElement("canvas");
      still.width = Math.round((x1 - x0 + 1) * CELL * dpr);
      still.height = Math.round((y1 - y0 + 1) * CELL * dpr);
      const s = still.getContext("2d")!;
      s.scale(dpr, dpr);
      s.translate(-x0 * CELL, -y0 * CELL);
      drawCluster(s, { ...c, items: c.items.filter((it) => it.kind === "rock"), start: -SETTLED }, 0);
      c.still = still;
    };

    /** The layer a ripple's washed ink goes into: its own if it has one; else
     * a layer close by (which it pushes again); else a free one, centred on
     * it; else, all busy, the nearest. Centres never move, so nothing jumps. */
    const cloudFor = (id: number, px: number, py: number, t: number) => {
      let c = clouds.find((k) => k.ripples.has(id));
      if (!c) {
        const x = px / CLOUD;
        const y = py / CLOUD;
        const dist = (k: InkCloud) => Math.hypot(k.x - x, k.y - y);
        const nearest = clouds.filter((k) => !k.clear).sort((a, b) => dist(a) - dist(b))[0];
        c = nearest && dist(nearest) < MERGE_PX / CLOUD ? nearest : (clouds.find((k) => k.clear) ?? nearest);
        if (c.clear) Object.assign(c, { x, y, curl: (Math.random() < 0.5 ? -1 : 1) * CURL, clear: false });
        c.ripples.add(id);
        c.at = t;
        c.lastLiftAt = t;
      }
      return c;
    };

    /** Raise a field cell to `to`, lifting whatever ink that newly hides into
     * the water (`cl` is fetched only if there's actually ink to lift). */
    const wash = (i: number, to: number, cl: () => InkCloud) => {
      const from = field[i];
      if (to <= from) return;
      const lifted = Math.min(1, to) - Math.min(1, from);
      if (lifted > 0) {
        const k = cl();
        k.fresh[i] = Math.min(1, k.fresh[i] + lifted);
        k.freshAny = true;
      }
      field[i] = to;
      washed = true;
    };


    const update = (t: number, dt: number, now: number) => {
      const live = ripplesRef.current.filter((r) => r.pond === "home");
      const draining = washed;
      washed = false;
      for (const c of clusters) {
        const [x0, y0, x1, y1] = c.box;
        if (!c.still && t - c.start > INTRO) keep(c);
        for (let y = y0; draining && y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const i = y * fw + x;
            if (field[i] > 0) field[i] = Math.max(0, field[i] - DRAIN * dt);
            if (field[i] > 0) washed = true;
          }
        }
        // each ring stamps the band it swept since last frame
        for (const r of live) {
          const outer = ringRadius(r, now) / CELL;
          const inner = (ringPrev.get(r.id) ?? 0) / CELL - 1.5;
          const cx = r.x / CELL;
          const cy = r.y / CELL;
          const bx0 = Math.max(x0, Math.floor(cx - outer));
          const bx1 = Math.min(x1, Math.ceil(cx + outer));
          const by0 = Math.max(y0, Math.floor(cy - outer));
          const by1 = Math.min(y1, Math.ceil(cy + outer));
          let cl: InkCloud | null = null;
          for (let y = by0; y <= by1; y++) {
            for (let x = bx0; x <= bx1; x++) {
              const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
              if (d < inner || d > outer) continue;
              const i = y * fw + x;
              // whatever was still visible here gets lifted into the water
              wash(i, STAMP[r.size], () => (cl ??= cloudFor(r.id, r.x, r.y, t)));
            }
          }
        }
        // washed (almost) entirely away: a new painting, after a moment of clean water
        if (t >= c.start && c.cells.length) {
          let gone = 0;
          for (const i of c.cells) if (field[i] >= 1) gone++;
          if (gone / c.cells.length >= RESET_AT) {
            // keep the old painting (still under the wash) to fade out, so
            // nothing vanishes in one frame; the water is wiped only once the
            // new painting starts, by which time the old one is gone
            c.fading = { items: c.items, box: c.box, still: c.still, at: t };
            c.seed = (Math.random() * 2 ** 32) | 0;
            c.start = t + NEW_DELAY;
            build(c);
          }
        }
        if (c.fading && t >= c.start) {
          const d = maskData.data;
          for (const [bx0, by0, bx1, by1] of [c.fading.box, c.box]) {
            for (let y = by0; y <= by1; y++) {
              field.fill(0, y * fw + bx0, y * fw + bx1 + 1);
              for (let x = bx0; x <= bx1; x++) d[(y * fw + x) * 4 + 3] = 0;
            }
          }
          c.fading = null;
          needFull = true; // the old box stops being redrawn: clear it once
        }
      }
      for (const r of live) ringPrev.set(r.id, ringRadius(r, now));
      for (const id of ringPrev.keys()) if (!live.some((r) => r.id === id)) ringPrev.delete(id);
    };

    // while no washed-off ink is drifting (nearly always), only the two
    // paintings' boxes are cleared and repainted, not the whole screen; any
    // frame with drifting ink, and the one after it, redraws everything
    const draw = (t: number, dt: number) => {
      const drifting = clouds.some((k) => !k.clear);
      const full = drifting || needFull;
      needFull = drifting;
      ctx.save();
      if (!full) {
        ctx.beginPath();
        for (const c of clusters) {
          for (const b of [c.box, c.fading?.box]) if (b) ctx.rect(b[0] * CELL, b[1] * CELL, (b[2] - b[0] + 1) * CELL, (b[3] - b[1] + 1) * CELL);
        }
        ctx.clip();
      }
      paint(t, dt);
      ctx.restore();
    };

    const paint = (t: number, dt: number) => {
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, w, h);
      for (const c of clusters) {
        if (c.fading) {
          ctx.globalAlpha = 1 - clamp01((t - c.fading.at) / OLD_FADE);
          drawCluster(ctx, { ...c, items: c.fading.items, box: c.fading.box, still: c.fading.still, start: -60 }, t);
          ctx.globalAlpha = 1;
        }
        drawCluster(ctx, c, t);
      }
      if (reducedMotion) return;

      // lift: cut out the ink the rings just washed off (before it's erased
      // below) and drop it into the water
      for (const k of clouds) {
        if (!k.freshAny) continue;
        const ld = liftData.data;
        for (const c of clusters) {
          const [x0, y0, x1, y1] = c.box;
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              const i = y * fw + x;
              ld[i * 4 + 3] = k.fresh[i] * 255;
              k.fresh[i] = 0;
            }
          }
        }
        liftMaskCtx.putImageData(liftData, 0, 0);
        liftCtx.globalCompositeOperation = "copy";
        liftCtx.drawImage(ink, 0, 0, lift.width, lift.height);
        liftCtx.globalCompositeOperation = "destination-in";
        liftCtx.drawImage(liftMask, 0, 0, lift.width, lift.height);
        k.ctx.drawImage(lift, 0, 0);
        k.freshAny = false;
        k.lastLiftAt = t;
      }

      // the eraser: field → mask alpha, only inside the cluster boxes; never
      // quite all the way, so a faint stain stays until the ink flows back
      if (washed) {
        const d = maskData.data;
        for (const c of clusters) {
          const [x0, y0, x1, y1] = c.box;
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              const i = y * fw + x;
              d[i * 4 + 3] = Math.min(1, field[i]) * (1 - STAIN) * 255;
            }
          }
        }
        maskCtx.putImageData(maskData, 0, 0);
        ctx.globalCompositeOperation = "destination-out";
        ctx.drawImage(mask, 0, 0, fw * CELL, fh * CELL);
        ctx.globalCompositeOperation = "source-over";
      }

      // the suspended ink: the wave carries it outward from its centre with a
      // slight curl, easing off as the wave spends itself; each low-res
      // redraw softens it a little more (that's the diffusion) while it fades
      for (const k of clouds) {
        if (k.clear) continue;
        if (t - k.lastLiftAt > CLOUD_IDLE) {
          k.ctx.clearRect(0, 0, k.canvas.width, k.canvas.height);
          k.clear = true;
          k.ripples.clear();
          continue;
        }
        const ease = Math.exp(-(t - k.at) * 1.2);
        const s = 1 + PUSH * dt * ease;
        k.tmpCtx.globalCompositeOperation = "copy";
        k.tmpCtx.drawImage(k.canvas, 0, 0);
        k.ctx.save();
        k.ctx.globalCompositeOperation = "copy";
        k.ctx.globalAlpha = Math.exp(-dt / CLOUD_LIFE);
        k.ctx.translate(k.x, k.y);
        k.ctx.rotate(k.curl * dt * ease);
        k.ctx.scale(s, s);
        k.ctx.translate(-k.x, -k.y);
        k.ctx.drawImage(k.tmp, 0, 0);
        k.ctx.restore();
        // the per-frame fade stalls on faint ink (8-bit alpha rounds back up),
        // so over its last CLOUD_FADE seconds the layer is faded out as a
        // whole, reaching 0 exactly when it's cleared: no leftover haze popping off
        ctx.globalAlpha = clamp01((CLOUD_IDLE - (t - k.lastLiftAt)) / CLOUD_FADE);
        ctx.drawImage(k.canvas, 0, 0, k.canvas.width * CLOUD, k.canvas.height * CLOUD);
        ctx.globalAlpha = 1;
      }
    };

    const resize = () => {
      w = depth.clientWidth;
      h = depth.clientHeight;
      paintDepth(depth, w, h);
      const dpr = window.devicePixelRatio || 1;
      ink.width = Math.round(w * dpr);
      ink.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fw = Math.ceil(w / CELL);
      fh = Math.ceil(h / CELL);
      field = new Float32Array(fw * fh);
      mask.width = fw;
      mask.height = fh;
      maskData = maskCtx.createImageData(fw, fh);
      liftMask.width = fw;
      liftMask.height = fh;
      liftData = liftMaskCtx.createImageData(fw, fh);
      // canvases reset (and so clear) whenever they're resized
      const cw = Math.ceil(w / CLOUD);
      const ch = Math.ceil(h / CLOUD);
      lift.width = cw;
      lift.height = ch;
      for (const k of clouds) {
        k.canvas.width = k.tmp.width = cw;
        k.canvas.height = k.tmp.height = ch;
        k.fresh = new Float32Array(fw * fh);
        k.freshAny = false;
        k.clear = true;
        k.ripples.clear();
      }
      for (const c of clusters) build(c);
      draw(reducedMotion ? SETTLED : (performance.now() - t0) / 1000, 0);
    };

    // rAF pauses itself in a hidden tab, so the loop costs nothing off-screen
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const calm = !washed && clusters.every((c) => c.still && !c.fading) && clouds.every((k) => k.clear) && !ripplesRef.current.some((r) => r.pond === "home");
      if (now - last < (calm ? CALM_MS : FRAME_MS) - 2) return; // -2: vsync jitter must not cost a whole extra frame
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const t = (now - t0) / 1000;
      update(t, dt, now);
      draw(t, dt);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(depth);
    if (!reducedMotion) raf = requestAnimationFrame(loop);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [reducedMotion]);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <canvas ref={depthRef} className="absolute inset-0 h-full w-full" />
      <canvas ref={inkRef} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
