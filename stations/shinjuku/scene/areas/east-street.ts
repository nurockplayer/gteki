import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { AreaDrawing, AreaGround } from "@gteki/scene-api/areas";
import * as THREE from "three";
import { blocksFrom } from "../../../../apps/web/src/grand/blocks.ts";
import { bigScreen, buildingFaces, buildingSigns, cityBlocks, Faces, screenSite } from "../../../../apps/web/src/grand/city.ts";
import { clock, Kit, seeded, Signs } from "../../../../apps/web/src/grand/kit.ts";
import { inside, Nav, type P2 } from "../../../../apps/web/src/grand/nav.ts";
import { EXITS, EXIT_W, type Block, S } from "../../../../apps/web/src/grand/plan.ts";
import { buildStreet } from "../../../../apps/web/src/grand/street.ts";
import departments from "../../data/department-stores.json" with { type: "json" };
import surface from "../../data/surface.json" with { type: "json" };
import survey from "../../data/survey-city.json" with { type: "json" };
import east from "../../../../apps/web/src/grand/east-district.json" with { type: "json" };
import { navGround } from "./nav-mesh.ts";
import { stableHypot } from "../stable-hypot.ts";

/** The ground the area walks on, in the station frame: the landing east edge, the plaza, the side streets and Shinjuku-dori up to Isetan's face, kept 0.5 m clear of the wall. Convex. */
const FRAME_RING: [number, number][] = [
  [131.7, -71.5], [220.8, -99.3], [223.1, -100.0], [225.4, -100.2], [227.7, -100.0], [230.0, -99.3],
  [299.7, -66.0], [379.7, -14.9], [378.7, -13.0], [377.2, -11.2], [375.4, -9.7], [373.3, -8.6],
  [371.0, -7.9], [368.7, -7.7], [131.7, -26.5],
];
const PAVED: P2[] = FRAME_RING.map(([u, w]) => { const [x, z] = S.to(u, w); return [x, z]; });
/** The East Exit stair opening, which stays open. */
const STAIRS: P2[][] = EXITS.filter(e => e.id === "east").map(e => S.rect(e.u0, e.u1, EXIT_W.hole[0], EXIT_W.hole[1]));
/** Grand's paving is finished for daylight; the Explorer's street here is always at night. */
const NIGHT = 0.3;
const deptIds = new Set(departments.buildings.map(b => b.id));
const surfaceIds = new Set(surface.buildings.map(b => b.id));
const IN_CORRIDOR = ([x, z]: P2) => { const [u, w] = S.from(x, z); return u >= 121 && u <= 391 && w >= -112 && w <= 5; };

let cachedCorridor: Block[] | undefined;
/** Every block in the corridor from the survey and east districts, deduplicated against the department stores and surface the Explorer draws itself. */
function corridorBlocks(): Block[] {
  return cachedCorridor ??= blocksFrom(departments.buildings, surface.buildings, survey.buildings, east.buildings, []).filter(b => b.ring.some(IN_CORRIDOR));
}

let cachedScreenSite: ReturnType<typeof screenSite> | undefined;
let screenSiteResolved = false;
function catScreenSite(all: readonly Block[], blocks: readonly Block[]): ReturnType<typeof screenSite> {
  if (!screenSiteResolved) {
    cachedScreenSite = screenSite(blocks, undefined, { eyes: streetEyes(all), blocks: cityBlocks(), range: [15, 60], rise: 35, clear: 3.3 });
    screenSiteResolved = true;
  }
  return cachedScreenSite ?? null;
}

const EYE_CLEAR = 0.3;
/** Distance in plan from a point to a block's ring, zero inside it. */
function ringGap(x: number, z: number, ring: readonly P2[]): number {
  if (inside(ring, x, z)) return 0;
  let gap = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!, [bx, bz] = ring[(i + 1) % ring.length]!, dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    gap = Math.min(gap, stableHypot(x - ax - t * dx, z - az - t * dz));
  }
  return gap;
}
/** Eye points on the walking ground, on a 3 m grid, clear of every building and the stair opening. */
function streetEyes(blocks: readonly Block[]): P2[] {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of PAVED) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const eyes: P2[] = [];
  for (let x = x0 + 1.5; x < x1; x += 3) for (let z = z0 + 1.5; z < z1; z += 3) {
    if (!inside(PAVED, x, z) || STAIRS.some(h => inside(h, x, z))) continue;
    if (blocks.some(b => ringGap(x, z, b.ring) < EYE_CLEAR)) continue;
    eyes.push([x, z]);
  }
  return eyes;
}

