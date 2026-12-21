import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildExit35Finish, EXIT35_FINISH, EXIT35_FRAME, EXIT35_IDENTITY, exit35Enu } from "./exit35-finish.ts";
import { buildExit35Street } from "./exit35-street.ts";

const F = EXIT35_FRAME, S = EXIT35_FINISH, MM = 0.001;
type Built = ReturnType<typeof buildExit35Finish>;
const meshes = (b: Built) => b.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
const part = (b: Built, name: string) => meshes(b).find((m) => m.name.endsWith(name))!;

/** Renderer position (the builder's default axis swap) back to the canopy frame: [along, across, height]. */
function toFrame(p: THREE.Vector3): [number, number, number] {
  const dx = p.x - F.origin[0], dy = -p.z - F.origin[1], n = F.along[0] ** 2 + F.along[1] ** 2;
  return [(dx * F.along[0] + dy * F.along[1]) / n, (dx * F.across[0] + dy * F.across[1]) / n, p.y];
}
interface Tri { mesh: string; p: THREE.Vector3[]; uv: THREE.Vector2[] }
function triangles(b: Built): Tri[] {
  const out: Tri[] = [];
  for (const mesh of meshes(b)) {
    const pos = mesh.geometry.getAttribute("position"), uv = mesh.geometry.getAttribute("uv");
    expect(mesh.geometry.index).toBeNull();
    for (let i = 0; i < pos.count; i += 3) out.push({
      mesh: mesh.name,
      p: [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, i + k)),
      uv: [0, 1, 2].map((k) => new THREE.Vector2(uv.getX(i + k), uv.getY(i + k))),
    });
  }
  return out;
}
/** Corners, centroid and a barycentric grid: enough to catch a face spanning a box its corners lie outside of. */
function samples(t: Tri) {
  const out: [number, number, number][] = [];
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8 - i; j++) {
    const a = i / 8, b = j / 8;
    out.push(toFrame(new THREE.Vector3().addScaledVector(t.p[0]!, a).addScaledVector(t.p[1]!, b).addScaledVector(t.p[2]!, 1 - a - b)));
  }
  return out;
}

afterEach(() => vi.unstubAllGlobals());

