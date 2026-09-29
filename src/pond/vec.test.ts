import { describe, expect, it } from "vitest";
import { angleDiff, clamp, flock, fromAngle, lerp, lerpAngle, limit, norm, rand, steer, sub, vec } from "./vec";

describe("vec basics", () => {
  it("sub/vec are plain arithmetic", () => {
    expect(sub(vec(5, 3), vec(2, 1))).toEqual({ x: 3, y: 2 });
  });

  it("norm returns a unit vector", () => {
    const n = norm(vec(3, 4));
    expect(Math.hypot(n.x, n.y)).toBeCloseTo(1);
    expect(n.x).toBeCloseTo(0.6);
    expect(n.y).toBeCloseTo(0.8);
  });

  it("norm of the zero vector is zero, not NaN", () => {
    expect(norm(vec(0, 0))).toEqual({ x: 0, y: 0 });
  });

  it("limit caps magnitude but leaves shorter vectors alone", () => {
    const capped = limit(vec(30, 40), 10); // len 50
    expect(Math.hypot(capped.x, capped.y)).toBeCloseTo(10);
    const short = vec(1, 1);
    expect(limit(short, 10)).toEqual(short);
  });

  it("fromAngle round-trips with atan2", () => {
    const v = fromAngle(Math.PI / 2, 5);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeCloseTo(5);
  });
});

describe("clamp / rand", () => {
  it("clamp holds values inside [lo, hi]", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });

  it("rand never leaves its range", () => {
    for (let i = 0; i < 200; i++) {
      const v = rand(2, 9);
      expect(v).toBeGreaterThanOrEqual(2);
      expect(v).toBeLessThanOrEqual(9);
    }
  });
});

describe("angle helpers", () => {
  it("angleDiff takes the short way around the wrap", () => {
    // from just past +π to just past −π is a tiny step forward, not almost a full turn
    const d = angleDiff(Math.PI - 0.1, -Math.PI + 0.1);
    expect(Math.abs(d)).toBeCloseTo(0.2, 5);
  });

  it("lerpAngle at t=0.5 lands halfway around the short way", () => {
    const mid = lerpAngle(0, Math.PI / 2, 0.5);
    expect(mid).toBeCloseTo(Math.PI / 4);
  });

  it("lerp is plain linear interpolation", () => {
    expect(lerp(0, 10, 0.3)).toBeCloseTo(3);
  });
});

describe("steer", () => {
  it("returns zero once already moving at the desired velocity", () => {
    const vel = vec(5, 0);
    expect(steer(vel, vec(5, 0), 10)).toEqual({ x: 0, y: 0 });
  });

  it("caps the steering force at maxForce", () => {
    const f = steer(vec(0, 0), vec(100, 0), 3);
    expect(Math.hypot(f.x, f.y)).toBeCloseTo(3);
  });
});

describe("flock (boids)", () => {
  const opts = { sepRadius: 30, sightRadius: 100, maxSpeed: 80, maxForce: 3, sep: 3, align: 1, cohere: 1 };

  it("pushes away from a neighbour closer than sepRadius", () => {
    const self = { pos: vec(0, 0), vel: vec(80, 0) };
    // neighbour due east and well inside the separation radius
    const f = flock(self, [{ pos: vec(10, 0), vel: vec(80, 0) }], opts);
    expect(f.x).toBeLessThan(0); // steers west, away from the neighbour
  });

  it("is unaffected by a neighbour outside sight range", () => {
    const self = { pos: vec(0, 0), vel: vec(80, 0) };
    const f = flock(self, [{ pos: vec(500, 500), vel: vec(0, 0) }], opts);
    expect(f).toEqual({ x: 0, y: 0 });
  });

  it("aligns toward the average heading of visible flockmates", () => {
    const self = { pos: vec(0, 0), vel: vec(80, 0) }; // heading east
    // two flockmates heading due south, both within sight but outside separation
    const neighbours = [
      { pos: vec(50, 0), vel: vec(0, 80) },
      { pos: vec(0, 50), vel: vec(0, 80) },
    ];
    const f = flock(self, neighbours, opts);
    expect(f.y).toBeGreaterThan(0); // steers to pick up some southward component
  });

  it("returns zero force with no neighbours", () => {
    const self = { pos: vec(0, 0), vel: vec(80, 0) };
    expect(flock(self, [], opts)).toEqual({ x: 0, y: 0 });
  });
});
