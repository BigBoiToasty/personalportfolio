/**
 * Every tunable number the fish sim uses, in one place. Pulled out of
 * PondContext.tsx so the actual behavior code (kinematics.ts, simulation.ts)
 * reads as logic instead of logic-interleaved-with-magic-numbers.
 */

export const FISH_COUNT = 10;
export const FISH_COUNT_NARROW = 6; // phones (≤640px): the text column fills most of the width
export const RARE_CHANCE = 0.12;
export const CATCH_RADIUS = 28;
export const HOME_KOI_SCALE = 1.35; // home koi are drawn bigger (index.css), so they're caught from further out too

// ripples: the cursor makes a normal ripple when it starts moving and another
// where it stops, with a wake of small ones in between; big ones come from
// clicks and hops
export const SCARE_RADIUS = 200;
export const SCARE_RADIUS_SMALL = 90;
export const FLEE_STRENGTH = 5.5;
export const FLEE_STRENGTH_SMALL = 2.5;
export const RIPPLE_LIFE_MS = 900; // < BAIT_IDLE_MS, so the last wake ripple has
// expired by the time a fish is sent to the cursor
export const RIPPLE_VISUAL_MS = 1600; // = the CSS ripple animation length
export const TRAIL_MIN_MS = 220;
export const TRAIL_MIN_PX = 55;
export const PANE_TRAIL_SPACING = 2.5; // section panels: wake ripples this many times sparser
export const HOME_TRAIL_SPACING = 0.7; // home page: a denser wake
export const MOVE_START_MS = 400; // no moves for this long ⇒ the next move is a "start"
export const MOVE_STOP_MS = 300; // no moves for this long while moving ⇒ a "stop"; long enough that a brief hesitation isn't one
export const RIPPLE_VISUAL_CAP = 10; // beyond this, wake ripples are physics-only

// steering
export const WANDER_JITTER = 0.02;
export const WANDER_DECAY = 0.6;
export const WANDER_MAX = 0.9;
export const WANDER_STRENGTH = 0.8;
export const TURN_RATE = Math.PI * 0.7;
export const TURN_RATE_FLEEING = Math.PI * 1.3;
export const HEADING_SMOOTH = 0.25; // low-pass on the steering target — forces that nearly cancel can't flip it per frame
export const SPEED_EASE = 3; // 1/s — how fast speed relaxes toward its target (post-hop glide, wall slow-downs)

// walls (text lines + pond edges) via the distance field in walls.ts
export const AVOID_DIST = 44; // px — start curving away this far out
export const AVOID_STRENGTH = 5;
export const LOOKAHEAD = 34; // px ahead to probe; a low reading turns the fish before it arrives
export const LOOKAHEAD_STRENGTH = 3;
export const WALL_ROOM = 20; // px a fish's centre keeps off the home text block, so its body stays clear
export const MIN_CLEAR = 5; // never step to a spot closer than this to a wall
export const ESCAPE_CLEAR = 24; // an "escaping" fish heads for open water at least this clear — past the line gap, not onto its edge
export const ESCAPE_SPEED = 1.5;
export const ESCAPE_TIMEOUT_MS = 1200; // still not clear after this ⇒ pick a fresh target once, then re-enter from an edge
export const BLOCKED_MS = 150; // steps refused for this long ⇒ stuck, flee
export const STALL_MS = 400; // moved < STALL_PX in this long ⇒ jittering in place, flee
export const STALL_PX = 6;
// settle → clear → lock (per pond, after every wall rebuild)
export const CLEAR_OUT = 12; // while settling, anything closer than this to text is sent out
export const SETTLE_MIN_MS = 150; // let layout finish before locking
export const SETTLE_MAX_MS = 1500; // failsafe: lock anyway, re-entering any fish still inside
export const SWIM_IN_OUTSIDE = 24; // px past the visible edge a new arrival starts from
export const SWIM_IN_INSIDE = 40; // px inside the edge it heads for
export const AWAY_MARGIN = 60; // open-edged pond: this far off-screen counts as gone
export const AWAY_PULL = 1.2; // gentle steer back toward the screen once past the edge
export const AWAY_MIN_MS = 2000;
export const AWAY_MAX_MS = 5000;