describe.each([["high", false], ["low", true]] as const)("Exit 35 finish, %s tier", (_tier, low) => {
  it("agrees with the frame it is built in", () => {
    // The frame axes are square to each other, so toFrame inverts exit35Enu.
    expect(F.along[0] * F.across[0] + F.along[1] * F.across[1]).toBeCloseTo(0, 12);
    const [x, y, z] = exit35Enu(-2, 1.25, 33);
    const back = toFrame(new THREE.Vector3(x, z, -y));
    expect(back[0]).toBeCloseTo(-2, 9);
    expect(back[1]).toBeCloseTo(1.25, 9);
    expect(back[2]).toBe(33);
  });

  it("is at most three static draws that answer no rays", () => {
    const b = buildExit35Finish(THREE, low);
    expect(meshes(b).length).toBeGreaterThan(0);
    expect(meshes(b).length).toBeLessThanOrEqual(3);
    b.group.traverse((o) => {
      expect(o.matrixAutoUpdate).toBe(false);
      expect(o.onBeforeRender).toBe(THREE.Object3D.prototype.onBeforeRender);
      expect(o.onAfterRender).toBe(THREE.Object3D.prototype.onAfterRender);
      if (o !== b.group) expect(o.children.length).toBe(0);
    });
    for (const mesh of meshes(b)) {
      expect(Array.isArray(mesh.material)).toBe(false);
      expect(mesh.geometry.getAttribute("position").count).toBeGreaterThan(0);
      expect(mesh.userData.gteki_role).toBe("stairs_ramps");
    }
    // A ray from the street straight through the fascia is not a hit.
    const eye = new THREE.Vector3(...((p) => [p[0], p[2], -p[1]] as const)(exit35Enu(-8, -1.2, F.roof + 0.3)));
    const target = new THREE.Vector3(...((p) => [p[0], p[2], -p[1]] as const)(exit35Enu(-1, -1.2, F.roof + 0.3)));
    const ray = new THREE.Raycaster(eye, target.sub(eye).normalize());
    expect(ray.intersectObject(b.group, true)).toEqual([]);
    b.dispose();
  });

  it("stays on the street landing, around the mouth and off the ground", () => {
    const b = buildExit35Finish(THREE, low);
    const all = triangles(b).flatMap((t) => t.p.map(toFrame));
    const range = (k: 0 | 1 | 2) => [Math.min(...all.map((p) => p[k])), Math.max(...all.map((p) => p[k]))];
    const [a0, a1] = range(0), [c0, c1] = range(1), [h0, h1] = range(2);
    expect(a0).toBeGreaterThan(F.mouth - S.proud - 0.05); // barely proud of the mouth: the frontage is someone else's
    expect(a1).toBeLessThanOrEqual(F.landingEnd + MM); // nothing over the flight
    expect(c0).toBeGreaterThan(F.left - S.post - 0.05);
    expect(c1).toBeLessThan(F.right + S.post + 0.05);
    expect(h0).toBeGreaterThanOrEqual(F.floor - MM); // nothing under the landing slab
    expect(h1).toBeLessThan(F.roof + S.fascia + 0.08);
    b.dispose();
  });

  it("leaves the opening and the sightline through it free", () => {
    const b = buildExit35Finish(THREE, low);
    // All the opening gives up: `lining` at each wall and `soffitDrop` under the roof. Along the whole canopy axis,
    // street side included, nothing else may be inside the walls' span below the soffit.
    const clear = { c0: F.left + S.lining + MM, c1: F.right - S.lining - MM, h1: F.roof - S.soffitDrop - 0.01 };
    for (const t of triangles(b)) for (const [, c, h] of samples(t)) {
      expect(c > clear.c0 && c < clear.c1 && h < clear.h1, `${t.mesh} at across ${c.toFixed(3)}, height ${h.toFixed(3)}`).toBe(false);
    }
    b.dispose();
  });

  it("faces the identity to the street, upright and reading left to right", () => {
    const b = buildExit35Finish(THREE, low);
    const glow = part(b, "glow");
    // The sign face is the textured part of the glow draw; the lamps sample one white texel (zero uv area).
    const sign = triangles(b).filter((t) => t.mesh === glow.name && Math.abs(new THREE.Vector2().subVectors(t.uv[1]!, t.uv[0]!).cross(new THREE.Vector2().subVectors(t.uv[2]!, t.uv[0]!))) > 1e-6);
    expect(sign.length).toBe(2);
    // Someone on the street who has turned back looks along +along.
    const at = (a: number, c: number, h: number) => { const [x, y, z] = exit35Enu(a, c, h); return new THREE.Vector3(x, z, -y); };
    const look = at(1, 0, 0).sub(at(0, 0, 0)).normalize(), up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3().crossVectors(look, up);
    for (const t of sign) {
      const e1 = new THREE.Vector3().subVectors(t.p[1]!, t.p[0]!), e2 = new THREE.Vector3().subVectors(t.p[2]!, t.p[0]!);
      expect(new THREE.Vector3().crossVectors(e1, e2).normalize().dot(look)).toBeCloseTo(-1, 6); // front face towards the viewer
      // Solve the triangle's uv gradient: +u must run to the viewer's right and +v up.
      const d1 = new THREE.Vector2().subVectors(t.uv[1]!, t.uv[0]!), d2 = new THREE.Vector2().subVectors(t.uv[2]!, t.uv[0]!), det = d1.x * d2.y - d2.x * d1.y;
      const alongU = e1.clone().multiplyScalar(d2.y / det).addScaledVector(e2, -d1.y / det);
      const alongV = e2.clone().multiplyScalar(d1.x / det).addScaledVector(e1, -d2.x / det);
      expect(alongU.normalize().dot(right)).toBeCloseTo(1, 6);
      expect(alongV.normalize().dot(up)).toBeCloseTo(1, 6);
    }
    const frame = sign.flatMap((t) => t.p.map(toFrame));
    for (const [a, c, h] of frame) {
      expect(a).toBeLessThan(F.mouth - S.proud); // in front of the fascia, not buried in it
      expect(h).toBeGreaterThan(F.roof); // above the opening
      expect(c).toBeGreaterThan(F.left - S.post);
      expect(c).toBeLessThan(F.right + S.post);
    }
    // No metal in front of the sign face within its height band.
    const band = [Math.min(...frame.map((p) => p[2])), Math.max(...frame.map((p) => p[2]))], face = Math.max(...frame.map((p) => p[0]));
    for (const t of triangles(b).filter((x) => x.mesh !== glow.name)) for (const [a, , h] of samples(t)) {
      expect(a < face - MM && h > band[0]! + MM && h < band[1]! - MM).toBe(false);
    }
    b.dispose();
  });

  function stubCanvas() {
    const texts: string[] = [], sizes: { width: number; height: number }[] = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const state: Record<string, unknown> = {};
        const ctx = new Proxy(state, {
          get: (t, key: string) => key === "measureText" ? (s: string) => ({ width: s.length * 40 })
            : key === "createLinearGradient" ? () => ({ addColorStop() {} })
            : key === "fillText" ? (s: string) => void texts.push(s)
            : key in t ? t[key] : () => {},
          set: (t, key: string, v) => ((t[key] = v), true),
        });
        const el = { width: 0, height: 0, getContext: () => ctx };
        sizes.push(el);
        return el;
      },
    });
    return { texts, sizes };
  }

  it("keeps the roadside panels, trees and storefronts clear of both sides of the walk", () => {
    stubCanvas();
    const b = buildExit35Street(THREE, low);
    const street = b.group.getObjectByName("exit35-green-dori") as THREE.Mesh;
    const pos = street.geometry.getAttribute("position");
    // Three existing Sunshine approach legs, extended at the joins as in streetSurface.
    const path = [[154, -18.5], [161, -13], [195, 12], [218, 27]] as const;
    let nearest = Infinity;
    for (let i = 1; i < path.length; i++) {
      const [x, z] = path[i - 1]!, [u, v] = path[i]!;
      const len = Math.hypot(u - x, v - z), dx = (u - x) / len, dz = (v - z) / len;
      for (let k = 0; k < pos.count; k++) {
        if (pos.getY(k) > 33.6) continue;
        const a = pos.getX(k) - x, c = pos.getZ(k) - z, along = a * dx + c * dz;
        if (along < -2.1 || along > len + 2.1) continue;
        nearest = Math.min(nearest, Math.abs(a * dz - c * dx));
      }
    }
    expect(nearest).toBeGreaterThan(2.1);
    expect(nearest).toBeLessThan(3);
    b.dispose();
  });

  it("paints only the identity", () => {
    const { texts, sizes } = stubCanvas();
    const b = buildExit35Finish(THREE, low);
    expect(texts).toEqual([EXIT35_IDENTITY.number, EXIT35_IDENTITY.ja, EXIT35_IDENTITY.en]);
    expect(texts).toEqual(["35", "池袋駅", "Ikebukuro"]);
    expect(sizes.length).toBe(2);
    expect(Math.max(...sizes.map((s) => s.width))).toBe(low ? 1024 : 2048);
    expect((part(b, "glow").material as THREE.MeshBasicMaterial).map).toBeInstanceOf(THREE.CanvasTexture);
    b.dispose();
  });

  it("disposes every geometry, material and texture once and leaves its parent", () => {
    const parent = new THREE.Group(), b = buildExit35Finish(THREE, low);
    parent.add(b.group);
    const owned = new Set<{ dispose(): void }>();
    for (const mesh of meshes(b)) {
      owned.add(mesh.geometry).add(mesh.material);
      const map = (mesh.material as THREE.MeshBasicMaterial).map;
      if (map) owned.add(map);
    }
    expect(owned.size).toBe(8); // 3 geometries, 3 materials, sign and tile textures
    const spies = [...owned].map((o) => vi.spyOn(o, "dispose"));
    b.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(b.group.parent).toBeNull();
  });
});

