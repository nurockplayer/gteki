// Head close-up geometry of the shared crowd commuter (high tier): jaw taper, chin, features and hair stay within budget.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildCrowd } from "./crowd.ts";

const edges = [{ id: "e1", from: "a", to: "b", verification: "verified", geometry: [{ x: 0, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }] }];
const crowd = buildCrowd(THREE, edges, (x, y, z) => new THREE.Vector3(x, z, -y), 150, new THREE.Texture(), {});
const part = (n: string) => (crowd.group.children as THREE.InstancedMesh[]).find((m) => m.name === `crowd_${n}`)!.geometry;
const HC = 0.05;
const verts = (g: THREE.BufferGeometry, keep: (x: number, y: number, z: number, c: number) => boolean) => {
  const p = g.getAttribute("position"), c = g.getAttribute("color"), out: THREE.Vector4[] = [];
  for (let i = 0; i < p.count; i++) if (keep(p.getX(i), p.getY(i), p.getZ(i), c.getX(i))) out.push(new THREE.Vector4(p.getX(i), p.getY(i), p.getZ(i), c.getX(i)));
  return out;
};

describe("commuter head profile", () => {
  const head = part("head");

  it("keeps the head within its triangle budget and envelope", () => {
    expect(head.index!.count / 3).toBe(436); // crowd.test.ts pins the same exact face budget; brows and mouth fit inside the old eye-ball triangles
    const box = new THREE.Box3().setFromBufferAttribute(head.getAttribute("position") as THREE.BufferAttribute);
    expect(box.max.z).toBeLessThanOrEqual(0.125); // nose stays the front-most point
    expect(box.max.x).toBeLessThanOrEqual(0.085);
    expect(box.max.y).toBeLessThanOrEqual(HC + 0.1075 + 1e-4);
  });

  it("tapers the jaw under the cheek and sets the chin forward", () => {
    const cheek = verts(head, (_x, y, z) => Math.abs(y - HC) < 0.005 && z > 0.06);
    const chin = verts(head, (_x, y, z) => Math.abs(y + 0.037) < 0.004 && z > 0.045);
    expect(cheek.length).toBeGreaterThan(0);
    expect(chin.length).toBeGreaterThan(0);
    const w = (vs: THREE.Vector4[]) => Math.max(...vs.map((v) => Math.abs(v.x)));
    expect(w(cheek)).toBeGreaterThanOrEqual(0.045);
    expect(w(chin) / w(cheek)).toBeLessThanOrEqual(0.5);
    expect(Math.max(...chin.map((v) => v.z))).toBeGreaterThanOrEqual(0.058);
  });

  it("keeps two dark eyes, two dark brows and one dark mouth as separate marks", () => {
    const dark = verts(head, (x, y, z, c) => z > 0.06 && c <= 0.65 && y > HC - 0.06 && y < HC + 0.03);
    for (const [y, n] of [[HC + 0.006, 2], [HC + 0.0215, 2], [HC - 0.052, 1]] as const) {
      const row = dark.filter((v) => Math.abs(v.y - y) < 0.004);
      expect(row.some((v) => v.x < -0.01) || n === 1).toBe(true);
      expect(row.some((v) => v.x > 0.01) || n === 1).toBe(true);
      expect(row.length).toBeGreaterThanOrEqual(n * 3);
    }
  });

  it("paints brows and a mouth as dark, soft marks on the face, off the centreline for brows", () => {
    const brows = verts(head, (x, y, z, c) => Math.abs(y - (HC + 0.0215)) < 0.004 && Math.abs(x) > 0.018 && z > 0.06 && c <= 0.45);
    const mouth = verts(head, (x, y, z, c) => Math.abs(y - (HC - 0.052)) < 0.004 && Math.abs(x) < 0.02 && z > 0.05 && c <= 0.65);
    expect(brows.some((v) => v.x < 0)).toBe(true);
    expect(brows.some((v) => v.x > 0)).toBe(true);
    expect(mouth.length).toBeGreaterThan(0);
    expect(Math.min(...mouth.map((v) => v.w))).toBeGreaterThanOrEqual(0.5); // never as dark as the eyes
  });

  it("keeps the hairline relief inside a 6 mm shell displacement and finite", () => {
    for (const n of ["hair_short", "hair_long", "hair_tail"]) {
      const g = part(n), p = g.getAttribute("position"), nr = g.getAttribute("normal");
      for (let i = 0; i < p.count; i++) {
        expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i) + nr.getX(i))).toBe(true);
        expect(Math.abs(p.getX(i))).toBeLessThanOrEqual(0.105);
      }
    }
  });
});

// Baked rider shading: the station IBL is flat, so head and upper-body relief lives in the linear vertex colours.
const tones = (g: THREE.BufferGeometry, keep: (x: number, y: number, z: number) => boolean) => {
  const p = g.getAttribute("position"), c = g.getAttribute("color"), out: number[] = [];
  for (let i = 0; i < p.count; i++) if (keep(p.getX(i), p.getY(i), p.getZ(i))) out.push(c.getX(i));
  return out;
};
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const spread = (a: number[]) => Math.max(...a) - Math.min(...a);

