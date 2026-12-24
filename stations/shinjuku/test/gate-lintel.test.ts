import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { WALKER_BODY } from "@gteki/scene-api";
import { loadShinjukuBundle } from "../data/bundle.ts";
import planJson from "../data/plan.json" with { type: "json" };
import { buildStation, type BuiltStation } from "../scene/build.ts";
import type { Plan } from "../scene/layout.ts";
import { GATE_LINTEL_EDGE, GATE_LINTEL_HERO, gateLintelPlacement, lintelFaceLayout, mountGateLintel, type GateLintelPlacement } from "../scene/gate-lintel.ts";
import { withCanvasStub } from "./helpers/scene-digest.ts";

const { bundle } = loadShinjukuBundle();
const UNPAID_NODE = "n:ada95f9dcb5a4adbae032ce241c8a105"; // gate 1's POI connector on this edge
const eye = new THREE.Vector3(GATE_LINTEL_HERO.x, GATE_LINTEL_HERO.z + WALKER_BODY.eyeM, -GATE_LINTEL_HERO.y);
const rad = GATE_LINTEL_HERO.headingDeg * Math.PI / 180;
const heading = { x: Math.sin(rad), y: Math.cos(rad) };

describe("GTEki gate 1 lightbox on the real B1 gate (CPU)", () => {
  let station: BuiltStation;
  let placement: GateLintelPlacement | null;
  beforeAll(() => {
    station = withCanvasStub(() => buildStation(bundle, planJson as unknown as Plan, { quality: "high" }));
    station.root.updateMatrixWorld(true);
    placement = gateLintelPlacement(station, bundle);
  }, 120_000);
  afterAll(() => station?.dispose());

  it("resolves over the source gate line on B1 and faces the unpaid approach and the hero shot", () => {
    const gate = station.layout.gates.find((g) => g.edgeId === GATE_LINTEL_EDGE)!;
    const level = station.layout.levels.find((lv) => lv.floorId === placement?.floorId)!;
    expect(placement).not.toBeNull();
    const p = placement!;
    expect(level.label).toBe("B1");
    const off = { x: p.center.x - gate.center.x, y: p.center.y - gate.center.y };
    // On the gate line's axis, across this one passage, within the machine run (not a POI average or another passage).
    expect(Math.abs(off.x * p.across.x + off.y * p.across.y)).toBeLessThan(1e-6);
    expect(Math.hypot(off.x, off.y)).toBeLessThanOrEqual(0.95);
    expect(Math.abs(p.facing.x * gate.dir.x + p.facing.y * gate.dir.y)).toBeCloseTo(1, 6);
    const unpaid = bundle.nodes.find((n) => n.id === UNPAID_NODE)!.position;
    expect(p.facing.x * (unpaid.x - gate.center.x) + p.facing.y * (unpaid.y - gate.center.y)).toBeGreaterThan(0.5);
    // The incoming first-person shot looks into the face: opposite headings, face centre near the view axis, all in a level 60° frame.
    expect(p.facing.x * heading.x + p.facing.y * heading.y).toBeLessThan(-0.9);
    const toSign = { x: p.center.x - GATE_LINTEL_HERO.x, y: p.center.y - GATE_LINTEL_HERO.y };
    const dist = Math.hypot(toSign.x, toSign.y);
    expect((toSign.x * heading.x + toSign.y * heading.y) / dist).toBeGreaterThan(Math.cos(25 * Math.PI / 180));
    expect(Math.atan2(p.topZ - eye.y, dist) * 180 / Math.PI).toBeLessThan(30);
  });

  it("fits the physical envelope: head clearance, ceiling, walls and rods", () => {
    const p = placement!;
    const level = station.layout.levels.find((lv) => lv.floorId === p.floorId)!;
    expect(p.width).toBeGreaterThanOrEqual(1.2);
    expect(p.width).toBeLessThanOrEqual(2.5);
    expect(p.topZ - p.bottomZ).toBeCloseTo(0.5, 6);
    expect(p.bottomZ - level.z).toBeGreaterThan(2.12);
    expect(p.topZ).toBeLessThan(level.ceilingZ);
    expect(p.rods).toHaveLength(2);
    for (const rod of p.rods) {
      expect(rod.topZ - p.topZ).toBeGreaterThanOrEqual(0.06 - 1e-9);
      expect(rod.topZ - p.topZ).toBeLessThanOrEqual(1.2);
    }
    const at = (u: number, w: number) => ({ x: p.center.x + p.across.x * u + p.facing.x * w, y: p.center.y + p.across.y * u + p.facing.y * w });
    const ring = [at(-p.width / 2, -0.06), at(p.width / 2, -0.06), at(p.width / 2, 0.06), at(-p.width / 2, 0.06)];
    for (const z of [p.bottomZ, p.center.z, p.topZ]) for (let i = 0; i < 4; i++) {
      expect(station.world.firstWallHit(ring[i]!, ring[(i + 1) % 4]!, z)).toBe(1);
    }
  });

  it("mounts two render-only draws on the B1 group, keeps the hero and identity sightlines, and disposes cleanly", () => {
    const level = station.levelGroups.get(placement!.floorId)!;
    const identityBefore = station.identityBoards.length;
    const mounted = withCanvasStub(() => mountGateLintel(station, bundle, "high"))!;
    expect(mounted).not.toBeNull();
    expect(mounted.group.parent).toBe(level);
    const meshes: THREE.Mesh[] = [];
    mounted.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    expect(meshes).toHaveLength(2);
    expect(meshes.every((m) => m.userData.gteki_role === undefined && !Array.isArray(m.material))).toBe(true);
    expect(mounted.group.userData.faceFits).toBe(true);
    const map = (meshes.find((m) => m.name === "gate-lintel:face")!.material as THREE.MeshBasicMaterial).map!;
    expect((map.image as HTMLCanvasElement).width).toBeLessThanOrEqual(1024);
    expect((map.image as HTMLCanvasElement).height).toBeLessThanOrEqual(256);
    mounted.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mounted.group);
    const floor = station.layout.levels.find((lv) => lv.floorId === placement!.floorId)!;
    expect(box.min.y).toBeGreaterThan(floor.z + 2.12);
    expect(box.max.y).toBeLessThanOrEqual(Math.max(...placement!.rods.map((r) => r.topZ)) + 1e-3);

    // Hero eye → face: the first hit is the lightbox face, with no B1 wall in front of it.
    const walls: THREE.Object3D[] = [];
    level.traverse((o) => { if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).name === "mat.wall") walls.push(o); });
    const p = placement!;
    for (const u of [0, -0.4, 0.4]) {
      const target = new THREE.Vector3(p.center.x + p.across.x * u * p.width + p.facing.x * 0.065, p.center.z, -(p.center.y + p.across.y * u * p.width + p.facing.y * 0.065));
      const ray = new THREE.Raycaster(eye, target.clone().sub(eye).normalize(), 0, eye.distanceTo(target) + 0.05);
      expect(ray.intersectObjects([...walls, ...meshes], false)[0]?.object.name).toBe("gate-lintel:face");
    }
    // Original identity plates (incl. the one ~8 m behind) stay mounted and unoccluded by the lightbox.
    expect(station.identityBoards).toHaveLength(identityBefore);
    for (const board of station.identityBoards) {
      expect(board.parent).not.toBeNull();
      const centre = board.getWorldPosition(new THREE.Vector3());
      if (centre.distanceTo(eye) > 20) continue;
      const ray = new THREE.Raycaster(eye, centre.clone().sub(eye).normalize(), 0, eye.distanceTo(centre));
      expect(ray.intersectObjects(meshes, false)).toHaveLength(0);
    }

    const disposed: string[] = [];
    for (const m of meshes) m.geometry.addEventListener("dispose", () => disposed.push(m.name));
    mounted.dispose();
    mounted.dispose();
    expect(mounted.group.parent).toBeNull();
    expect(disposed.sort()).toEqual(["gate-lintel:face", "gate-lintel:hardware"]);
  });

  it("mounts nothing and does not throw without a canvas (headless builds)", () => {
    const level = station.levelGroups.get(placement!.floorId)!;
    const before = level.children.length;
    expect(typeof document).toBe("undefined");
    expect(mountGateLintel(station, bundle, "low")).toBeNull();
    expect(level.children.length).toBe(before);
  });
});

