import { catalogPart, placeCatalogPart, landingStairs } from "../../../stations/shared/catalog-placement.ts";
import { placeEquipmentBank } from "../../../stations/shared/equipment-bank.ts";
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";
import { DOORS } from "./train.ts";

const assets = {
  shutter: {
    high: new URL("../../../assets/library/glb/gteki_shopfront_shutter_w2400_closed.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_shopfront_shutter_w2400_closed.glb", import.meta.url),
  },
  lift: {
    high: new URL("../../../assets/library/glb/gteki_lift_portal_w1000.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_lift_portal_w1000.glb", import.meta.url),
  },
  rail: {
    high: new URL("../../../assets/library/glb/gteki_street_guard_rail_3000.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_street_guard_rail_3000.glb", import.meta.url),
  },
  planter: {
    high: new URL("../../../assets/library/glb/gteki_street_planter_box_1200x600_h600.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_street_planter_box_1200x600_h600.glb", import.meta.url),
  },
  light: {
    high: new URL("../../../assets/library/glb/gteki_street_lamp_h5000_arm900.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_street_lamp_h5000_arm900.glb", import.meta.url),
  },
  column: {
    high: new URL("../../../assets/library/glb/gteki_column_square_600.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_column_square_600.glb", import.meta.url),
  },
  pillar: {
    high: new URL("../../../assets/library/glb/gteki_column_round_d600_h3200.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_column_round_d600_h3200.glb", import.meta.url),
  },
  poster: {
    high: new URL("../../../assets/library/glb/gteki_poster_lightbox_04.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_poster_lightbox_04.glb", import.meta.url),
  },
  drink: {
    high: new URL("../../../assets/library/drink-bank/full/drink-bank.glb", import.meta.url),
    low: new URL("../../../assets/library/drink-bank/mobile/drink-bank.glb", import.meta.url),
  },
  sunset: {
    high: new URL("../../../assets/library/drink-bank/full/sunset/drink-bank.glb", import.meta.url),
    low: new URL("../../../assets/library/drink-bank/mobile/sunset/drink-bank.glb", import.meta.url),
  },
  fence: {
    high: new URL("../../../assets/library/glb/gteki_fare_fence_glass_h1150.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_fare_fence_glass_h1150.glb", import.meta.url),
  },
  dots: {
    high: new URL("../../../assets/library/glb/gteki_tactile_strip_dots_3m.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_tactile_strip_dots_3m.glb", import.meta.url),
  },
  liftGate: {
    high: new URL("../../../assets/library/glb/gteki_gate_array_1w.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_gate_array_1w.glb", import.meta.url),
  },
  gate: {
    high: new URL("../../../assets/library/glb/gteki_gate_array_4w1.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_gate_array_4w1.glb", import.meta.url),
  },
  stairs: {
    high: new URL("../../../assets/library/glb/gteki_stairs_landing_w2400_r4000.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_stairs_landing_w2400_r4000.glb", import.meta.url),
  },
  doors: {
    high: new URL("../../../assets/library/platform-half/full/glb/gteki_platform_half_gate_l6000.glb", import.meta.url),
    low: new URL("../../../assets/library/platform-half/mobile/glb/gteki_platform_half_gate_l6000.glb", import.meta.url),
  },
  edge: {
    high: new URL("../../../assets/library/glb/gteki_platform_edge_l6000_dots.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_platform_edge_l6000_dots.glb", import.meta.url),
  },
  bench: {
    high: new URL("../../../assets/library/glb/gteki_bench_3seat_slat.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_bench_3seat_slat.glb", import.meta.url),
  },
  kiosk: {
    high: new URL("../../../assets/library/glb/gteki_ticket_kiosk.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_ticket_kiosk.glb", import.meta.url),
  },
  bars: {
    high: new URL("../../../assets/library/glb/gteki_tactile_strip_bars_3m.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_tactile_strip_bars_3m.glb", import.meta.url),
  },
};

