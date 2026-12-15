import { buildPlatform } from "../../../shared/yamanote/platform.ts";
import type { LineGuide } from "../../../shared/yamanote/graphics.ts";
import { Kit, release } from "../../../shared/yamanote/kit.ts";
import type { SceneContext, StationScene } from "@gteki/scene-api";
import type { StationBundle } from "@gteki/schema";
import type { RailLane } from "@gteki/scene-api/rail-registry";
import { stairProfile } from "../stairProfile.ts";
import { endFence, fareFence, hide, keepRallyLook, platformStone, rallyPassage, rallyReaders, rallyStair, trackSign, type AstraRailHook } from "./rally-dress.ts";

/**
 * The Explorer's line guide for this track, from data only: the lane's number, service and line, the station's own
 * names, and the direction printed in the station's JR platform POI (`poi:jreast-platform:<n>`, e.g.
 * "14　山手線内回り〈渋谷・品川方面〉") when there is one. No times, cars or arrival calls.
 */
export function yamanoteGuide(lane: RailLane, bundle: Pick<StationBundle, "station" | "pois">): LineGuide {
  const platform = lane.platforms[0]!;
  const names = bundle.station.identity?.names ?? [];
  const label = bundle.pois.find((p) => p.id === `poi:jreast-platform:${platform.number}`)?.names.find((n) => n.lang === "ja")?.text ?? "";
  const toward = /〈([^〈〉]+方面)〉/.exec(label)?.[1];
  return {
    station: { ja: names.find((n) => n.lang === "ja")?.text ?? "", en: names.find((n) => n.lang === "en")?.text ?? "" },
    rows: [{
      number: String(platform.number),
      line: { ja: platform.services[0] ?? lane.line.ja, en: lane.line.en },
      code: lane.lineCode,
      color: "#82c737",
      direction: toward ? { ja: toward } : null,
    }],
  };
}

