import { type Area, mountAreas } from "@gteki/scene-api/areas";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { bodyBlock, hitNormal, slideAlong } from "../../../apps/web/src/explorer/bodyCollision.ts";
import { FOLLOW, followPose } from "../../../apps/web/src/explorer/followCamera.ts";
import { prepareRayTrees } from "../../../apps/web/src/explorer/meshBvh.ts";
import { castAll, type ExplorerTargets, explorerTargets } from "../../../apps/web/src/explorer/raycast.ts";
import { acceptGround } from "../../../apps/web/src/explorer/walker.ts";
import { cityBlocks } from "../../../apps/web/src/grand/city.ts";
import { Nav, type P2 } from "../../../apps/web/src/grand/nav.ts";
import { buildNav } from "../../../apps/web/src/grand/plan.ts";
import { DOORS } from "../../../pilots/shin-koenji/scene/train.ts";
import { catalogPart } from "../../shared/catalog-placement.ts";
import oedo from "../data/plan.json" with { type: "json" };
import { positions } from "../data/rail/positions.ts";
import { LANES, LINK } from "../scene/areas/m08-platform-east.ts";
import { BENCHES, COLUMNS, DECK, doorMatrices, EAST, F, STAIR, VOLUME, Y } from "../scene/areas/m08-platform-plan.ts";
import { platformGround } from "../scene/areas/m08-platform.ts";

const DT = 1 / 60, WALK = 1.45 * DT;
const ray = new THREE.Raycaster();
let targets: ExplorerTargets, scene: StationScene;

beforeAll(async () => {
  const area: Area = {
    bounds: new THREE.Box3(new THREE.Vector3(-1000, -20, -1000), new THREE.Vector3(1000, 20, 1000)),
    ground: async () => platformGround(),
    draw: async () => ({ root: new THREE.Group() }),
  };
  const ctx = {
    mountChunk(chunk: Pick<StationScene, "walkable" | "colliders" | "cameraBlockers">) { targets = explorerTargets(chunk.walkable, chunk.colliders ?? [], chunk.cameraBlockers); },
  } as unknown as SceneContext;
  scene = mountAreas(ctx, { root: new THREE.Group(), walkable: [], dispose() {} } as unknown as StationScene, [async () => area]);
  scene.approach!(new THREE.Vector3());
  await scene.railLoadingAt!(new THREE.Vector3());
  prepareRayTrees(targets.camera);
});

const cast = (origin: THREE.Vector3, direction: THREE.Vector3, far: number) => {
  ray.set(origin, direction);
  ray.near = 0;
  ray.far = far;
  const hit = castAll(ray, targets.collider)[0];
  return hit ? { distance: hit.distance, normal: hitNormal(hit, direction) } : null;
};

/** One frame of the Explorer's stepWalk, as in areas.test.ts. Returns false when the next step has no floor. */
function step(p: THREE.Vector3, toward: P2): boolean {
  scene.carryWalker!(p, DT, false);
  const d = Math.hypot(toward[0] - p.x, toward[1] - p.z), k = Math.min(WALK, d) / (d || 1);
  let target = new THREE.Vector3(p.x + (toward[0] - p.x) * k, p.y, p.z + (toward[1] - p.z) * k);
  const block = bodyBlock(p, target, cast, 0.3);
  if (block) {
    const slid = slideAlong(p, target, block.normal);
    if (!slid) return true;
    target = new THREE.Vector3(slid.x, p.y, slid.z);
    if (bodyBlock(p, target, cast, 0.3)) return true;
  }
  ray.set(new THREE.Vector3(target.x, p.y + 0.5, target.z), new THREE.Vector3(0, -1, 0));
  ray.near = 0;
  ray.far = 1.45;
  const ground = castAll(ray, targets.ground)[0]?.point.y ?? null;
  if (!acceptGround(p.y, ground)) return false;
  p.set(target.x, THREE.MathUtils.damp(p.y, ground!, 18, DT), target.z);
  return true;
}
const start = (u: number, w: number) => { const [x, z] = F.to(u, w); return new THREE.Vector3(x, Y, z); };

