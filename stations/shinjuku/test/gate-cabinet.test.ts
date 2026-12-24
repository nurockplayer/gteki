/**
 * Close-range ticket gate cabinet (scene/gate-cabinet.ts): envelope, orientation, z-fighting and ledger ranges,
 * checked on the cabinet itself without a full station build. The full build's collision, walls and per-material
 * triangle sets are covered by scene-digest.test.ts.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";
import { gateMachines } from "../scene/fare-fence.ts";
import {
  GATE_CABINET_ENVELOPE, GATE_CABINET_PARTS, GATE_READER_OFFSET,
  gateAisleSide, gateCabinetTemplate, placeGateCabinet, type GateCabinetPart,
} from "../scene/gate-cabinet.ts";
import { PlaceholderLedger } from "../scene/kit/ledger.ts";
import type { GateLine } from "../scene/layout.ts";

interface Quad { min: THREE.Vector3; max: THREE.Vector3; center: THREE.Vector3; normal: THREE.Vector3 }

/** The cabinet is built from flat quads: 6 indices (two triangles over 4 vertices) per quad. */
function quads(g: THREE.BufferGeometry): Quad[] {
  const index = g.index!, pos = g.attributes.position!, nor = g.attributes.normal!, out: Quad[] = [];
  for (let i = 0; i < index.count; i += 6) {
    const ids = [...new Set(Array.from({ length: 6 }, (_, k) => index.getX(i + k)))];
    const box = new THREE.Box3();
    for (const id of ids) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, id));
    out.push({ min: box.min, max: box.max, center: box.getCenter(new THREE.Vector3()), normal: new THREE.Vector3().fromBufferAttribute(nor, ids[0]!) });
  }
  return out;
}

const gate = (center: { x: number; y: number; z: number }, dir: { x: number; y: number }, edgeId: string) =>
  ({ center, dir, edgeId }) as unknown as GateLine;

