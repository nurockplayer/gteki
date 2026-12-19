import { describe, expect, it } from "vitest";
import type { Edge } from "@gteki/schema";
import * as THREE from "three";
import { WALK_TRIGGER_M, walkProximity, walkSegments } from "./approach.ts";

type P = { x: number; y: number; z?: number };
const edge = (id: string, mode: Edge["mode"], geometry: P[]) => ({ id, mode, geometry } as unknown as Edge);
const at = (...p: [number, number, number]) => new THREE.Vector3(...p);
const trigger = (edges: Edge[]) => walkProximity(THREE, walkSegments(edges, "jr"));

describe("jr walk approach trigger", () => {
  // Long deck: 60 m straight, a via bend, then 30 m more, all on one level. Nodes (ends) are far from the centre.
  const deck: P[] = [{ x: 0, y: 0, z: 5 }, { x: 60, y: 0, z: 5 }, { x: 60, y: 30, z: 5 }];
  const edges = [edge("rail:jr:gate__platform", "walk", deck)];

  it("fires mid-deck, beyond 12 m of any node, and through the via bend", () => {
    const hit = trigger(edges);
    expect(hit(at(30, 0, 5))).toBe(true);
    expect(hit(at(30, 1.9, 5))).toBe(true);
    expect(hit(at(60, 0, 5))).toBe(true);
    expect(hit(at(61.5, 15, 5))).toBe(true);
  });

  it("does not fire for wrong levels, or off the deck", () => {
    const hit = trigger(edges);
    for (const dz of [8, -8, 4, -4]) expect(hit(at(30, 0, 5 + dz))).toBe(false);
    expect(hit(at(30, 2.1, 5))).toBe(false);
    expect(hit(at(-2.5, 0, 5))).toBe(false);
    expect(hit(at(WALK_TRIGGER_M + 60, 30 + WALK_TRIGGER_M, 5))).toBe(false);
  });

  it("makes no chord across the bend", () => {
    const hit = trigger(edges);
    expect(hit(at(30, 15, 5))).toBe(false);
  });

  it("ignores other lanes, non-walk modes and segments without finite elevation", () => {
    expect(walkSegments([edge("rail:metro:a__b", "walk", deck)], "jr")).toEqual([]);
    expect(walkSegments([edge("rail:jr:a__b", "stairs", deck)], "jr")).toEqual([]);
    const missing = [{ x: 0, y: 0, z: 5 }, { x: 40, y: 0 }, { x: 80, y: 0, z: 5 }];
    expect(walkSegments([edge("rail:jr:a__b", "walk", missing)], "jr")).toEqual([]);
  });

  it("never bridges separate edges", () => {
    const far = [edge("rail:jr:a__b", "walk", [{ x: 0, y: 0, z: 5 }, { x: 5, y: 0, z: 5 }]), edge("rail:jr:c__d", "walk", [{ x: 100, y: 0, z: 5 }, { x: 105, y: 0, z: 5 }])];
    expect(trigger(far)(at(50, 0, 5))).toBe(false);
  });
});
