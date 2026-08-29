import { describe, expect, it } from "vitest";
import { crossfadeGains, semitonesToRate } from "../audio";

describe("crossfade", () => {
  it("ends fully on one deck", () => {
    expect(crossfadeGains(-1)).toEqual([1, 0]);
    const [a, b] = crossfadeGains(1);
    expect(a).toBeCloseTo(0);
    expect(b).toBeCloseTo(1);
  });

  // The point of an equal-power curve: two uncorrelated tracks at the midpoint sum
  // to the same power as either alone. A linear fade gives 0.5 + 0.5 here and dips
  // 3 dB in the middle of every transition.
  it("holds power constant across the sweep", () => {
    for (let x = -1; x <= 1; x += 0.1) {
      const [a, b] = crossfadeGains(x);
      expect(a * a + b * b).toBeCloseTo(1, 5);
    }
  });

  it("clamps out of range", () => {
    expect(crossfadeGains(-4)).toEqual(crossfadeGains(-1));
  });
});

describe("pitch", () => {
  it("reads semitones, not percent", () => {
    expect(semitonesToRate(0)).toBe(1);
    expect(semitonesToRate(12)).toBeCloseTo(2);
    expect(semitonesToRate(-12)).toBeCloseTo(0.5);
  });
});