describe("gate cabinet template", () => {
  for (const aisle of [-1, 1] as const) {
    const t = gateCabinetTemplate(aisle);

    it(`aisle ${aisle}: four indexed position/normal/uv Float32 quad batches with outward winding`, () => {
      expect(Object.keys(t).sort()).toEqual([...GATE_CABINET_PARTS].sort());
      for (const part of GATE_CABINET_PARTS) {
        const g = t[part];
        expect(Object.keys(g.attributes).sort(), part).toEqual(["normal", "position", "uv"]);
        for (const a of Object.values(g.attributes)) expect(a.array).toBeInstanceOf(Float32Array);
        expect(g.index!.count % 6, part).toBe(0);
        expect(g.index!.count, part).toBeGreaterThan(0);
        const pos = g.attributes.position!, nor = g.attributes.normal!, index = g.index!;
        for (let i = 0; i < index.count; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index.getX(i + k))) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
          const face = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
          const n = new THREE.Vector3().fromBufferAttribute(nor, index.getX(i));
          expect(n.length()).toBeCloseTo(1, 6);
          expect(face.dot(n), `${part} triangle ${i / 3}`).toBeGreaterThan(0.999);
        }
      }
    });

    it(`aisle ${aisle}: stays inside the old 1.52 x 0.22 m deck footprint and under the old reader top`, () => {
      const { halfLength, halfWidth, height } = GATE_CABINET_ENVELOPE;
      expect(height).toBeLessThanOrEqual(1.001);
      for (const part of GATE_CABINET_PARTS) {
        const pos = t[part].attributes.position!;
        for (let i = 0; i < pos.count; i++) {
          expect(Math.abs(pos.getX(i)), part).toBeLessThanOrEqual(halfLength + 1e-6);
          expect(Math.abs(pos.getZ(i)), part).toBeLessThanOrEqual(halfWidth + 1e-6);
          expect(pos.getY(i), part).toBeGreaterThanOrEqual(0);
          expect(pos.getY(i), part).toBeLessThanOrEqual(height + 1e-6);
        }
      }
    });

    it(`aisle ${aisle}: no two same-facing coplanar faces overlap (no z-fighting)`, () => {
      const all = GATE_CABINET_PARTS.flatMap((part) => quads(t[part]).map((q) => ({ ...q, part })));
      const axes = ["x", "y", "z"] as const;
      const aligned = all.flatMap((q) => {
        const axis = axes.findIndex((a) => Math.abs(Math.abs(q.normal[a]) - 1) < 1e-6);
        return axis < 0 ? [] : [{ ...q, axis, sign: Math.sign(q.normal[axes[axis]!]) }];
      });
      const clashes: string[] = [];
      for (let i = 0; i < aligned.length; i++) for (let j = i + 1; j < aligned.length; j++) {
        const a = aligned[i]!, b = aligned[j]!;
        if (a.axis !== b.axis || a.sign !== b.sign) continue;
        const k = axes[a.axis]!;
        if (Math.abs(a.min[k] - b.min[k]) > 1e-6) continue;
        const overlap = axes.filter((o) => o !== k).every((o) => Math.min(a.max[o], b.max[o]) - Math.max(a.min[o], b.min[o]) > 1e-6);
        if (overlap) clashes.push(`${a.part}/${b.part} ${k}=${a.min[k]}`);
      }
      expect(clashes).toEqual([]);
    });

    it(`aisle ${aisle}: readers and end windows keep the old +dir gateIc / -dir gateOk ends`, () => {
      for (const [part, end] of [["ic", 1], ["ok", -1]] as const) {
        const pos = t[part].attributes.position!;
        for (let i = 0; i < pos.count; i++) expect(Math.sign(pos.getX(i)), part).toBe(end);
        const qs = quads(t[part]);
        // Lit end window: faces out of its end face, at a height a low cat camera sees.
        const windows = qs.filter((q) => q.normal.x === end && Math.abs(q.center.x) >= 0.75 && q.center.y > 0.5 && q.center.y < 0.85);
        expect(windows.length, `${part} window`).toBe(1);
        // Reader pad: facing up at the old reader position, below its steel bezel rim (inset).
        const pads = qs.filter((q) => q.normal.y === 1 && q.center.y > 0.9);
        expect(pads.length, `${part} pad`).toBe(1);
        const pad = pads[0]!;
        expect(pad.center.x).toBeCloseTo(end * GATE_READER_OFFSET, 6);
        expect(pad.center.z).toBeCloseTo(0, 6);
        const rim = quads(t.body).filter((q) => q.normal.y === 1 && q.center.y > 0.9 && Math.abs(q.center.x - pad.center.x) < 0.09);
        expect(rim.length).toBe(4);
        for (const q of rim) expect(q.min.y).toBeGreaterThanOrEqual(pad.max.y + 0.002);
        // The pad sits above the graphite deck top.
        const deckTop = Math.max(...quads(t.top).filter((q) => q.normal.y === 1).map((q) => q.max.y));
        expect(pad.min.y).toBeGreaterThan(deckTop + 0.002);
      }
    });

    it(`aisle ${aisle}: recessed service door only on the side away from the aisle`, () => {
      const facing = (s: number) => quads(t.body).filter((q) => Math.sign(q.normal.z) === s && Math.abs(q.normal.z) === 1);
      const door = (s: number) => facing(s).filter((q) => Math.abs(Math.abs(q.center.z) - 0.097) < 1e-6);
      expect(door(-aisle).length).toBe(1);
      expect(door(aisle).length).toBe(0);
      const doorFace = door(-aisle)[0]!;
      expect(Math.sign(doorFace.center.z)).toBe(-aisle);
      // Set back from the skin, in front of the graphite core.
      const skin = Math.max(...facing(-aisle).map((q) => Math.abs(q.center.z)));
      expect(skin - Math.abs(doorFace.center.z)).toBeGreaterThan(0.002);
      // The aisle side reads as panels with a horizontal seam instead.
      expect(facing(aisle).some((q) => Math.abs(q.max.y - 0.655) < 1e-6)).toBe(true);
    });
  }
});

