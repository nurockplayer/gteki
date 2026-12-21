import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSunshineGallery, SUNSHINE_GALLERY as G } from "./sunshine-gallery.ts";

type Built = ReturnType<typeof buildSunshineGallery>;
type Mesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
const meshes = (b: Built) => b.root.children as Mesh[];
const EPS = 1e-4;

interface Tri { mesh: string; p: THREE.Vector3[]; uv: THREE.Vector2[]; normal: THREE.Vector3 }
function triangles(b: Built): Tri[] {
  const out: Tri[] = [];
  for (const mesh of meshes(b)) {
    const pos = mesh.geometry.getAttribute("position"), uv = mesh.geometry.getAttribute("uv"), index = mesh.geometry.index!;
    for (let i = 0; i < index.count; i += 3) {
      const p = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index.getX(i + k)));
      out.push({
        mesh: mesh.name,
        p,
        uv: [0, 1, 2].map((k) => {
          const j = index.getX(i + k);
          return new THREE.Vector2(uv.getX(j), uv.getY(j));
        }),
        normal: new THREE.Triangle(p[0]!, p[1]!, p[2]!).getNormal(new THREE.Vector3()),
      });
    }
  }
  return out;
}
const range = (t: Tri, axis: "x" | "y" | "z") => [Math.min(...t.p.map((p) => p[axis])), Math.max(...t.p.map((p) => p[axis]))] as const;

