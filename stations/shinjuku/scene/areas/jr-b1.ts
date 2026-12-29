import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { AreaDrawing } from "@gteki/scene-api/areas";
import * as THREE from "three";
import { cutRegions, disposePortalCuts, type CutRegion, type PortalCutResources } from "../../../../apps/web/src/explorer/portalCut.ts";
import { Kit, Signs, clock, text } from "../../../../apps/web/src/grand/kit.ts";
import { Nav } from "../../../../apps/web/src/grand/nav.ts";
import { AREAS, B1_GATES, EXITS, EXIT_W, FLIGHTS, ISLANDS, redGateLamp, S, WELL, Y } from "../../../../apps/web/src/grand/plan.ts";
import { FINISH, mediaWall, movingSteps, previewBasement } from "../../../../apps/web/src/grand/station.ts";
import { paintShutter } from "../../../shared/shuttered-bay.ts";
import { navGround } from "./nav-mesh.ts";

const shafts = FLIGHTS.filter(f => f.y0 === Y.b1 || f.y1 === Y.b1).map(f => ({
  left: ISLANDS[f.island]!.u + WELL[0], right: ISLANDS[f.island]!.u + WELL[1],
  start: f.w0, end: f.w1, ascending: f.y0 === Y.b1,
}));
// Grand lights every fifth reader red. The aisle following that cabinet is closed from either side.
const shut = B1_GATES.flatMap(g => Array.from({ length: g.u1 - g.u0 - 1 }, (_, i) => i)
  .filter(redGateLamp).map(i => ({ u: g.u0 + i + 1, w: g.w })));

export function basementGround(scene: StationScene) {
  const nav = new Nav();
  for (const area of AREAS) if (area.id === "b1" || area.id.startsWith("exit-")) area.nav(nav);
  for (const { left, right, start, end } of shafts) nav.block(S, left, right, start, end, Y.b1, Y.b1Ceil);
  for (const { u, w } of shut) nav.line(S, u - .4, w, u + .4, w, Y.b1, Y.b1 + 1.1);
  const street = scene.root.getObjectByName("surface-render-only")!;
  for (const e of EXITS) {
    // The pavement under Grand's warning tiles is render-only. Stop support at the end of the tactile strip.
    const edge = e.head + Math.sign(e.head - e.foot) * 8.2;
    nav.slab(e.id + "-landing", "street", S, Math.min(e.head, edge), Math.max(e.head, edge), ...EXIT_W.hole, 0);
    // The viewer can see outside from the lobby before stepping onto the flight.
    // Extend visibility to the approach, keeping the actual street cut at the foot.
    const lobby = e.foot + Math.sign(e.foot - e.head) * 10;
    const ring = S.rect(Math.min(lobby, e.head), Math.max(lobby, e.head), ...EXIT_W.hole).map(([x, z]) => ({ x, y: -z }));
    street.userData.stairShafts.push({ rings: [[...ring, ring[0]]], minZ: Y.b1 });
  }
  return navGround(nav);
}

export function drawBasement(quality: SceneContext["quality"], scene: StationScene): AreaDrawing {
  const low = quality === "low", root = new THREE.Group();
  root.name = "jr-b1";
  const k = new Kit("passage", new Signs(root, low ? 1024 : 2048));
  k.in(S.x, 0, S.z, S.angle, () => {
    previewBasement(k, low);
    for (const { u, w } of shut) k.box(FINISH.paint, 0xcc352b, u, Y.b1 + .6, w, .79, .5, .06);
    for (const { left, right, start, end, ascending } of shafts) {
      k.span(FINISH.wall, 0xdedcd3, left, right, Y.b1, Y.b1Ceil, start, end);
      k.sign((left + right) / 2, (Y.b1 + Y.b1Ceil) / 2, ascending ? start - .01 : end + .01,
        right - left, Y.b1Ceil - Y.b1, ascending ? Math.PI : 0, "closed-flight", (g, w, h) => {
          paintShutter(g, 0, 0, w, h, "#aaaead", 30);
          g.fillStyle = "#a12924"; g.fillRect(w * .23, h * .41, w * .54, h * .18);
          text(g, "通行止  Closed", w / 2, h / 2, 58, "#fff", { align: "center" });
        });
    }
  });
  root.add(k.build(false), movingSteps(), mediaWall());
  // The kit caches its finishes. Keep this scene's environment on local copies only.
  root.traverse(o => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && scene.generatedMeshEnvMap) {
      const m = o.material;
      o.material = m.clone();
      o.material.onBeforeCompile = m.onBeforeCompile;
      o.material.customProgramCacheKey = m.customProgramCacheKey;
      o.material.envMap = scene.generatedMeshEnvMap;
      o.material.envMapIntensity = .55;
    }
  });

  // Cut the actual Explorer street, including the Astra lining on the back of the paving.
  const cuts: PortalCutResources = { geometries: [], materials: [], originals: new Map(), portalMeshes: new Map(), clippedMeshes: [], instances: [] };
  const wells: CutRegion[] = EXITS.map(e => ({
    key: e, clip: null, accepts: () => true,
    bounds: new THREE.Box3().setFromPoints(S.rect(e.u0, e.u1, ...EXIT_W.hole).map(([x, z]) => new THREE.Vector3(x, 0, z))).expandByScalar(.2),
    planes: [p => S.from(p.x, p.z)[0] - e.u0, p => e.u1 - S.from(p.x, p.z)[0],
      p => S.from(p.x, p.z)[1] - EXIT_W.hole[0], p => EXIT_W.hole[1] - S.from(p.x, p.z)[1]],
  }));
  const street = scene.root.getObjectByName("surface-render-only")!;
  cutRegions(street.children.filter(c => /^surface-(ground|asphalt|paint|stone)$/.test(c.name)), wells, cuts, new Set(), false);
  return {
    root,
    update(_dt, elapsed) { clock.value = elapsed; },
    dispose() { disposePortalCuts(cuts); },
  };
}
