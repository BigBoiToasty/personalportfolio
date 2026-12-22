import { useEffect, useRef } from "react";
import { usePondCtx } from "../pond/PondContext";
import { RIPPLE_VISUAL_MS } from "../pond/constants";
import { useReducedMotion } from "../pond/useReducedMotion";
import { brush, clamp01, easeOut, noise, type Pt } from "./ink";

/**
 * The home pond's surface, in two canvases around the fish layer:
 * - Waves (under the koi): scattered ASCII wave marks that sway in place, and
 *   rings of slashes for every ripple: faint ones behind the cursor, a bright
 *   double ring for a click. They're the size of the ripple that washes the
 *   ink, scares the koi and pushes the pads, so what you see is what hits.
 * - LilyPads (over the koi, under the text): pads in the alpha-cap blues with
 *   an ink rim, drawn with the same brush as the rocks. They bob, drift, and
 *   are pushed aside when a ripple's ring sweeps across them, then drift back.
 * Both keep clear of `avoid` (the name, links and dock). Reduced motion gets
 * one still frame of each. Everything here drifts a few px a second, so calm
 * water redraws at CALM_MS and only clicks and pushed pads run faster.
 */

type Box = { left: number; top: number; right: number; bottom: number };
const TAU = Math.PI * 2;
const CALM_MS = 1000 / 15 - 2; // -2: vsync jitter must not cost a whole extra frame
const BUSY_MS = 1000 / 30 - 2;
const RIPPLE_RADIUS = { small: 0.55, normal: 1, big: 1.3 } as const; // × 240px, as FishLayer's ripple
// the CSS ripple's curve, cubic-bezier(0.2, 0.6, 0.35, 1): bursts out, then crawls
const rippleReach = (p: number) => 1 - (1 - clamp01(p)) ** 2.6;

/** The areas the surface keeps away from, in the pond's own px. */
function measure(host: HTMLElement, avoid: () => (HTMLElement | null)[]): Box[] {
  const o = host.getBoundingClientRect();
  return avoid()
    .filter((e): e is HTMLElement => !!e)
    .map((e) => {
      const r = e.getBoundingClientRect();
      return { left: r.left - o.left, top: r.top - o.top, right: r.right - o.left, bottom: r.bottom - o.top };
    });
}
/** Distance from a point to the nearest box (0 inside). */
const away = (boxes: Box[], x: number, y: number) =>
  Math.min(...boxes.map((b) => Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom))), 1e9);

/** Closing the last window slides the dock back up to its home spot: whatever
 * was laid out around it has to look again once it gets there. */
function onDockSettled(fn: () => void) {
  const dock = document.querySelector("[data-dock]");
  const done = (e: Event) => e.target === dock && fn();
  dock?.addEventListener("transitionend", done);
  return () => dock?.removeEventListener("transitionend", done);
}

// ---------------------------------------------------------------- lily pads

interface Pad {
  hx: number; // home: where it drifts back to
  hy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number; // turn
  va: number;
  r: number;
  phase: number;
  bornAt: number; // s after load it surfaces
  sprite: HTMLCanvasElement;
  hit: Set<number>; // ripple ids that have already pushed it
}

const PAD_TONES = [
  ["#8dabc1", "#a3bed0", "#7492ab"],
  ["#86a5bc", "#9cb8cb", "#6e8da6"],
  ["#95b2c7", "#abc5d6", "#7b99b1"],
]; // [fill, vein, shade] — the alpha caps sunk toward the water, so only the dock and Resume read as buttons

