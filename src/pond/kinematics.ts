/**
 * Pure(ish) per-fish and per-pond helpers: coordinate conversions, wall/edge
 * geometry, DOM transform writes, and procedural tail kinematics. Nothing
 * here needs the provider's React callbacks (ripples, catch, etc.) — that
 * orchestration lives in simulation.ts, which calls into these.
 */
import type { FishSim, Pond } from "./types";
import { buildWalls, distAt, measureTextRects, nearestFree, textDistAt, type Walls } from "./walls";
import { clamp, rand } from "./vec";
import { drawKoi } from "./koi";
import {
  ADJACENCY_TOL,
  DIVE_OPACITY,
  DIVE_SCALE,
  ESCAPE_CLEAR,
  ESCAPE_TIMEOUT_MS,
  FIN_MAX_DEG,
  POSE_MS,
  RARE_CHANCE,
  REAR_MAX_DEG,
  START_MIN_MS,
  START_SPREAD_MS,
  SURFACE_MS,
  SWIM_IN_INSIDE,
  SWIM_IN_OUTSIDE,
  TAIL_BASE_HZ,
  TAIL_FAST_HZ,
  TAIL_HZ_PER_PX,
  TAIL_MAX_DEG,
  WALL_ROOM,
} from "./constants";

export type Wall = "left" | "right" | "top" | "bottom";
export const OPPOSITE: Record<Wall, Wall> = { left: "right", right: "left", top: "bottom", bottom: "top" };
export const WALL_DIR: Record<Wall, [number, number]> = { right: [1, 0], left: [-1, 0], bottom: [0, 1], top: [0, -1] };

/** Shared border between two viewport rects, if any, in viewport coords. */
export function sharedWall(a: Pond["rect"], b: Pond["rect"]): { wall: Wall; start: number; end: number } | null {
  if (Math.abs(a.x + a.w - b.x) < ADJACENCY_TOL) {
    const top = Math.max(a.y, b.y);
    const bottom = Math.min(a.y + a.h, b.y + b.h);
    if (bottom - top > 20) return { wall: "right", start: top, end: bottom };
  }
  if (Math.abs(b.x + b.w - a.x) < ADJACENCY_TOL) {
    const top = Math.max(a.y, b.y);
    const bottom = Math.min(a.y + a.h, b.y + b.h);
    if (bottom - top > 20) return { wall: "left", start: top, end: bottom };
  }
  if (Math.abs(a.y + a.h - b.y) < ADJACENCY_TOL) {
    const left = Math.max(a.x, b.x);
    const right = Math.min(a.x + a.w, b.x + b.w);
    if (right - left > 20) return { wall: "bottom", start: left, end: right };
  }
  if (Math.abs(b.y + b.h - a.y) < ADJACENCY_TOL) {
    const left = Math.max(a.x, b.x);
    const right = Math.min(a.x + a.w, b.x + b.w);
    if (right - left > 20) return { wall: "top", start: left, end: right };
  }
  return null;
}

/** viewport px → this pond's content px */
export function toContent(p: Pond, vx: number, vy: number) {
  return { x: vx - p.rect.x + p.scrollX, y: vy - p.rect.y + p.scrollY };
}
export function toViewport(p: Pond, x: number, y: number) {
  return { x: p.rect.x + x - p.scrollX, y: p.rect.y + y - p.scrollY };
}
export function inView(p: Pond, x: number, y: number) {
  return x >= p.scrollX && x <= p.scrollX + p.vw && y >= p.scrollY && y <= p.scrollY + p.vh;
}
/** Content-px distance from the visible window (0 inside). */
export function outOfView(p: Pond, x: number, y: number) {
  const dx = Math.max(p.scrollX - x, 0, x - (p.scrollX + p.vw));
  const dy = Math.max(p.scrollY - y, 0, y - (p.scrollY + p.vh));
  return Math.hypot(dx, dy);
}
/** Perpendicular distance from a point to a pond's visible edge. */
export function toWallDist(p: Pond, wall: Wall, x: number, y: number) {
  return wall === "right" ? p.scrollX + p.vw - x : wall === "left" ? x - p.scrollX : wall === "bottom" ? p.scrollY + p.vh - y : y - p.scrollY;
}