function follow(path: readonly P2[]): void {
  const p = start(...path[0]!);
  for (const q of path.slice(1)) {
    const to = F.to(...q);
    for (let i = 0, best = Infinity, at = 0; ; i++) {
      const left = Math.hypot(to[0] - p.x, to[1] - p.z);
      if (left <= 0.12) break;
      if (left < best - 0.01) { best = left; at = i; }
      if (i - at > 200) throw new Error(`stuck at ${F.from(p.x, p.z).map(v => v.toFixed(1))} on the way to ${q}`);
      step(p, to);
    }
    expect(p.y).toBeCloseTo(Y, 2);
  }
}
/** Pushes the walker one way for `seconds` and returns where it stands, in deck metres. */
function push(u: number, w: number, du: number, dw: number, seconds = 5): { u: number; w: number; floor: boolean } {
  const p = start(u, w), to = F.to(u + du * 100, w + dw * 100);
  let floor = true;
  for (let i = 0; i < seconds * 60; i++) floor = step(p, to) && floor;
  const [pu, pw] = F.from(p.x, p.z);
  return { u: pu, w: pw, floor };
}

describe("the M08 platform under the Explorer's walker", () => {
  it.each([1, -1])("walks the whole edge on side %i, both ways", side => {
    const w = 4 * side, end = DECK.half - 0.7;
    follow([[-end, w], [end, w], [-end, w]]);
  });

  it("walks round each stair, column and bench", () => {
    const loop = (u0: number, u1: number, w: number, w1 = -w): P2[] => [[u0, w1], [u1, w1], [u1, w], [u0, w], [u0, w1]];
    for (const e of [-1, 1]) follow(loop(e * (STAIR.mouth - 1), e * (STAIR.back + 0.8), 3.4));
    for (const [u, w] of COLUMNS) follow(loop(u - 0.9, u + 0.9, w + 0.9, w - 0.9));
    for (const u of BENCHES) follow(loop(u - 4, u + 4, 1.6));
  }, 30_000);

  it("stops at the doors, the end walls, the stairs and the columns, always with floor underfoot", () => {
    for (const side of [-1, 1]) for (let u = -DECK.half + 0.5; u < DECK.half; u += 1) {
      const at = push(u, 4 * side, 0, side, 1.5);
      expect(at.floor).toBe(true);
      expect(at.w * side).toBeLessThan(DECK.doorLine - 0.25);
      expect(at.w * side).toBeGreaterThan(4.2);
    }
    for (const e of [-1, 1]) {
      for (let w = -4.4; w <= 4.4; w += 0.8) {
        const at = push(e * (DECK.half - 1), w, e, 0, 2);
        expect(at.floor).toBe(true);
        expect(at.u * e).toBeLessThan(DECK.half - 0.25);
      }
      for (const w of [-1.8, 0, 1.8]) expect(push(e * (STAIR.mouth - 1), w, e, 0, 2).u * e).toBeLessThan(STAIR.mouth - 0.25);
    }
    // Head on, the walker slides off the round column, so what counts is the distance kept from its middle.
    for (const [u, w] of COLUMNS) for (const seconds of [0.5, 0.75, 1, 1.25, 1.5]) {
      const at = push(u - 1.2, w, 1, 0, seconds);
      expect(Math.hypot(at.u - u, at.w - w)).toBeGreaterThan(0.5);
    }
  }, 30_000);

  it("holds at both ends of both edges when pushed diagonally into the corner", () => {
    for (const e of [-1, 1]) for (const side of [-1, 1]) {
      const at = push(e * 58, 3.5 * side, e, side, 6);
      expect(at.floor).toBe(true);
      expect(at.u * e).toBeLessThan(DECK.half - 0.25);
      expect(at.w * side).toBeLessThan(DECK.doorLine - 0.25);
    }
  });
});

