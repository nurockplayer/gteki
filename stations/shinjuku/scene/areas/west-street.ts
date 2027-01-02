import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { AreaDrawing, AreaGround } from "@gteki/scene-api/areas";
import * as THREE from "three";
import { blocksFrom } from "../../../../apps/web/src/grand/blocks.ts";
import { Kit, seeded } from "../../../../apps/web/src/grand/kit.ts";
import { inside, Nav, type P2 } from "../../../../apps/web/src/grand/nav.ts";
import { deckEdge, DECK, CORRIDOR, EXIT_W, EXITS, EXPLORER_SOUTH, HALL, S, storeDoors, streetNav, Y } from "../../../../apps/web/src/grand/plan.ts";
import { buildStreet } from "../../../../apps/web/src/grand/street.ts";
import { traffic } from "../../../../apps/web/src/grand/traffic.ts";
import { cutRegions, type CutRegion, type PortalCutResources } from "../../../../apps/web/src/explorer/portalCut.ts";
import departments from "../../data/department-stores.json" with { type: "json" };
import rollout from "../../data/depato-rollout.json" with { type: "json" };
import surface from "../../data/surface.json" with { type: "json" };
import { stableHypot } from "../stable-hypot.ts";
import { navGround } from "./nav-mesh.ts";
import { hall, hallGround, life, PAID } from "./south-hall.ts";
import { dressWestStreet } from "./west-street-dress.ts";

/** The ground this area takes over from the Explorer, up to the edge of the JR tracks. Convex, for the clipping planes. */
const RING: P2[] = S.rect(-225, -41.5, -165, 300);
/** The same with its east side a little inside the corridor, which is cut out of it: edges that coincide break the clipping. */
export const PAVED: P2[] = S.rect(-225, -40, -165, 300);
/** The stairs down that stay open: the Explorer's own at Exit 1 and Exit 2, and the West Exit's to JR B1. */
export const STAIRS: P2[][] = [
  [[-61, -212], [-58, -212], [-58, -207], [-61, -207]],
  [[-57, -151], [-45, -151], [-45, -141], [-57, -141]],
  ...EXITS.filter(e => e.id === "west").map(e => S.rect(e.u0, e.u1, EXIT_W.hole[0], EXIT_W.hole[1])),
];
/** Grand's paving is finished for daylight; the Explorer's street here is always at night. */
const NIGHT = 0.3;
/** The station building over the hall, which holds Lumine 2. */
const BUILDING = departments.buildings.find(b => b.id.startsWith("bldg_df40b0c1"))!.id;
/** Above every lamp and wire of the Explorer's street: only roof lights and signs. */
const ROOFS = 8;
export const DECK_RING: P2[] = [...deckEdge.north, ...[...deckEdge.south].reverse()];
/** Waiting cars in the kerb-side lane, south of the level kerb opening: Grand S frame centre and body tint. */
const QUEUE: readonly [number, number, number][] = [
  [-145.95, 142.8, 0xf2f3f1],
  [-145.95, 137.0, 0xf0b323],
  [-145.95, 131.2, 0x3f74d6],
  [-145.95, 125.4, 0xd23a2a],
];
/** The transfer passage west of the hall: its width between the walls' outer faces and the top of its ceiling over its floor. */
const PASSAGE = { w0: 136.8, w1: 143.2, top: 4.34 };

/** Every stretch of the approach in the hall's frame, cut from its own floor to its own ceiling, wall to wall. Each is a convex prism. */
function passageRegions(): CutRegion[] {
  const F = EXPLORER_SOUTH.frame;
  return EXPLORER_SOUTH.runs.map(run => {
    const { a, b, low, high } = run;
    const floor = (p: THREE.Vector3) => low + (high - low) * (F.from(p.x, p.z)[0] - a) / (b - a);
    const corners: THREE.Vector3[] = [];
    for (const u of [a, b]) for (const w of [PASSAGE.w0, PASSAGE.w1]) {
      const [x, z] = F.to(u, w);
      for (const y of [Math.min(low, high) - 0.1, Math.max(low, high) + PASSAGE.top + 0.1]) corners.push(new THREE.Vector3(x, y, z));
    }
    return {
      key: run, clip: null, accepts: () => true,
      bounds: new THREE.Box3().setFromPoints(corners),
      planes: [
        p => F.from(p.x, p.z)[0] - a, p => b - F.from(p.x, p.z)[0],
        p => F.from(p.x, p.z)[1] - PASSAGE.w0, p => PASSAGE.w1 - F.from(p.x, p.z)[1],
        p => p.y - floor(p), p => floor(p) + PASSAGE.top - p.y,
      ],
    };
  });
}