describe("rider shading in vertex colours", () => {
  const head = part("head");
  const marks = (x: number, y: number) => { const ax = Math.abs(x); // eye, brow and mouth slivers are separate dark marks
    return (ax > 0.021 && ax < 0.04 && Math.abs(y - HC - 0.006) < 0.006) || (ax > 0.018 && ax < 0.046 && Math.abs(y - HC - 0.0215) < 0.004) || (ax < 0.0165 && Math.abs(y - HC + 0.052) < 0.004); };

  // Skin only: on the skull surface (the neck's top ring and throat sit inside / below it and carry their own chin shadow).
  const skin = (x: number, y: number, z: number) => y > HC - 0.1075 && (x / 0.0775) ** 2 + ((y - HC) / 0.1075) ** 2 + ((z - 0.004) / 0.098) ** 2 > 0.75;

  it("gives the face bounded relief that never goes above the albedo", () => {
    const face = tones(head, (x, y, z) => z > 0.05 && skin(x, y, z) && !marks(x, y));
    expect(face.length).toBeGreaterThan(20);
    expect(Math.max(...face)).toBeLessThanOrEqual(1 + 1e-6);
    expect(Math.min(...face)).toBeGreaterThanOrEqual(0.5);
    expect(spread(face)).toBeGreaterThanOrEqual(0.2);
  });

  it("shades the nose from lit bridge to underside, and the jawline under the lit forehead", () => {
    const nose = tones(head, (x, y, z) => Math.abs(x) < 0.009 && y > HC - 0.034 && y < HC + 0.006 && z > 0.08 && !marks(x, y));
    expect(spread(nose)).toBeGreaterThanOrEqual(0.15);
    expect(Math.min(...nose)).toBeGreaterThanOrEqual(0.65);
    const forehead = tones(head, (x, y, z) => Math.abs(x) < 0.06 && z > 0.05 && y > HC + 0.025 && y < HC + 0.04 && skin(x, y, z));
    const jaw = tones(head, (x, y, z) => Math.abs(x) > 0.04 && z > 0.03 && y > HC - 0.075 && y < HC - 0.05 && skin(x, y, z));
    expect(forehead.length).toBeGreaterThan(0);
    expect(jaw.length).toBeGreaterThan(0);
    expect(mean(forehead) - mean(jaw)).toBeGreaterThanOrEqual(0.1);
  });

  it("varies the torso and shirt tone across lapels, placket and sides inside a bounded range", () => {
    const g = part("torso"), top = new THREE.Box3().setFromBufferAttribute(g.getAttribute("position") as THREE.BufferAttribute).max.y;
    const all = tones(g, () => true), chest = tones(g, (_x, y, z) => z > 0.03 && y > top - 0.3 && y < top - 0.05);
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0.3);
    expect(Math.max(...all)).toBeLessThanOrEqual(1.35);
    expect(spread(chest)).toBeGreaterThanOrEqual(0.2);
    const collar = tones(part("shirt"), () => true);
    expect(Math.min(...collar)).toBeGreaterThanOrEqual(0.4);
    expect(Math.max(...collar)).toBeLessThanOrEqual(1.0 + 1e-6);
    expect(spread(collar)).toBeGreaterThanOrEqual(0.2);
  });

  it("carries the same colour relief into the phone tier's merged mesh and uses it in its material", () => {
    const low = buildCrowd(THREE, edges, (x, y, z) => new THREE.Vector3(x, z, -y), 40, new THREE.Texture(), {});
    const mesh = (low.group.children as THREE.InstancedMesh[]).find((m) => m.name === "crowd_low")!;
    expect((mesh.material as THREE.MeshPhysicalMaterial).vertexColors).toBe(true);
    const g = mesh.geometry, slot = g.getAttribute("part");
    const pick = (keep: (s: number, x: number, y: number) => boolean) => {
      const p = g.getAttribute("position"), c = g.getAttribute("color"), out: number[] = [];
      for (let i = 0; i < p.count; i++) if (keep(slot.getX(i), Math.abs(p.getX(i)), p.getY(i))) out.push(c.getX(i));
      return out;
    };
    const face = pick((s, _x, y) => s === 3 && y > 1.3), body = pick((s, x, y) => s === 0 && x < 0.14 && y > 0.85);
    expect(face.length).toBeGreaterThan(0);
    expect(body.length).toBeGreaterThan(0);
    expect(spread(face)).toBeGreaterThanOrEqual(0.2);
    expect(Math.min(...face)).toBeGreaterThanOrEqual(0.15); // includes the dark eye marks
    expect(spread(body)).toBeGreaterThanOrEqual(0.2);
    expect(Math.min(...body)).toBeGreaterThanOrEqual(0.3);
    expect(Math.max(...body)).toBeLessThanOrEqual(1.35);
  });
});
