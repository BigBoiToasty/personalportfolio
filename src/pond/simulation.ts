/**
 * One frame of the pond simulation. `PondContext.tsx` owns the rAF loop and
 * the React-facing callbacks (ripples/catch/etc as state-touching closures);
 * this file owns everything that happens *inside* a frame — settling and
 * locking walls, placing unassigned fish, the AFK-bite matchmaker, the
 * cross-pond hop scheduler, and steering every fish (wander + boids + flee,
 * the bite choreography, the hop state machine, escaping). Splitting it out
 * means the actual game logic reads as game logic, not as logic buried
 * inside a `useEffect`.
 */
import type { FishSim, Pond, PondId, Ripple } from "./types";
import { distAt, gradAt, nearestFree, textDistAt } from "./walls";
import { clamp, flock, fromAngle, lerpAngle, rand } from "./vec";
import {
  OPPOSITE,
  WALL_DIR,
  distFn,
  inView,
  outOfView,
  rebuildWalls,
  rectDist,
  setCoil,
  setSimDt,
  sharedWall,
  shadow,
  sprite,
  swimIn,
  toContent,
  toViewport,
  toWallDist,
  turnToward,
  writeBeat,
  writeTransform,
  type Wall,
} from "./kinematics";
import {
  APPROACH_SPEED,
  APPROACH_STRENGTH,
  APPROACH_TIMEOUT_MS,
  AVOID_DIST,
  AVOID_STRENGTH,
  AWAY_MARGIN,
  AWAY_MAX_MS,
  AWAY_MIN_MS,
  AWAY_PULL,
  BAIT_CLEAR,
  BAIT_IDLE_MS,
  BLOCKED_MS,
  CHARGE_ACCEL,
  CHARGE_MAX_SPEED,
  CHARGE_TIMEOUT_MS,
  CLEAR_OUT,
  COIL_ANCHOR,
  COIL_DRIFT,
  COIL_MAX_MS,
  COIL_MIN_MS,
  DIVE_OPACITY,
  DIVE_SCALE,
  DIVE_START,
  ESCAPE_CLEAR,
  ESCAPE_SPEED,
  ESCAPE_TIMEOUT_MS,
  FLEE_STRENGTH,
  FLEE_STRENGTH_SMALL,
  FLIGHT_ARCH_DEG,
  FLIGHT_LIFT_SCALE,
  FLIGHT_MAX_MS,
  FLIGHT_MIN_MS,
  FLIGHT_PEAK_MAX,
  FLIGHT_PEAK_MIN,
  FLIGHT_PITCH_DEG,
  FLOCK_ALIGN,
  FLOCK_COHERE,
  FLOCK_MAX_FORCE,
  FLOCK_SEP,
  HEADING_SMOOTH,
  HOP_BAR_MAX,
  HOP_BAR_MIN,
  HOP_INSET_MAX,
  HOP_INSET_MIN,
  HOP_NEAR,
  HOP_RANGE_MARGIN,
  JUMP_MIN_MS,
  JUMP_SPREAD_MS,
  LAND_CLEAR,
  LAND_SEARCH,
  LAND_SPEED_KEEP,
  LAUNCH_DIST,
  LOOKAHEAD,
  LOOKAHEAD_STRENGTH,
  MIN_CLEAR,
  MOVE_STOP_MS,
  NIBBLE_BACK_MS,
  NIBBLE_LUNGE_MS,
  NIBBLE_MAX,
  NIBBLE_MIN,
  NIBBLE_REACH,
  NIBBLE_WAIT_MAX_MS,
  NIBBLE_WAIT_MIN_MS,
  REST_DIST,
  RETREAT_NEAR,
  RETREAT_TIMEOUT_MS,
  RIPPLE_LIFE_MS,
  SCARE_RADIUS,
  SCARE_RADIUS_SMALL,
  SEP_RADIUS,
  SETTLE_MAX_MS,
  SETTLE_MIN_MS,
  SIGHT_RADIUS,
  SPEED_EASE,
  STALL_MS,
  STALL_PX,
  SURFACE_MS,
  TAKE_CHANCE,
  TAKE_MS,
  TURN_RATE,
  TURN_RATE_CHARGE,
  TURN_RATE_FLEEING,
  WANDER_DECAY,
  WANDER_JITTER,
  WANDER_MAX,
  WANDER_STRENGTH,
} from "./constants";

/** One cursor across all ponds: last move time, last wake ripple (viewport
 * px), and — while moving — where the stop ripple should land (content px). */
export interface TrailState {
  lastMoveAt: number;
  wakeAt: number;
  fleeAt: number;
  x: number;
  y: number;
  moving: boolean;
  pond: PondId;
  cx: number;
  cy: number;
}

