// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Kit, dispose } from "./kit.ts";
import { LINES, SERIES, TRACKS, doorOffsets } from "./plan.ts";
import { LIVERIES, LIVERY_SERIES, loadShells, shell, type LiveryId } from "../../../../stations/shared/rolling-stock/bodies.ts";
import { buildTrain } from "./trains.ts";

const file = (name: string) => readFileSync(fileURLToPath(new URL(`../../public/trains/${name}`, import.meta.url)));
/** The JSON chunk of a GLB. */
const header = (name: string) => { const b = file(name); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8")) as {
  nodes: { extras?: { gteki?: { train: { doors_z: number[]; cab_depth?: number; door_width: number; floor_y: number; half_width: number } } } }[]; materials: { extras: { role: string } }[] }; };
const info = (name: string) => header(name).nodes.find(n => n.extras?.gteki)!.extras!.gteki!.train;
const cost = (g: THREE.Object3D) => { let draws = 0, triangles = 0; g.traverse(o => { if (!(o instanceof THREE.Mesh)) return; const n = o instanceof THREE.InstancedMesh ? o.count : 1, geo = o.geometry as THREE.BufferGeometry; draws++; triangles += n * (geo.index ? geo.index.count : geo.attributes.position!.count) / 3; }); return { draws, triangles }; };
const track = { line: "saikyo", ja: "池袋・大宮方面", en: "for Ikebukuro", side: 1 } as const;

beforeAll(() => {
  // Signs and the door skin draw on a canvas; nothing here looks at them.
  vi.spyOn(Kit.prototype, "sign").mockImplementation(() => {});
  const ctx: unknown = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : ctx), apply: () => ctx, set: () => true });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx, width: 1, height: 1 }) });
});

describe("E233 car bodies", () => {
  it("records the door positions the platform plans with", () => {
    const lead = info("e233-lead.glb"), mid = info("e233-mid.glb");
    // The GLB's cab faces +z; the plan writes the lead car with its cab toward −w.
    expect(lead.doors_z.map(z => -z).sort((a, b) => a - b)).toEqual([...SERIES.e233.lead]);
    expect(mid.doors_z).toEqual([...SERIES.e233.mid]);
    expect(lead.cab_depth).toBe(SERIES.e233.cab);
    expect(doorOffsets("saikyo", 1)).toEqual(lead.doors_z);
    for (const car of [lead, mid]) expect([car.door_width, car.floor_y, car.half_width]).toEqual([1.3, 1.13, 1.475]);
  });

  it("stays under 1 MB a car and names every role a livery colours", () => {
    for (const name of ["e233-lead.glb", "e233-mid.glb"]) expect(file(name).byteLength, name).toBeLessThan(1_000_000);
    const roles = new Set(header("e233-lead.glb").materials.map(m => m.extras.role));
    for (const [id, livery] of Object.entries(LIVERIES)) if (LIVERY_SERIES[id as LiveryId] === "e233") for (const role of Object.keys(livery)) expect(roles.has(role), `${id}: ${role}`).toBe(true);
    // The view into the cab and the bellows between cars come with the body.
    for (const role of ["cab", "gangway"]) expect(roles.has(role), role).toBe(true);
    expect(header("e233-mid.glb").materials.some(m => m.extras.role === "gangway")).toBe(true);
  });

  it("dresses the same two cars in each livery and stays within the draw budget", async () => {
    const classic = cost(buildTrain("saikyo", track).group);
    const load = async (name: string) => { const b = file(name); return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, "")).scene; };
    const band = async (as: Exclude<LiveryId, "yamanote">) => {
      await loadShells({ saikyo: as }, load);
      // Both cars carry the band, and the lead car every colour of its face.
      const group = buildTrain("saikyo", track).group, hex = (n: number) => new THREE.Color(n).getHexString();
      const seen = (name: string) => { const c = (group.getObjectByName(name) as THREE.InstancedMesh).geometry.attributes.color!, set = new Set<string>(); for (let i = 0; i < c.count; i++) set.add(new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)).getHexString()); return set; };
      const mid = seen("shell-mid-paint"), lead = seen("shell-lead-paint");
      return mid.has(hex(LIVERIES[as].band)) && Object.values(LIVERIES[as]).every(n => lead.has(hex(n)));
    };
    for (const id of ["saikyo", "keihin", "chuo"] as const) expect(LIVERY_SERIES[id] === "e233" && await band(id), id).toBe(true);
    await loadShells({}, load);
    // A line with no series keeps the built-in train.
    expect(shell("sobu")).toBeUndefined();
    const body = cost(buildTrain("saikyo", track).group);
    console.info(`saikyo ${LINES.saikyo.cars} cars: built-in ${classic.draws} draws / ${classic.triangles} triangles; car body ${body.draws} draws / ${body.triangles} triangles`);
    expect(body.draws).toBeLessThanOrEqual(classic.draws + 8);
    expect(body.triangles).toBeLessThan(120_000);
  });
  it("points both cabs outward and keeps the shared geometry when a train is disposed", async () => {
    const load = async (name: string) => { const b = file(name); return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, "")).scene; };
    await loadShells({}, load);
    const group = buildTrain("saikyo", track).group, lamps = group.getObjectByName("shell-lead-lit") as THREE.InstancedMesh, m = new THREE.Matrix4(), at = new THREE.Vector3();
    lamps.geometry.computeBoundingBox();
    const z = [0, 1].map(i => { lamps.getMatrixAt(i, m); return lamps.geometry.boundingBox!.getCenter(at).applyMatrix4(m).z; }).sort((a, b) => a - b);
    // The lamps of each lead car lie beyond its own centre, at the two ends of the train.
    const end = (LINES.saikyo.cars - 1) / 2 * 20;
    expect(z[0]).toBeLessThan(-end - 5); expect(z[1]).toBeGreaterThan(end + 5);
    let freed = 0;
    lamps.geometry.addEventListener("dispose", () => freed++);
    dispose(group);
    expect(freed).toBe(0);
  });
});

