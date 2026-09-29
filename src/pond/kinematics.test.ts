import { describe, expect, it } from "vitest";
import type { Pond } from "./types";
import { distAt, textDistAt } from "./walls";
import { distFn, inView, outOfView, rectDist, sharedWall, toContent, toViewport, toWallDist } from "./kinematics";

// only the numeric fields these pure helpers actually read — a Pond has DOM
// handles and a distance field too, which none of these functions touch.
function fakePond(overrides: Partial<Pond> = {}): Pond {
  return {
    rect: { x: 100, y: 50, w: 300, h: 200 },
    vw: 300,
    vh: 200,
    scrollX: 0,
    scrollY: 0,
    edges: "wall",
    ...overrides,
  } as Pond;
}

describe("toContent / toViewport", () => {
  it("are inverses of each other", () => {
    const p = fakePond();
    const c = toContent(p, 150, 90); // a viewport point
    const back = toViewport(p, c.x, c.y);
    expect(back.x).toBeCloseTo(150);
    expect(back.y).toBeCloseTo(90);
  });

  it("accounts for scroll offset", () => {
    const p = fakePond({ scrollX: 40, scrollY: 10 });
    const c = toContent(p, p.rect.x, p.rect.y); // top-left of the visible window
    expect(c).toEqual({ x: 40, y: 10 }); // that's scrollX/scrollY in content space
  });
});

describe("inView / outOfView", () => {
  it("a point inside the visible window is in view and 0 out-of-view", () => {
    const p = fakePond();
    expect(inView(p, 50, 50)).toBe(true);
    expect(outOfView(p, 50, 50)).toBe(0);
  });

  it("a point past the edge is not in view and reports its distance out", () => {
    const p = fakePond(); // content window is [0,300] x [0,200]
    expect(inView(p, 350, 50)).toBe(false);
    expect(outOfView(p, 350, 50)).toBe(50);
  });

  it("out-of-view distance is Euclidean past a corner", () => {
    const p = fakePond();
    expect(outOfView(p, 330, 230)).toBeCloseTo(Math.hypot(30, 30));
  });
});

describe("toWallDist", () => {
  it("measures perpendicular distance to each named edge", () => {
    const p = fakePond();
    expect(toWallDist(p, "right", 280, 100)).toBeCloseTo(20);
    expect(toWallDist(p, "left", 20, 100)).toBeCloseTo(20);
    expect(toWallDist(p, "bottom", 100, 180)).toBeCloseTo(20);
    expect(toWallDist(p, "top", 100, 20)).toBeCloseTo(20);
  });
});

describe("rectDist", () => {
  it("is zero for a point inside the rect", () => {
    const p = fakePond();
    expect(rectDist(p, 150, 90)).toBe(0);
  });

  it("is the Euclidean distance to the nearest edge/corner otherwise", () => {
    const p = fakePond(); // viewport rect [100,400] x [50,250]
    expect(rectDist(p, 420, 90)).toBeCloseTo(20); // 20px right of the right edge
    expect(rectDist(p, 420, 270)).toBeCloseTo(Math.hypot(20, 20)); // past the bottom-right corner
  });
});

describe("sharedWall", () => {
  it("finds a shared vertical border between two side-by-side rects", () => {
    const a = { x: 0, y: 0, w: 100, h: 100 };
    const b = { x: 100, y: 0, w: 100, h: 100 }; // touches a's right edge exactly
    const w = sharedWall(a, b);
    expect(w?.wall).toBe("right"); // from a's perspective, b is to the right
    expect(w?.start).toBe(0);
    expect(w?.end).toBe(100);
  });

  it("is symmetric — swapping the rects flips the wall", () => {
    const a = { x: 0, y: 0, w: 100, h: 100 };
    const b = { x: 100, y: 0, w: 100, h: 100 };
    expect(sharedWall(b, a)?.wall).toBe("left");
  });

  it("returns null for rects that don't touch", () => {
    const a = { x: 0, y: 0, w: 100, h: 100 };
    const b = { x: 500, y: 500, w: 100, h: 100 };
    expect(sharedWall(a, b)).toBeNull();
  });

  it("returns null when the touching edge overlaps too little to hop across", () => {
    const a = { x: 0, y: 0, w: 100, h: 100 };
    const b = { x: 100, y: 95, w: 100, h: 100 }; // adjacent, but only a 5px sliver overlaps
    expect(sharedWall(a, b)).toBeNull();
  });
});

describe("distFn", () => {
  it("an open pond (home) ignores its own edges — only text blocks", () => {
    expect(distFn(fakePond({ edges: "open" }))).toBe(textDistAt);
  });

  it("a walled pond (panels) treats its own edges as walls too", () => {
    expect(distFn(fakePond({ edges: "wall" }))).toBe(distAt);
  });
});
