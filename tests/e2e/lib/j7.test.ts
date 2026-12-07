import { describe, expect, it } from "vitest";
import { summariseJ7, type J7Sample } from "./j7.ts";

// Recorded from the desktop journey reel in E2E run 47178415081, sample 15.
const recordedRide: J7Sample = {
  index: 15,
  mode: "escalator",
  arrival: false,
  camera: { lock: 1 },
  ride: { farEndY: 0.5624261506125471, leftM: 33.702925384472465, cat: { x: 0.46297150238059587, y0: 0.46078204369128706, y1: 1.0068991097722586 } },
  axisDeg: 7.499999999999819,
};
const betweenRides: J7Sample = {
  index: 35,
  mode: "escalator",
  arrival: false,
  camera: { lock: 0.33607681755829877 },
  ride: { farEndY: 0.745136312411934, leftM: 41.367892952388246, cat: { x: 0.38430739570728506, y0: 0.3858050285817307, y1: 0.8590858893660872 } },
  axisDeg: 10.073133293613179,
};
const recordedRideFrame: J7Sample = {
  index: 16,
  mode: "escalator",
  arrival: false,
  camera: { lock: 1 },
  ride: { farEndY: 0.5625489120989007, leftM: 31.702925384470873, cat: { x: 0.46329936200100025, y0: 0.46095755591757487, y1: 1.0031524258961633 } },
  axisDeg: 7.499999999999819,
};
const secondRide: J7Sample = {
  index: 36,
  mode: "escalator",
  arrival: false,
  camera: { lock: 1 },
  ride: { farEndY: 0.5652616836172625, leftM: 38.96865971945829, cat: { x: 0.4704752553788302, y0: 0.46685653027433566, y1: 1.0211912047648255 } },
  axisDeg: 7.50000000000011,
};

describe("J7 journey check", () => {
  it("passes an on-axis recorded ride and fails when that ride is rotated off-axis", () => {
    expect(summariseJ7([recordedRide]).status).toBe("pass");
    expect(summariseJ7([{ ...recordedRide, axisDeg: 90 }]).status).toBe("fail");
  });

  it("reports both rides and the recorded camera lock values", () => {
    const j7 = summariseJ7([recordedRide, recordedRideFrame, betweenRides, secondRide]);
    expect(j7.rideCount).toBe(2);
    expect(j7.lockMin).toBe(0.33607681755829877);
    expect(j7.lockMedian).toBe(1);
  });
});