describe("GTEki gate 1 lightbox face", () => {
  // The widest (2.4 m: 1024 × 208) and narrowest (1.2 m: 619 × 256) faces, each at both tiers.
  it.each([[1024, 208], [512, 104], [619, 256], [310, 128]])("fits 新宿駅 / 大江戸線 改札 and the English row with the hierarchy at %i × %i", (W, H) => {
    const f = lintelFaceLayout(W, H);
    expect(f.fits).toBe(true);
    const [ja, sub, en] = f.rows;
    expect([ja!.text, sub!.text, en!.text]).toEqual(["新宿駅", "大江戸線 改札", "Shinjuku / Oedo Line · Ticket Gates"]);
    expect(ja!.px).toBeGreaterThan(sub!.px);
    expect(sub!.px).toBeGreaterThan(en!.px * 1.5);
    expect(f.textLeft).toBeGreaterThan(f.badge.x + f.badge.size);
    for (const row of f.rows) expect(row.x + row.width).toBeLessThanOrEqual(f.textRight + 0.5);
    expect(en!.y).toBeGreaterThan(ja!.y);
    expect(en!.y + 0.25 * en!.px).toBeLessThan(f.line.y);
    expect(f.line.y + f.line.h).toBeLessThanOrEqual(f.diffuserY);
    expect(f.badgeText.map((t) => t.text)).toEqual(["E", "27"]);
  });
});