/** Distance from a viewport point to a pond's visible rect (0 if inside). */
export function rectDist(p: Pond, vx: number, vy: number) {
  const dx = Math.max(p.rect.x - vx, 0, vx - (p.rect.x + p.rect.w));
  const dy = Math.max(p.rect.y - vy, 0, vy - (p.rect.y + p.rect.h));
  return Math.hypot(dx, dy);
}

/** Distance function for a pond: panels count their edges as walls, an
 * open pond (home) only its text. */
export function distFn(p: Pond): (wl: Walls, x: number, y: number) => number {
  return p.edges === "open" ? textDistAt : distAt;
}

/** What fish steer around: a `data-fish-wall` block as one solid shape (home:
 * the name and links, with room for a fish's body), else every line of text. */
function obstacleRects(p: Pond) {
  const block = p.el.querySelector("[data-fish-wall]");
  if (!block) return measureTextRects(p.el, p.layerEl);
  const o = p.el.getBoundingClientRect(), r = block.getBoundingClientRect();
  return [{ x: r.left - o.left - WALL_ROOM, y: r.top - o.top - WALL_ROOM, w: r.width + WALL_ROOM * 2, h: r.height + WALL_ROOM * 2 }];
}

export function rebuildWalls(p: Pond) {
  const w = p.el.clientWidth;
  const h = Math.max(p.el.scrollHeight, p.el.clientHeight);
  p.walls = buildWalls(w, h, p.collectObstacles ? obstacleRects(p) : []);
  // new walls are not enforced until every fish has cleared them
  if (p.wallsLocked) p.settleStart = -1;
  p.wallsLocked = false;
}

export function turnToward(f: FishSim, target: number, rate: number, dt: number) {
  const diff = Math.atan2(Math.sin(target - f.heading), Math.cos(target - f.heading));
  const maxTurn = rate * dt;
  f.heading += clamp(diff, -maxTurn, maxTurn);
}

export function sprite(f: FishSim) {
  return f.el?.lastElementChild as HTMLElement | null | undefined;
}
export function shadow(f: FishSim) {
  return f.el?.firstElementChild as HTMLElement | null | undefined;
}

export function writeTransform(f: FishSim, now = 0) {
  if (!f.el) return;
  f.el.style.transform = `translate(-50%, -50%) translate(${f.x}px, ${f.y}px) rotate(${(f.heading * 180) / Math.PI}deg)`;
  // resurfacing after a dive: fade/scale back to normal, then leave it alone
  if (f.submerged) {
    const sp = sprite(f);
    const k = f.surfaceUntil > now ? 1 - (f.surfaceUntil - now) / SURFACE_MS : 1;
    if (sp) {
      sp.style.opacity = String(DIVE_OPACITY + (1 - DIVE_OPACITY) * k);
      sp.style.transform = `scale(${DIVE_SCALE + (1 - DIVE_SCALE) * k})`;
    }
    if (k >= 1) {
      f.submerged = false;
      if (sp) {
        sp.style.opacity = "";
        sp.style.transform = "";
        sp.classList.remove("koi-land");
      }
    }
  }
}

/** Procedural tail kinematics: advance the beat phase at a rate set by the
 * fish's linear speed, then redraw it with damped-sine rotations for the rear body,
 * the tail (a quarter cycle behind) and the pectorals. `setSimDt` is called
 * once per tick by simulation.ts so every fish's phase advances by the same
 * frame time without threading `dt` through every call site. */
let simDt = 0;
export function setSimDt(dt: number) {
  simDt = dt;
}
export function writeBeat(f: FishSim, fast: boolean) {
  const hz = TAIL_BASE_HZ + f.speed * TAIL_HZ_PER_PX + (fast ? TAIL_FAST_HZ : 0);
  f.phase = (f.phase + hz * Math.PI * 2 * simDt) % (Math.PI * 2);
  const amp = clamp(0.35 + f.speed / (f.baseSpeed * 1.6), 0.35, 1); // damped when slow
  const s = Math.sin(f.phase), sLag = Math.sin(f.phase - Math.PI / 2);
  f.rear = s * REAR_MAX_DEG * amp;
  f.tail = sLag * TAIL_MAX_DEG * amp;
  f.fin = s * FIN_MAX_DEG * amp;
  const now = performance.now();
  if (now - f.drawnAt < POSE_MS) return;
  f.drawnAt = now;
  drawKoi(f);
}

