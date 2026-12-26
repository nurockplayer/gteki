import { catalogPart, placeCatalogPart } from "../../../stations/shared/catalog-placement.ts";
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";

const assets = {
  gate: {
    high: new URL("../../../assets/library/glb/gteki_gate_array_4w1.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_gate_array_4w1.glb", import.meta.url),
  },
  stairs: {
    high: new URL("../../../assets/library/glb/gteki_stairs_landing_w2400_r4000.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_stairs_landing_w2400_r4000.glb", import.meta.url),
  },
  doors: {
    high: new URL("../../../assets/library/glb/gteki_platform_screen_door_l5600.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_platform_screen_door_l5600.glb", import.meta.url),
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
  const root = new T.Group();
  const placements = new Map<keyof typeof assets, InstanceType<typeof T.Matrix4>[]>();
  for (const yaw of [0, Math.PI]) {
    const frame = new T.Matrix4().makeRotationY(yaw);
    function put(key: keyof typeof assets, x: number, y: number, z: number, angle = 0) {
      const list = placements.get(key) ?? [];
      list.push(frame.clone().multiply(new T.Matrix4().makeRotationY(angle).setPosition(x, y, z)));
      placements.set(key, list);
    }
    put("stairs", -9, -4, 27, Math.PI);
    put("stairs", 0, -8, 5, Math.PI);
    put("gate", -10.23, -4, 21.95);
    for (let i = 0; i < 10; i++) put("doors", -28 + i * 5.6, -4, 4, -Math.PI / 2);
    for (let i = -4; i <= 4; i++) put("edge", i * 6 - 3, -3.995, 4.68, -Math.PI / 2);
    for (const x of [-24, -18, 9, 15, 21]) put("bench", x, -4, 14.7, Math.PI);
    for (const z of [23.2, 24, 24.8]) put("kiosk", -13.86, -4, z, Math.PI / 2);
    for (const z of [26.6, 23.6, 20.6, 17.6, 14.6, 11.6]) put("bars", -9, -3.99, z);
    for (const x of [-27, -24, -21, -18, -15, -12, -9, -6, 3, 6, 9, 12, 15, 18, 21, 24])
      put("bars", x, -3.99, 8.6, -Math.PI / 2);
    for (const z of [40.5, 43.5, 46.5]) put("bars", -9, 0.005, z);
    put("bars", 0, -7.995, 3);
  }
  await Promise.all([...placements].map(async ([key, matrices]) => {
    placeCatalogPart(root, await catalogPart(assets[key][quality]), matrices);
  }));
  return root;
}
