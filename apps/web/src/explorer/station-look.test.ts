import { expect, it } from "vitest";
import { resolveStationLook } from "./station-look.ts";

// Only the old walk (next=0) has a day or night look.
const resolve = (query: string, instant: string) => resolveStationLook(new URLSearchParams(`next=0&${query}`), new Date(instant));
const beforeDawn = "2026-11-28T20:59:00Z";
const dawn = "2026-11-28T21:00:00Z";

it("defaults to the Tokyo 06:00–17:59 day window", () => {
  expect(resolve("", beforeDawn)).toBe("night");
  expect(resolve("", dawn)).toBe("day");
  expect(resolve("", "2026-11-29T08:59:00Z")).toBe("day");
  expect(resolve("", "2026-11-29T09:00:00Z")).toBe("night");
  expect(resolve("look=v2", beforeDawn)).toBe("night");
  expect(resolve("look=auto", "2026-11-29T08:59:00Z")).toBe("day");
});

it("leaves the rail preview on its own camera and scenery setup", () => {
  for (const query of ["station=shinjuku", "station=shinjuku&next=1", "look=day", "next=1&look=day"])
    expect(resolveStationLook(new URLSearchParams(query), new Date(dawn))).toBeUndefined();
});

it("uses a pinned QA band unless look explicitly overrides it", () => {
  for (const band of ["morning", "midday", "day", "afternoon"]) {
    expect(resolve(`qaTimeBand=${band}`, beforeDawn)).toBe("day");
  }
  for (const band of ["night", "evening", "dusk"]) {
    expect(resolve(`qaTimeBand=${band}`, dawn)).toBe("night");
  }
  expect(resolve("qaTimeBand=night&look=day", beforeDawn)).toBe("day");
  expect(resolve("qaTimeBand=morning&look=night", dawn)).toBe("night");
  expect(resolve("qaTimeBand=morning&look=legacy", beforeDawn)).toBe("day");
  expect(resolve("look=legacy", beforeDawn)).toBe("night");
  expect(resolve("look=anime", beforeDawn)).toBe("day");
  expect(resolve("look=dusk", dawn)).toBe("night");
});