describe("M08 East under the Explorer’s walker", () => {
  const [gx, gy, floor] = positions.find(p => p.id === "m08-east-gate")!.enu!;
  const hall = (x: number, z: number): P2 => [gx! + x, -gy! + z];
  const atHall = (x: number, z: number) => new THREE.Vector3(gx! + x, floor!, -gy! + z);
  const walk = (p: THREE.Vector3, ...points: P2[]) => {
    for (const q of points) {
      const steps = Math.ceil(Math.hypot(q[0] - p.x, q[1] - p.z) / WALK);
      for (let i = 0; i < steps + 4; i++) {
        if (!step(p, q)) throw Error(`lost floor at ${p.toArray()}`);
        ray.set(p.clone().setY(p.y + 0.25), new THREE.Vector3(0, 1, 0));
        ray.far = 1.6;
        if (castAll(ray, targets.camera).length) throw Error(`low ceiling at ${p.toArray()}`);
      }
      expect(Math.hypot(q[0] - p.x, q[1] - p.z), `stuck at ${p.toArray()} toward ${q}`).toBeLessThan(0.05);
    }
  };

  it("climbs and descends across both halves of the East stairs from both edges, through the JR bank and back", () => {
    for (const side of [-1, 1]) for (const offset of [0.4, 0.6, 0.8]) {
      const p = start(51, side * 4), w = offset * side;
      const path = [F.to(48.5, side * 4), F.to(48.5, w), F.to(60.5, w), hall(-5, -3.5)];
      walk(p, ...path, hall(-0.46, -2), hall(-0.46, 2));
      expect(p.y).toBeCloseTo(floor!, 2);
      walk(p, hall(-1.445, 2), hall(-1.445, -2), ...path.reverse(), F.to(51, side * 4));
      expect(p.y).toBeCloseTo(Y, 2);
    }
  }, 30_000);

  it("leaves a comfortable camera boom through a full turn on the top landing", () => {
    const head = start(60.4, 0).setY(floor! + 1.6);
    for (let i = 0; i < 24; i++) {
      const { pivot, back } = followPose(head, i * Math.PI / 12, -0.12);
      ray.set(pivot, back);
      ray.far = FOLLOW.comfortDistance + FOLLOW.clearance;
      expect(castAll(ray, targets.camera).length).toBe(0);
    }
  });

  it("keeps closed one-way shutters out of camera rays but retains the gate cabinets", () => {
    for (const { left, right, z, dir } of LANES) {
      const p = atHall((left + right) / 2, z + dir * 0.5);
      scene.carryWalker!(p, DT, false);
      const back = new THREE.Vector3(0, 0, -dir);
      expect(cast(p.setY(floor! + 0.5), back, 1)).not.toBeNull();
      expect(castAll(ray, targets.camera)).toHaveLength(0);
      const cabinet = atHall(left, z + dir * 1.2).setY(floor! + 0.5);
      expect(cast(cabinet, back, 1)).not.toBeNull();
      expect(castAll(ray, targets.camera).length).toBeGreaterThan(0);
    }
  });

  it("lets each lane pass only its signed way and closes the gaps beside the banks", () => {
    for (const [z, lanes] of [[0, [-2.415, -1.445, -0.46, 1.945, 2.915]], [-7.15, [-1.3, -0.3, 0.7, 1.7]]] as const) {
      lanes.forEach((x, i) => {
        const d = (i % 2 ? -1 : 1) * (z ? -1 : 1);
        const p = atHall(x, z - d * 1.5);
        walk(p, hall(x, z + d * 1.5));
        for (let j = 0; j < 130; j++) if (!step(p, hall(x, z - d * 1.5))) throw Error("missing gate floor");
        expect((p.z + gy! - z) * d).toBeGreaterThan(0.25);
      });
      for (const x of [-5.5, -3.5, 4, 5.5]) {
        const d = z ? -1 : 1, p = atHall(x, z - d * 1.5);
        for (let j = 0; j < 130; j++) if (!step(p, hall(x, z + d * 1.5))) throw Error("missing side floor");
        expect((p.z + gy! - z) * d).toBeLessThan(-0.25);
      }
    }
  });
});

describe("the platform doors", () => {
  it("stand at Shin-koenji's 18 doors on both edges, facing the track", async () => {
    const part = await catalogPart(new URL("../../../assets/library/platform-half/mobile/glb/gteki_platform_half_gate_l6000.glb", import.meta.url));
    const box = new THREE.Box3().setFromObject(part);
    const doors = doorMatrices().map(m => box.clone().applyMatrix4(m));
    for (const side of [-1, 1]) {
      const own = doors.filter(d => (d.min.z + d.max.z) * side > 0).sort((a, b) => a.min.x - b.min.x);
      expect(own.map(d => Math.round((d.min.x + d.max.x) / 2))).toEqual(DOORS);
      for (const d of own) {
        const [near, far] = [Math.min(...[d.min.z, d.max.z].map(Math.abs)), Math.max(...[d.min.z, d.max.z].map(Math.abs))];
        expect(near).toBeCloseTo(DECK.doorLine, 1);
        expect(far).toBeLessThan(DECK.edge);
      }
    }
  });
});