export interface SimDeps {
  pondsRef: { current: Map<PondId, Pond> };
  fishRef: { current: FishSim[] };
  ripplesRef: { current: Ripple[] };
  trailRef: { current: TrailState };
  nextJumpAtRef: { current: number };
  emitRipple: (pond: PondId, x: number, y: number, kind: "scare" | "splash", size?: Ripple["size"]) => void;
  endBite: (p: Pond) => void;
  leave: (f: FishSim, p: Pond) => void;
  catchFish: (f: FishSim, p: Pond) => void;
  resetUnassigned: (f: FishSim, orphan?: { x: number; y: number }) => void;
  bump: () => void;
}

export function stepSimulation(now: number, dt: number, deps: SimDeps) {
  setSimDt(dt);
  const { pondsRef, fishRef, ripplesRef, trailRef, nextJumpAtRef, emitRipple, endBite, leave, catchFish, resetUnassigned, bump } = deps;

  const ripples2 = ripplesRef.current;
  while (ripples2.length && now - ripples2[0].t > RIPPLE_LIFE_MS) ripples2.shift();

  // the cursor came to rest: one normal ripple where it stopped
  const tr = trailRef.current;
  if (tr.moving && now - tr.lastMoveAt > MOVE_STOP_MS) {
    tr.moving = false;
    if (pondsRef.current.has(tr.pond)) emitRipple(tr.pond, tr.cx, tr.cy, "scare");
  }

  const ponds = [...pondsRef.current.values()];
  // the visible window and scroll offset are only needed for pointer /
  // hop / orphan geometry — fish positions themselves are content px,
  // so a pane's transform animation never touches them. A pane whose DOM
  // is already detached (React unmounts before the cleanup that
  // unregisters it) measures as all zeros: keep the last good snapshot.
  for (const p of ponds) {
    if (!p.el.isConnected) continue;
    const r = p.el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    p.rect = { x: r.left, y: r.top, w: r.width, h: r.height };
    p.vw = p.el.clientWidth;
    p.vh = p.el.clientHeight;
    p.scrollX = p.el.scrollLeft;
    p.scrollY = p.el.scrollTop;
    const ch = Math.max(p.el.scrollHeight, p.el.clientHeight);
    if (Math.abs(p.vw - p.walls.w) > 1 || Math.abs(ch - p.walls.h) > 1) rebuildWalls(p); // safety net behind the observers
  }

  // ---- settle → clear → lock: walls lock once no fish is under text ----
  for (const p of ponds) {
    if (p.wallsLocked) continue;
    if (p.settleStart < 0) p.settleStart = now;
    if (!p.collectObstacles) {
      p.wallsLocked = true; // home: no text walls
      continue;
    }
    const inside = fishRef.current.filter((f) => f.pond === p.id && !f.catching && distAt(p.walls, f.x, f.y) < CLEAR_OUT);
    const elapsed = now - p.settleStart;
    if ((inside.length === 0 && elapsed > SETTLE_MIN_MS) || elapsed > SETTLE_MAX_MS * (p.edges === "open" ? 2 : 1)) { // home's text block is bigger: longer to swim out from under
      // failsafe: never lock a fish *in* — one merely grazing text is fine
      let moved = false;
      for (const f of inside) {
        if (distAt(p.walls, f.x, f.y) < MIN_CLEAR) {
          swimIn(f, p);
          moved = true;
        }
      }
      p.wallsLocked = true;
      if (moved) bump();
    }
  }

  if (ponds.length > 0) {
    const totalArea = ponds.reduce((s, p) => s + p.vw * p.vh, 0) || 1;
    let assigned = 0;
    ponds.forEach((p, i) => {
      if (i === ponds.length - 1) {
        p.targetCount = fishRef.current.length - assigned;
      } else {
        const c = Math.max(1, Math.round(((p.vw * p.vh) / totalArea) * fishRef.current.length));
        p.targetCount = c;
        assigned += c;
      }
    });
  }

  const counts = new Map<PondId, number>();
  for (const f of fishRef.current) if (f.pond) counts.set(f.pond, (counts.get(f.pond) ?? 0) + 1);

  // ---- bring unassigned fish in — never by appearing. Either the exact
  // viewport spot it had is still water (a layout change merely moved
  // ponds around it), or it swims in from the closest pond's nearest edge.
  for (const f of fishRef.current) {
    if (f.pond !== null || f.activity === "flying" || f.catching) continue;
    if (ponds.length === 0) continue;

    if (f.orphanX !== null && f.orphanY !== null) {
      const ox = f.orphanX, oy = f.orphanY;
      const home = ponds.find((p) => rectDist(p, ox, oy) === 0);
      if (home) {
        const c = toContent(home, ox, oy);
        f.pond = home.id;
        f.x = c.x;
        f.y = c.y;
        f.targetHeading = f.heading;
        f.activity = "wander"; // if text now covers it, the trapped rule below makes it swim out
        f.orphanX = null;
        f.orphanY = null;
      } else {
        const nearest = ponds.reduce((a, b) => (rectDist(b, ox, oy) < rectDist(a, ox, oy) ? b : a));
        swimIn(f, nearest, toContent(nearest, ox, oy));
      }
      counts.set(f.pond!, (counts.get(f.pond!) ?? 0) + 1);
      bump();
      continue;
    }

    if (f.awayUntil !== null) {
      if (now < f.awayUntil) continue; // off-screen on the home pond, coming back later
      f.awayUntil = null;
      f.started = true;
    }
    if (!f.started) {
      if (now < f.startAt) continue;
      f.started = true;
    }
    let dest = ponds[0];
    let bestDeficit = -Infinity;
    for (const p of ponds) {
      const deficit = p.targetCount - (counts.get(p.id) ?? 0);
      if (deficit > bestDeficit) {
        bestDeficit = deficit;
        dest = p;
      }
    }
    counts.set(dest.id, (counts.get(dest.id) ?? 0) + 1);
    swimIn(f, dest);
    bump();
  }

  // ---- AFK bite: the idle cursor is the target ----
  for (const p of ponds) {
    const idle = !!p.bait && now - p.lastMoveAt > BAIT_IDLE_MS;
    const bf = p.biteFish !== null ? fishRef.current.find((f) => f.id === p.biteFish) : undefined;
    if (!idle) {
      // cursor moved: whoever was nosing at it loses interest (a take in
      // progress still completes — that fish is already caught)
      if (bf && !bf.catching && (bf.activity === "approach" || bf.activity === "nibble")) leave(bf, p);
      else if (bf === undefined && p.biteFish !== null) endBite(p);
      continue;
    }
    if (p.biteFish !== null || now < p.biteCooldownUntil) continue;
    const b = p.bait!;
    if (distAt(p.walls, b.x, b.y) < BAIT_CLEAR) continue; // cursor sits on text / an edge — no fish comes
    let nearest: FishSim | null = null;
    let nd = Infinity;
    for (const g of fishRef.current) {
      if (g.pond !== p.id || g.catching || g.activity !== "wander" || !inView(p, g.x, g.y)) continue;
      const d = Math.hypot(g.x - b.x, g.y - b.y);
      if (d < nd) {
        nd = d;
        nearest = g;
      }
    }
    if (!nearest) continue;
    const ang = Math.atan2(nearest.y - b.y, nearest.x - b.x); // pause on the fish's own side
    let rx = b.x + Math.cos(ang) * REST_DIST, ry = b.y + Math.sin(ang) * REST_DIST;
    if (distAt(p.walls, rx, ry) < MIN_CLEAR) {
      const alt = nearestFree(p.walls, rx, ry, ESCAPE_CLEAR);
      if (!alt || Math.hypot(alt.x - b.x, alt.y - b.y) > REST_DIST * 2) continue;
      rx = alt.x;
      ry = alt.y;
    }
    nearest.activity = "approach";
    nearest.restX = rx;
    nearest.restY = ry;
    nearest.phaseUntil = now + APPROACH_TIMEOUT_MS;
    p.biteFish = nearest.id;
  }

  // schedule the occasional cross-pond hop
  const anyMidJump = fishRef.current.some((f) => f.activity === "flying" || f.activity === "windup" || f.activity === "charge");
  if (!anyMidJump && ponds.length >= 2 && now > nextJumpAtRef.current) {
    nextJumpAtRef.current = now + JUMP_MIN_MS + Math.random() * JUMP_SPREAD_MS;
    attemptJump(now, ponds, counts, fishRef);
  }

  // ---- per-fish update ----
  for (const f of fishRef.current) {
    if (f.catching || (f.pond === null && f.activity !== "flying")) continue;

    if (f.activity === "flying") {
      const fl = f.flight!;
      const t = Math.min(1, (now - fl.t0) / fl.dur);
      // constant ground velocity (no easing — easing is what read as
      // "stop and plop"); height is a clean ballistic arc
      f.x = fl.x0 + (fl.x1 - fl.x0) * t;
      f.y = fl.y0 + (fl.y1 - fl.y0) * t;
      f.heading = Math.atan2(fl.y1 - fl.y0, fl.x1 - fl.x0);
      const h = 4 * fl.peak * t * (1 - t);
      const lift = h / fl.peak;
      const upness = 1 - 2 * t; // +1 rising, −1 falling
      const dive = t > DIVE_START ? (t - DIVE_START) / (1 - DIVE_START) : 0;
      if (f.el) {
        f.el.style.transform = `translate(-50%, -50%) translate(${f.x}px, ${f.y}px) rotate(${(f.heading * 180) / Math.PI + upness * FLIGHT_PITCH_DEG}deg)`;
        f.arch = upness * FLIGHT_ARCH_DEG;
        const sp = sprite(f), sh = shadow(f);
        if (sp) {
          sp.style.transform = `translateY(${-h}px) scale(${(1 + FLIGHT_LIFT_SCALE * lift) * (1 - (1 - DIVE_SCALE) * dive)})`;
          sp.style.opacity = String(1 - (1 - DIVE_OPACITY) * dive);
        }
        if (sh) {
          sh.style.opacity = String(0.4 + 0.6 * (1 - lift));
          sh.style.transform = `translate(-50%, -50%) scale(${1 - 0.3 * lift})`;
        }
      }
      writeBeat(f, true);
      if (t >= 1) {
        const destId = f.jump!.toPond;
        const dest = pondsRef.current.get(destId);
        f.arch = 0;
        const sh = shadow(f);
        if (sh) sh.style.opacity = "0";
        if (dest) {
          f.pond = destId;
          f.x = f.jump!.landX;
          f.y = f.jump!.landY;
          f.targetHeading = f.heading;
          f.speed *= LAND_SPEED_KEEP; // glides on rather than stopping dead
          f.submerged = true;
          f.surfaceUntil = now + SURFACE_MS;
          sprite(f)?.classList.add("koi-land");
          emitRipple(destId, f.x, f.y, "splash"); // one normal ripple, nothing else
        } else {
          resetUnassigned(f, { x: f.x, y: f.y });
        }
        f.activity = "wander";
        f.jump = null;
        f.flight = null;
        bump();
      }
      continue;
    }

    const pond = f.pond ? pondsRef.current.get(f.pond) : null;
    if (!pond) continue;
    const wl = pond.walls;
    const dist2 = distFn(pond);

    // ---- open pond (home): swim off the screen and come back later ----
    if (pond.edges === "open" && f.activity === "wander" && outOfView(pond, f.x, f.y) > AWAY_MARGIN) {
      f.pond = null;
      f.awayUntil = now + rand(AWAY_MIN_MS, AWAY_MAX_MS);
      bump();
      continue;
    }

    const d0 = dist2(wl, f.x, f.y);
    const settling = pond.collectObstacles && !pond.wallsLocked;

    /** The one way a fish moves inside a pond. Locked walls: a step must
     * keep MIN_CLEAR, or at least not go deeper; otherwise it slides
     * (x-only, then y-only) instead of freezing. Unlocked: free. */
    const stepTo = (nx: number, ny: number): boolean => {
      const ok = (x: number, y: number) => {
        if (!pond.wallsLocked) return true;
        const d = dist2(wl, x, y);
        return d >= MIN_CLEAR || d >= d0;
      };
      if (ok(nx, ny)) { f.x = nx; f.y = ny; }
      else if (ok(nx, f.y)) f.x = nx;
      else if (ok(f.x, ny)) f.y = ny;
      else {
        f.blockedSince ??= now;
        return false;
      }
      f.blockedSince = null;
      return true;
    };
    /** Drop whatever it was doing (bite, hop) cleanly. */
    const cancelActivity = () => {
      if (pond.biteFish === f.id) endBite(pond);
      if (f.jump) { f.jump = null; setCoil(f, false); }
      f.escape = null;
      f.speed = f.baseSpeed;
    };
    /** Flee to open water the way it flees a ripple. */
    const flee = () => {
      cancelActivity();
      const target = nearestFree(wl, f.x, f.y, ESCAPE_CLEAR);
      if (!target) {
        swimIn(f, pond); // no open water anywhere (tiny pond full of text) — re-enter from an edge
        return;
      }
      f.activity = "escaping";
      f.escape = target;
      f.sub = "wait";
      f.phaseUntil = now + ESCAPE_TIMEOUT_MS;
      f.blockedSince = null;
      f.anchorX = f.x;
      f.anchorY = f.y;
      f.anchorAt = now;
    };

    // ---- under text (settling: anywhere near it) or stuck ⇒ run out, whatever it was doing ----
    if (f.activity !== "escaping") {
      if ((settling && d0 < CLEAR_OUT) || d0 < MIN_CLEAR) {
        flee();
        continue;
      }
      if (f.blockedSince !== null && now - f.blockedSince > BLOCKED_MS) {
        flee();
        continue;
      }
      if (now - f.anchorAt > STALL_MS) {
        const moved = Math.hypot(f.x - f.anchorX, f.y - f.anchorY);
        f.anchorX = f.x;
        f.anchorY = f.y;
        f.anchorAt = now;
        const parked = (f.activity === "nibble" && f.sub === "wait") || (f.activity === "windup" && f.sub === "coil");
        if (moved < STALL_PX && f.speed > 1 && !parked) {
          flee();
          continue;
        }
      }
    }

    // ---- hop wind-up: retreat to the anchor, then coil facing the wall ----
    if (f.activity === "windup") {
      const wall = f.jump!.wall;
      const dir = WALL_DIR[wall];
      const faceWall = Math.atan2(dir[1], dir[0]);
      if (f.sub === "retreat") {
        const dx = f.restX - f.x, dy = f.restY - f.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 8 || now > f.phaseUntil) {
          f.sub = "coil";
          f.phaseStart = now;
          f.phaseUntil = now + rand(COIL_MIN_MS, COIL_MAX_MS);
        } else {
          turnToward(f, Math.atan2(dy, dx), TURN_RATE_FLEEING, dt);
          f.speed += (f.baseSpeed * 0.8 - f.speed) * Math.min(1, SPEED_EASE * dt);
          stepTo(f.x + Math.cos(f.heading) * f.speed * dt, f.y + Math.sin(f.heading) * f.speed * dt);
        }
        writeTransform(f, now);
        writeBeat(f, false);
        continue;
      }
      // coil: square up to the wall, come to a stop, drift back a few px,
      // tail thrashing
      const dur = f.phaseUntil - f.phaseStart;
      const k = clamp((now - f.phaseStart) / dur, 0, 1);
      turnToward(f, faceWall, TURN_RATE_CHARGE, dt);
      f.speed += (0 - f.speed) * Math.min(1, 6 * dt);
      const drift = (COIL_DRIFT / (dur / 1000)) * dt;
      stepTo(f.x + Math.cos(f.heading) * f.speed * dt - dir[0] * drift, f.y + Math.sin(f.heading) * f.speed * dt - dir[1] * drift);
      setCoil(f, true);
      writeTransform(f, now);
      writeBeat(f, true);
      if (k >= 1) {
        setCoil(f, false);
        f.activity = "charge";
        f.phaseUntil = now + CHARGE_TIMEOUT_MS;
      }
      continue;
    }

    // ---- charge: burst dead-straight at the wall, leap on reaching it ----
    if (f.activity === "charge") {
      const wall = f.jump!.wall;
      const dir = WALL_DIR[wall];
      const horizontal = wall === "left" || wall === "right";
      let fx = dir[0] * 6, fy = dir[1] * 6;
      const td = textDistAt(wl, f.x, f.y);
      if (td < AVOID_DIST) {
        const g = gradAt(wl, f.x, f.y, textDistAt);
        const k = (1 - td / AVOID_DIST) ** 2 * AVOID_STRENGTH;
        fx += g.x * k;
        fy += g.y * k;
      }
      turnToward(f, Math.atan2(fy, fx), TURN_RATE_CHARGE, dt);
      f.targetHeading = f.heading;
      f.speed = Math.min(f.baseSpeed * CHARGE_MAX_SPEED, f.speed + CHARGE_ACCEL * dt);
      stepTo(f.x + Math.cos(f.heading) * f.speed * dt, f.y + Math.sin(f.heading) * f.speed * dt);
      writeTransform(f, now);
      writeBeat(f, true);
      const toWall = toWallDist(pond, wall, f.x, f.y);
      if (toWall < LAUNCH_DIST || now > f.phaseUntil) {
        const dest = pondsRef.current.get(f.jump!.toPond);
        if (dest && toWall < LAUNCH_DIST) {
          // any along-wall miss just shifts the landing the same amount
          if (horizontal) f.jump!.landY += f.y - f.jump!.wallPoint;
          else f.jump!.landX += f.x - f.jump!.wallPoint;
          const a = toViewport(pond, f.x, f.y);
          const b = toViewport(dest, f.jump!.landX, f.jump!.landY);
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          emitRipple(pond.id, f.x, f.y, "splash", "small"); // takeoff: one small ripple
          f.flight = { x0: a.x, y0: a.y, x1: b.x, y1: b.y, t0: now, dur: clamp((dist / f.speed) * 1000, FLIGHT_MIN_MS, FLIGHT_MAX_MS), peak: rand(FLIGHT_PEAK_MIN, FLIGHT_PEAK_MAX) };
          f.pond = null;
          f.activity = "flying";
        } else {
          f.activity = "wander";
          f.jump = null;
        }
        bump();
      }
      continue;
    }

    // ---- bite choreography ----
    if (f.activity === "approach" || f.activity === "nibble" || f.activity === "take") {
      const b = pond.bait;
      if (!b || (pond.biteFish !== f.id && f.activity !== "take")) {
        f.activity = "wander";
      } else if (f.activity === "approach") {
        const dx = f.restX - f.x, dy = f.restY - f.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (now > f.phaseUntil) {
          leave(f, pond); // couldn't get there (text in the way) — give up
          continue;
        }
        if (dist < 6) {
          f.activity = "nibble";
          f.sub = "wait";
          f.nibbles = Math.floor(rand(NIBBLE_MIN, NIBBLE_MAX + 1));
          f.phaseUntil = now + rand(NIBBLE_WAIT_MIN_MS, NIBBLE_WAIT_MAX_MS);
        } else {
          let fx = (dx / dist) * APPROACH_STRENGTH, fy = (dy / dist) * APPROACH_STRENGTH;
          if (d0 < AVOID_DIST) {
            const g = gradAt(wl, f.x, f.y, dist2);
            const k = (1 - d0 / AVOID_DIST) ** 2 * AVOID_STRENGTH;
            fx += g.x * k;
            fy += g.y * k;
          }
          f.targetHeading = lerpAngle(f.targetHeading, Math.atan2(fy, fx), HEADING_SMOOTH);
          turnToward(f, f.targetHeading, TURN_RATE, dt);
          const target = f.baseSpeed * APPROACH_SPEED * clamp(dist / 40, 0.35, 1);
          f.speed += (target - f.speed) * Math.min(1, SPEED_EASE * dt);
          stepTo(f.x + Math.cos(f.heading) * f.speed * dt, f.y + Math.sin(f.heading) * f.speed * dt);
          writeTransform(f, now);
          writeBeat(f, false);
          continue;
        }
      }
      if (b && f.activity === "nibble") {
        // face the cursor; lunge until the nose just touches it, ease back, wait
        turnToward(f, Math.atan2(b.y - f.y, b.x - f.x), TURN_RATE_FLEEING, dt);
        f.targetHeading = f.heading;
        const reach = 1 - NIBBLE_REACH / REST_DIST; // fraction of rest→cursor a nibble covers
        // exact choreography: if the walls refuse a point, the spot was bad — just lose interest
        const at = (k: number) => stepTo(f.restX + (b.x - f.restX) * k, f.restY + (b.y - f.restY) * k);
        if (f.sub === "wait") {
          if (!at(0)) { leave(f, pond); continue; }
          if (now > f.phaseUntil) {
            f.sub = "lunge";
            f.phaseStart = now;
          }
        } else if (f.sub === "lunge") {
          const t = Math.min(1, (now - f.phaseStart) / NIBBLE_LUNGE_MS);
          if (!at(reach * t)) { leave(f, pond); continue; }
          if (t >= 1) {
            f.sub = "back";
            f.phaseStart = now;
            emitRipple(pond.id, b.x, b.y, "splash", "small");
          }
        } else {
          const t = Math.min(1, (now - f.phaseStart) / NIBBLE_BACK_MS);
          if (!at(reach * (1 - t))) { leave(f, pond); continue; }
          if (t >= 1) {
            f.nibbles -= 1;
            if (f.nibbles > 0) {
              f.sub = "wait";
              f.phaseUntil = now + rand(NIBBLE_WAIT_MIN_MS, NIBBLE_WAIT_MAX_MS);
            } else if (Math.random() < TAKE_CHANCE) {
              // going for it: swimming over the cursor IS the catch
              f.activity = "take";
              f.phaseStart = now;
              f.restX = f.x;
              f.restY = f.y;
              f.escape = { x: b.x, y: b.y };
            } else {
              leave(f, pond);
            }
          }
        }
        f.speed = f.sub === "wait" ? 0 : f.baseSpeed * 2;
        writeTransform(f, now);
        writeBeat(f, f.sub !== "wait");
        continue;
      }
      if (f.activity === "take") {
        const to = f.escape!;
        const t = Math.min(1, (now - f.phaseStart) / TAKE_MS);
        if (!stepTo(f.restX + (to.x - f.restX) * t, f.restY + (to.y - f.restY) * t)) {
          f.activity = "wander"; // the cursor sits somewhere the walls won't allow — call it off
          f.escape = null;
          endBite(pond);
          continue;
        }
        turnToward(f, Math.atan2(to.y - f.restY, to.x - f.restX), TURN_RATE_CHARGE, dt);
        f.targetHeading = f.heading;
        f.speed = f.baseSpeed * 2;
        writeTransform(f, now);
        writeBeat(f, true);
        if (t >= 1) {
          f.escape = null;
          catchFish(f, pond);
        }
        continue;
      }
    }

    // ---- fleeing to open water (trapped, stuck, or arriving): fast, tail
    // thrashing, steering toward the target and away from the wall. Locked
    // walls let it slide out but never deeper; while settling it may pass
    // straight through text — the point is just to get out.
    if (f.activity === "escaping") {
      const e = f.escape!;
      const dist = Math.hypot(e.x - f.x, e.y - f.y);
      if (dist < 6 || (d0 >= ESCAPE_CLEAR && inView(pond, f.x, f.y))) {
        f.activity = "wander";
        f.escape = null;
        f.targetHeading = f.heading; // keep going the way it got out
        f.anchorX = f.x;
        f.anchorY = f.y;
        f.anchorAt = now;
        f.blockedSince = null;
      } else {
        const stuck = f.blockedSince !== null && now - f.blockedSince > BLOCKED_MS;
        if (now > f.phaseUntil || stuck) {
          // not getting there: one fresh target, then give up and re-enter
          if (f.sub === "wait") {
            f.sub = "back";
            f.phaseUntil = now + ESCAPE_TIMEOUT_MS;
            f.escape = nearestFree(wl, f.x, f.y, ESCAPE_CLEAR) ?? f.escape;
            f.blockedSince = null;
          } else {
            swimIn(f, pond);
            continue;
          }
        }
        let fx = e.x - f.x, fy = e.y - f.y;
        const dd = Math.hypot(fx, fy) || 1;
        fx /= dd;
        fy /= dd;
        const g = gradAt(wl, f.x, f.y, dist2);
        fx += g.x * 0.8;
        fy += g.y * 0.8;
        turnToward(f, Math.atan2(fy, fx), TURN_RATE_FLEEING, dt);
        f.targetHeading = f.heading;
        f.speed = f.baseSpeed * ESCAPE_SPEED;
        stepTo(f.x + Math.cos(f.heading) * f.speed * dt, f.y + Math.sin(f.heading) * f.speed * dt);
        writeTransform(f, now);
        writeBeat(f, true);
        continue;
      }
    }

    // ---- normal wander ----
    f.wander += (Math.random() - 0.5) * WANDER_JITTER;
    f.wander -= f.wander * WANDER_DECAY * dt;
    f.wander = clamp(f.wander, -WANDER_MAX, WANDER_MAX);
    let fx = Math.cos(f.heading + f.wander * WANDER_STRENGTH);
    let fy = Math.sin(f.heading + f.wander * WANDER_STRENGTH);

    let fleeing = false;
    for (const r of ripplesRef.current) {
      if (r.pond !== pond.id || r.kind !== "scare") continue;
      const radius = r.size === "small" ? SCARE_RADIUS_SMALL : SCARE_RADIUS;
      const dx = f.x - r.x, dy = f.y - r.y;
      const dist = Math.hypot(dx, dy);
      if (dist < radius && dist > 1) {
        if (r.size !== "small") fleeing = true;
        const strength = (1 - dist / radius) * (r.size === "small" ? FLEE_STRENGTH_SMALL : FLEE_STRENGTH);
        fx += (dx / dist) * strength;
        fy += (dy / dist) * strength;
      }
    }

    // boids: loose schooling with the other wanderers in this pond —
    // separation keeps them off each other, alignment/cohesion make
    // them drift as a group rather than ten independent random walks
    {
      const neighbours = [];
      for (const g of fishRef.current) {
        if (g === f || g.pond !== pond.id || g.catching || g.activity !== "wander") continue;
        neighbours.push({ pos: { x: g.x, y: g.y }, vel: fromAngle(g.heading, g.speed) });
      }
      if (neighbours.length) {
        const fl = flock({ pos: { x: f.x, y: f.y }, vel: fromAngle(f.heading, f.speed) }, neighbours, {
          sepRadius: SEP_RADIUS,
          sightRadius: SIGHT_RADIUS,
          maxSpeed: f.baseSpeed,
          maxForce: FLOCK_MAX_FORCE,
          sep: FLOCK_SEP,
          align: FLOCK_ALIGN,
          cohere: FLOCK_COHERE,
        });
        // normalise to the same scale as the other steering terms (unit-ish)
        fx += fl.x / f.baseSpeed;
        fy += fl.y / f.baseSpeed;
      }
    }

    // open pond: past the edge there's a gentle pull back toward the
    // screen, so most strays turn around and only some actually leave
    if (pond.edges === "open") {
      const ov = outOfView(pond, f.x, f.y);
      if (ov > 0) {
        const cx = pond.scrollX + pond.vw / 2, cy = pond.scrollY + pond.vh / 2;
        const d = Math.hypot(cx - f.x, cy - f.y) || 1;
        fx += ((cx - f.x) / d) * AWAY_PULL;
        fy += ((cy - f.y) / d) * AWAY_PULL;
      }
    }

    // walls (+ edges for panels): one continuous push away from whatever
    // is nearest, plus a look-ahead that turns toward the more open side
    if (d0 < AVOID_DIST) {
      const g = gradAt(wl, f.x, f.y, dist2);
      const k = (1 - d0 / AVOID_DIST) ** 2 * AVOID_STRENGTH;
      fx += g.x * k;
      fy += g.y * k;
    }
    const ahead = dist2(wl, f.x + Math.cos(f.heading) * LOOKAHEAD, f.y + Math.sin(f.heading) * LOOKAHEAD);
    if (ahead < AVOID_DIST) {
      const l = f.heading - Math.PI / 4, r = f.heading + Math.PI / 4;
      const dl = dist2(wl, f.x + Math.cos(l) * LOOKAHEAD, f.y + Math.sin(l) * LOOKAHEAD);
      const dr = dist2(wl, f.x + Math.cos(r) * LOOKAHEAD, f.y + Math.sin(r) * LOOKAHEAD);
      const side = dl > dr ? l : r;
      const k = (1 - Math.max(0, ahead) / AVOID_DIST) * LOOKAHEAD_STRENGTH;
      fx += Math.cos(side) * k;
      fy += Math.sin(side) * k;
    }

    f.targetHeading = lerpAngle(f.targetHeading, Math.atan2(fy, fx), HEADING_SMOOTH);
    turnToward(f, f.targetHeading, fleeing ? TURN_RATE_FLEEING : TURN_RATE, dt);

    // ease off next to a wall so a brush is a glide, not a bounce; speed
    // relaxes toward the target so a landing glide or flee tapers off
    const targetSpeed = f.baseSpeed * clamp(d0 / AVOID_DIST, 0.4, 1) * (fleeing ? 1.4 : 1);
    f.speed += (targetSpeed - f.speed) * Math.min(1, SPEED_EASE * dt);
    stepTo(f.x + Math.cos(f.heading) * f.speed * dt, f.y + Math.sin(f.heading) * f.speed * dt);
    writeTransform(f, now);
    writeBeat(f, fleeing);
  }
}

