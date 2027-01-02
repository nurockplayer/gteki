import * as THREE from "three";
import type { SceneContext } from "@gteki/scene-api";
import { withCanvasStub } from "./helpers/scene-digest.ts";
import { createRouter, DEFAULT_PROFILE, routeBetween } from "@gteki/navigation";
import { discoverRailLanes } from "@gteki/scene-api/rail-registry";
import { expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { positions } from "../data/rail/positions.ts";
import { previewBundle } from "../gteki/scene.ts";

vi.mock("@gteki/scene-api/rail-registry", { spy: true });
// Building the whole preview bundle takes over 5 s on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

it("discovers only Shinjuku railway lanes", async () => {
  await import("../scene/rail-registry.ts");
  const lanes: ReturnType<typeof discoverRailLanes> = vi.mocked(discoverRailLanes).mock.results[0]!.value;
  expect(lanes.map(({ prefix }) => prefix).sort()).toEqual(["metro-m08", "odakyu"]);
});

it("keeps the walkable Odakyu preview on bookmarked legacy URLs", async () => {
  const { attachRailScene } = await import("../scene/rail-registry.ts");
  const ctx = { THREE, enuToRenderer: ({ x, y, z }) => [x, z, -y] } as SceneContext;
  vi.stubGlobal("location", { search: "?skin=legacy" });
  try {
    const scene = withCanvasStub(() => attachRailScene(ctx, { root: new THREE.Group(), walkable: [], dispose() {} }));
    try {
      expect(scene.root.getObjectByName("rail-preview:OH")).toBeDefined();
      expect(scene.walkable.length).toBeGreaterThan(0);
    } finally {
      scene.dispose();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

const rail = (id: string) => id.startsWith("rail:");

it("places the illustrative M08 gates on Metro B1 without any navigation connection", async () => {
  const preview = await previewBundle(loadShinjukuBundle().bundle);
  const prefix = "rail:metro-m08:";
  const metro = preview.nodes.filter(n => n.id.startsWith(prefix));
  for (const end of ["east", "west"]) {
    const gate = positions.find(p => p.id === `m08-${end}-gate`)!;
    const [x, y, renderZ] = gate.enu!;
    for (const side of ["public", "paid"]) {
      expect(metro.find(n => n.id === `${prefix}metro-m08-${end}-${side}`)).toMatchObject({
        floorId: prefix + gate.levelId, position: { x, y }, renderZ,
      });
    }
  }
  expect(preview.edges.filter(e => e.from.startsWith(prefix) || e.to.startsWith(prefix))).toEqual([]);
  const router = createRouter(preview);
  for (const exit of preview.pois.filter(p => p.id.startsWith("poi:exit:"))) {
    expect(router.route(exit.connectorNodeIds, metro.map(n => n.id), DEFAULT_PROFILE).ok).toBe(false);
  }
});

it("closes the sourceless JR and Odakyu preview attachments as unverified (#2255 A5–A7, A9)", async () => {
  const { bundle } = loadShinjukuBundle();
  const preview = await previewBundle(bundle);
  const exits = [1, 2, 3, 4, 5, 6].map(n => preview.pois.find(p => p.id === `poi:exit:${n}`)!);
  const oedo = preview.pois.find(p => p.id === "poi:platform:oedo")!;
  const platforms = preview.nodes.filter(n => rail(n.id) && n.kind === "platform").map(n => n.id);
  expect(platforms).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `rail:odakyu:p${n}`));

  // Attach walks to the nearest E27 node, long gate edges, transfer gates and preview connectors have no public source.
  const laneEdges = preview.edges.filter(e => rail(e.from) || rail(e.to));
  expect(laneEdges.length).toBeGreaterThan(0);
  expect(laneEdges.filter(e => e.verification === "verified").map(e => e.id)).toEqual([]);

  // Their gates and platforms stay search-only, as on the default page.
  const lanePois = preview.pois.filter(p => p.id.startsWith("rail:") || ["poi:jreast-platform:14", "poi:jreast-gate:10",
    "poi:odakyu-gate:1", "poi:odakyu-gate:2", "poi:odakyu-gate:3", "poi:jreast-odakyu-transfer:1", "poi:jreast-odakyu-transfer:2"].includes(p.id));
  expect(lanePois.length).toBe(16);
  expect(lanePois.filter(p => p.connectorNodeIds.some(rail)).map(p => p.id)).toEqual([]);

  const router = createRouter(preview);
  for (const exit of exits) {
    expect(router.route(exit.connectorNodeIds, platforms, DEFAULT_PROFILE), exit.id).toMatchObject({ ok: false, reason: "no_path" });
    for (const poi of lanePois) expect(routeBetween(router, { kind: "poi", poi: exit }, poi, DEFAULT_PROFILE).ok, `${exit.id} → ${poi.id}`).toBe(false);
    // Verifiable walking is kept: every E27 exit still reaches the Oedo platform.
    expect(routeBetween(router, { kind: "poi", poi: exit }, oedo, DEFAULT_PROFILE).ok, `${exit.id} → Oedo`).toBe(true);
  }
});
