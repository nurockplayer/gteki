import fs from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { enuToRenderer } from "../../../packages/geo/src/index.ts";
import { disposePortalCuts } from "../../../apps/web/src/explorer/portalCut.ts";
import { assembleCollision, doorwayRevealMaterials, OPEN_DOORWAY_EDGES, openRouteDoorways } from "./scene.ts";
import shopOpenings from "./shop_openings.json";
import graph from "../gteki/graph.json";

type Row = { type: string; centre: number[]; width: number; height: number; base_z: number; normal_deg: number; nearest_edge: string | null; edge_distance_m: number | null };
const rows = (shopOpenings as unknown as { openings: Row[] }).openings;
const toRenderer = (x: number, y: number, z: number) => new THREE.Vector3(...enuToRenderer({ x, y, z }));

/** The committed `doors` primitive as an indexed mesh with every attribute; no textures or renderer. */
function doorsMesh(file: string) {
  const buf = fs.readFileSync(new URL(`../gteki/assets/${file}`, import.meta.url));
  const jsonLength = buf.readUInt32LE(12);
  const glb = JSON.parse(buf.subarray(20, 20 + jsonLength).toString("utf8"));
  const node = glb.nodes.find((n: { name: string }) => n.name === "doors");
  const primitive = glb.meshes[node.mesh].primitives[0];
  const read = (i: number, Arr: typeof Float32Array | typeof Uint16Array, size: number) => {
    const a = glb.accessors[i], v = glb.bufferViews[a.bufferView];
    const at = 28 + jsonLength + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new Arr(Uint8Array.from(buf.subarray(at, at + a.count * size * Arr.BYTES_PER_ELEMENT)).buffer);
  };
  expect(glb.accessors[primitive.indices].componentType).toBe(5123);
  const g = new THREE.BufferGeometry();
  for (const [name, attr, size] of [["position", "POSITION", 3], ["normal", "NORMAL", 3], ["uv", "TEXCOORD_0", 2]] as const) {
    g.setAttribute(name, new THREE.BufferAttribute(read(primitive.attributes[attr], Float32Array, size), size));
  }
  g.setIndex(new THREE.BufferAttribute(read(primitive.indices, Uint16Array, 1), 1));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
  mesh.name = "doors";
  mesh.userData.gteki_role = "doors";
  const group = new THREE.Group();
  group.add(mesh);
  group.updateMatrixWorld(true);
  return { mesh, group };
}

const tris = (g: THREE.BufferGeometry) => {
  const p = (g.index ? g.toNonIndexed() : g).getAttribute("position").array;
  return Array.from({ length: p.length / 9 }, (_, t) => Array.from(p.slice(t * 9, t * 9 + 9), (v) => +v.toFixed(3)));
};
const key = (t: number[]) => t.join(",");
/** Whether every vertex of a renderer-space triangle lies on a surveyed opening's panel (ENU footprint, 5 cm). */
const onRow = (t: number[], r: Row) => {
  const n = r.normal_deg * Math.PI / 180, [cx, cy] = r.centre as [number, number];
  return [0, 3, 6].every((i) => {
    const x = t[i]! - cx, y = -t[i + 2]! - cy, z = t[i + 1]!;
    return Math.abs(x * Math.cos(n) + y * Math.sin(n)) <= 0.05 && Math.abs(-x * Math.sin(n) + y * Math.cos(n)) <= r.width / 2 + 0.05
      && z >= r.base_z - 0.05 && z <= r.base_z + r.height + 0.05;
  });
};