function padSprite(r: number, tone: string[], blossom: boolean, seed: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const s = Math.ceil(r * 2 + 24);
  const c = document.createElement("canvas");
  c.width = s * dpr;
  c.height = s * dpr;
  const k = c.getContext("2d")!;
  k.setTransform(dpr, 0, 0, dpr, s / 2 * dpr, s / 2 * dpr);
  const cut = 0.22; // the notch, half-angle
  const edge = (rr: number, n = 90): Pt[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = cut + ((TAU - 2 * cut) * i) / n;
      const wob = 1 + 0.035 * (noise(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6) - 0.5);
      return [Math.cos(a) * rr * wob, Math.sin(a) * rr * wob * 0.92];
    });
  const outline: Pt[] = [[0, 0], ...edge(r)];
  const fill = (pts: Pt[], style: string | CanvasGradient) => {
    k.beginPath();
    pts.forEach(([x, y], i) => (i ? k.lineTo(x, y) : k.moveTo(x, y)));
    k.closePath();
    k.fillStyle = style;
    k.fill();
  };
  // its shadow on the water, then the pad: a lighter middle, a shaded rim
  fill(outline.map(([x, y]): Pt => [x + 3, y + 6]), "rgba(36,43,59,0.22)");
  const g = k.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r);
  g.addColorStop(0, tone[1]);
  g.addColorStop(0.7, tone[0]);
  g.addColorStop(1, tone[2]);
  fill(outline, g);
  // veins: thin ink brush strokes out from the stem
  for (let v = 0; v < 11; v++) {
    const a = cut * 1.6 + ((TAU - 3.2 * cut) * v) / 10;
    const pts: Pt[] = Array.from({ length: 10 }, (_, i) => {
      const t = 0.08 + (i / 9) * 0.8;
      return [Math.cos(a + t * 0.12) * r * t, Math.sin(a + t * 0.12) * r * t * 0.92];
    });
    brush(k, pts, 0.9, 0.16, seed + v * 3.1);
  }
  // the rim: one ink stroke around the edge, like the rocks
  brush(k, edge(r * 0.99, 60), 1.5, 0.45, seed);
  if (blossom) {
    // a small white lotus, the white accent cap, off-centre
    k.save();
    k.translate(-r * 0.15, r * 0.1);
    for (const [n, len, wid, tint] of [
      [8, r * 0.42, r * 0.15, "#dcdbda"],
      [6, r * 0.32, r * 0.13, "#f2f1ef"],
    ] as const) {
      for (let i = 0; i < n; i++) {
        k.save();
        k.rotate((i / n) * TAU + (n === 6 ? 0.3 : 0));
        k.beginPath();
        k.ellipse(len * 0.55, 0, len * 0.55, wid, 0, 0, TAU);
        k.fillStyle = "rgba(36,43,59,0.16)";
        k.translate(1.5, 2.5);
        k.fill();
        k.translate(-1.5, -2.5);
        k.fillStyle = tint;
        k.fill();
        k.restore();
      }
    }
    k.beginPath();
    k.arc(0, 0, r * 0.09, 0, TAU);
    k.fillStyle = "#bbd5e6";
    k.fill();
    k.restore();
  }
  return { c, s };
}

