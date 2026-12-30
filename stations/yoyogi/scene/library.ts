// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";
import { catalogPart, landingStairs, placeCatalogPart } from "../../shared/catalog-placement.ts";
import { slitCabinets } from "../../shared/plateau-city/slit-gate.ts";

const parts = {
  stair: {
    high: new URL("../../../assets/library/glb/gteki_stairs_landing_w2400_r4000.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_stairs_landing_w2400_r4000.glb", import.meta.url),
  },
  gate: {
    high: new URL("../../../assets/library/glb/gteki_gate_array_4w1.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_gate_array_4w1.glb", import.meta.url),
  },
  cabinet: {
    high: new URL("../../../assets/library/platform-half/full/glb/gteki_platform_half_gate_l6000.glb", import.meta.url),
    low: new URL("../../../assets/library/platform-half/mobile/glb/gteki_platform_half_gate_l6000.glb", import.meta.url),
  },
  edge: {
    high: new URL("../../../assets/library/glb/gteki_platform_edge_l6000_dots.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_platform_edge_l6000_dots.glb", import.meta.url),
  },
  line: {
    high: new URL("../../../assets/library/glb/gteki_tactile_strip_bars_3m.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_tactile_strip_bars_3m.glb", import.meta.url),
  },
  kiosk: {
    high: new URL("../../../assets/library/glb/gteki_ticket_kiosk.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_ticket_kiosk.glb", import.meta.url),
  },
  rail: {
    high: new URL("../../../assets/library/glb/gteki_street_guard_rail_3000.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_street_guard_rail_3000.glb", import.meta.url),
  },
  lamp: {
    high: new URL("../../../assets/library/glb/gteki_street_lamp_h5000_arm900.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_street_lamp_h5000_arm900.glb", import.meta.url),
  },
  planter: {
    high: new URL("../../../assets/library/glb/gteki_street_planter_box_1200x600_h600.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_street_planter_box_1200x600_h600.glb", import.meta.url),
  },
};

export function library({ THREE: T, quality }: SceneContext) {
  const root = new T.Group();
  const placements = new Map<keyof typeof parts, InstanceType<typeof T.Matrix4>[]>();
  function put(key: keyof typeof parts, x: number, y: number, z: number, yaw = 0, width = 1, length = 1) {
    const list = placements.get(key) ?? [];
    list.push(new T.Matrix4().makeRotationY(yaw).setPosition(x, y, z).scale(new T.Vector3(width, 1, length)));
    placements.set(key, list);
  }
  async function build() {
    for (const [key, matrices] of placements) {
      const part = await catalogPart(parts[key][quality]);
      if (key === "cabinet") slitCabinets(part);
      placeCatalogPart(root, part, matrices);
    }
    return landingStairs(placements.get("stair")!.map(m => m.clone().premultiply(root.matrixWorld)));
  }
  return { root, put, build };
}