/** A 2D context that accepts every call and records the lettering. */
function stubDocument(text: string[]) {
  const ctx: unknown = new Proxy(() => {}, {
    get: (_target, key) => (key === "fillText" ? (s: string) => void text.push(s) : ctx),
    set: () => true,
    apply: () => ctx,
  });
  return { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
}

afterEach(() => vi.unstubAllGlobals());

describe.each([["high", false], ["low", true]] as const)("Sunshine gallery, %s tier", (_tier, low) => {
  it("stays within the draw and triangle budget, in two named meshes", () => {
    const b = buildSunshineGallery(THREE, low);
    expect(meshes(b).map((m) => m.name)).toEqual(["sunshine-gallery-shell", "sunshine-gallery-glass"]);
    expect(meshes(b).length).toBeLessThanOrEqual(4);
    expect(triangles(b).length).toBeGreaterThan(1500);
    expect(triangles(b).length).toBeLessThanOrEqual(36_000);
    for (const m of meshes(b)) {
      expect(m.material).toBeInstanceOf(THREE.MeshBasicMaterial);
      expect(Array.isArray(m.material)).toBe(false);
    }
    b.dispose();
  });

  it("fits the corridor envelope with finite, non-degenerate faces", () => {
    const b = buildSunshineGallery(THREE, low);
    for (const t of triangles(b)) {
      for (const p of t.p) {
        expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
        expect(p.x).toBeGreaterThanOrEqual(-EPS);
        expect(p.x).toBeLessThanOrEqual(G.length + EPS);
        expect(Math.abs(p.z)).toBeLessThanOrEqual(G.halfWidth + EPS);
        expect(p.y).toBeGreaterThanOrEqual(-EPS);
        expect(p.y).toBeLessThanOrEqual(G.ceiling + EPS);
      }
      expect(t.normal.length()).toBeCloseTo(1, 6);
      for (const uv of t.uv) {
        expect(uv.x).toBeGreaterThan(0);
        expect(uv.x).toBeLessThan(1);
        expect(uv.y).toBeGreaterThan(0);
        expect(uv.y).toBeLessThan(1);
      }
    }
    b.dispose();
  });

  it("keeps the walking zone clear from the floor to 2.65 m, with its floor at exactly y = 0", () => {
    const b = buildSunshineGallery(THREE, low);
    let floorArea = 0;
    for (const t of triangles(b)) {
      const [z0, z1] = range(t, "z"), [y0, y1] = range(t, "y");
      if (z1 <= -G.clearHalf + EPS || z0 >= G.clearHalf - EPS) continue;
      // Anything reaching into |z| < 2.6 is the floor itself or sits at or above the sign soffit.
      if (y1 === 0) {
        expect(y0).toBe(0);
        expect(t.normal.y).toBeCloseTo(1, 6);
        floorArea += new THREE.Triangle(t.p[0]!, t.p[1]!, t.p[2]!).getArea();
      } else {
        expect(y0).toBeGreaterThanOrEqual(2.65);
      }
    }
    expect(floorArea).toBeCloseTo(G.length * 2 * G.clearHalf, 3);
    b.dispose();
  });

  it("faces inward and leaves exactly the last left bay open for the turn at the desk", () => {
    const b = buildSunshineGallery(THREE, low);
    const shell = triangles(b).filter((t) => t.mesh === "sunshine-gallery-shell");
    let ceiling = 0;
    const wall = { "-1": 0, "1": 0 };
    for (const t of shell) {
      const area = new THREE.Triangle(t.p[0]!, t.p[1]!, t.p[2]!).getArea();
      if (t.p.every((p) => p.y === 0)) expect(t.normal.y).toBeCloseTo(1, 6);
      if (t.p.every((p) => Math.abs(p.y - G.ceiling) < EPS)) {
        expect(t.normal.y).toBeCloseTo(-1, 6);
        ceiling += area;
      }
      for (const s of [-1, 1] as const) if (t.p.every((p) => Math.abs(p.z - s * G.halfWidth) < EPS)) {
        expect(t.normal.z).toBeCloseTo(-s, 6);
        wall[`${s}`] += area;
      }
    }
    // Ribs hang below the ceiling plane. No poster or glass across the turn.
    expect(ceiling).toBeGreaterThan(G.length * 2 * G.halfWidth * 0.9);
    expect(wall["-1"]).toBeCloseTo((G.length-G.bay) * G.ceiling, 3);
    for (const t of triangles(b)) {
      const [x0,x1] = range(t,"x"), [y0,y1] = range(t,"y");
      if (x1 > G.length-G.bay+.16 && x0 < G.length-.16 && y1 > .01 && y0 < 2.65)
        expect(range(t,"z")[0]).toBeGreaterThan(-G.halfWidth+.1);
    }
    expect(wall["1"]).toBeCloseTo(G.length * G.ceiling, 3);
    b.dispose();
  });

  it("leaves the first and last 5 m and the middle of the runs free of walk details", () => {
    const b = buildSunshineGallery(THREE, low);
    const [first, last] = [G.walkRuns[0][0], G.walkRuns[1][1]];
    expect([first, G.length - last]).toEqual([5, 5]);
    for (const t of triangles(b)) {
      const [x0, x1] = range(t, "x"), [y0, y1] = range(t, "y");
      // Between the floor and the ribs, only the wall dressing (pilasters, lightboxes) may stand at the ends.
      if ((x1 <= first - EPS || x0 >= last + EPS) && y1 > 0.01 && y0 < G.ribSoffit - 0.02 && x1 - x0 < 10) {
        expect(Math.min(...t.p.map((p) => Math.abs(p.z)))).toBeGreaterThanOrEqual(G.halfWidth - 0.16);
      }
      // Nothing of the strips reaches inside |z| < 2.82 anywhere.
      if (y1 > 0.01 && y0 < G.signSoffit - EPS) expect(Math.min(...t.p.map((p) => Math.abs(p.z)))).toBeGreaterThanOrEqual(G.walkZ[0] - 0.02);
    }
    b.dispose();
  });

  it("hangs one identifier face each way under two ribs with 2.65 m clear", () => {
    const b = buildSunshineGallery(THREE, low);
    // Sign cells sit in the top right of the atlas: u > 0.64, v > 0.89.
    const faces = triangles(b).filter((t) => t.uv.every((uv) => uv.x > 0.64 && uv.y > 0.885));
    expect(faces).toHaveLength(G.signX.length * 2 * 2);
    for (const t of faces) {
      expect(range(t, "y")[0]).toBeGreaterThanOrEqual(2.65);
      expect(range(t, "y")[1]).toBeLessThanOrEqual(G.ribSoffit + EPS);
      const x = t.p[0]!.x, centre = G.signX.find((c) => Math.abs(c - x) < 0.1)!;
      // v above 0.945 is the Sunshine City cell: it faces -x, toward people walking to the mall.
      const outbound = t.uv.every((uv) => uv.y > 0.945);
      expect(t.normal.x).toBeCloseTo(outbound ? -1 : 1, 6);
      expect(Math.sign(x - centre)).toBe(outbound ? -1 : 1);
      // Lettering reads left to right for its viewer: u grows toward the viewer's right.
      const [a, c] = [t.p[0]!, t.p.reduce((far, p) => (Math.abs(p.z - t.p[0]!.z) > Math.abs(far.z - t.p[0]!.z) ? p : far))];
      const ua = t.uv[t.p.indexOf(a)]!.x, uc = t.uv[t.p.indexOf(c)]!.x;
      expect(Math.sign((c.z - a.z) * (uc - ua))).toBe(outbound ? 1 : -1);
    }
    b.dispose();
  });

  it("falls back to a plain texture with no canvas, and paints bilingual names when it has one", () => {
    const plain = buildSunshineGallery(THREE, low);
    expect(meshes(plain)[0]!.material.map).toBeInstanceOf(THREE.DataTexture);
    expect(meshes(plain)[1]!.material.opacity).toBeLessThan(0.3);
    plain.dispose();

    const text: string[] = [];
    vi.stubGlobal("document", stubDocument(text));
    const painted = buildSunshineGallery(THREE, low);
    expect(meshes(painted)[0]!.material.map).toBeInstanceOf(THREE.CanvasTexture);
    expect(meshes(painted)[1]!.material.map).toBe(meshes(painted)[0]!.material.map);
    expect(text).toEqual(["サンシャインシティ", "Sunshine City", "池袋駅", "Ikebukuro Sta."]);
    painted.dispose();
  });

  it("is visual only and releases everything it made", () => {
    const b = buildSunshineGallery(THREE, low), parent = new THREE.Group();
    parent.add(b.root);
    expect(b.root.userData).toMatchObject({ visual_only: true, navigation_use: "NOT_FOR_ROUTING" });
    const spies = meshes(b).flatMap((m) => [vi.spyOn(m.geometry, "dispose"), vi.spyOn(m.material, "dispose")]);
    const map = vi.spyOn(meshes(b)[0]!.material.map!, "dispose");
    b.dispose();
    for (const spy of [...spies, map]) expect(spy).toHaveBeenCalledTimes(1);
    expect(parent.children).toHaveLength(0);
  });
});
