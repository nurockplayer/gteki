// Original, render-only returns for the E27 north switchback. Dimensions of the fittings
// are illustrative. Only mount on the live landing walls, never on a plan centroid.
import * as THREE from "three";
import { stableHypot } from "./stable-hypot.ts";
import type { BuiltStation } from "./build.ts";
import type { Layout, WallSeg } from "./layout.ts";

const B1 = "toei-nwd-m1";
// ENU witnesses on the outside walls of the three turns. These walls are split
// differently on each landing. Do not join across the gaps at the stair mouths.
const turns = [
  ["e:1cc1c57ea635401cac4ac6bf895feece", [[-47.38, 146.47]]],
  ["e:44fd62ca39a848b09273b8dae0d997f8", [[-61.05, 144.89], [-60.24, 142.70], [-59.18, 139.67]]],
  ["e:636c6fc9d3ca4ba19cb9c690274a7943", [[-45.34, 144.43], [-45.98, 146.01], [-46.96, 148.30]]],
] as const;

export function switchbackReturns(layout: Pick<Layout, "levels" | "runs">) {
  const walls = layout.levels.find(l => l.floorId === B1)?.walls ?? [];
  const sites: { wall: WallSeg; z: number; length: number }[] = [];
  for (const [id, witnesses] of turns) {
    const run = layout.runs.find(r => r.edgeId === id && r.mode === "stairs");
    if (!run) continue;
    const z = Math.max(run.a.z, run.b.z);
    for (const [x, y] of witnesses) {
      const wall = walls.find(w => w.finish === "shaft" && w.side === 1 &&
        stableHypot((w.a.x + w.b.x) / 2 - x, (w.a.y + w.b.y) / 2 - y) < .02 &&
        w.profile && Math.max(w.profile.bottomA, w.profile.bottomB) <= z &&
        Math.min(w.profile.topA, w.profile.topB) > z + 1.18);
      if (!wall) continue;
      const length = stableHypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
      const facing = ((wall.b.x - wall.a.x) * (run.b.y - run.a.y) - (wall.b.y - wall.a.y) * (run.b.x - run.a.x)) / length;
      if (length > 1 && facing < 0) sites.push({ wall, z, length });
    }
  }
  return sites;
}

/** Folded enamel panels, a shielded wash and a stainless rail with both ends
 * turned back into the wall. The light and contact falloff are vertex colours,
 * with all seven sections in one local draw, including on low quality. */
export function mountSwitchbackReturns(built: Pick<BuiltStation, "layout" | "levelGroups">) {
  const group = built.levelGroups.get(B1);
  if (!group) return null;
  const positions: number[] = [], colors: number[] = [], index: number[] = [];
  const color = new THREE.Color();
  for (const { wall, z, length } of switchbackReturns(built.layout)) {
    const dx = (wall.b.x - wall.a.x) / length, dy = (wall.b.y - wall.a.y) / length;
    // Wall coordinates: distance along a→b, height above the landing, projection into the hall.
    const vertex = (u: number, h: number, d: number, rgb: number) => {
      positions.push(wall.a.x + dx * u - dy * d, z + h, -(wall.a.y + dy * u + dx * d));
      color.setHex(rgb);
      colors.push(color.r, color.g, color.b);
    };
    const strip = (lo: number, hi: number, h: number, top: number, d: number, bottom: number, upper = bottom) => {
      const i = positions.length / 3;
      vertex(lo, h, d, bottom); vertex(lo, top, d, upper);
      vertex(hi, h, d, bottom); vertex(hi, top, d, upper);
      index.push(i, i+1, i+2, i+2, i+1, i+3);
    };
    const a = .025, b = length - a;
    strip(a, b, .006, .142, .012, 0x262d32, 0x536067);
    strip(a, b, .142, .164, .012, 0x859195, 0xd9d9cd);
    strip(a, b, .164, 1.13, .008, 0x494844);
    const count = Math.ceil((b-a) / 1.15);
    for (let j = 0; j < count; j++) {
      const u = a + (b-a) * j / count + .004, v = a + (b-a) * (j+1) / count - .004;
      strip(u, v, .17, .64, .011, 0x958f82, 0xc3bda9);
      strip(u, v, .64, .84, .011, 0xc3bda9, 0xaaa393);
      strip(u, v, .84, 1.04, .011, 0xaaa393, 0xe3d8b9);
      strip(u, v, 1.04, 1.09, .011, 0xe3d8b9, 0xffefcb);
    }
    strip(a, b, 1.09, 1.115, .018, 0xffedbe, 0xfffcf1);
    strip(a, b, 1.115, 1.15, .018, 0x453b39, 0x817976);
    // Both knees stop short of the corner, including where two sections meet.
    const rail = [[.09, .01], [.09, .052], [.10, .076], [.124, .086],
      [length-.124, .086], [length-.10, .076], [length-.09, .052], [length-.09, .01]];
    const satin = [0x777676, 0xafaca5, 0xf5f2df, 0xb7b9b0, 0x636569, 0x424950, 0x505558, 0x8a8b84];
    for (const [k, p] of rail.entries()) {
      const prev = rail[Math.max(0, k-1)]!, next = rail[Math.min(k+1, rail.length-1)]!;
      const t = Math.atan2(next[1]! - prev[1]!, next[0]! - prev[0]!);
      const base = positions.length / 3;
      satin.forEach((rgb, j) => {
        const angle = 2 * Math.PI * j / satin.length, r = .022 * Math.cos(angle);
        vertex(p[0]! - r * Math.sin(t), .85 + .022 * Math.sin(angle), p[1]! + r * Math.cos(t), rgb);
        if (k === 0) return;
        const u = base + j, v = base + (j+1) % satin.length;
        index.push(u-8, u, v, u-8, v, v-8);
      });
    }
  }
  if (!index.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "shinjuku-switchback-returns";
  mesh.userData = { goldenRole: "stairs_ramps", astraSkin: false };
  group.add(mesh);
  return { mesh, dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); } };
}