type Candidate = { src: Pond; dst: Pond; wall: Wall; range: { start: number; end: number }; score: number };

/** Pick a hop (score-balanced surplus→deficit across every shared pane
 * border) and launch the best candidate fish into `windup`. */
function attemptJump(now: number, ponds: Pond[], counts: Map<PondId, number>, fishRef: { current: FishSim[] }) {
  const candidates: Candidate[] = [];
  for (let i = 0; i < ponds.length; i++) {
    for (let j = i + 1; j < ponds.length; j++) {
      const w = sharedWall(ponds[i].rect, ponds[j].rect);
      if (!w) continue;
      const surplusI = (counts.get(ponds[i].id) ?? 0) - ponds[i].targetCount;
      const deficitJ = ponds[j].targetCount - (counts.get(ponds[j].id) ?? 0);
      candidates.push({ src: ponds[i], dst: ponds[j], wall: w.wall, range: { start: w.start, end: w.end }, score: surplusI + deficitJ });
      const surplusJ = (counts.get(ponds[j].id) ?? 0) - ponds[j].targetCount;
      const deficitI = ponds[i].targetCount - (counts.get(ponds[i].id) ?? 0);
      candidates.push({ src: ponds[j], dst: ponds[i], wall: OPPOSITE[w.wall], range: { start: w.start, end: w.end }, score: surplusJ + deficitI });
    }
  }
  if (!candidates.length) return;
  candidates.sort((a, b) => b.score - a.score);
  // occasionally hop even near balance, so it doesn't go still forever
  const pick = candidates[0].score > 0 || Math.random() < 0.4 ? candidates[0] : null;
  if (!pick) return;
  const { src, dst, wall, range } = pick;
  const horizontal = wall === "left" || wall === "right";

  // a candidate fish is visible, already near the shared wall, and
  // lined up with the stretch the two ponds actually share
  const pool = fishRef.current.filter((f) => {
    if (f.pond !== src.id || f.activity !== "wander" || f.catching || !inView(src, f.x, f.y)) return false;
    if (toWallDist(src, wall, f.x, f.y) > HOP_NEAR) return false;
    const v = toViewport(src, f.x, f.y);
    const along = horizontal ? v.y : v.x;
    return along >= range.start - HOP_RANGE_MARGIN && along <= range.end + HOP_RANGE_MARGIN;
  });
  if (!pool.length) return;
  const fish = pool[Math.floor(Math.random() * pool.length)];

  // cross at the fish's own coordinate along the wall (straight run),
  // land just past it: mirrored point a little way into the other pond
  const v = toViewport(src, fish.x, fish.y);
  const alongV = clamp(horizontal ? v.y : v.x, range.start + 10, range.end - 10);
  let landV: { x: number; y: number };
  if (wall === "right") landV = { x: dst.rect.x + rand(HOP_INSET_MIN, HOP_INSET_MAX), y: alongV };
  else if (wall === "left") landV = { x: dst.rect.x + dst.vw - rand(HOP_INSET_MIN, HOP_INSET_MAX), y: alongV };
  else if (wall === "bottom") landV = { x: alongV, y: dst.rect.y + rand(HOP_BAR_MIN, HOP_BAR_MAX) }; // dst.rect starts below its title bar
  else landV = { x: alongV, y: dst.rect.y + dst.vh - rand(HOP_INSET_MIN, HOP_INSET_MAX) };
  let land = toContent(dst, landV.x, landV.y);
  if (distAt(dst.walls, land.x, land.y) < LAND_CLEAR) {
    const alt = nearestFree(dst.walls, land.x, land.y, LAND_CLEAR);
    if (!alt || Math.hypot(alt.x - land.x, alt.y - land.y) > LAND_SEARCH) return; // nowhere to land — no hop
    land = alt;
  }

  const wallPointC = toContent(src, alongV, alongV); // same value on both axes; pick the right one below
  const wallPoint = horizontal ? wallPointC.y : wallPointC.x;
  fish.jump = { toPond: dst.id, wall, wallPoint, landX: land.x, landY: land.y };
  // coil anchor: COIL_ANCHOR px out from the crossing point
  const dir = WALL_DIR[wall];
  const ex = wall === "left" ? src.scrollX : wall === "right" ? src.scrollX + src.vw : wallPoint;
  const ey = wall === "top" ? src.scrollY : wall === "bottom" ? src.scrollY + src.vh : wallPoint;
  fish.restX = ex - dir[0] * COIL_ANCHOR;
  fish.restY = ey - dir[1] * COIL_ANCHOR;
  fish.activity = "windup";
  fish.sub = toWallDist(src, wall, fish.x, fish.y) < RETREAT_NEAR ? "retreat" : "coil";
  fish.phaseStart = now;
  fish.phaseUntil = now + (fish.sub === "retreat" ? RETREAT_TIMEOUT_MS : rand(COIL_MIN_MS, COIL_MAX_MS));
}