describe.each(["ikebukuro_b1_lit.glb", "ikebukuro_b1.glb"])("Exit 18 doorways in %s", (file) => {
  it("draws open exactly the surveyed Door faces the Exit 18 collider already leaves open", () => {
    const { mesh, group } = doorsMesh(file);
    const original = mesh.geometry;
    const input = tris(original);
    const parts = assembleCollision(THREE, group, {
      materialFor: (role) => Object.assign(new THREE.MeshBasicMaterial(), { name: role }),
      toRenderer, enuToRenderer, fenceCollider: new THREE.Group(),
    });
    const solid = parts.extra.find((m) => m.userData.gteki_role === "doors_solid")!;
    const solidBefore = Array.from(solid.geometry.getAttribute("position").array);
    const solidKeys = new Set(tris(solid.geometry).map(key));

    const res = openRouteDoorways(THREE, [mesh], toRenderer);
    expect(OPEN_DOORWAY_EDGES).toEqual(["w_n__x18"]);
    const drawn = tris(mesh.geometry);
    const drawnKeys = new Set(drawn.map(key));
    const removed = input.filter((t) => !drawnKeys.has(key(t)));

    // The four faces of the two doorways on w_n__x18 (rooms 1-2, 2-3), from the surveyed opening list.
    const doorway = rows.filter((r) => r.type === "Door" && r.nearest_edge === "w_n__x18" && r.edge_distance_m! < 1);
    expect(doorway).toHaveLength(4);
    expect(removed.length).toBeGreaterThan(0);
    expect(removed.every((t) => doorway.some((r) => onRow(t, r)))).toBe(true);
    for (const r of doorway) expect(removed.some((t) => onRow(t, r))).toBe(true);
    // Only panels the walker and camera can already pass: none of them is in the solid door collider.
    expect(removed.some((t) => solidKeys.has(key(t)))).toBe(false);
    // Negative controls: the room 1 Door 3 m off the same edge and every other surveyed Door stay drawn.
    const far = rows.find((r) => r.type === "Door" && r.nearest_edge === "w_n__x18" && r.edge_distance_m! > 3)!;
    expect(drawn.some((t) => onRow(t, far))).toBe(true);
    const others = rows.filter((r) => r.type === "Door" && !doorway.includes(r));
    expect(removed.some((t) => others.some((r) => onRow(t, r)))).toBe(false);
    expect(drawn.length + removed.length).toBe(input.length);
    // Physical colliders are untouched, and the drawn mesh keeps its normals and UVs.
    expect(Array.from(solid.geometry.getAttribute("position").array)).toEqual(solidBefore);
    expect(mesh.geometry.getAttribute("normal").array).toEqual(original.getAttribute("normal").array);
    expect(mesh.geometry.getAttribute("uv").array).toEqual(original.getAttribute("uv").array);
    expect(mesh.geometry.index!.count).toBe(original.index!.count - removed.length * 3);
    const openOnOtherEdges = input.filter((t) => !solidKeys.has(key(t)) && drawnKeys.has(key(t))).length;
    console.log(`${file}: ${removed.length} Exit 18 doorway triangles drawn open; ${drawn.length} drawn, ${openOnOtherEdges} still drawn on other verified edges.`);

    // Disposal restores the surveyed geometry, frees the copy once and is safe to repeat.
    const cut = mesh.geometry;
    let freed = 0;
    cut.addEventListener("dispose", () => freed++);
    disposePortalCuts(res);
    disposePortalCuts(res);
    expect(mesh.geometry).toBe(original);
    expect(freed).toBeGreaterThan(0);
    expect(tris(mesh.geometry).map(key)).toEqual(input.map(key));
  });

  it("finishes the wall depth of exactly the two opened doorways on their surveyed outlines", () => {
    const { mesh } = doorsMesh(file);
    const input = tris(mesh.geometry);
    const res = openRouteDoorways(THREE, [mesh], toRenderer);
    const drawnKeys = new Set(tris(mesh.geometry).map(key));
    const removed = input.filter((t) => !drawnKeys.has(key(t)));
    const reveal = res.reveal!;
    expect(reveal.userData.pairs).toBe(2);
    expect(res.geometries).toContain(reveal);
    const all = tris(reveal), nSill = reveal.groups[0]!.count / 3;
    expect(reveal.groups.map((g) => g.materialIndex)).toEqual([0, 1]);
    expect(nSill + reveal.groups[1]!.count / 3).toBe(all.length);
    const sill = all.slice(0, nSill), lining = all.slice(nSill);
    const verts = (t: number[]) => [0, 1, 2].map((i) => new THREE.Vector3(t[i * 3], t[i * 3 + 1], t[i * 3 + 2]));

    // Every vertex is on the outline of an opened face (edges used by one opened triangle): the clear openings stay as surveyed.
    const count = new Map<string, number>(), seg = new Map<string, THREE.Line3>();
    for (const t of removed) for (let e = 0; e < 3; e++) {
      const [a, b] = [verts(t)[e]!, verts(t)[(e + 1) % 3]!], k = [a.toArray().join(), b.toArray().join()].sort().join("|");
      count.set(k, (count.get(k) ?? 0) + 1);
      seg.set(k, new THREE.Line3(a, b));
    }
    const outline = [...count].filter(([, n]) => n === 1).map(([k]) => seg.get(k)!);
    const onOutline = (p: THREE.Vector3) => outline.some((l) => l.closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p) < 2e-3);
    expect(all.every((t) => verts(t).every(onOutline))).toBe(true);

    // Each triangle joins the two faces of one surveyed doorway across its wall (opposite normals), and all four are used.
    const doorway = rows.filter((r) => r.type === "Door" && r.nearest_edge === "w_n__x18" && r.edge_distance_m! < 1);
    const rowAt = (p: THREE.Vector3) => doorway.findIndex((r) => onRow([p.x, p.y, p.z, p.x, p.y, p.z, p.x, p.y, p.z], r));
    const used = new Set<number>();
    for (const t of all) {
      const at = [...new Set(verts(t).map(rowAt))];
      expect(at).not.toContain(-1);
      expect(at).toHaveLength(2);
      expect(Math.abs(Math.abs(doorway[at[0]!]!.normal_deg - doorway[at[1]!]!.normal_deg) - 180)).toBeLessThan(1);
      at.forEach((i) => used.add(i));
    }
    expect(used.size).toBe(4);

    // Sill plates lie flat at the surveyed floor and cover depth × mean width of each pair; lining spans floor to highest head.
    expect(sill.every((t) => verts(t).every((p) => Math.abs(p.y - doorway[0]!.base_z) < 2e-3))).toBe(true);
    const area = (ts: number[][]) => ts.reduce((s, t) => s + new THREE.Triangle(...verts(t) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]).getArea(), 0);
    const pairs = doorway.flatMap((r, i) => doorway.slice(i + 1).filter((q) => Math.abs(Math.abs(r.normal_deg - q.normal_deg) - 180) < 1).map((q) => [r, q] as const));
    expect(pairs).toHaveLength(2);
    const expected = pairs.reduce((s, [r, q]) => {
      const n = r.normal_deg * Math.PI / 180;
      return s + Math.abs((q.centre[0]! - r.centre[0]!) * Math.cos(n) + (q.centre[1]! - r.centre[1]!) * Math.sin(n)) * (r.width + q.width) / 2;
    }, 0);
    expect(area(sill) / expected).toBeCloseTo(1, 1);
    const ys = (ts: number[][]) => ts.flatMap((t) => verts(t).map((p) => p.y));
    expect(Math.min(...ys(lining))).toBeCloseTo(Math.min(...ys(removed)), 3);
    expect(Math.max(...ys(lining))).toBeCloseTo(Math.max(...ys(removed)), 3);
    const box = new THREE.Box3().setFromBufferAttribute(reveal.getAttribute("position") as THREE.BufferAttribute);
    const faces = new THREE.Box3().setFromPoints(removed.flatMap(verts)).expandByScalar(2e-3);
    expect(faces.containsBox(box)).toBe(true);

    // The verified walk line stays clear through both reveals at foot, hip and head height.
    const g = (graph as { edges: { id: string; geometry: { x: number; y: number; z: number }[] }[] }).edges.find((e) => e.id === "w_n__x18")!.geometry;
    const hit = new THREE.Vector3();
    for (let i = 1; i < g.length; i++) for (const h of [0.3, 1, 1.7]) {
      const a = toRenderer(g[i - 1]!.x, g[i - 1]!.y, g[i - 1]!.z + h), b = toRenderer(g[i]!.x, g[i]!.y, g[i]!.z + h);
      const ray = new THREE.Ray(a, b.clone().sub(a).normalize());
      expect(all.some((t) => { const [p, q, r] = verts(t); return !!ray.intersectTriangle(p!, q!, r!, false, hit) && hit.distanceTo(a) <= a.distanceTo(b); })).toBe(false);
    }

    let freed = 0;
    reveal.addEventListener("dispose", () => freed++);
    disposePortalCuts(res);
    expect(freed).toBe(1);
  });

  it("changes nothing for no edges or an edge id the graph does not verify", () => {
    for (const ids of [[], ["no-such-edge"]]) {
      const { mesh } = doorsMesh(file);
      const original = mesh.geometry;
      const res = openRouteDoorways(THREE, [mesh], toRenderer, ids);
      expect(mesh.geometry).toBe(original);
      expect(res.originals.size + res.geometries.length).toBe(0);
      expect(res.reveal).toBeNull();
    }
  });
});

