import { useEffect, useRef } from "react";
import { useReducedMotion } from "../pond/useReducedMotion";
import { brush, clamp01, easeOut, noise, upTo, type Pt } from "./ink";

const DELAY = 0.5; // s: starts as the corner ink begins to bleed in
const DURATION = 0.9; // s: one unhurried pass of the brush

/**
 * One sumi brush stroke under the name, painted with the pond's own brush:
 * a long sweep that lifts at the end, plus dry-brush streaks riding it,
 * broken where the brush skipped. It paints itself in once, then stays.
 * Sized in em (it lives inside the h1), so it scales with the name.
 */
export default function InkStroke() {
  const ref = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const t0 = performance.now();
    let raf = 0;

    const draw = () => {
      const w = canvas.clientWidth;
      const box = canvas.clientHeight;
      const h = box / 1.5; // the stroke's own height; the rest is room for its belly, so the edge never clips it
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(box * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(box * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, box);
      const p = reducedMotion ? 1 : easeOut(((performance.now() - t0) / 1000 - DELAY) / DURATION);

      // a slight belly, rising into a lifted flick at the right end
      const pts = Array.from({ length: 48 }, (_, i): Pt => {
        const u = i / 47;
        return [w * (0.03 + 0.94 * u), h * (0.6 + 0.08 * Math.sin(u * Math.PI) - 0.22 * u ** 4)];
      });
      brush(ctx, upTo(pts, p), h * 0.32, 0.55, 3.7);
      for (let j = 0; j < 3; j++) {
        const shift = (j - 1) * h * 0.1;
        const streak = pts.map(([x, y]): Pt => [x, y + shift]);
        for (let k = 0; k < 4; k++) {
          if (noise(j * 5 + k, 2.2) < 0.35) continue; // the brush skipping
          const seg = streak.slice(k * 12, k * 12 + 13);
          brush(ctx, upTo(seg, clamp01((p * 48 - k * 12) / 12)), h * 0.065, 0.32, 9 + j * 4 + k);
        }
      }
      if (p < 1) raf = requestAnimationFrame(draw);
    };

    draw();
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    });
    ro.observe(canvas);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [reducedMotion]);

  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute top-[92%] left-0 h-[0.36em] w-full" />;
}