export function ground(scene: StationScene): AreaGround {
  const nav = new Nav(), host = new Nav();
  nav.floor({ id: "east-street", zone: "street", poly: PAVED, a: 0, b: 0, c: 0, holes: STAIRS });
  for (const b of corridorBlocks()) nav.ring(b.ring, 0, b.h);
  for (const w of scene.walls ?? []) host.wall([w.a.x, -w.a.y], [w.b.x, -w.b.y], w.zMin, w.zMax);
  return navGround(nav, undefined, host);
}

/** Pushes the Explorer's ground down behind this area's stone so the two cannot z-fight. Returns the way back. */
function takeOver(scene: StationScene): { root?: THREE.Object3D; update(): void; restore(): void } {
  const root = scene.root.getObjectByName("surface-render-only");
  const owned = new Map<THREE.Material, { on: boolean; factor: number; units: number }>();
  const update = () => {
    for (const o of root?.children ?? []) {
      if (!(o instanceof THREE.Mesh) || o.name !== "surface-ground") continue;
      for (const m of [o.material].flat() as THREE.Material[]) {
        if (!owned.has(m)) owned.set(m, { on: m.polygonOffset, factor: m.polygonOffsetFactor, units: m.polygonOffsetUnits });
        m.polygonOffset = true;
        m.polygonOffsetFactor = 2;
        m.polygonOffsetUnits = 4;
      }
    }
  };
  update();
  return {
    root, update,
    restore() {
      for (const [m, saved] of owned) {
        m.polygonOffset = saved.on;
        m.polygonOffsetFactor = saved.factor;
        m.polygonOffsetUnits = saved.units;
      }
    },
  };
}

export async function draw(ctx: SceneContext, scene: StationScene): Promise<AreaDrawing> {
  const root = new THREE.Group(), kit = new Kit("east-street");
  root.name = "east-street";
  const all = corridorBlocks(), blocks = all.filter(b => !deptIds.has(b.id) && !surfaceIds.has(b.id));
  root.userData.buildings = blocks.map(b => b.id);
  const before = new Set(root.children);
  const street = buildStreet(root, kit, blocks, seeded(2026), PAVED, STAIRS);
  // buildStreet always builds the grand deck as well; this area does not cover it.
  for (const o of [...root.children]) {
    if (before.has(o) || o === street.stone || o === street.road) continue;
    root.remove(o);
    o.traverse(m => {
      if (!(m instanceof THREE.Mesh)) return;
      m.geometry.dispose();
      for (const mat of [m.material].flat() as THREE.Material[]) mat.dispose();
    });
  }
  const faces = new Faces();
  for (const b of blocks) buildingFaces(faces, b);
  root.add(faces.mesh());
  root.add(kit.build());
  // Upright shop signs on this area's own blocks only, and the plaza's cat screen, both from the code Grand uses.
  const low = ctx.quality === "low", signs = new THREE.Group(), signKit = new Kit("east-street-signs", new Signs(signs, low ? 1024 : 2048));
  signs.name = "east-street-signs";
  for (const b of blocks) buildingSigns(signKit, b);
  signs.add(signKit.build());
  root.add(signs);
  const site = catScreenSite(all, blocks);
  if (site) {
    const screen = bigScreen(site.w, 0.8);
    screen.position.set(site.m[0] + site.n[0] * 0.7, 9.4, site.m[1] + site.n[1] * 0.7);
    screen.rotation.y = Math.atan2(site.n[0], site.n[1]);
    root.add(screen);
  }
  const dress = (o: THREE.Object3D) => o.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.userData.astraSkin = false;
    if (ctx.quality === "low") object.castShadow = object.receiveShadow = false;
    for (const m of [object.material].flat() as THREE.MeshStandardMaterial[]) {
      m.fog = false;
      m.envMap = scene.generatedMeshEnvMap ?? null;
      if (object.parent === root && m.vertexColors) m.color.setScalar(NIGHT);
      m.needsUpdate = true;
    }
  });
  dress(root);
  const own = takeOver(scene);
  const update = (dt = 0) => {
    own.update();
    if (dt > 0) clock.value += dt;
    root.visible = own.root?.visible ?? true;
  };
  update();
  return { root, update, dispose() { own.restore(); } };
}