it("finishes the reveal in station stainless lit only by the shared environment", () => {
  const env = new THREE.Texture();
  const [sill, lining] = doorwayRevealMaterials(THREE, env);
  for (const m of [sill!, lining!]) {
    expect([m.metalness, m.envMap, m.envMapIntensity, m.side, m.lightMap, m.emissive.getHex()]).toEqual([0.8, env, 1.2, THREE.DoubleSide, null, 0]);
    expect(m.color.r).toBeLessThan(0.6);
    m.dispose();
  }
  expect(sill!.color.r).toBeLessThan(lining!.color.r);
});

it("wires the doorway cut after the colliders and undoes it after central-kit's door cut", () => {
  const src = fs.readFileSync(new URL("./scene.ts", import.meta.url), "utf8");
  const at = (s: string) => { const i = src.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
  expect(at("assembleCollision(THREE, gltf.scene")).toBeLessThan(at("openRouteDoorways(THREE, meshesByRole.get(\"doors\")"));
  expect(at("openRouteDoorways(THREE, meshesByRole.get(\"doors\")")).toBeLessThan(at("centralKit?.install(ctx, root, meshesByRole"));
  expect(at("const envTarget = makeEnvironment(")).toBeLessThan(at("doorwayRevealMaterials(THREE, env)"));
  expect(at("doorwayRevealMaterials(THREE, env)")).toBeLessThan(at("doorways.materials.push(...reveal.material);"));
  expect(at("disposeCentralKit?.();")).toBeLessThan(at("disposePortalCuts(doorways);"));
  expect(at("disposePortalCuts(doorways);")).toBeLessThan(at("gltf.scene.traverse((o) => (o as THREE_NS.Mesh).geometry?.dispose());"));
});
