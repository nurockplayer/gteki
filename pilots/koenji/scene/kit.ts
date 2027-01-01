// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { catalogPart, landingStairs, placeCatalogPart } from "../../../stations/shared/catalog-placement.ts";
import type { SceneContext } from "../../../packages/scene-api/src/index.ts";
import { slitCabinets } from "../../../stations/shared/plateau-city/slit-gate.ts";

const assets = {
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
  guard: {
    high: new URL("../../../assets/library/glb/gteki_barrier_rail_3600_glass.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_barrier_rail_3600_glass.glb", import.meta.url),
  },
  column: {
    high: new URL("../../../assets/library/glb/gteki_column_square_600.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_column_square_600.glb", import.meta.url),
  },
  poster: {
    high: new URL("../../../assets/library/glb/gteki_poster_lightbox_04.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_poster_lightbox_04.glb", import.meta.url),
  },
  drink: {
    high: new URL("../../../assets/library/glb/gteki_vending_machine.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_vending_machine.glb", import.meta.url),
  },
  fence: {
    high: new URL("../../../assets/library/glb/gteki_fare_fence_glass_h1150.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_fare_fence_glass_h1150.glb", import.meta.url),
  },
  dots: {
    high: new URL("../../../assets/library/glb/gteki_tactile_strip_dots_3m.glb", import.meta.url),
    low: new URL("../../../assets/library/mobile/glb/gteki_tactile_strip_dots_3m.glb", import.meta.url),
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

export function stationKit({ THREE: T, quality }: SceneContext) {
  const root = new T.Group(), placements = new Map<string, InstanceType<typeof T.Matrix4>[]>();
  function put(key: keyof typeof assets, x: number, y: number, z: number, yaw = 0, sx = 1, sz = 1, sy = 1) {
    const section = y < 4 ? "street" : y < 8 ? "landing" : Math.floor((x + 24) / 48);
    const part = key + " " + section, list = placements.get(part) ?? [];
    list.push(new T.Matrix4().makeRotationY(yaw).setPosition(x, y, z).scale(new T.Vector3(sx, sy, sz)));
    placements.set(part, list);
  }
  // Local -Z is the long axis of the library strips. Split the embossed ribs into 3 m batches.
  function line(x: number, y: number, z: number, yaw: number, length: number) {
    const n = Math.ceil(length / 3), step = length / n;
    for (let i = 0; i < n; i++)
      put("bars", x - Math.sin(yaw) * step * i, y + 0.004, z - Math.cos(yaw) * step * i, yaw, 1, step / 3);
  }
  const strips: InstanceType<typeof T.InstancedMesh>[] = [];
  const stud = new T.CylinderGeometry(0.013, 0.018, 0.008, quality === "high" ? 7 : 5);
  const rib = new T.BoxGeometry(0.032, 0.007, 0.278);
  const yellow = new T.MeshStandardMaterial({ color: 0xffd11e, emissive: 0x9c6900 });
  const tactileCell = [0.09375, 0.21875] as const;
  function subset(g: InstanceType<typeof T.BufferGeometry>, idx: number[]) {
    const out = new T.BufferGeometry();
    for (const name of Object.keys(g.attributes)) {
      const attr = g.getAttribute(name) as InstanceType<typeof T.BufferAttribute>, size = attr.itemSize, array = new Float32Array(idx.length * size);
      idx.forEach((v, i) => {
        for (let k = 0; k < size; k++) array[i * size + k] = k === 0 ? attr.getX(v) : k === 1 ? attr.getY(v) : k === 2 ? attr.getZ(v) : attr.getW(v);
      });
      out.setAttribute(name, new T.BufferAttribute(array, size));
    }
    return out;
  }
  // The phone edge folds coping, safety line and paving into one palette mesh. Each face is constant
  // on its palette swatch, so pull the paving swatch (the tactile cell) into its own mesh for the yellow.
  function splitPaving(source: InstanceType<typeof T.Group>) {
    const palette: [InstanceType<typeof T.Mesh>, InstanceType<typeof T.MeshStandardMaterial>][] = [];
    source.traverse(node => {
      if (node instanceof T.Mesh && node.material instanceof T.MeshStandardMaterial && node.material.name === "gteki_palette")
        palette.push([node, node.material]);
    });
    for (const [mesh, base] of palette) {
      const g = mesh.geometry, uv = g.getAttribute("uv"), index = g.getIndex(), pos = g.getAttribute("position");
      const count = index ? index.count : pos.count;
      const paving: number[] = [], rest: number[] = [];
      for (let i = 0; i < count; i += 3) {
        const verts = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k);
        const on = verts.every(v => Math.abs(uv.getX(v) - tactileCell[0]) < 1e-3 && Math.abs(uv.getY(v) - tactileCell[1]) < 1e-3);
        (on ? paving : rest).push(...verts);
      }
      if (!paving.length) continue;
      const material = base.clone();
      material.color.setRGB(1.4, 1.2, 0.18);
      material.emissive.setHex(0xd6a500);
      material.emissiveMap = null;
      material.emissiveIntensity = 1;
      const pavingMesh = new T.Mesh(subset(g, paving), material);
      pavingMesh.name = "VIS_tactile";
      const restMesh = new T.Mesh(subset(g, rest), base);
      restMesh.name = mesh.name;
      mesh.parent!.add(pavingMesh, restMesh);
      mesh.parent!.remove(mesh);
    }
  }
  async function build() {
    const sources = new Map<keyof typeof assets, ReturnType<typeof catalogPart>>();
    for (const part of placements.keys()) {
      const key = part.split(" ")[0] as keyof typeof assets;
      if (sources.has(key)) continue;
      sources.set(key, catalogPart(assets[key][quality]).then(source => {
        if (key === "doors") slitCabinets(source);
        if (key === "edge") splitPaving(source);
        source.traverse(node => {
          if (!(node instanceof T.Mesh) || !(node.material instanceof T.MeshStandardMaterial)) return;
          const m = node.material;
          if (/tactile/.test(m.name) || key === "bars" || key === "dots") {
            m.color.setRGB(1.4, 1.2, 0.18);
            m.emissive.setHex(0xd6a500);
          }
          if (key === "gate" && /gate_accent/.test(m.name)) m.color.setHex(0x17884a);
          if (key === "gate" && /gate_body/.test(m.name)) m.color.setHex(0x505656);
        });
        return source;
      }));
    }
    for (const [part, matrices] of placements) {
      const key = part.split(" ")[0] as keyof typeof assets;
      const group = new T.Group();
      group.name = "kit " + part;
      placeCatalogPart(group, await sources.get(key)!, matrices);
      for (const child of [...group.children]) if (child.userData.gteki_role) {
        // At the end of LOOK street keep the view level, so the way back and its JR sign stay in frame.
        if (key === "rail" && child.position.setFromMatrixPosition(child.matrix).z > 110) child.userData.gtekiCameraLevel = true;
        root.add(child);
      }
      root.add(group);
      if (key !== "bars" && key !== "edge" && key !== "dots") continue;
      const edge = key === "edge", bars = key === "bars", rows = edge ? 80 : bars ? 10 : 40;
      for (const matrix of matrices) {
        const detail = new T.InstancedMesh(bars ? rib : stud, yellow, rows * 4);
        for (let i = 0; i < rows; i++) for (let j = 0; j < 4; j++) {
          const offset = new T.Matrix4().makeTranslation((edge ? 0.35 : 0) + (j - 1.5) * 0.071,
            edge ? 0.014 : 0.008, -(i + 0.5) * (bars ? 0.3 : 0.075));
          detail.setMatrixAt(i * 4 + j, offset.premultiply(matrix));
        }
        detail.computeBoundingSphere();
        detail.visible = false;
        strips.push(detail);
        root.add(detail);
      }
    }
    return landingStairs([...placements.get("stairs street")!, ...placements.get("stairs landing")!]);
  }
  function relief(x: number, y: number, z: number) {
    for (const mesh of strips) {
      const c = mesh.boundingSphere!.center;
      mesh.visible = Math.abs(c.y - y) < 3.5 && (x - c.x) ** 2 + (z - c.z) ** 2 < (quality === "low" ? 25 : 64);
    }
  }
  return { put, line, root, build, relief };
}
