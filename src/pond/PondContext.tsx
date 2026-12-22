import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Activity, FishSim, Pond, PondId, Ripple } from "./types";
import { buildWalls, selfCheck } from "./walls";
import { rand } from "./vec";
import { makeFishSim, rebuildWalls, setCoil, toContent, toViewport } from "./kinematics";
import { stepSimulation, type TrailState } from "./simulation";
import {
  BITE_COOLDOWN_MAX_MS,
  BITE_COOLDOWN_MIN_MS,
  CATCH_RADIUS,
  CURSOR_FLEE_COOLDOWN_MS,
  CURSOR_FLEE_SPEED,
  FISH_COUNT,
  FISH_COUNT_NARROW,
  FLEE_SURGE,
  HOME_KOI_SCALE,
  JUMP_MIN_MS,
  JUMP_SPREAD_MS,
  MOVE_START_MS,
  RARE_CHANCE,
  RESTART_MIN_MS,
  RESTART_SPREAD_MS,
  HOME_TRAIL_SPACING,
  PANE_TRAIL_SPACING,
  RIPPLE_VISUAL_CAP,
  RIPPLE_VISUAL_MS,
  SCARE_RADIUS,
  TRAIL_MIN_MS,
  TRAIL_MIN_PX,
} from "./constants";

if (import.meta.env.DEV) selfCheck();

interface PondApi {
  fishRef: React.RefObject<FishSim[]>;
  pondIds: PondId[];
  renderTick: number;
  ripples: Ripple[];
  caught: { common: number; rare: number };
  registerPond: (id: PondId, el: HTMLElement, layerEl: HTMLElement, opts: { obstacles: boolean; edges: Pond["edges"] }) => void;
  unregisterPond: (id: PondId) => void;
  refreshWalls: (id: PondId) => void;
  pointerMove: (id: PondId, clientX: number, clientY: number) => void;
  pointerLeave: (id: PondId) => void;
  pointerClick: (id: PondId, clientX: number, clientY: number) => void;
  notifyPopEnd: (fishId: number) => void;
  getPond: (id: PondId) => Pond | undefined;
}

const Ctx = createContext<PondApi | null>(null);

export function usePondCtx() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("usePondCtx must be used inside <PondProvider>");
  return ctx;
}

/**
 * React-facing half of the fish sim: the pond/fish registry, ripple and
 * catch state, and the pointer/lifecycle callbacks components call. The
 * actual per-frame behavior (steering, boids, bites, hops) lives in
 * simulation.ts's `stepSimulation`, called once per animation frame below —
 * this file is just the plumbing around it.
 */