export async function stationKit({ THREE: T, quality }: SceneContext) {
  const root = new T.Group(), parts = new Map<string, InstanceType<typeof T.Group>>();
  const placements = new Map<string, InstanceType<typeof T.Matrix4>[]>();
  for (const yaw of [0, Math.PI]) {
    const frame = new T.Matrix4().makeRotationY(yaw);
    function put(key: keyof typeof assets, x: number, y: number, z: number, angle = 0, sx = 1, sz = 1) {
      // Copies in separate places are rarely in view together, so each place can be left out on its own.
      const part = key + (y > -1 ? yaw ? " north" : " south" : y < -6 ? " link"
        : /doors|edge|column/.test(key) && y < -3.9 && z < 11 && Math.abs(x) > 33 ? (yaw ? -x : x) > 0 ? " east" : " west"
        : key === "drink" ? yaw ? " hall-north" : " hall-south" : "");
      const list = placements.get(part) ?? [];
      list.push(frame.clone().multiply(new T.Matrix4().makeRotationY(angle).setPosition(x, y, z)).multiply(new T.Matrix4().makeScale(sx, 1, sz)));
      placements.set(part, list);
    }
    put("stairs", -9, -4, 27, Math.PI);
    put("stairs", 0, -8, 5, Math.PI);
    if (yaw === 0) put("lift", -5.13, -4, 24, -Math.PI / 2);
    else {
      put("lift", 59.84, -4, 7.25, -Math.PI / 2);
      put("liftGate", 57.44, -4, 7.25, -Math.PI / 2);
    }
    put("drink", 2.85, -4, 19.8, -Math.PI / 2);
    // One row down the middle of the tracks: each frame adds its own half.
    for (let x = 2.5; x < 60; x += 5) put("column", x, -4, 0);
    for (const x of [-48, -43, -32, -21, -16, 6, 12, 18, 24, 38, 43, 53]) put("poster", x, -4, 10.25, Math.PI);
    if (yaw === 0) {
      put("shutter", -12.85, 0, 37.04, 0, 4.25 / 2.4);
      for (const x of [-11.5, -6.5]) put("drink", x, 0, 37.72);
    }
    for (const x of [-14.75, -3.25]) put("light", x, 0, 45, Math.PI);
    for (const x of [-13.25, -4.75]) {
      put("planter", x, 0, 38.25);
      put("planter", x, 0, 46.35);
    }
    for (const x of [-15.9, -2.1]) for (let i = 0; i < 3; i++)
      put("rail", x, 0, 46.9 - 3.14 * i, 0, 1, 3.14 / 3);
    for (let i = 0; i < 5; i++) put("rail", -15.9 + 2.76 * i, 0, 46.9, -Math.PI / 2, 1, 2.76 / 3);
    for (const x of [-16, -7.6]) for (let i = 0; i < 2; i++) put("rail", x + 2.8 * i, 0, 37.47, -Math.PI / 2, 1, 2.8 / 3);
    for (const [x, w] of [[-14, 0.64], [-8.05, 3.05]] as const) put("fence", x, -4, 21, 0, w / 3.6);
    put("dots", -10.5, 0.006, 37.9, -Math.PI / 2);
    put("dots", -1.5, -3.994, 15.95, -Math.PI / 2);
    // The kit's ordinary aisles are 0.584 m between colliders, too tight for the 0.6 m wide walker.
    // Widened across only, about the point that keeps the wide aisle on the tactile path at x = -9.
    put("gate", -10.722, -4, 21.95, 0, 1.4);
    for (const x of DOORS) put("doors", x - 2.999, -4, 4, -Math.PI / 2);
    for (let x = -60; x < 60; x += 6) put("edge", x, -3.995, 4.68, -Math.PI / 2);
    // Two different staffed edges, both inside the fenced strip beside the last cabinet.
    put("pillar", yaw ? -7.7 : -5.42, -4, 21);
    if (yaw) for (const [x, z] of [[-5.1, 26.1], [2.9, 16.8]] as const) put("poster", x, -4, z, -Math.PI / 2);
    else for (const z of [16.6, 21.9]) put("poster", -13.9, -4, z, Math.PI / 2);
    for (const x of [-52, -38, -24, -18, 9, 15, 21, 33, 48]) put("bench", x, -4, 9.75, Math.PI);
    for (const z of [23.2, 24, 24.8]) put("kiosk", -13.86, -4, z, Math.PI / 2);
    put("dots", -9.15, -3.985, 8.6, -Math.PI / 2, 1, 0.1);
    for (const z of [26.6, 23.6, 20.6, 17.6, 14.6, 11.6]) put("bars", -9, -3.99, z, 0, 1, z === 11.6 ? 0.95 : 1);
    for (let x = -60; x < 60; x += 3) if (x < -3 || x > 2)
      put("bars", x === -9 ? -8.85 : x, -3.99, 8.6, -Math.PI / 2, 1, x === -12 || x === -9 ? 0.95 : 1);
    for (const z of [40.5, 43.5, 46.5]) put("bars", -9, 0.005, z);
    put("bars", 0, -7.995, 4.5);
    put("bars", 0, -7.995, 1.5, 0, 1, 0.5);
  }
  // Share immutable source resources within this visit only. Sections keep their own instance buffers.
  const sources = new Map<keyof typeof assets, ReturnType<typeof catalogPart>>();
  // Cache the promise before any await so each GLB loads once per kit.
  const load = (key: keyof typeof assets) => {
    if (!sources.has(key)) sources.set(key, catalogPart(assets[key][quality]));
    return sources.get(key)!;
  };
  const rib = new T.BoxGeometry(0.032, 0.008, 0.282), stud = new T.CylinderGeometry(0.013, 0.019, 0.009, quality === "low" ? 5 : 7);
  stud.setDrawRange(0, stud.groups[2]!.start); // The bottom cap is buried in the strip.
  const strips: InstanceType<typeof T.InstancedMesh>[] = [];
  const yellow = new T.MeshStandardMaterial({ color: 0xffdb14, emissive: 0xbd9300 });
  await Promise.all([...placements].map(async ([part, matrices]) => {
    const group = new T.Group();
    // The prefix matters: a group called just "stairs" would be read as a walkable role.
    group.name = "kit " + part;
    parts.set(part, group);
    root.add(group);
    const key = part.split(" ")[0] as keyof typeof assets;
    const source = await load(key);
    if (key === "drink") {
      // Match the old COL_body-colonly bounds in cabinet space, independent of visibility.
      const body = new T.BoxGeometry(1, 1.83, 0.772);
      const hidden = new T.MeshBasicMaterial({ side: T.DoubleSide });
      for (const matrix of matrices) {
        const volume = new T.Mesh(body, hidden);
        volume.userData.gteki_role = "collider";
        volume.visible = false;
        volume.matrixAutoUpdate = false;
        volume.matrix.copy(matrix).multiply(new T.Matrix4().makeTranslation(0, 0.915, 0.386));
        root.add(volume);
      }
      if (part === "drink south") {
        const sunset = await load("sunset");
        placeEquipmentBank(group, [[source, [matrices[0]!]], [sunset, [matrices[1]!]]]);
      } else placeEquipmentBank(group, [[part === "drink hall-north" ? await load("sunset") : source, matrices]]);
      return;
    }
    // Fresh paving yellow. Only whole strips on the phone palette, whose platform edge shares one material.
    source.traverse(node => {
      if (!(node instanceof T.Mesh) || !(node.material instanceof T.MeshStandardMaterial)) return;
      // The column shells and trim are closed. The GLBs also draw the inside
      // faces of the steel returns exactly against the enamel at the joint.
      if ((key === "column" || key === "pillar") && !node.name.startsWith("COL_")) {
        node.material.side = T.FrontSide;
        if (node.material.metalness > 0) node.material.roughness = Math.max(0.42, node.material.roughness);
      }
      if (/tactile/.test(node.material.name) || /^(bars|dots)/.test(part)) {
        node.material.color.setRGB(1.5, 1.3, 0.1);
        node.material.emissive.setHex(0xe2b000);
      }
    });
    placeCatalogPart(group, source, matrices);
    // Both GLB palettes bake their tactile pattern flat. Follow the strip transforms, including turns.
    if (key === "bars" || key === "dots" || key === "edge") {
      const bars = key === "bars", edge = key === "edge";
      for (const m of matrices) {
        const turn = key === "dots" && new T.Vector3().setFromMatrixScale(m).z < 0.2;
        const rows = bars ? 10 : edge ? 80 : turn ? 4 : 40;
        const relief = new T.InstancedMesh(bars ? rib : stud, yellow, rows * 4);
        relief.name = "tactile relief";
        relief.visible = false;
        let index = 0;
        for (let i = 0; i < rows; i++) for (let j = 0; j < 4; j++) {
          const offset = new T.Matrix4().makeTranslation((edge ? 0.35 : 0) + (j - 1.5) * 0.071,
            edge ? 0.015 : 0.008, -(i + 0.5) * (bars ? 0.3 : turn ? 0.75 : 0.075));
          if (turn) offset.scale(new T.Vector3(1, 1, 10));
          relief.setMatrixAt(index++, offset.premultiply(m));
        }
        relief.computeBoundingSphere();
        strips.push(relief);
        root.add(relief);
      }
    }
    // Visibility of artwork never controls the collision or walkable subtrees.
    for (const child of [...group.children]) if (child.userData.gteki_role) root.add(child);
  }));
  // Cull only the raised detail. The complete GLB strips stay in their section groups.
  function updateRelief(x: number, y: number, z: number) {
    const floor = y < -4.3 ? -8 : y < -0.65 ? -4 : 0;
    for (let i = 0; i < strips.length; i++) {
      const strip = strips[i]!, centre = strip.boundingSphere!.center;
      const dx = centre.x - x, dz = centre.z - z;
      const distanceSq = dx * dx + dz * dz;
      strip.visible = Math.abs(centre.y - floor) < 0.1 && distanceSq < 8 * 8;
      if (strip.visible) {
        // Sink the relief into its strip before culling it. Keep stud normals and
        // triangle depth stable instead of compressing the mesh to a flat plane.
        strip.position.y = -0.012 * T.MathUtils.smoothstep(distanceSq, 6 * 6, 8 * 8);
      }
    }
  }
  const catStairAt = landingStairs([...placements.get("stairs")!, ...placements.get("stairs link")!]);
  return { root, parts, updateRelief, catStairAt };
}
