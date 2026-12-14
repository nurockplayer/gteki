import { describe, expect, it } from "vitest";
import { crosswalk, MetroService } from "./service.ts";
import { wing, town } from "./passage.ts";

describe("Metro and street crossings", () => {
  it("holds the green signal if the cat stops in the street", () => {
    const light = crosswalk();
    for (let i = 0; i < 210; i++) light.advance(0.05, 119);
    expect(light.green).toBe(true);
    expect(Math.abs(light.cab)).toBeGreaterThan(5);
    light.advance(0.06, town.curb + 1);
    expect(light.blocked(wing.limit)).toBe(true);
    let passed = false;
    for (let i = 0; i < 260; i++) {
      light.advance(0.05, wing.limit - 0.15);
      if (Math.abs(light.cab) < 4.36) {
        passed = true;
        expect(light.blocked(119)).toBe(true);
      }
    }
    expect(passed).toBe(true);
    expect(light.green).toBe(true);
  });
  it("only boards at stopped, fully open doors and completes both legs", () => {
    const train = new MetroService();
    train.advance(8.8);
    expect(train.carX).toBeGreaterThan(0);
    train.request();
    train.advance(0.1);
    expect(train.waiting).toBe(true);
    train.cancel();
    expect(train.phase).toBe("platform");
    for (const away of [true, false]) {
      train.request();
      const phases = new Set<string>();
      let prior = 0;
      for (let i = 0; i < 900 && train.away !== away; i++) {
        train.advance(0.057);
        phases.add(train.phase);
        if (train.riding) {
          if ((train.phase === "boarding" && train.boarding < 1) || train.phase === "alighting") {
            expect(train.doors).toBe(1);
            expect(train.carX).toBe(0);
          }
          if (train.speed > 0) expect(train.doors).toBe(0);
          if (train.offset < prior) throw Error("Travel reversed");
          prior = train.offset;
        }
      }
      for (const phase of ["boarding", "running", "arrived", "alighting", "platform"])
        expect(phases.has(phase)).toBe(true);
      expect(train.away).toBe(away);
      expect(train.phase).toBe("platform");
      expect(train.doors).toBe(1);
    }
  });
});
