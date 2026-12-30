import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { AreaDrawing, AreaGround } from "@gteki/scene-api/areas";
import * as THREE from "three";
import { blocksFrom } from "../../../../apps/web/src/grand/blocks.ts";
import { Kit, seeded } from "../../../../apps/web/src/grand/kit.ts";
import { inside, Nav, type P2 } from "../../../../apps/web/src/grand/nav.ts";
import { deckEdge, EXIT_W, EXITS, EXPLORER_SOUTH, HALL, S, storeDoors, streetNav, Y } from "../../../../apps/web/src/grand/plan.ts";
import { buildStreet } from "../../../../apps/web/src/grand/street.ts";
import departments from "../../data/department-stores.json" with { type: "json" };
import rollout from "../../data/depato-rollout.json" with { type: "json" };
import surface from "../../data/surface.json" with { type: "json" };
import { stableHypot } from "../stable-hypot.ts";
import { navGround } from "./nav-mesh.ts";
import { hall, hallGround, life, PAID } from "./south-hall.ts";

/** The ground this area takes over from the Explorer, up to the edge of the JR tracks. Convex, for the clipping planes. */
const RING: P2[] = S.rect(-225, -41.5, -165, 300);
/** The same with its east side a little inside the corridor, which is cut out of it: edges that coincide break the clipping. */
const PAVED: P2[] = S.rect(-225, -40, -165, 300);
/** The stairs down that stay open: the Explorer's own at Exit 1 and Exit 2, and the West Exit's to JR B1. */
const STAIRS: P2[][] = [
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
const DECK_RING: P2[] = [...deckEdge.north, ...[...deckEdge.south].reverse()];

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
  const parts = () => [
    { meshes: named(name => /^(surface-(ground|asphalt|paint|stone)|astra-street-mirror)$/.test(name)), planes: around(RING) },
    // The live south hall stands in the station building: cut the building and its front away over it, floor to ceiling.
    { meshes: [...named(name => name.startsWith("surface-facade")), ...building()], planes: [
      ...around(S.rect(HALL.u0 + EXPLORER_SOUTH.du, HALL.u1 + EXPLORER_SOUTH.du, PAID + EXPLORER_SOUTH.dw - 20, HALL.w1 + EXPLORER_SOUTH.dw + 4)),
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -Y.southCeil), new THREE.Plane(new THREE.Vector3(0, -1, 0), Y.south),
    ] },
  ];
  const clipped = new Set<THREE.Material>();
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
    for (const { meshes, planes } of parts()) for (const m of meshes.flatMap(mesh => mesh.material)) {
      if (clipped.has(m)) continue;
      clipped.add(m);
      m.clippingPlanes = planes;
      m.clipIntersection = true;
      if (m instanceof THREE.ShaderMaterial) m.clipping = true;
      m.needsUpdate = true;
    }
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
      for (const m of clipped) {
        m.clippingPlanes = null;
        m.clipIntersection = false;
        if (m instanceof THREE.ShaderMaterial) m.clipping = false;
        m.needsUpdate = true;
      }
      for (const [mesh, i, at] of moved) { mesh.setMatrixAt(i, at); mesh.instanceMatrix.needsUpdate = true; }
    },
  };
}

export async function draw(ctx: SceneContext, scene: StationScene): Promise<AreaDrawing> {
  const root = new THREE.Group(), kit = new Kit("west-street");
  root.name = "west-street";
  const blocks = blocksFrom(departments.buildings, surface.buildings, [], [], []);
  const street = buildStreet(root, kit, blocks, seeded(2026), PAVED, STAIRS);
  const stores = new Set(departments.buildings.map(b => b.id));
  street.alongStores(blocks.filter(b => stores.has(b.id) && b.id !== BUILDING), storeDoors(rollout.stores));
  street.hoarding();
  hall(kit);
  root.add(kit.build());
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
  const own = takeOver(scene);
  const update = (dt = 0, _elapsed = 0, camera?: THREE.Camera) => {
    own.update();
    root.visible = own.root?.visible ?? true;
    if (camera) south.update(dt, camera);
  };
  update();
  return { root, update, dispose() { own.restore(); south.dispose(); } };
}
