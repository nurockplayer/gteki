// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Kit } from "./kit.ts";
import { LINES, SERIES, doorOffsets } from "./plan.ts";
import { LIVERIES, loadShells, shell, type LiveryId } from "./rolling.ts";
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
    for (const [id, livery] of Object.entries(LIVERIES)) for (const role of Object.keys(livery)) expect(roles.has(role), `${id}: ${role}`).toBe(true);
  });

  it("dresses the same two cars in each livery and stays within the draw budget", async () => {
    const classic = cost(buildTrain("saikyo", track).group);
    const load = async (name: string) => { const b = file(name); return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, "")).scene; };
    const band = async (as: LiveryId) => {
      await loadShells({ saikyo: as }, load);
      const mesh = buildTrain("saikyo", track).group.getObjectByName("shell-mid-paint") as THREE.InstancedMesh, c = mesh.geometry.attributes.color!, want = new THREE.Color(LIVERIES[as].band), seen = new Set<string>();
      for (let i = 0; i < c.count; i++) seen.add(new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)).getHexString());
      return seen.has(want.getHexString());
    };
    for (const id of Object.keys(LIVERIES) as LiveryId[]) expect(await band(id), id).toBe(true);
    await loadShells({}, load);
    expect(shell("yamanote")).toBeUndefined();
    const body = cost(buildTrain("saikyo", track).group);
    console.info(`saikyo ${LINES.saikyo.cars} cars: built-in ${classic.draws} draws / ${classic.triangles} triangles; car body ${body.draws} draws / ${body.triangles} triangles`);
    expect(body.draws).toBeLessThanOrEqual(classic.draws + 8);
    expect(body.triangles).toBeLessThan(120_000);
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
