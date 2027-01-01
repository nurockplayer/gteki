import type { AreaGround } from "@gteki/scene-api/areas";
import pc from "polygon-clipping";
import * as THREE from "three";
import type { Floor, Nav, P2, Wall } from "../../../../apps/web/src/grand/nav.ts";
import { stableHypot } from "../stable-hypot.ts";

/** Metres a walker keeps from a wall. More than the walker's 0.3 m radius, so that corners do not catch it. */
const CLEAR = 0.32;
type On = (() => boolean) | undefined;

const ring = (poly: readonly P2[]): [number, number][] => poly.map(p => [p[0], p[1]]);
const flat = (points: readonly (readonly [number, number])[]) => points.map(p => new THREE.Vector2(p[0], p[1]));

/** The floor without its stairwells. Holes can overlap each other and the floor's edge, so they are clipped. */
function floorTriangles(f: Floor, out: number[]): void {
  const parts = f.holes.length ? pc.difference([ring(f.poly)], ...f.holes.map(hole => [ring(hole)])) : [[[...ring(f.poly), ring(f.poly)[0]!]]];
  for (const part of parts) {
    const [contour, ...holes] = part.map(r => flat(r.slice(0, -1)));
    const points = [contour!, ...holes].flat();
    for (const triangle of THREE.ShapeUtils.triangulateShape(contour!, holes))
      for (const i of triangle) { const p = points[i]!; out.push(p.x, f.a * p.x + f.b * p.y + f.c, p.y); }
  }
}
function wallTriangles(w: Wall, out: number[]): void {
  out.push(w.ax, w.y0, w.az, w.bx, w.y0, w.bz, w.bx, w.y1, w.bz, w.ax, w.y0, w.az, w.bx, w.y1, w.bz, w.ax, w.y1, w.az);
}

/** Moves the walker clear of the nav's walls, corners included. */
function nudge(nav: Nav, p: THREE.Vector3): void {
  for (let pass = 0; pass < 3; pass++) for (const w of nav.near(p.x, p.z)) {
    if (w.y1 < p.y + 0.35 || w.y0 > p.y + 1.6 || (w.on && !w.on())) continue;
    const ex = w.bx - w.ax, ez = w.bz - w.az;
    const t = Math.max(0, Math.min(1, ((p.x - w.ax) * ex + (p.z - w.az) * ez) / (ex * ex + ez * ez || 1)));
    const ox = p.x - w.ax - ex * t, oz = p.z - w.az - ez * t, d = stableHypot(ox, oz);
    if (d >= CLEAR || d < 1e-6) continue;
    p.x += (ox / d) * (CLEAR - d);
    p.z += (oz / d) * (CLEAR - d);
  }
}

/** The Explorer's walker radius. Its own walls hold the walker's middle this far away. */
const BODY = 0.3;
/** Whether a walker standing at `p` would be inside one of these walls. */
const touches = (walls: Nav, p: THREE.Vector3) => walls.near(p.x, p.z).some(w => {
  if (w.y1 < p.y + 0.35 || w.y0 > p.y + 1.6) return false;
  const ex = w.bx - w.ax, ez = w.bz - w.az;
  const t = Math.max(0, Math.min(1, ((p.x - w.ax) * ex + (p.z - w.az) * ez) / (ex * ex + ez * ez || 1)));
  return stableHypot(p.x - w.ax - ex * t, p.z - w.az - ez * t) < BODY - 0.005;
});

/**
 * Collision for the Explorer's walker from a Grand nav: its floors, its walls, and its doors as they open and shut.
 * `movementOnly`: walls that only stop movement (m08 shutters), marked for the Explorer.
 * `host`: the walls the Explorer already has there. The walker is not moved off a nav wall into one of them.
 */
export function navGround(nav: Nav, movementOnly?: ReadonlySet<() => boolean>, host?: Nav): AreaGround {
  // Everything that opens and shuts on the same condition shares a mesh.
  const collect = <T extends { on?: () => boolean }>(items: readonly T[], write: (item: T, out: number[]) => void) => {
    const groups = new Map<On, number[]>();
    for (const item of items) {
      let out = groups.get(item.on);
      if (!out) groups.set(item.on, out = []);
      write(item, out);
    }
    return [...groups].map(([on, vertices]) => {
      const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
      const mesh = new THREE.Mesh(geometry, material);
      mesh.updateMatrixWorld(true);
      return { on, mesh };
    });
  };
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const floors = collect(nav.floors, floorTriangles), walls = collect(nav.walls, wallTriangles);
  for (const { on, mesh } of walls) if (on && movementOnly?.has(on)) mesh.userData.gtekiMovementOnly = true;
  const doors = [...floors, ...walls].filter(({ on }) => on);
  // Rays skip a mesh that is on no layer.
  const refresh = () => { for (const { on, mesh } of doors) if (on!()) mesh.layers.set(0); else mesh.layers.disableAll(); };
  refresh();
  return {
    walkable: floors.map(({ mesh }) => mesh),
    colliders: walls.map(({ mesh }) => mesh),
    carryWalker(position, dt, guided) {
      refresh();
      if (guided) return false;
      const flow = nav.at(position.x, position.z, position.y)?.floor.flow;
      if (flow) nav.move(position, flow[0] * dt, flow[1] * dt);
      const { x, z } = position;
      nudge(nav, position);
      if (host && touches(host, position)) { position.x = x; position.z = z; }
      return false;
    },
  };
}