// AFK bite: the idle cursor is the target — a fish approaches, noses at the
// pointer a few times (never covering it), then either swims over it — which
// is the catch — or turns away and wanders on. Clicking a nibbling fish
// catches it through the ordinary click-on-fish path.
export const BAIT_IDLE_MS = 1100;
export const BAIT_CLEAR = 16; // the cursor needs this much open water around it
export const APPROACH_SPEED = 0.6;
export const APPROACH_STRENGTH = 4.5;
export const APPROACH_TIMEOUT_MS = 4000; // stuck behind text? lose interest
export const REST_DIST = 30; // px from the cursor the fish parks (centre)
export const NIBBLE_REACH = 20; // px from the cursor the centre gets to on a nibble — nose just touches, body never covers
export const NIBBLE_MIN = 2;
export const NIBBLE_MAX = 3;
export const NIBBLE_LUNGE_MS = 110;
export const NIBBLE_BACK_MS = 160;
export const NIBBLE_WAIT_MIN_MS = 350;
export const NIBBLE_WAIT_MAX_MS = 900;
export const TAKE_CHANCE = 0.35;
export const TAKE_MS = 180;
export const BITE_COOLDOWN_MIN_MS = 1500;
export const BITE_COOLDOWN_MAX_MS = 3000;

// hop between adjacent ponds: wind up (back off, face the wall, coil), charge
// straight at it, leap just over
export const JUMP_MIN_MS = 9000;
export const JUMP_SPREAD_MS = 9000;
export const HOP_NEAR = 220; // only fish already this close to the shared wall are candidates
export const HOP_RANGE_MARGIN = 30;
export const COIL_ANCHOR = 90; // px from the wall the fish coils at
export const RETREAT_NEAR = 70; // closer than this glides back to the anchor first
export const RETREAT_TIMEOUT_MS = 800;
export const COIL_MIN_MS = 500;
export const COIL_MAX_MS = 800;
export const COIL_DRIFT = 8; // px it slides backward while coiling
export const CHARGE_ACCEL = 600; // px/s^2
export const CHARGE_MAX_SPEED = 2.4; // × base
export const CHARGE_TIMEOUT_MS = 2500; // give up (just wander on) if the wall somehow isn't reached
export const TURN_RATE_CHARGE = Math.PI * 2.5;
export const LAUNCH_DIST = 14; // px before the visible edge
export const HOP_INSET_MIN = 28; // landing depth into the destination's visible window
export const HOP_INSET_MAX = 56;
export const HOP_BAR_MIN = 20; // landing depth below a lower pane's content top (clears its title bar)
export const HOP_BAR_MAX = 40;
export const LAND_CLEAR = 16;
export const LAND_SEARCH = 60; // how far a blocked landing may shift; else the hop is cancelled
export const FLIGHT_MIN_MS = 300;
export const FLIGHT_MAX_MS = 480;
export const FLIGHT_PEAK_MIN = 18;
export const FLIGHT_PEAK_MAX = 26;
export const FLIGHT_PITCH_DEG = 10;
export const FLIGHT_ARCH_DEG = 10;
export const FLIGHT_LIFT_SCALE = 0.3; // 1.0 → 1.3 → 1.0 over the arc
export const DIVE_START = 0.88; // fraction of the flight where it starts going under
export const DIVE_OPACITY = 0.55;
export const DIVE_SCALE = 0.9;
export const SURFACE_MS = 180; // = --animate-koi-land, the landing squash
export const LAND_SPEED_KEEP = 0.6;
export const ADJACENCY_TOL = 24; // px gap tolerance between two pane rects to count as touching (divider + borders ≈ 10px)

// placement — nothing ever pops into existence: a fish keeps its viewport
// spot if a pond still covers it, otherwise it swims in from the nearest edge
export const START_MIN_MS = 300;
export const START_SPREAD_MS = 3000;
export const RESTART_MIN_MS = 200;
export const RESTART_SPREAD_MS = 600;

// procedural tail: θ = sin(phase) · A, phase advancing at a speed-driven
// rate, amplitude damped toward rest when slow
export const TAIL_BASE_HZ = 0.7; // beats/s when hovering
export const TAIL_HZ_PER_PX = 1 / 110; // extra beats/s per px/s of speed
export const TAIL_FAST_HZ = 1.2; // bonus while fleeing / charging
export const POSE_MS = 30; // redraw a fish's pose at most this often (~30fps); it still moves every frame
export const REAR_MAX_DEG = 6;
export const TAIL_MAX_DEG = 16;
export const FIN_MAX_DEG = 8;

// boids (per pond): separation inside SEP_RADIUS, alignment + cohesion within sight
export const SEP_RADIUS = 30;
export const SIGHT_RADIUS = 100;
export const FLOCK_SEP = 3;
export const FLOCK_ALIGN = 0.8;
export const FLOCK_COHERE = 0.6;
export const FLOCK_MAX_FORCE = 2.5;

// a fast cursor sweep is a threat: big ripple + an immediate velocity surge away
export const CURSOR_FLEE_SPEED = 1500; // px/s
export const CURSOR_FLEE_COOLDOWN_MS = 400;
export const FLEE_SURGE = 2.5; // × base speed, instantly