it("places the shared JY formation with the open face at every South boarding point", async () => {
  const { buildSouthHall } = await import("./station.ts");
  const { southFlight, Y } = await import("./plan.ts");
  const hall = buildSouthHall(.5);
  for (const no of [14, 15] as const) {
    const { t, doors } = southFlight(no);
    const train = hall.getObjectByName("jy-boarding-" + no)!;
    expect(train).toBeDefined();
    train.updateMatrixWorld(true);
    expect(train.getObjectByName("JR · alloy-round")).toBeInstanceOf(THREE.InstancedMesh);
    // Cab light sprites face the camera and do not obstruct a doorway.
    const meshes: THREE.Mesh[] = [];
    train.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    const ray = new THREE.Raycaster();
    for (const w of doors) {
      const hits = (at: number) => {
        ray.set(new THREE.Vector3(t.u - t.side * 2, Y.platform + 1.1, at), new THREE.Vector3(t.side, 0, 0));
        return ray.intersectObjects(meshes, false)[0]?.distance ?? Infinity;
      };
      expect(hits(w)).toBeGreaterThan(1);
      expect(hits(w + 1)).toBeLessThan(1);
    }
  }
});

it("names the real next stop over the doors on every track, and only the direction on the expresses", () => {
  const heads = TRACKS.map(t => {
    const sign = vi.mocked(Kit.prototype.sign), said: string[] = [];
    sign.mockClear();
    buildTrain(t.line, t, 1);
    const draw = sign.mock.calls.find(c => c[6].startsWith("lcd-"))![7];
    draw(new Proxy({}, { get: (_, k) => k === "fillText" ? (text: string) => said.push(text) : () => {}, set: () => true }) as CanvasRenderingContext2D, 1000, 560);
    return [t.no, said[0]];
  });
  expect(Object.fromEntries(heads)).toEqual({
    16: "つぎは　大久保", 15: "つぎは　新大久保", 14: "つぎは　代々木", 13: "つぎは　代々木", 12: "つぎは　中野", 11: "つぎは　中野",
    10: "甲府・松本方面", 9: "甲府・松本方面", 8: "つぎは　四ツ谷", 7: "つぎは　四ツ谷", 6: "成田空港方面", 5: "成田空港方面",
    4: "つぎは　池袋", 3: "つぎは　池袋", 2: "つぎは　渋谷", 1: "つぎは　渋谷",
  });
});

