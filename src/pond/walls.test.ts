import { describe, expect, it } from "vitest";
import { buildWalls, distAt, gradAt, nearestFree, textDistAt } from "./walls";

// a 200x100 pond with one text block in the middle
function pond() {
  return buildWalls(200, 100, [{ x: 80, y: 40, w: 40, h: 20 }]);
}

describe("buildWalls / textDistAt", () => {
  it("is zero anywhere inside the text rect", () => {
    const wl = pond();
    expect(textDistAt(wl, 100, 50)).toBe(0);
  });

  it("grows the further a point is from the text", () => {
    const wl = pond();
    const near = textDistAt(wl, 70, 50); // just outside the left edge
    const far = textDistAt(wl, 10, 50); // far to the left
    expect(far).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(0);
  });

  it("an empty pond has no walls anywhere", () => {
    const wl = buildWalls(100, 100, []);
    expect(textDistAt(wl, 50, 50)).toBeGreaterThan(1000);
  });
});

describe("distAt (text + pond edges)", () => {
  it("counts the pond edge as a wall too", () => {
    const wl = pond();
    expect(distAt(wl, 3, 50)).toBe(3); // 3px from the left edge, far from the text
    expect(distAt(wl, 197, 50)).toBe(3); // 3px from the right edge
  });

  it("is the minimum of the text distance and every edge distance", () => {
    const wl = pond();
    // dead centre of a 200x100 pond: edges are all ≥50px away, text is 0
    expect(distAt(wl, 100, 50)).toBe(0);
  });
});

describe("gradAt", () => {
  it("points away from the text", () => {
    const wl = pond();
    const g = gradAt(wl, 70, 50); // just left of the text block
    expect(g.x).toBeLessThan(-0.9); // strongly leftward, away from the block
    expect(Math.hypot(g.x, g.y)).toBeCloseTo(1, 1); // unit vector
  });

  it("points away from the nearest edge out in open water", () => {
    const wl = pond();
    const g = gradAt(wl, 3, 50); // hugging the left edge, far from the text
    expect(g.x).toBeGreaterThan(0.9); // pushed back to the right, into the pond
  });

  it("is zero on a perfectly flat field (no walls, no edges nearby)", () => {
    const wl = buildWalls(1000, 1000, []);
    const g = gradAt(wl, 500, 500);
    expect(g).toEqual({ x: 0, y: 0 });
  });
});

describe("nearestFree", () => {
  it("finds a cell with at least minDist clearance", () => {
    const wl = pond();
    const free = nearestFree(wl, 100, 50, 12); // starts dead centre of the text
    expect(free).not.toBeNull();
    expect(distAt(wl, free!.x, free!.y)).toBeGreaterThanOrEqual(12);
  });

  it("returns null when nothing in the pond clears minDist", () => {
    const wl = buildWalls(20, 20, []); // a tiny pond — nowhere is 50px from an edge
    expect(nearestFree(wl, 10, 10, 50)).toBeNull();
  });

  it("already-clear points return themselves (distance zero)", () => {
    const wl = pond();
    const free = nearestFree(wl, 10, 50, 5);
    expect(free).not.toBeNull();
    expect(Math.hypot(free!.x - 10, free!.y - 50)).toBeLessThan(8); // within one cell
  });
});
