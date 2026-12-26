import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { disposeRetiredGeometries } from "../scene/build.ts";

const run = promisify(execFile);

describe("station geometry lifetime", () => {
  it("retires replaced geometry while preserving shared, nested and instanced meshes", () => {
    const root = new THREE.Group(), nested = new THREE.Group();
    const live = new THREE.BoxGeometry(), retired = new THREE.BoxGeometry();
    const material = new THREE.MeshBasicMaterial();
    const other = { dispose: vi.fn() };
    root.add(nested);
    nested.add(new THREE.Mesh(live, material), new THREE.InstancedMesh(live, material, 2));
    const liveDispose = vi.spyOn(live, "dispose"), retiredDispose = vi.spyOn(retired, "dispose");
    const attributes = { ...live.attributes }, index = live.index;
    const resources = [live, retired, material, other];
    disposeRetiredGeometries(root, resources);
    expect(resources).toEqual([live, material, other]);
    expect(retiredDispose).toHaveBeenCalledOnce();
    expect(liveDispose).not.toHaveBeenCalled();
    expect(other.dispose).not.toHaveBeenCalled();
    expect(live.attributes).toEqual(attributes);
    expect(live.index).toBe(index);
    for (const [key, attribute] of Object.entries(attributes)) expect(live.attributes[key]).toBe(attribute);
    // Retained CPU arrays still support a new GPU upload and Three's raycaster.
    root.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 2), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObjects(root.children, true).length).toBeGreaterThan(0);
    disposeRetiredGeometries(root, resources);
    expect(retiredDispose).toHaveBeenCalledOnce();
    live.dispose();
    material.dispose();
    nested.children.forEach((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
  });

  it("collects merged source arrays while keeping final geometry byte-identical", async () => {
    const { stdout } = await run(process.execPath, [
      "--expose-gc", "--import", "tsx", fileURLToPath(new URL("./helpers/retained-geometry.ts", import.meta.url)),
    ], { timeout: 60_000 });
    const result = JSON.parse(stdout);
    expect(result.retired).toBeGreaterThan(30_000); // exercise the real PLATEAU and station merges
    expect(result.retained).toBe(0);
    // #789 (2026-11-04 JST): geometry remeasured after repairing the node display heights.
    // J7 pitched shaft ceilings default-on (2026-11-13 JST): +12 pitched roof meshes.
    // 2026-12-17 JST: both trains share the shell, cabin, trim and skirt. Door leaves stay independent.
    // #2329: +1 platform-shaft-walls, the shaft walls split off the B6 platform wall mesh.
    expect(result.live).toBe(125); // #221: +3 render-only room floors (B1, B3, B6); vertical pass: +2 (risers, truss); #744: -24 coverage-portal quads, -6 level-B6 batches
    // #645 step 2c: lift-door clearances split two restricted boundaries (+5,184 B); the shaft-geometry
    // cut of the join:/return: pieces inside a stop square then removes 44,592 B.
    // B2 lift clearance (2026-12-16 JST): +28,840 B across the same 128 live geometries.
    // 2026-12-16 JST: the stacked landing pitch (#2258) changes only wall and fascia pieces in its own column: +4,226 B (17,458,086 -> 17,462,312).
    // Real door/window apertures, cabin and leaf attributes add 334,944 B across the two trains.
    // The two B6 sightlines retire 51 pieces of doubled cladding (-204 triangles).
    // #2329: the shell side panels gain edges where their stripe bends, and the shaft walls their own mesh (+31,080 B).
    // 2026-12-24 JST: the flights above exit 2's lower shafts cut those shafts' end walls (#2258): +140 B.
    // 2026-12-25 JST: 318 outer stringer faces beside the stairs (#1235): +44,520 B.
    // Same day: the drawn side wall and handrail on the open side of the flight e:1cc1c5… (#1235): +9,312 B.
    // 2026-12-26 JST: one lintel height per landing opening (#2378): 18 wall pieces fewer, -2,520 B.
    // 2026-12-26 JST: eased E27 guide lines and the missing south end of the second track add 291,556 B (#2315).
    expect(result.bytes).toBe(18157064);
    // #49 retains two clipped render-only shell batches: +217,498 B and +5,055 triangles
    // after #316 stopped letting surfaces below the runs suppress the shell.
    // #789 updates the expected buffers for the repaired display heights; the
    // scene-digest fixture records those changes. Retired arrays stay collectible.
    // #342 (2026-11-06 JST): only the identity faces and hardware moved.
    // #870 (2026-11-06 JST): platform door panels and caps split around the aligned openings (+3,360 B).
    // #1192 (2026-11-13 JST): B3 wall restored; geometry hash changes, bytes/counts stay unchanged.
    // J7 (2026-11-13 JST): remove 31 overlapping linear lights.
    // #1169 (2026-11-14 JST): align the shaft stripe UV datum; positions and counts are unchanged.
    // #1238/#1243 (2026-11-16 JST): inset stair render surfaces and reparent preview roofs.
    // #1391 (2026-11-17 JST): owned-roof linear lights; all other meshes unchanged.
    // #2029 (2026-12-07 JST): the B1 stair side panel and its stringers change geometry, with the same buffer sizes.
    // #2030 (2026-12-07 JST): fit the B3 guard frames and their signs around the escalator newels.
    // 2026-12-16 JST: gate-cabinet.ts replaces four rows of simple boxes: +117,600 B (17,311,646 -> 17,429,246),
    // independently measured +1,680 triangles across both tiers. tachi-run: retired 66679, retained 0, live 128.
    // 2026-12-16 JST: the stacked landing pitch (#2258) changes only wall and fascia pieces in its own column. tachi-run: retired 66744, retained 0, live 128 (previous hash e8fb584a…).
    // 2026-12-25 JST: the stringers beside the stairs have two faces, and e:1cc1c5… its side wall (#1235) (previous hash 17b8a5cd…).
    // 2026-12-26 JST: one lintel height per landing opening (#2378) changes B1 and B5 wall pieces and the shaft faces beside them (previous hash fe580a84…).
    // 2026-12-26 JST: #2315 changes train spacing, screen doors, gauge and the tracks beyond the platform.
    expect(result.geometryHash).toBe("be152da05679cc0ade044cfb8fded8ae27004b93da3a51199c301d0d4c46e155");
  }, 60_000);

  // #968: no closure defined inside assembleScene is reachable from the returned scene, so its scope (the
  // layout copy, the built station, every intermediate array) is collected while the scene is still held.
  it("collects the build scope while keeping the returned scene", async () => {
    const { stdout } = await run(process.execPath, [
      "--expose-gc", "--import", "tsx", fileURLToPath(new URL("./helpers/scene-scope.ts", import.meta.url)),
    ], { timeout: 180_000 });
    expect(JSON.parse(stdout)).toEqual({ sceneScopeCollected: true, bakedHit: true });
  }, 180_000);
});