it("keeps every face of the open platform screens clear of a face in another colour", async () => {
  const { platformScreens } = await import("./trains.ts"), { southFlight } = await import("./plan.ts");
  const boxes: { min: number[]; max: number[]; color: string }[] = [], m = new THREE.Matrix4(), c = new THREE.Color();
  for (const o of platformScreens(southFlight(14).t, { value: 1 }).children) {
    if (!(o instanceof THREE.InstancedMesh)) continue;
    const slide = o.geometry.getAttribute("aSlide");
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m); o.getColorAt(i, c);
      const e = m.elements, at = [e[12]!, e[13]!, e[14]! + (slide?.getX(i) ?? 0)], size = [e[0]!, e[5]!, e[10]!];
      boxes.push({ min: at.map((v, k) => v - size[k]! / 2), max: at.map((v, k) => v + size[k]! / 2), color: c.getHexString() });
    }
  }
  const clash = boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => a.color !== b.color && [0, 1, 2].some(k =>
    [0, 1, 2].every(j => j === k || Math.min(a.max[j]!, b.max[j]!) - Math.max(a.min[j]!, b.min[j]!) > 0.001)
    && (Math.abs(a.min[k]! - b.min[k]!) < 0.008 || Math.abs(a.max[k]! - b.max[k]!) < 0.008))));
  expect(boxes.length).toBeGreaterThan(100);
  expect(clash).toHaveLength(0);
});

describe("E235 car bodies", () => {
  const yamanote = { line: "yamanote", ja: "池袋・上野方面", en: "for Ikebukuro, Ueno", side: -1 } as const;
  const load = async (name: string) => { const b = file(name); return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, "")).scene; };

  it("records the door positions the platform plans with, under 1 MB a car", () => {
    const lead = info("e235-lead.glb"), mid = info("e235-mid.glb");
    expect(lead.doors_z.map(z => -z).sort((a, b) => a - b)).toEqual([...SERIES.e235.lead]);
    expect(mid.doors_z).toEqual([...SERIES.e235.mid]);
    expect(lead.cab_depth).toBe(SERIES.e235.cab);
    expect(doorOffsets("yamanote", 1)).toEqual(lead.doors_z);
    for (const car of [lead, mid]) expect([car.door_width, car.floor_y, car.half_width]).toEqual([1.3, 1.13, 1.475]);
    for (const name of ["e235-lead.glb", "e235-mid.glb"]) expect(file(name).byteLength, name).toBeLessThan(1_000_000);
    const roles = new Set(header("e235-lead.glb").materials.map(m => m.extras.role));
    for (const role of [...Object.keys(LIVERIES.yamanote), "cab", "gangway"]) expect(roles.has(role), role).toBe(true);
  });

  it("paints the Yamanote colour on the body's panels and on the door leaves, and refuses an E233 livery", async () => {
    await loadShells({ yamanote: "keihin" }, load);
    expect(shell("yamanote")!.livery).toBe(LIVERIES.yamanote);
    const group = buildTrain("yamanote", yamanote).group, green = new THREE.Color(LIVERIES.yamanote.accent);
    for (const name of ["shell-lead-paint", "shell-mid-paint"]) {
      const c = (group.getObjectByName(name) as THREE.InstancedMesh).geometry.attributes.color!;
      let seen = false;
      for (let i = 0; i < c.count && !seen; i++) seen = Math.abs(c.getX(i) - green.r) + Math.abs(c.getY(i) - green.g) + Math.abs(c.getZ(i) - green.b) < 1e-4;
      expect(seen, name).toBe(true);
    }
    const leaves = group.children.find(o => o.userData.leaf === "car") as THREE.InstancedMesh, tint = new THREE.Color();
    leaves.getColorAt(0, tint);
    expect(tint.getHexString()).toBe(green.getHexString());
    // The leaves close the whole opening, which is taller than the E233's.
    const box = new THREE.Matrix4(), size = new THREE.Vector3(), at = new THREE.Vector3();
    leaves.getMatrixAt(0, box); box.decompose(at, new THREE.Quaternion(), size);
    expect(at.y + size.y / 2).toBeGreaterThanOrEqual(shell("yamanote")!.doorTop!);
    expect(shell("yamanote")!.doorTop).toBe(3.06);
    await loadShells({}, load);
  });
});