describe("placed gate cabinets", () => {
  const enu = (p: THREE.Vector3) => ({ x: p.x, y: -p.z, z: p.y });

  it("follow the source gate's own direction, centre and aisle on a diagonal line", () => {
    const len = 5, dir = { x: 3 / len, y: -4 / len };
    const gl = gate({ x: 12.5, y: -7.25, z: -9.5 }, dir, "e:diag");
    const n = { x: -dir.y, y: dir.x };
    const templates = [gateCabinetTemplate(-1), gateCabinetTemplate(1)] as const;
    const machines = gateMachines(gl);
    expect(machines.length).toBe(2);
    for (const c of machines) {
      const side = gateAisleSide(gl, c);
      const placed = placeGateCabinet(templates[side > 0 ? 1 : 0], gl, c);
      const toAisle = { x: gl.center.x - c.x, y: gl.center.y - c.y };
      const aisleLen = Math.sqrt(toAisle.x ** 2 + toAisle.y ** 2);
      const across = (p: { x: number; y: number }) => ((p.x - c.x) * toAisle.x + (p.y - c.y) * toAisle.y) / aisleLen;
      const along = (p: { x: number; y: number }) => (p.x - c.x) * dir.x + (p.y - c.y) * dir.y;
      expect(Math.abs(Math.abs((c.x - gl.center.x) * n.x + (c.y - gl.center.y) * n.y) - 0.62)).toBeLessThan(1e-9);
      for (const part of GATE_CABINET_PARTS) {
        const pos = placed[part].attributes.position!;
        for (let i = 0; i < pos.count; i++) {
          const p = enu(new THREE.Vector3().fromBufferAttribute(pos, i));
          expect(Math.abs(along(p)), part).toBeLessThanOrEqual(GATE_CABINET_ENVELOPE.halfLength + 1e-5);
          expect(Math.abs(across(p)), part).toBeLessThanOrEqual(GATE_CABINET_ENVELOPE.halfWidth + 1e-5);
          expect(p.z - gl.center.z, part).toBeGreaterThanOrEqual(-1e-5);
          expect(p.z - gl.center.z, part).toBeLessThanOrEqual(GATE_CABINET_ENVELOPE.height + 1e-5);
          if (part === "ic") expect(along(p)).toBeGreaterThan(0);
          if (part === "ok") expect(along(p)).toBeLessThan(0);
        }
      }
      // Readers at the old ENU positions c ± dir * 0.55.
      for (const [part, end] of [["ic", 1], ["ok", -1]] as const) {
        const pad = quads(placed[part]).find((q) => q.normal.y > 0.999 && q.center.y - gl.center.z > 0.9)!;
        const p = enu(pad.center);
        expect(p.x).toBeCloseTo(c.x + dir.x * GATE_READER_OFFSET * end, 5);
        expect(p.y).toBeCloseTo(c.y + dir.y * GATE_READER_OFFSET * end, 5);
      }
      // The service door faces away from the aisle; nothing of it faces into the aisle.
      // Same selection as the axis-aligned template test: faces exactly along the across axis (±1 dot, not chamfers
      // or end caps), at |across| = 0.097. The dot with the aisle direction is the placed equivalent of normal.z = ∓1.
      const aisleDot = (q: Quad) => (q.normal.x * toAisle.x + -q.normal.z * toAisle.y) / aisleLen;
      const doorsAt = (sign: number) => quads(placed.body).filter((q) => Math.abs(aisleDot(q) - sign) < 1e-5 && Math.abs(Math.abs(across(enu(q.center))) - 0.097) < 1e-5);
      const doors = doorsAt(-1);
      expect(doors.length).toBe(1);
      expect(doorsAt(1).length).toBe(0);
      const nd = { x: doors[0]!.normal.x, y: -doors[0]!.normal.z };
      expect(nd.x * toAisle.x + nd.y * toAisle.y).toBeLessThan(0);
      expect(across(enu(doors[0]!.center))).toBeLessThan(0);
    }
  });

  it("tag per gate edge so the kit ledger hides exactly one gate's triangles in every draw", () => {
    const ledger = new PlaceholderLedger((x) => x);
    const gates = [gate({ x: 0, y: 0, z: -9 }, { x: 1, y: 0 }, "e:a"), gate({ x: 20, y: 5, z: -9 }, { x: 0, y: 1 }, "e:b")];
    const templates = [gateCabinetTemplate(-1), gateCabinetTemplate(1)] as const;
    const parts: Record<GateCabinetPart, THREE.BufferGeometry[]> = { body: [], top: [], ic: [], ok: [] };
    const triangles = new Map<string, number>();
    for (const gl of gates) for (const c of gateMachines(gl)) {
      const placed = placeGateCabinet(templates[gateAisleSide(gl, c) > 0 ? 1 : 0], gl, c);
      for (const part of GATE_CABINET_PARTS) {
        parts[part].push(ledger.tag("gate-machines", gl.edgeId, placed[part]));
        triangles.set(gl.edgeId, (triangles.get(gl.edgeId) ?? 0) + placed[part].index!.count / 3);
      }
    }
    const meshes = GATE_CABINET_PARTS.map((part) => {
      const mesh = new THREE.Mesh(mergeGeometries(parts[part], false)!);
      ledger.bind("gate-machines", mesh, parts[part]);
      return mesh;
    });
    expect(ledger.keys("gate-machines").sort()).toEqual(["e:a", "e:b"]);
    const hide = ledger.prepareHide("gate-machines", new Set(["e:a"]));
    expect(hide.removed).toBe(triangles.get("e:a"));
    hide.commit();
    for (const mesh of meshes) {
      const pos = mesh.geometry.attributes.position!;
      expect(mesh.geometry.index!.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.count; i++) expect(Math.hypot(pos.getX(i) - 20, -pos.getZ(i) - 5)).toBeLessThan(1.5);
    }
  });
});