describe("the platform's place in the ground", () => {
  /** Plan distance between two outlines in renderer x, z. 0 when they overlap. */
  const within = (poly: readonly P2[], [x, z]: P2) => poly.reduce((odd, a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    return (a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0] ? !odd : odd;
  }, false);
  const toOutline = ([x, z]: P2, poly: readonly P2[]) => Math.min(...poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length]!, ex = b[0] - a[0], ez = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
    return Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t);
  }));
  const crosses = (a: readonly P2[], b: readonly P2[]) => {
    const side = (p: P2, q: P2, r: P2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    return a.some((p, i) => { const q = a[(i + 1) % a.length]!; return b.some((r, j) => {
      const s = b[(j + 1) % b.length]!;
      return side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0;
    }); });
  };
  const gap = (a: readonly P2[], b: readonly P2[]) => crosses(a, b) || within(b, a[0]!) || within(a, b[0]!) ? 0
    : Math.min(...a.map(p => toOutline(p, b)), ...b.map(p => toOutline(p, a)));
  const own = F.rect(-VOLUME.u, VOLUME.u, -VOLUME.w, VOLUME.w);

  it("keeps clear of the Oedo station", () => {
    const rings = oedo.levels.flatMap(level => level.spaces.flatMap(space => space.rings)).map(ring => ring.map(p => [p.x, -p.y] as P2));
    expect(rings.length).toBeGreaterThan(10);
    const clear = Math.min(...rings.map(ring => gap(own, ring)));
    console.log(`Oedo station: ${clear.toFixed(1)} m in plan`);
    expect(clear).toBeGreaterThan(100);
  });

  it("keeps clear of the JR corridor", () => {
    const nav = new Nav();
    buildNav(nav, cityBlocks());
    const below = nav.floors.filter(f => f.poly.some(([x, z]) => f.a * x + f.b * z + f.c < -1));
    expect(below.length).toBeGreaterThan(5);
    const clear = Math.min(...below.map(f => gap(own, f.poly)));
    for (const [name, outline] of [["East approach", LINK.map(p => EAST.to(...p))], ["East hall", EAST.rect(-8.2, 8.2, -9.8, 14.6)]] as const) {
      const distance = Math.min(...below.map(f => gap(outline, f.poly)));
      console.log(`${name} to JR below street: ${distance.toFixed(1)} m in plan`);
      expect(distance).toBeGreaterThan(10);
    }
    console.log(`JR below street: ${clear.toFixed(1)} m in plan`);
    expect(clear).toBeGreaterThan(10);
  });

  it("stops short of both gate halls, between the two recorded gates", () => {
    const [east, west] = ["m08-east-gate", "m08-west-gate"].map(id => positions.find(p => p.id === id)!.enu!);
    // metro-m08.ts: 8 m either way along x and a 0.2 m wall, 14.4 m deep on the public side and 9.6 m on the paid side.
    const [x, y, floor] = east!, [x0, x1, z0, z1] = [x! - 8.2, x! + 8.2, -y! - 9.8, -y! + 14.6];
    const clear = gap(own, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
    console.log(`East gate hall: ${clear.toFixed(1)} m in plan, ${(floor! - VOLUME.y1).toFixed(2)} m under its floor`);
    expect(clear).toBeGreaterThan(3);
    expect(VOLUME.y1).toBeLessThan(floor!);
    for (const [gate, e] of [[east!, 1], [west!, -1]] as const) {
      const [u, w] = F.from(gate[0]!, -gate[1]!);
      console.log(`${e > 0 ? "East" : "West"} gate point: ${(u * e - DECK.half).toFixed(1)} m beyond the deck's end`);
      expect(u * e - DECK.half).toBeGreaterThan(10);
      expect(Math.abs(w)).toBeLessThan(0.1);
    }
  });

  it("names M08's own floors with hideSelected on the platform and yields null off M08 (#2775)", () => {
    const onPlatform = scene.labelFloorsAt!(start(0, 3));
    expect(onPlatform).not.toBeNull();
    expect(onPlatform!.hideSelected).toBe(true);
    expect(onPlatform!.has("toei-nwd-m6")).toBe(false);
    expect(onPlatform!.has("toei-nwd-m1")).toBe(false);
    expect(scene.labelFloorsAt!(new THREE.Vector3(-48, -7.8, -220))).toBeNull();
  });
});