/** An authored, shortened platform and its west-gate approach. No operator plan was traced. */
export default function buildYamanote(ctx: SceneContext, lane: RailLane): StationScene {
  const T = ctx.THREE, platform = lane.platforms[0]!;
  const [entry, end] = platform.centerline!;
  const [x, start] = entry, finish = end[1];
  const z = lane.levels.find(level => level.id === platform.level)!.z_m;
  const half = platform.width_m! / 2;
  const publicGate = lane.gates[0]!.position!, [sx, sy, sz] = lane.gates[1]!.position!;
  const seam = lane.openings![0]!.position[1] - 0.25;
  const root = new T.Group();
  root.name = "rail:jr-yamanote";
  const walkable: StationScene["walkable"] = [], colliders: NonNullable<StationScene["colliders"]> = [];
  const unit = new T.BoxGeometry();
  const concrete = new T.MeshStandardMaterial({ color: 0xb9b7af });
  const steel = new T.MeshStandardMaterial({ color: 0x637078 });
  const ballast = new T.MeshStandardMaterial({ color: 0x423d37 });

  const green = new T.MeshStandardMaterial({ color: 0x86b835 });
  const old: import("three").Object3D[] = [];
  const box = (material: import("three").Material, cx: number, cy: number, cz: number, width: number, length: number, height: number, target?: StationScene["walkable"]) => {
    const mesh = new T.Mesh(unit, material);
    mesh.position.set(...ctx.enuToRenderer({ x: cx, y: cy, z: cz }));
    mesh.scale.set(width, height, length);
    root.add(mesh);
    target?.push(mesh);
    old.push(mesh);
    return mesh;
  };
  const length = finish - start, middle = (start + finish) / 2;
  // Overlap the top tread so a ground ray on the landing seam hits a surface.
  box(concrete, x, middle - 0.05, z - 0.18, 2 * half, length + 0.1, 0.36, walkable);
  box(concrete, sx, (seam + sy) / 2, sz - 0.18, 3.5, sy - seam, 0.36, walkable);
  const { steps, rise, tread, treadTop } = stairProfile({ x: sx, y: sy, z: sz }, { x, y: start, z });
  const stairs = new T.InstancedMesh(unit, concrete, steps);
  const matrix = new T.Matrix4();
  for (let i = 0; i < steps; i++) {
    matrix.makeScale(3.5, rise + 0.2, tread);
    matrix.setPosition(...ctx.enuToRenderer({ x, y: sy + (i + 0.5) * tread, z: treadTop(i) - (rise + 0.2) / 2 }));
    stairs.setMatrixAt(i, matrix);
  }
  root.add(stairs);
  walkable.push(stairs);
  old.push(stairs);

  for (const side of [-1, 1]) {
    box(steel, x + side * 1.15, (publicGate[1] + sy) / 2, sz + 0.48, 0.45, 1.3, 0.96, colliders);
    box(green, x + side * 1.15, (publicGate[1] + sy) / 2, sz + 0.98, 0.36, 1.1, 0.04);

    box(steel, x + side * (half - 0.06), middle, z + 0.58, 0.12, length, 1.16, colliders).visible = false; // Retain the track-edge collision surface behind the sliding panels.
  }
  box(ballast, x + half + 1.6, middle, z - 0.55, 3.2, length, 0.3);
  for (const offset of [0.85, 2.3]) box(steel, x + half + offset, middle, z - 0.32, 0.09, length, 0.12);
  box(steel, x, finish - 0.08, z + 0.58, 2 * half, 0.16, 1.16, colliders);
  box(steel, x - 2.6, start, z + 0.58, 1.7, 0.16, 1.16, colliders);
  box(steel, x + 2.6, start, z + 0.58, 1.7, 0.16, 1.16, colliders);
  const guide = yamanoteGuide(lane, ctx.bundle);
  const detail = buildPlatform({station: "shinjuku", number: Number(platform.number), width: 2 * half, length}, true, true, undefined, guide);
  detail.root.position.set(...ctx.enuToRenderer({ x, y: middle, z }));
  for (const part of detail.blocks) {
    box(steel, x + part.x, middle - part.z, z + .55, part.w, part.d, 1.1, colliders).visible = false;
  }
  root.add(detail.root);
  // Astra parity: the rally's own full track 14 (buildPlatform, not in-map: deck, trackbeds, kiosks, bin, stamp desk,
  // roof glows and its train), shown by the hook instead of the in-map set. Built with the station so its extra
  // fittings get the same invisible colliders as the in-map ones; `?skin=legacy` never builds it.
  const legacy = typeof location !== "undefined" && new URLSearchParams(location.search).get("skin") === "legacy";
  const full = legacy ? null : buildPlatform({ station: "shinjuku", number: Number(platform.number), width: 2 * half, length }, false, false, undefined, guide);
  if (full) {
    full.root.position.copy(detail.root.position);
    full.root.visible = false;
    openStairEnd(full.root, length / 2 - 0.12);
    root.add(full.root);
    const known = new Set(detail.blocks.map((part) => `${part.x.toFixed(2)},${part.z.toFixed(2)}`));
    for (const part of full.blocks) {
      if (known.has(`${part.x.toFixed(2)},${part.z.toFixed(2)}`)) continue;
      box(steel, x + part.x, middle - part.z, z + .55, part.w, part.d, 1.1, colliders).visible = false;
    }
  }
  root.userData.astraDress = (({ camera, reflect }) => {
    // The rally's track 14 as the rally builds it, its end fence opened where our stair arrives, with the wet stone's
    // mirror on the high tier; the stair, gate vestibule and readers from the rally concourse.
    const spec = { station: "shinjuku" as const, number: Number(platform.number), width: 2 * half, length };
    const deck = new Kit(spec);
    endFence(deck, -half, half, -(length / 2 - 0.08));
    for (const s of [-1, 1]) endFence(deck, s < 0 ? -half : 1.75, s < 0 ? -1.75 : half, length / 2 - 0.12);
    const deckRoot = keepRallyLook(deck.build());
    const stage = full?.root ?? detail.root;
    const deckY = () => stage.getWorldPosition(new T.Vector3()).y;
    const tile = stage.children.find((o) => o instanceof T.Mesh && !(o instanceof T.InstancedMesh) && o.geometry instanceof T.PlaneGeometry
      && o.material instanceof T.ShaderMaterial && "edge" in o.material.uniforms);
    const stone = reflect ? keepRallyLook(platformStone(spec, true, camera, deckY)) : null;
    if (stone) stage.add(stone);
    stage.add(deckRoot);
    if (full) keepRallyLook(full.root);

    const hall = new Kit(spec, true);
    const vestibule = sy - (publicGate[1] - 0.25), gateZ = -(sy - (publicGate[1] + sy) / 2);
    rallyPassage(hall, 3.5, -vestibule, 0.02, 0x2a5182, 3.0);
    rallyStair(hall, { width: 3.5, steps, rise, tread, accent: 0x3b6794 });
    rallyReaders(hall, [-1.15, 1.15], gateZ, 1.3);
    for (const s of [-1, 1]) fareFence(hall, s < 0 ? -1.75 : 1.375, s < 0 ? -1.375 : 1.75, gateZ);
    hall.box(0, 2.62, gateZ, 3.5, 0.5, 0.9, 0x343c3b, "alloy");
    hall.box(0, 2.36, gateZ, 3.5, 0.025, 0.94, 0xe2f6f8, "lit");
    trackSign(hall, 0, 2.62, gateZ - 0.47, true, { ja: "山手線", en: "Yamanote Line", chip: String(platform.number),
      chipColor: "#80c544", chipInk: "#122018", key: "jr-track" }, 2.9);
    const stairRoot = keepRallyLook(hall.build());
    stairRoot.position.set(...ctx.enuToRenderer({ x: sx, y: sy, z: sz }));
    stairRoot.rotation.y = Math.PI;
    root.add(stairRoot);
    const shown = hide([...old, ...(full ? [detail.root] : []), ...(stone && tile ? [tile] : [])]);
    if (full) full.root.visible = true;
    return () => {
      if (full) full.root.visible = false;
      shown();
      for (const o of [deckRoot, stairRoot, ...(stone ? [stone] : [])]) release(o);
    };
  }) satisfies AstraRailHook;
  return {
    root, walkable, colliders,
    update: (_dt, elapsed) => { detail.update(elapsed); full?.update(elapsed); },
    dispose() {
      detail.dispose();
      full?.dispose();
      stairs.dispose();
      for (const resource of [unit, concrete, steel, ballast, green]) resource.dispose();
    },
  };
}

/**
 * The rally closes the far end of its platform with a full-width fence; ours is where the stair arrives. Drop the
 * fence boxes across the stair mouth (kit instances at the end line within the stair width); endFence redraws both
 * sides of it.
 */
function openStairEnd(platformRoot: import("three").Object3D, endZ: number) {
  for (const mesh of platformRoot.children) {
    if (!("isInstancedMesh" in mesh)) continue;
    const m = mesh as import("three").InstancedMesh, matrix = new (m.matrix.constructor as typeof import("three").Matrix4)();
    let changed = false;
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, matrix);
      const e = matrix.elements, px = e[12]!, py = e[13]!, pz = e[14]!;
      if (Math.abs(pz - endZ) > 0.06 || py > 1.05 || py < 0.3 || Math.abs(px) > 1.9) continue;
      m.setMatrixAt(i, matrix.makeScale(0, 0, 0));
      changed = true;
    }
    if (changed) m.instanceMatrix.needsUpdate = true;
  }
}