export function PondProvider({ children }: { children: ReactNode }) {
  const pondsRef = useRef(new Map<PondId, Pond>());
  const fishRef = useRef<FishSim[]>([]);
  if (fishRef.current.length === 0) {
    // phones: fewer fish, so a narrow screen's text isn't crowded
    const count = window.matchMedia("(max-width: 640px)").matches ? FISH_COUNT_NARROW : FISH_COUNT;
    fishRef.current = Array.from({ length: count }, (_, i) => makeFishSim(i));
  }
  const ripplesRef = useRef<Ripple[]>([]); // physics (scare-force) list
  const visualRipplesRef = useRef(0);
  const nextIdRef = useRef(0);
  // one cursor across all ponds: last move time, last wake ripple (viewport
  // px), and — while moving — where the stop ripple should land (content px)
  const trailRef = useRef<TrailState>({ lastMoveAt: 0, wakeAt: 0, fleeAt: 0, x: 0, y: 0, moving: false, pond: "" as PondId, cx: 0, cy: 0 });
  const nextJumpAtRef = useRef(performance.now() + JUMP_MIN_MS + Math.random() * JUMP_SPREAD_MS);
  const rafRef = useRef(0);
  const lastRef = useRef(performance.now());

  const [pondIds, setPondIds] = useState<PondId[]>([]);
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const [renderTick, setRenderTick] = useState(0);
  const [caught, setCaught] = useState({ common: 0, rare: 0 });
  const bump = useCallback(() => setRenderTick((t) => t + 1), []);

  const emitRipple = useCallback((pond: PondId, x: number, y: number, kind: "scare" | "splash", size: Ripple["size"] = "normal") => {
    const id = nextIdRef.current++;
    const r: Ripple = { id, pond, x, y, t: performance.now(), kind, size };
    ripplesRef.current.push(r);
    if (size === "small" && visualRipplesRef.current >= RIPPLE_VISUAL_CAP) return;
    visualRipplesRef.current++;
    setRipples((rs) => [...rs, r]);
    window.setTimeout(() => {
      visualRipplesRef.current--;
      setRipples((rs) => rs.filter((x2) => x2.id !== id));
    }, RIPPLE_VISUAL_MS);
  }, []);

  /** Bite over (any outcome): release the fish and give the pond a breather. */
  const endBite = useCallback((p: Pond) => {
    p.biteFish = null;
    p.biteCooldownUntil = performance.now() + rand(BITE_COOLDOWN_MIN_MS, BITE_COOLDOWN_MAX_MS);
  }, []);

  /** Lose interest: turn away from the cursor and just wander on. */
  const leave = useCallback(
    (f: FishSim, p: Pond) => {
      const from = p.bait ?? { x: f.restX, y: f.restY };
      f.activity = "wander";
      f.targetHeading = Math.atan2(f.y - from.y, f.x - from.x);
      f.speed = f.baseSpeed;
      endBite(p);
    },
    [endBite],
  );

  const catchFish = useCallback(
    (f: FishSim, p: Pond) => {
      f.catching = true;
      f.activity = "wander";
      setCaught((c) => (f.rare ? { ...c, rare: c.rare + 1 } : { ...c, common: c.common + 1 }));
      if (p.biteFish === f.id) endBite(p);
      bump();
    },
    [endBite, bump],
  );

  const resetUnassigned = useCallback((f: FishSim, orphan?: { x: number; y: number }) => {
    f.pond = null;
    f.jump = null;
    f.flight = null;
    f.escape = null;
    f.activity = "wander";
    f.speed = f.baseSpeed;
    f.submerged = false;
    f.arch = 0;
    f.awayUntil = null;
    if (orphan) {
      // try to reclaim the exact same viewport spot next frame; if nothing
      // covers it any more it swims in from the nearest pond's closest edge
      f.orphanX = orphan.x;
      f.orphanY = orphan.y;
      f.started = true;
    } else {
      f.orphanX = null;
      f.orphanY = null;
      f.started = false;
      f.startAt = performance.now() + RESTART_MIN_MS + Math.random() * RESTART_SPREAD_MS;
    }
  }, []);

  const registerPond = useCallback((id: PondId, el: HTMLElement, layerEl: HTMLElement, opts: { obstacles: boolean; edges: Pond["edges"] }) => {
    const r = el.getBoundingClientRect();
    const p: Pond = {
      id,
      el,
      layerEl,
      collectObstacles: opts.obstacles,
      edges: opts.edges,
      rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      vw: el.clientWidth,
      vh: el.clientHeight,
      scrollX: el.scrollLeft,
      scrollY: el.scrollTop,
      walls: buildWalls(1, 1, []),
      wallsLocked: false,
      settleStart: -1,
      bait: null,
      lastMoveAt: 0,
      biteFish: null,
      biteCooldownUntil: 0,
      targetCount: 0,
    };
    rebuildWalls(p);
    pondsRef.current.set(id, p);
    setPondIds([...pondsRef.current.keys()]);
  }, []);

  const unregisterPond = useCallback(
    (id: PondId) => {
      const removed = pondsRef.current.get(id);
      pondsRef.current.delete(id);
      if (removed) {
        // `removed.rect`/scroll are the last *good* measurements — the tick
        // skips detached/zero-size elements — so every fish keeps its true
        // viewport spot instead of collapsing toward the top-left
        for (const f of fishRef.current) {
          if (f.pond === id) {
            resetUnassigned(f, toViewport(removed, f.x, f.y));
          } else if (f.jump?.toPond === id) {
            if (f.activity === "flying") {
              resetUnassigned(f, { x: f.x, y: f.y }); // already viewport coords
            } else {
              // still in its own source pond mid wind-up — just cancel the hop
              f.jump = null;
              f.activity = "wander";
              setCoil(f, false);
            }
          }
        }
      }
      setPondIds([...pondsRef.current.keys()]);
      bump();
    },
    [resetUnassigned, bump],
  );

  const refreshWalls = useCallback((id: PondId) => {
    const p = pondsRef.current.get(id);
    if (p) rebuildWalls(p);
  }, []);

  const pointerMove = useCallback(
    (id: PondId, clientX: number, clientY: number) => {
      const p = pondsRef.current.get(id);
      if (!p) return;
      const { x, y } = toContent(p, clientX, clientY);
      const now = performance.now();
      p.bait = { x, y };
      p.lastMoveAt = now;
      const tr = trailRef.current;
      // cursor velocity: a fast sweep is a threat — an explosive surge away
      // for every fish within scare range (no ripple: big ones only mark start/stop)
      const dtMs = now - tr.lastMoveAt;
      if (dtMs > 0 && dtMs < 120 && now - tr.fleeAt > CURSOR_FLEE_COOLDOWN_MS) {
        const speed = (Math.hypot(clientX - tr.x, clientY - tr.y) / dtMs) * 1000;
        if (speed > CURSOR_FLEE_SPEED) {
          tr.fleeAt = now;
          for (const f of fishRef.current) {
            if (f.pond !== id || f.catching || f.activity === "flying") continue;
            const d = Math.hypot(f.x - x, f.y - y);
            if (d > SCARE_RADIUS || d < 1) continue;
            f.speed = Math.max(f.speed, f.baseSpeed * FLEE_SURGE);
            f.heading = f.targetHeading = Math.atan2(f.y - y, f.x - x);
          }
        }
      }
      if (now - tr.lastMoveAt > MOVE_START_MS) {
        // first move after a rest: the big one
        emitRipple(id, x, y, "scare");
        tr.wakeAt = now;
        tr.x = clientX;
        tr.y = clientY;
      } else if (
        // section panels hold text you're reading: space their wake out more
        now - tr.wakeAt >= TRAIL_MIN_MS * (p.edges === "wall" ? PANE_TRAIL_SPACING : HOME_TRAIL_SPACING) &&
        Math.hypot(clientX - tr.x, clientY - tr.y) >= TRAIL_MIN_PX * (p.edges === "wall" ? PANE_TRAIL_SPACING : HOME_TRAIL_SPACING)
      ) {
        // the wake: small ripples along the path — throttled globally so
        // crossing into another pane isn't a fresh start
        emitRipple(id, x, y, "scare", "small");
        tr.wakeAt = now;
        tr.x = clientX;
        tr.y = clientY;
      }
      tr.lastMoveAt = now;
      tr.moving = true;
      tr.pond = id;
      tr.cx = x;
      tr.cy = y;
    },
    [emitRipple],
  );

  const pointerLeave = useCallback((id: PondId) => {
    const p = pondsRef.current.get(id);
    if (p) p.bait = null;
  }, []);

  const pointerClick = useCallback(
    (id: PondId, clientX: number, clientY: number) => {
      const p = pondsRef.current.get(id);
      if (!p) return;
      const { x, y } = toContent(p, clientX, clientY);
      emitRipple(id, x, y, "scare");

      // click right on a fish (a nibbling one is well within reach) nabs it
      let hit: FishSim | null = null;
      let bestDist = CATCH_RADIUS * (id === "home" ? HOME_KOI_SCALE : 1);
      for (const f of fishRef.current) {
        if (f.pond !== id || f.catching) continue;
        const d = Math.hypot(f.x - x, f.y - y);
        if (d < bestDist) {
          bestDist = d;
          hit = f;
        }
      }
      if (hit) catchFish(hit, p);
    },
    [emitRipple, catchFish],
  );

  const notifyPopEnd = useCallback(
    (fishId: number) => {
      const f = fishRef.current.find((x) => x.id === fishId);
      if (!f) return;
      f.catching = false;
      f.rare = Math.random() < RARE_CHANCE;
      resetUnassigned(f);
      bump();
    },
    [resetUnassigned, bump],
  );

  const getPond = useCallback((id: PondId) => pondsRef.current.get(id), []);

  // ---- the simulation loop -------------------------------------------------
  useEffect(() => {
    function tick(now: number) {
      const dt = Math.min(0.05, (now - lastRef.current) / 1000);
      lastRef.current = now;
      stepSimulation(now, dt, {
        pondsRef,
        fishRef,
        ripplesRef,
        trailRef,
        nextJumpAtRef,
        emitRipple,
        endBite,
        leave,
        catchFish,
        resetUnassigned,
        bump,
      });
      rafRef.current = requestAnimationFrame(tick);
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const api = useMemo<PondApi>(
    () => ({
      fishRef,
      pondIds,
      renderTick,
      ripples,
      caught,
      registerPond,
      unregisterPond,
      refreshWalls,
      pointerMove,
      pointerLeave,
      pointerClick,
      notifyPopEnd,
      getPond,
    }),
    [pondIds, renderTick, ripples, caught, registerPond, unregisterPond, refreshWalls, pointerMove, pointerLeave, pointerClick, notifyPopEnd, getPond],
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export type { Activity };