describe("Exit 35 finish tiers", () => {
  it("draws less on the low tier and uses the cheaper lit materials there", () => {
    const high = buildExit35Finish(THREE, false), low = buildExit35Finish(THREE, true);
    const count = (b: Built) => meshes(b).reduce((n, m) => n + m.geometry.getAttribute("position").count / 3, 0);
    expect(count(low)).toBeLessThan(count(high));
    expect(count(high)).toBeLessThan(200);
    expect(part(high, "metal").material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(part(low, "metal").material).toBeInstanceOf(THREE.MeshLambertMaterial);
    expect(part(high, "glow").material).toBeInstanceOf(THREE.MeshBasicMaterial);
    high.dispose();
    low.dispose();
  });

  it("follows the host's transform", () => {
    const shift = new THREE.Vector3(10, -3, 7);
    const plain = buildExit35Finish(THREE, false), moved = buildExit35Finish(THREE, false, (x, y, z) => new THREE.Vector3(x, z, -y).add(shift));
    const a = part(plain, "metal").geometry.getAttribute("position"), b = part(moved, "metal").geometry.getAttribute("position");
    expect(b.count).toBe(a.count);
    for (let i = 0; i < a.count; i += 7) {
      expect(new THREE.Vector3().fromBufferAttribute(b, i).sub(new THREE.Vector3().fromBufferAttribute(a, i)).distanceTo(shift)).toBeLessThan(1e-3);
    }
    plain.dispose();
    moved.dispose();
  });
});