export function LilyPads({ avoid }: { avoid: () => (HTMLElement | null)[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const { ripples } = usePondCtx();
  const ripplesRef = useRef(ripples);
  useEffect(() => {
    ripplesRef.current = ripples;
  }, [ripples]);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    let pads: Pad[] = [];
    let boxes: Box[] = [];
    let W = 0;
    let H = 0;
    let raf = 0;
    let last = 0;
    const t0 = performance.now();
    const rings: { x: number; y: number; t: number; r: number }[] = [];

    const plant = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      boxes = measure(canvas, avoid);
      const scale = Math.min(1, Math.max(0.6, Math.min(W, H) / 900));
      const want = W < 640 ? 4 : 6;
      // pads gather in two or three loose clusters at the edges
      const clusters = W < 640 ? 2 : 3;
      const next: Pad[] = [];
      let tries = 0;
      while (next.length < want && tries++ < 900) {
        const ci = next.length % clusters;
        // phones: the words fill the middle, so the pads gather in the open water above and below
        const cx = W < 640 ? W * (ci ? 0.75 : 0.25) : ci === 0 ? W * 0.12 : ci === 1 ? W * 0.88 : W * (Math.random() < 0.5 ? 0.2 : 0.8);
        const cy = W < 640 ? H * (ci ? 0.92 : 0.1) : ci === 0 ? H * 0.62 : ci === 1 ? H * 0.32 : H * 0.85;
        const r = (22 + Math.random() * 30) * scale;
        const x = cx + (Math.random() - 0.5) * W * (W < 640 ? 0.6 : 0.28);
        const y = cy + (Math.random() - 0.5) * H * 0.34;
        if (x < -r * 0.4 || x > W + r * 0.4 || y < r * 0.5 || y > H - r * 0.3) continue;
        if (away(boxes, x, y) < r + 26) continue;
        if (next.some((p) => Math.hypot(p.hx - x, p.hy - y) < p.r + r + 6)) continue;
        const blossom = next.length === 1 || next.length === 4;
        const { c } = padSprite(r, PAD_TONES[next.length % 3], blossom, next.length * 7.7);
        next.push({ hx: x, hy: y, x, y, vx: 0, vy: 0, a: Math.random() * TAU, va: 0, r, phase: Math.random() * TAU, bornAt: 1.1 + next.length * 0.16, sprite: c, hit: new Set() });
      }
      pads = next;
    };

    const draw = (now: number) => {
      const t = reduced ? 1e4 : (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      // rings from pads surfacing
      for (let i = rings.length - 1; i >= 0; i--) {
        const q = (now - rings[i].t) / 1400;
        if (q > 1) {
          rings.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.ellipse(rings[i].x, rings[i].y, rings[i].r + 70 * easeOut(q), (rings[i].r + 70 * easeOut(q)) * 0.92, 0, 0, TAU);
        ctx.strokeStyle = `rgba(255,255,255,${0.5 * (1 - q)})`;
        ctx.lineWidth = 1.5 * (1 - q) + 0.5;
        ctx.stroke();
      }
      for (const p of pads) {
        const age = t - p.bornAt;
        if (age <= 0) continue;
        if (!p.hit.has(-1)) {
          p.hit.add(-1);
          if (!reduced) rings.push({ x: p.x, y: p.y, t: now, r: p.r * 0.6 });
        }
        // surfacing: rises with a little overshoot, settling its turn
        const q = clamp01(age / 0.9);
        const pop = q >= 1 ? 1 : 1 + 2.6 * (q - 1) ** 3 + 1.6 * (q - 1) ** 2;
        const bob = 1 + 0.015 * Math.sin(t * 1.3 + p.phase);
        const s = p.sprite.width / Math.min(window.devicePixelRatio || 1, 2);
        ctx.save();
        ctx.globalAlpha = clamp01(q * 3);
        ctx.translate(p.x + Math.sin(t * 0.3 + p.phase) * 3, p.y + Math.cos(t * 0.25 + p.phase) * 2);
        ctx.rotate(p.a + Math.sin(t * 0.2 + p.phase) * 0.05 + (1 - q) * 0.8);
        ctx.scale(pop * bob, pop * bob);
        ctx.drawImage(p.sprite, -s / 2, -s / 2, s, s);
        ctx.restore();
      }
    };

    const step = (dt: number, now: number) => {
      for (const r of ripplesRef.current) {
        if (r.pond !== "home") continue;
        const age = now - r.t;
        if (age < 0 || age > RIPPLE_VISUAL_MS) continue;
        const R = 240 * RIPPLE_RADIUS[r.size] * rippleReach(age / RIPPLE_VISUAL_MS);
        for (const p of pads) {
          if (p.hit.has(r.id)) continue;
          const dx = p.x - r.x;
          const dy = p.y - r.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d - p.r > R) continue; // the ring hasn't reached it yet
          p.hit.add(r.id);
          const push = (r.size === "small" ? 26 : r.size === "big" ? 90 : 60) * (1 - age / RIPPLE_VISUAL_MS) * Math.min(1, 90 / p.r);
          p.vx += (dx / d) * push;
          p.vy += (dy / d) * push;
          p.va += (Math.random() - 0.5) * 0.9 * (push / 60);
        }
      }
      for (const p of pads) {
        // a soft spring home, heavy damping: it glides, then drifts back
        p.vx += ((p.hx - p.x) * 0.5 - p.vx * 1.4) * dt;
        p.vy += ((p.hy - p.y) * 0.5 - p.vy * 1.4) * dt;
        p.va -= p.va * 1.2 * dt;
        // never drift over the words: anything closer than its own size is shoved back out
        for (const b of boxes) {
          const cx = Math.max(b.left, Math.min(p.x, b.right));
          const cy = Math.max(b.top, Math.min(p.y, b.bottom));
          // centre already inside the box: head out the nearer side
          const inside = cx === p.x && cy === p.y;
          const dx = inside ? (p.x < (b.left + b.right) / 2 ? -1 : 1) : p.x - cx;
          const dy = inside ? 0 : p.y - cy;
          const d = inside ? 1 : Math.hypot(dx, dy) || 1;
          const gap = p.r + 18 - d;
          if (gap > 0) {
            p.vx += (dx / d) * gap * 14 * dt - p.vx * 2 * dt;
            p.vy += (dy / d) * gap * 14 * dt - p.vy * 2 * dt;
          }
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.a += p.va * dt;
        if (p.hit.size > 40) p.hit = new Set([-1]);
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const surfacing = (now - t0) / 1000 < 1.1 + pads.length * 0.16 + 1;
      const busy = surfacing || rings.length > 0 || pads.some((p) => Math.hypot(p.vx, p.vy) > 2);
      if (now - last < (busy ? BUSY_MS : CALM_MS)) return;
      const dt = Math.min(0.1, (now - (last || now)) / 1000);
      last = now;
      step(dt, now);
      draw(now);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      last = 0;
      if (reduced) draw(performance.now());
      else if (!document.hidden) raf = requestAnimationFrame(loop);
    };

    plant();
    start();
    const ro = new ResizeObserver(() => {
      if (canvas.clientWidth === W && canvas.clientHeight === H) return;
      plant();
      draw(performance.now());
    });
    ro.observe(canvas);
    document.fonts.ready.then(() => {
      if (performance.now() - t0 > 1000) return; // the name's font moved the text before any pad surfaced
      plant();
      draw(performance.now());
    });
    const offDock = onDockSettled(() => {
      if (performance.now() - t0 < 1000) plant(); // nothing has surfaced yet: place them properly
      else boxes = measure(canvas, avoid); // the push-out in step() moves any pad now in the way
    });
    document.addEventListener("visibilitychange", start);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      offDock();
      document.removeEventListener("visibilitychange", start);
    };
  }, [reduced, avoid]);

  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}

// ---------------------------------------------------------------- waves

// Scattered wave marks that sway, and ASCII
// ripple rings on click. Pale tints of --color-mizu-abyss (#5f7893), not white.
const MARKS = ["~", "~~", "-~", "=", "~~~"];
const MARK_AREA = 3400; // one mark per this many px²
const LIT = "rgba(214,228,242,0.30)"; // ~30% of marks
const DIM = "rgba(190,208,228,0.16)";
const RING = [214, 228, 242];
const SWAY_PX = 9;
const RING_ECHO_MS = 350; // a click sends a second ring after the first
const RING_ALPHA = { click: 0.6, normal: 0.34, small: 0.24 }; // the cursor's own wake stays faint
const RING_STEP = 13; // px between ring characters

type Mark = { x: number; y: number; s: string; lit: boolean; phase: number };

/** mulberry32: the same pond on every visit. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** The slash that follows the ring's direction at angle `a`. */
function ringChar(a: number) {
  const t = Math.atan2(Math.cos(a), -Math.sin(a)); // the circle's tangent (screen y points down)
  const k = Math.round(((t % Math.PI) + Math.PI) % Math.PI / (Math.PI / 4)) % 4;
  return ["-", "\\", "|", "/"][k];
}

export function Waves({ avoid }: { avoid: () => (HTMLElement | null)[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const { ripples } = usePondCtx();
  const ripplesRef = useRef(ripples);
  useEffect(() => {
    ripplesRef.current = ripples;
  }, [ripples]);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const host = canvas.parentElement!;
    let marks: Mark[] = [];
    let rings: { x: number; y: number; t: number; reach: number; alpha: number }[] = [];
    let seen = Math.max(-1, ...ripplesRef.current.map((r) => r.id)); // newest ripple already turned into rings
    let clickAt = -1e9;
    let w = 0, h = 0, raf = 0, last = 0;
    const t0 = performance.now();

    const layout = () => {
      const dpr = Math.min(2, devicePixelRatio);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const boxes = measure(canvas, avoid);
      const rnd = seeded(20261221);
      marks = [];
      for (let i = 0; i < (w * h) / MARK_AREA; i++) {
        const m = { x: rnd() * w, y: rnd() * h, s: MARKS[Math.floor(rnd() * MARKS.length)], lit: rnd() < 0.3, phase: rnd() * Math.PI * 2 };
        if (away(boxes, m.x, m.y) < 24 + SWAY_PX) continue; // never under the name and text
        marks.push(m);
      }
    };

    const paint = (now: number) => {
      const fade = reduced ? 1 : clamp01((now - t0) / 1000);
      ctx.clearRect(0, 0, w, h);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "bold 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.globalAlpha = fade;
      for (const m of marks) {
        ctx.fillStyle = m.lit ? LIT : DIM;
        ctx.fillText(m.s, m.x + (reduced ? 0 : Math.sin(now / 2600 + m.phase) * SWAY_PX), m.y);
      }
      ctx.globalAlpha = 1;
      // ripple rings: characters along a circle, growing and fading
      ctx.font = "bold 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      rings = rings.filter((r) => now - r.t < RIPPLE_VISUAL_MS);
      for (const r of rings) {
        const p = (now - r.t) / RIPPLE_VISUAL_MS;
        if (p < 0) continue;
        const R = 6 + r.reach * rippleReach(p);
        const n = Math.max(6, Math.round((TAU * R) / RING_STEP));
        ctx.fillStyle = `rgba(${RING},${r.alpha * (1 - p)})`;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * TAU;
          ctx.fillText(ringChar(a), r.x + Math.cos(a) * R, r.y + Math.sin(a) * R);
        }
      }
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      for (const r of ripplesRef.current) {
        if (r.id <= seen) continue;
        seen = r.id;
        if (r.pond !== "home") continue;
        const click = Math.abs(r.t - clickAt) < 50;
        const ring = { x: r.x, y: r.y, t: r.t, reach: 240 * RIPPLE_RADIUS[r.size], alpha: click ? RING_ALPHA.click : r.size === "small" ? RING_ALPHA.small : RING_ALPHA.normal };
        rings.push(ring);
        if (click) rings.push({ ...ring, t: r.t + RING_ECHO_MS, alpha: ring.alpha * 0.7 });
      }
      if (now - last < (rings.length || now - t0 < 1000 ? BUSY_MS : CALM_MS)) return;
      last = now;
      paint(now);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      if (reduced) paint(performance.now());
      else if (!document.hidden) raf = requestAnimationFrame(loop);
    };
    const onClick = (e: MouseEvent) => {
      if (!(e.target as Element).closest("a, button, input")) clickAt = performance.now(); // clicks on links aren't the water
    };

    layout();
    start();
    const ro = new ResizeObserver(() => {
      layout();
      paint(performance.now());
    });
    ro.observe(canvas);
    document.fonts.ready.then(() => {
      layout(); // the text box moves once the font loads
      paint(performance.now());
    });
    const offDock = onDockSettled(layout);
    host.addEventListener("click", onClick);
    document.addEventListener("visibilitychange", start);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      offDock();
      host.removeEventListener("click", onClick);
      document.removeEventListener("visibilitychange", start);
    };
  }, [reduced, avoid]);

  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