/** The Explorer's facade skins: the district surface and every department store. */
function facades(scene: StationScene): THREE.Mesh[] {
  const list: THREE.Mesh[] = [];
  const root = scene.root.getObjectByName("surface-render-only");
  for (const o of root?.children ?? []) if (o instanceof THREE.Mesh && o.name.startsWith("surface-facade")) list.push(o);
  scene.root.traverse(o => { if (o instanceof THREE.Mesh && /^department-store:[^:]+:\d+:(facade|street|sign)$/.test(o.name)) list.push(o); });
  return list;
}

export function ground(scene: StationScene): AreaGround {
  const nav = new Nav(), host = new Nav();
  streetNav(nav, [], { ring: PAVED, holes: STAIRS });
  hallGround(nav);
  for (const w of scene.walls ?? []) host.wall([w.a.x, -w.a.y], [w.b.x, -w.b.y], w.zMin, w.zMax);
  return navGround(nav, undefined, host);
}

/** Planes that face away from a convex ring: a point is inside when it is behind all of them, which `clipIntersection` cuts away. */
function around(ring: readonly P2[]): THREE.Plane[] {
  const middle = new THREE.Vector3();
  for (const [x, z] of ring) middle.add(new THREE.Vector3(x / ring.length, 0, z / ring.length));
  return ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(q[1] - p[1], 0, p[0] - q[0]).normalize(), new THREE.Vector3(p[0], 0, p[1]));
    return plane.distanceToPoint(middle) > 0 ? plane.negate() : plane;
  });
}

const RAMP: P2[] = [deckEdge.north[6]!, deckEdge.north[7]!, deckEdge.south[7]!, deckEdge.south[6]!];

/** Planes facing into a convex ring, as cut regions take them: a point is inside when every plane scores at or above zero. */
function within(ring: readonly P2[]): THREE.Plane[] {
  return around(ring).map(plane => plane.negate());
}

/** Height of the east ramp's deck plane at world x, z, from the deck's top and foot points. */
function rampHeight(x: number, z: number): number {
  const [ax, az, ay] = DECK[6]!, [bx, bz, by] = DECK[7]!;
  const dx = bx - ax, dz = bz - az;
  return ay + (by - ay) * ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
}

/** A label the Explorer keeps on a floor the visitor has left here: below the street, deck or hall, or a far ground exit. */
const AREA_HIDDEN = "area-hidden";
/** How far above or below a floor a label's node can stand and still belong to it. */
const LEVEL_BAND = 0.5;

/** Deck height at world x, z, following the nearest segment of the deck's centre line, ramps included. */
function deckHeight(x: number, z: number): number {
  let best = Infinity, y = 0;
  for (let i = 0; i + 1 < DECK.length; i++) {
    const [ax, az, ay] = DECK[i]!, [bx, bz, by] = DECK[i + 1]!;
    const dx = bx - ax, dz = bz - az;
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const d = stableHypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; y = ay + (by - ay) * t; }
  }
  return y;
}

/** The floor the visitor stands on in the west street, its deck, the south approach and the south hall; outside them, none. */
function standingFloor(p: THREE.Vector3): number | undefined {
  const [u, w] = EXPLORER_SOUTH.frame.from(p.x, p.z);
  if (p.y > Y.south - LEVEL_BAND && p.y < Y.southCeil + 2 && u > HALL.u0 - 1 && u < HALL.u1 + 1 && w > PAID - 1 && w < HALL.w1 + 12) return Y.south;
  if (w > PASSAGE.w0 - LEVEL_BAND && w < PASSAGE.w1 + LEVEL_BAND && u >= EXPLORER_SOUTH.runs[0]!.a && u <= HALL.u0) {
    const run = EXPLORER_SOUTH.runs.find(r => u >= r.a && u <= r.b);
    if (run) {
      const floor = run.low + (run.high - run.low) * (u - run.a) / (run.b - run.a || 1);
      if (p.y > floor - LEVEL_BAND) return floor;
    }
  }
  if (inside(DECK_RING, p.x, p.z)) {
    const floor = deckHeight(p.x, p.z);
    if (p.y > floor - LEVEL_BAND) return floor;
  }
  if (inside(PAVED, p.x, p.z)) {
    if (p.y >= LEVEL_BAND && p.y <= 3) return 0;
    return p.y - 1.62;
  }
  return undefined;
}
/** Deck height up to which the east ramp's foot is cut from the Explorer's street: above it its paving stands over 0.05 m clear of the street below. */
const RAMP_FOOT = 0.05;
/**
 * The foot of the east ramp where its paving falls onto the Explorer's street: only there do the Explorer's road and ground
 * get cut away so they cannot show through the ramp. Under the raised part they stay, as the area's own stone has the
 * deck's footprint cut out and the Explorer's street is the floor below it.
 */