export function setCoil(f: FishSim, on: boolean) {
  sprite(f)?.classList.toggle("koi-coil", on);
}

export function makeFishSim(id: number): FishSim {
  const baseSpeed = 80 + Math.random() * 25;
  return {
    id,
    el: null,
    ctx: null,
    rear: 0,
    tail: 0,
    fin: 0,
    arch: 0,
    drawnAt: Math.random() * POSE_MS, // staggered, so they don't all redraw on the same frame
    pond: null,
    x: 0,
    y: 0,
    heading: 0,
    targetHeading: 0,
    wander: 0,
    speed: baseSpeed,
    baseSpeed,
    phase: Math.random() * Math.PI * 2,
    rare: Math.random() < RARE_CHANCE,
    catching: false,
    activity: "wander",
    sub: "wait",
    phaseStart: 0,
    phaseUntil: 0,
    nibbles: 0,
    restX: 0,
    restY: 0,
    startAt: performance.now() + START_MIN_MS + Math.random() * START_SPREAD_MS,
    started: false,
    awayUntil: null,
    blockedSince: null,
    anchorX: 0,
    anchorY: 0,
    anchorAt: 0,
    jump: null,
    flight: null,
    surfaceUntil: 0,
    submerged: false,
    escape: null,
    orphanX: null,
    orphanY: null,
  };
}

/** Start a fish just outside one visible edge of `pond`, aimed at open water
 * just inside it — the only way a fish ever arrives anywhere. `near` (content
 * px) picks the closest edge; otherwise a random one. */
export function swimIn(f: FishSim, pond: Pond, near?: { x: number; y: number }) {
  const x0 = pond.scrollX, y0 = pond.scrollY, x1 = pond.scrollX + pond.vw, y1 = pond.scrollY + pond.vh;
  let wall: Wall;
  let along: number;
  if (near) {
    const d: [Wall, number][] = [["left", Math.abs(near.x - x0)], ["right", Math.abs(x1 - near.x)], ["top", Math.abs(near.y - y0)], ["bottom", Math.abs(y1 - near.y)]];
    d.sort((a, b) => a[1] - b[1]);
    wall = d[0][0];
    along = wall === "left" || wall === "right" ? near.y : near.x;
  } else {
    wall = (["left", "right", "top", "bottom"] as Wall[])[Math.floor(Math.random() * 4)];
    along = wall === "left" || wall === "right" ? rand(y0, y1) : rand(x0, x1);
  }
  const M = 30;
  let sx: number, sy: number, ix: number, iy: number;
  if (wall === "left" || wall === "right") {
    sy = iy = clamp(along, y0 + M, y1 - M);
    sx = wall === "left" ? x0 - SWIM_IN_OUTSIDE : x1 + SWIM_IN_OUTSIDE;
    ix = wall === "left" ? x0 + SWIM_IN_INSIDE : x1 - SWIM_IN_INSIDE;
  } else {
    sx = ix = clamp(along, x0 + M, x1 - M);
    sy = wall === "top" ? y0 - SWIM_IN_OUTSIDE : y1 + SWIM_IN_OUTSIDE;
    iy = wall === "top" ? y0 + SWIM_IN_INSIDE : y1 - SWIM_IN_INSIDE;
  }
  f.pond = pond.id;
  f.x = sx;
  f.y = sy;
  f.escape = nearestFree(pond.walls, ix, iy, ESCAPE_CLEAR) ?? { x: ix, y: iy };
  f.heading = f.targetHeading = Math.atan2(f.escape.y - sy, f.escape.x - sx);
  f.activity = "escaping";
  f.sub = "wait";
  f.phaseUntil = performance.now() + ESCAPE_TIMEOUT_MS * 2;
  f.blockedSince = null;
  f.wander = 0;
  f.speed = f.baseSpeed;
  f.started = true;
  f.awayUntil = null;
  f.orphanX = null;
  f.orphanY = null;
}