function rampRegion(): CutRegion {
  const xs = RAMP.map(p => p[0]), zs = RAMP.map(p => p[1]);
  const planes = within(RAMP);
  return {
    key: RAMP, clip: null, accepts: () => true,
    bounds: new THREE.Box3(new THREE.Vector3(Math.min(...xs), -0.5, Math.min(...zs)), new THREE.Vector3(Math.max(...xs), 0.5, Math.max(...zs))).expandByScalar(0.1),
    planes: [
      ...planes.map(plane => (p: THREE.Vector3) => plane.distanceToPoint(p)),
      p => RAMP_FOOT - rampHeight(p.x, p.z),
      p => p.y + 0.4, p => 0.4 - p.y,
    ],
  };
}

/** Leaves the Explorer's paving, roads and street trees out where this area draws its own. Returns the way back. */
function takeOver(scene: StationScene): { root?: THREE.Object3D; update(): void; restore(): void } {
  const root = scene.root.getObjectByName("surface-render-only");
  const named = (test: (name: string) => boolean) => (root?.children ?? []).filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && test(o.name));
  const over = scene.root.getObjectByName(`department-store:${BUILDING}`);
  const building = () => {
    const meshes: THREE.Mesh[] = [];
    over?.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    return meshes;
  };
  const groundPlanes = around(RING);
  // The live south hall stands in the station building: cut the building and its front away over it, floor to ceiling.
  const hallPlanes = [
    ...around(S.rect(HALL.u0 + EXPLORER_SOUTH.du, HALL.u1 + EXPLORER_SOUTH.du, PAID + EXPLORER_SOUTH.dw - 20, HALL.w1 + EXPLORER_SOUTH.dw + 4)),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -Y.southCeil), new THREE.Plane(new THREE.Vector3(0, -1, 0), Y.south),
  ];
  const parts = () => [
    { meshes: named(name => /^(surface-(ground|asphalt|paint|stone)|astra-street-mirror)$/.test(name)), planes: groundPlanes },
    { meshes: [...named(name => name.startsWith("surface-facade")), ...building()], planes: hallPlanes },
  ];
  // The approach west of the hall runs through the buildings: each stretch of it is cut from its own floor to its own ceiling.
  const cuts: PortalCutResources = { geometries: [], materials: [], portalMeshes: new Map(), originals: new Map(), clippedMeshes: [], instances: [] };
  cutRegions(facades(scene), passageRegions(), cuts, new Set(), false);
  cutRegions(named(name => /^(surface-(ground|asphalt|paint|stone)|astra-street-mirror)$/.test(name)), [rampRegion()], cuts, new Set(), false);
  /** The planes each material was given, and any copy made for a mesh whose cut differs from another mesh sharing the material. */
  const clipped = new Map<THREE.Material, THREE.Plane[]>();
  const copies: { mesh: THREE.Mesh; saved: THREE.Material | THREE.Material[]; made: THREE.Material[] }[] = [];
  const setPlanes = (mesh: THREE.Mesh, planes: THREE.Plane[]) => {
    const current = [mesh.material].flat() as THREE.Material[];
    const made: THREE.Material[] = [];
    const materials = current.map(m => {
      const had = clipped.get(m);
      if (had === planes) return m;
      // A material shared by two meshes with different cuts: this mesh gets its own copy so neither gets the other's planes.
      const target = had ? m.clone() : m;
      if (had) made.push(target);
      clipped.set(target, planes);
      target.clippingPlanes = planes;
      target.clipIntersection = true;
      if (target instanceof THREE.ShaderMaterial) target.clipping = true;
      target.needsUpdate = true;
      return target;
    });
    if (made.length) {
      copies.push({ mesh, saved: mesh.material, made });
      mesh.material = Array.isArray(mesh.material) ? materials : materials[0]!;
    }
  };
  const moved: [THREE.InstancedMesh, number, THREE.Matrix4][] = [], none = new THREE.Matrix4().makeScale(0, 0, 0);
  const cleared = new Set<THREE.Object3D>();
  /** Hides the pieces that stand in this area's streets. */
  const clear = (mesh: THREE.InstancedMesh, stays: (at: THREE.Vector3) => boolean = () => false) => {
    if (cleared.has(mesh)) return;
    cleared.add(mesh);
    for (let i = 0; i < mesh.count; i++) {
      const at = new THREE.Matrix4();
      mesh.getMatrixAt(i, at);
      const p = new THREE.Vector3().setFromMatrixPosition(at);
      if (!inside(RING, p.x, p.z) && !inside(DECK_RING, p.x, p.z) || stays(p)) continue;
      moved.push([mesh, i, at]);
      mesh.setMatrixAt(i, none);
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  const plan = root?.userData.streetPlan as { walls: number[][]; exit1: { x: number; y: number; halfLength: number } | null } | undefined;
  /** What the Explorer's skin puts on the buildings, on their roofs and at Exit 1 itself. */
  const onBuilding = (p: THREE.Vector3) => p.y > ROOFS
    || !!plan?.exit1 && stableHypot(p.x - plan.exit1.x, -p.z - plan.exit1.y) < plan.exit1.halfLength + 2
    || !!plan?.walls.some(([ax, ay, bx, by]) => {
      const dx = bx! - ax!, dy = by! - ay!;
      const t = THREE.MathUtils.clamp(((p.x - ax!) * dx + (-p.z - ay!) * dy) / (dx * dx + dy * dy), 0, 1);
      return stableHypot(p.x - ax! - dx * t, -p.z - ay! - dy * t) < 1.6;
    });
  const update = () => {
    // The Explorer swaps these materials, and adds its kerb rails and lamp heads, when its skin loads or changes.
    for (const { meshes, planes } of parts()) for (const mesh of meshes) setPlanes(mesh, planes);
    for (const name of ["surface-tree-crowns", "surface-tree-trunks", "surface-streetlights"]) {
      const mesh = root?.getObjectByName(name);
      if (mesh instanceof THREE.InstancedMesh) clear(mesh);
    }
    for (const o of root?.children ?? []) {
      if (o.name === "astra-street-glows") clear(o as THREE.InstancedMesh, onBuilding);
      else if (o.name === "astra-street-furniture") for (const mesh of o.children) if (mesh instanceof THREE.InstancedMesh) clear(mesh, onBuilding);
    }
  };
  update();
  return {
    root, update,
    restore() {
      for (const m of clipped.keys()) {
        m.clippingPlanes = null;
        m.clipIntersection = false;
        if (m instanceof THREE.ShaderMaterial) m.clipping = false;
        m.needsUpdate = true;
      }
      for (const { mesh, saved, made } of copies) {
        if ([mesh.material].flat().some(m => made.includes(m as THREE.Material))) mesh.material = saved;
        for (const m of made) m.dispose();
      }
      for (const [mesh, original] of cuts.originals) mesh.geometry = original.geometry;
      for (const g of cuts.geometries) g.dispose();
      for (const [mesh, i, at] of moved) { mesh.setMatrixAt(i, at); mesh.instanceMatrix.needsUpdate = true; }
    },
  };
}

export async function draw(ctx: SceneContext, scene: StationScene): Promise<AreaDrawing> {
  const root = new THREE.Group(), kit = new Kit("west-street");
  root.name = "west-street";
  const blocks = blocksFrom(departments.buildings, surface.buildings, [], [], []);
  const street = buildStreet(root, kit, blocks, seeded(2026), PAVED, STAIRS, EXPLORER_SOUTH.frame);
  const stores = new Set(departments.buildings.map(b => b.id));
  street.alongStores(blocks.filter(b => stores.has(b.id) && b.id !== BUILDING), storeDoors(rollout.stores));
  street.hoarding();
  dressWestStreet(root, kit, blocks, PAVED, STAIRS, CORRIDOR, DECK_RING);
  hall(kit);
  root.add(kit.build());
  // A short queue of waiting cars in the kerb-side lane, right of the Exit 1 walk toward the plaza.
  const cars = traffic(), queue = new THREE.Group(), fleet = new THREE.InstancedMesh(cars, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35 }), QUEUE.length);
  queue.name = "west-street-queue";
  fleet.name = "west-street-cars";
  cars.computeBoundingBox();
  const lift = 0.012 - cars.boundingBox!.min.y, carAt = new THREE.Object3D(), tint = new THREE.Color();
  QUEUE.forEach(([u, w, color], i) => {
    const [x, z] = S.to(u, w);
    carAt.position.set(x, lift, z);
    carAt.rotation.set(0, Math.PI + S.angle, 0);
    carAt.updateMatrix();
    fleet.setMatrixAt(i, carAt.matrix);
    fleet.setColorAt(i, tint.set(color));
  });
  fleet.castShadow = fleet.receiveShadow = true;
  queue.add(fleet);
  root.add(queue);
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
  const lower = new Set(ctx.bundle.floors.filter(f => f.renderElevationM < Y.south - 1).map(f => f.id));
  const floorOf = new Map(ctx.bundle.nodes.map(n => [n.id, n.floorId]));
  const below = ctx.bundle.pois.filter(poi => lower.has(poi.connectorNodeIds.map(id => floorOf.get(id)).find(Boolean) ?? poi.floorId ?? ""));
  const south = life(ctx.quality === "low", new Set(below.map(poi => poi.id)), dress);
  root.add(south.group);
  const floors = new Map(ctx.bundle.floors.map(f => [f.id, f.renderElevationM]));
  const nodes = new Map(ctx.bundle.nodes.map(n => [n.id, n]));
  /** Each place's label anchor in renderer coordinates and its node's floor height, from the same nodes the Explorer labels. */
  const anchors = new Map<string, { x: number; z: number; y: number; exit: boolean }>();
  for (const poi of ctx.bundle.pois) {
    const node = poi.connectorNodeIds.map(id => nodes.get(id)).find(n => n !== undefined);
    if (!node) continue;
    const y = node.position.z ?? node.renderZ ?? floors.get(node.floorId) ?? 0;
    const x = node.position.x, z = -node.position.y;
    anchors.set(poi.id, { x, z, y, exit: poi.category === "exit" && inside(PAVED, x, z) });
  }
  const localExits = [...anchors].filter(([, a]) => a.exit).map(([id, a]) => ({ id, ...a }));
  const restoreLabels = () => {
    for (const label of document.querySelectorAll<HTMLElement>(`.poi-label.${AREA_HIDDEN}`)) label.classList.toggle(AREA_HIDDEN, false);
  };
  /** Hides labels below the floor the visitor stands on here, and farther local ground exits behind the nearest. */
  const markLabels = (camera: THREE.Camera) => {
    const p = camera.position, floor = standingFloor(p);
    if (floor === undefined) { restoreLabels(); return; }
    let nearest: { id: string; d: number } | undefined;
    for (const exit of localExits) {
      if (Math.abs(exit.y - floor) > LEVEL_BAND) continue;
      const d = stableHypot(exit.x - p.x, exit.z - p.z);
      if (!nearest || d < nearest.d) nearest = { id: exit.id, d };
    }
    const walking = document.querySelector?.(".app")?.getAttribute?.("data-mode") !== "overview";
    for (const label of document.querySelectorAll<HTMLElement>(".poi-label")) {
      const id = label.dataset.poi ?? "", anchor = anchors.get(id);
      const hide = walking && !!anchor && (anchor.y < floor - LEVEL_BAND
        || (anchor.exit && nearest !== undefined && id !== nearest.id && Math.abs(anchor.y - floor) <= LEVEL_BAND));
      label.classList.toggle(AREA_HIDDEN, hide);
    }
  };
  const own = takeOver(scene);
  const update = (dt = 0, _elapsed = 0, camera?: THREE.Camera) => {
    own.update();
    root.visible = own.root?.visible ?? true;
    if (camera) { markLabels(camera); south.update(dt, camera); }
  };
  update();
  return { root, update, dispose() { own.restore(); south.dispose(); restoreLabels(); } };
}
