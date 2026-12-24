// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/**
 * 2026-12-23 JST. Illustrative reception dressing for the neutral service counters of a detached upper-gallery floor
 * (LUMINE 10F). A low rear screen, a side-turned monitor, desk pieces, one plant and one ornament per counter; the
 * listing's own guide category only picks the finish. Nothing here depicts a real shop, its layout or its equipment.
 * One vertex-coloured mesh for every counter.
 *
 * Counter frame (frontage-display.ts, neutral path): x toward the visitor, z along the counter, metres above the floor.
 * Counter top 0.95 (x ±0.54), sign posts at x 0.43, z ±1.675, sign underside 2.04. Everything stays inside
 * |x| < 0.54, |z| < 1.6 and below 1.89.
 */
import type * as T from "three";

type Bay = { x: number; z: number; facing: number; category: string };
type Family = "travel" | "clinic" | "salon" | "service";
type V = readonly [x: number, y: number, z: number];
type Rgb = readonly [number, number, number];

const familyOf = (category: string): Family =>
  /旅行|travel/iu.test(category) ? "travel" :
    /クリニック|眼科|歯科|内科|clinic|dental/iu.test(category) ? "clinic" :
      /サロン|整体|理容|リラクゼーション|salon|barber/iu.test(category) ? "salon" : "service";

const TOP = 0.95;
const BRASS = "#b08d57", GRAPHITE = "#34373a", SHELL = "#c9c8c4", SCREEN = "#15191c", KEY = "#f0eee9", PAPER = "#f7f4ec";
const OAK = "#b98f62", WALNUT = "#71503a", STONE = "#dcd6ca", BLUSH = "#d3b0a0", CELADON = "#a5b9a8", INK = "#3d5063";
const LEAF = "#5f8050", LEAF_UNDER = "#476340", OLIVE = "#84906a", OLIVE_UNDER = "#a3ab8c", BRANCH = "#5b4534", BLOSSOM = "#f0d3cd";

type Finish = { screen: "slats" | "flutes" | "reeds"; height: number; face: string; back: string; rail: string; mat: string; tray: string };
const FINISH: Record<Family, Finish> = {
  travel: { screen: "slats", height: 0.7, face: OAK, back: "#5d4a3b", rail: BRASS, mat: INK, tray: OAK },
  clinic: { screen: "flutes", height: 0.62, face: STONE, back: STONE, rail: "#eee9de", mat: "#8ea296", tray: "#e6e1d6" },
  salon: { screen: "reeds", height: 0.74, face: BLUSH, back: BLUSH, rail: BRASS, mat: "#8d6a60", tray: "#e8dccf" },
  service: { screen: "slats", height: 0.56, face: WALNUT, back: "#b9afa1", rail: GRAPHITE, mat: "#6d6a63", tray: WALNUT },
};

/** Position, normal and linear colour, nine numbers a vertex, in the counter frame. */
function counterVertices(family: Family, rgb: (hex: string) => Rgb): number[] {
  const out: number[] = [];
  let ox = 0, oz = 0, cos = 1, sin = 0;
  /** Draws a piece about its own origin, standing on the counter top at (x, z) and turned by yaw. */
  const put = (x: number, z: number, yaw: number, draw: () => void) => {
    ox = x; oz = z; cos = Math.cos(yaw); sin = Math.sin(yaw);
    draw();
  };
  const vertex = ([x, y, z]: V, [nx, ny, nz]: V, color: string) =>
    out.push(ox + x * cos + z * sin, TOP + y, oz + z * cos - x * sin, nx * cos + nz * sin, ny, nz * cos - nx * sin, ...rgb(color));
  const flat = (a: V, b: V, c: V, color: string) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, length = Math.hypot(nx, ny, nz);
    const n: V = [nx / length, ny / length, nz / length];
    vertex(a, n, color); vertex(b, n, color); vertex(c, n, color);
  };
  const quad = (a: V, b: V, c: V, d: V, color: string) => { flat(a, b, c, color); flat(a, c, d, color); };
  /** A block standing at y; its underside is drawn only when asked for. */
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, under = false) => {
    const x0 = x - w / 2, x1 = x + w / 2, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
    quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], color);
    quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], color);
    quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], color);
    quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], color);
    level(x, y1, z, w, d, color);
    if (under) quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], color);
  };
  /** One upward-facing rectangle. */
  const level = (x: number, y: number, z: number, w: number, d: number, color: string) =>
    quad([x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2], color);
  /** A turned form, its profile read outside-up then inside-down, one colour per band; sx stretches it along x. */
  const lathe = (y: number, seg: number, profile: readonly (readonly [r: number, y: number])[], colors: readonly string[], x = 0, z = 0, sx = 1) =>
    colors.forEach((color, band) => {
      const [r0, y0] = profile[band]!, [r1, y1] = profile[band + 1]!;
      const at = (j: number, r: number, dy: number) => {
        const a = (j % seg) / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const nx = (y1 - y0) * c / sx, ny = r0 - r1, nz = (y1 - y0) * s, n = Math.hypot(nx, ny, nz);
        vertex([x + r * c * sx, y + dy, z + r * s], [nx / n, ny / n, nz / n], color);
      };
      for (let j = 0; j < seg; j++) {
        if (r0 > 0) { at(j, r0, y0); at(j, r1, y1); at(j + 1, r0, y0); }
        if (r1 > 0) { at(j + 1, r0, y0); at(j, r1, y1); at(j + 1, r1, y1); }
      }
    });
  /** A square rod through rising points; a closing radius of 0 gives a point or a flat end. */
  const rod = (points: readonly (readonly [V, number])[], color: string) => {
    for (let i = 0; i + 1 < points.length; i++) {
      const [p, r] = points[i]!, [q, s] = points[i + 1]!;
      const at = ([x, y, z]: V, radius: number, j: number): V => {
        const a = (j % 4) * Math.PI / 2;
        return [x + radius * Math.cos(a), y, z + radius * Math.sin(a)];
      };
      for (let j = 0; j < 4; j++) {
        flat(at(p, r, j), at(q, s, j), at(p, r, j + 1), color);
        if (s > 0) flat(at(p, r, j + 1), at(q, s, j), at(q, s, j + 1), color);
      }
    }
  };
  /** A leaf folded along its midrib, drawn on both sides. */
  const leaf = (b: V, turn: number, rise: number, length: number, width: number, color: string, under: string) => {
    const c = Math.cos(turn), s = Math.sin(turn), run = Math.cos(rise) * length, up = Math.sin(rise) * length;
    const at = (t: number, side: number, lift: number): V =>
      [b[0] + c * run * t - s * side, b[1] + up * t + lift, b[2] + s * run * t + c * side];
    const m = at(0.45, 0, 0.004), t = at(1, 0, 0), l = at(0.45, width / 2, width * 0.2), r = at(0.45, -width / 2, width * 0.2);
    for (const [p, q, o] of [[b, l, m], [l, t, m], [b, m, r], [m, t, r]] as const) { flat(p, q, o, color); flat(o, q, p, under); }
  };

  const { screen, height, face, back, rail, mat, tray } = FINISH[family];

  // Rear screen, 3 m wide on the back edge of the counter: timber slats, hollow stone flutes or round plaster reeds.
  put(0, 0, 0, () => {
    box(-0.52, 0, 0, 0.02, height, 3, back);
    box(-0.5, 0, 0, 0.05, 0.03, 3.02, rail);
    box(-0.5, height, 0, 0.056, 0.022, 3.02, rail);
    if (screen === "slats") {
      for (let i = 0; i < 24; i++) {
        const z = (i - 11.5) * 0.1265, x0 = -0.51, x1 = -0.482, z0 = z - 0.027, z1 = z + 0.027;
        quad([x1, 0, z1], [x1, 0, z0], [x1, height, z0], [x1, height, z1], face);
        quad([x0, 0, z1], [x1, 0, z1], [x1, height, z1], [x0, height, z1], face);
        quad([x1, 0, z0], [x0, 0, z0], [x0, height, z0], [x1, height, z0], face);
      }
      return;
    }
    // Both curves share one half sine a flute; the sign makes it hollow or round.
    const flutes = 18, pitch = 2.97 / flutes, depth = 0.022, sign = screen === "flutes" ? -1 : 1;
    const rest = sign < 0 ? -0.482 : -0.506;
    const at = (i: number, k: number, y: number) => {
      const a = Math.PI * k / 4, slope = sign * depth * Math.PI / pitch * Math.cos(a), n = Math.hypot(1, slope);
      vertex([rest + sign * depth * Math.sin(a), y, -1.485 + (i + k / 4) * pitch], [1 / n, 0, -slope / n], face);
    };
    for (let i = 0; i < flutes; i++) for (let k = 0; k < 4; k++) {
      at(i, k + 1, 0); at(i, k, 0); at(i, k, height);
      at(i, k + 1, 0); at(i, k, height); at(i, k + 1, height);
    }
    for (const side of [-1, 1]) box(-0.495, 0, side * 1.4925, 0.03, height, 0.015, rail);
  });

  // Workstation: local +x is where the blank screen looks, away from the visitor and toward the counter's middle.
  put(0.12, -0.95, -2.178, () => {
    lathe(0, 12, [[0.11, 0], [0.11, 0.008], [0, 0.012]], [SHELL, SHELL]);
    box(-0.03, 0.008, 0, 0.025, 0.25, 0.05, SHELL);
    box(0, 0.13, 0, 0.02, 0.31, 0.53, GRAPHITE, true);
    box(-0.02, 0.2, 0, 0.02, 0.15, 0.24, SHELL, true);
    quad([0.011, 0.142, 0.255], [0.011, 0.142, -0.255], [0.011, 0.43, -0.255], [0.011, 0.43, 0.255], SCREEN);
    box(0.28, 0, 0, 0.13, 0.014, 0.36, SHELL);
    for (let row = 0; row < 4; row++) for (let key = 0; key < 11; key++) {
      level(0.28 + (row - 2) * 0.024, 0.0155, (key - 5) * 0.031, 0.02, 0.026, KEY);
    }
    level(0.328, 0.0155, 0, 0.02, 0.15, KEY);
    lathe(0, 8, [[0.027, 0], [0.03, 0.012], [0.02, 0.026], [0, 0.03]], [SHELL, KEY, KEY], 0.28, -0.25, 1.6);
  });

  // Two-tier document tray with blank sheets.
  put(-0.02, -1.34, 0, () => {
    box(0, 0, 0, 0.27, 0.008, 0.33, tray);
    box(0, 0.075, 0, 0.27, 0.008, 0.33, tray, true);
    for (const side of [-1, 1]) {
      box(0, 0.008, side * 0.161, 0.27, 0.067, 0.008, tray);
      box(0, 0.083, side * 0.161, 0.27, 0.03, 0.008, tray);
    }
    box(0.005, 0.008, 0, 0.22, 0.02, 0.29, PAPER);
    box(-0.005, 0.083, 0.004, 0.22, 0.012, 0.29, PAPER);
  });

  // Writing mat with a blank pad and a pen, then the pen holder.
  put(0.2, 0.02, 0, () => {
    box(0, 0, 0, 0.3, 0.005, 0.44, mat);
    box(0, 0.005, -0.06, 0.15, 0.014, 0.21, PAPER);
    box(0, 0.005, 0.13, 0.13, 0.008, 0.009, BRASS);
  });
  put(0.1, 0.42, 0, () => {
    lathe(0, 10, [[0.036, 0], [0.04, 0.1], [0.034, 0.1], [0.032, 0.012], [0, 0.012]], [mat, BRASS, GRAPHITE, GRAPHITE]);
    for (const [turn, high, color] of [[0.4, 0.165, GRAPHITE], [2.6, 0.155, BRASS], [4.5, 0.17, INK]] as const) {
      const c = Math.cos(turn), s = Math.sin(turn), end: V = [c * 0.028, high, s * 0.028];
      rod([[[c * 0.012, 0.012, s * 0.012], 0.004], [end, 0.004], [end, 0]], color);
    }
  });

  // One small ornament.
  put(0.12, 0.72, 0, () => {
    switch (family) {
      case "travel": // A plain turned ball with a brass belt: no map.
        lathe(0, 10, [[0.05, 0], [0.05, 0.008], [0.012, 0.014], [0.01, 0.055]], [BRASS, BRASS, BRASS]);
        lathe(0.05, 12, [[0, 0], [0.053, 0.022], [0.0745, 0.068], [0.0745, 0.082], [0.053, 0.128], [0, 0.15]], [INK, INK, BRASS, INK, INK]);
        break;
      case "clinic": // A covered tissue box and two smooth stones.
        box(0, 0, -0.04, 0.13, 0.08, 0.23, OAK);
        level(0, 0.081, -0.04, 0.035, 0.13, GRAPHITE);
        lathe(0.08, 5, [[0.016, 0], [0.034, 0.03], [0, 0.062]], [PAPER, PAPER], 0, -0.04);
        lathe(0, 8, [[0.03, 0], [0.043, 0.012], [0.03, 0.024], [0, 0.026]], ["#8f918c", "#8f918c", "#a3a49f"], 0.02, 0.135);
        lathe(0.024, 8, [[0.018, 0], [0.028, 0.009], [0.019, 0.018], [0, 0.02]], [STONE, STONE, STONE], 0.02, 0.135);
        break;
      case "salon": // A reed diffuser on a round tray.
        lathe(0, 12, [[0.09, 0], [0.095, 0.01], [0, 0.01]], [BRASS, STONE]);
        lathe(0.01, 10, [[0.035, 0], [0.045, 0.05], [0.018, 0.085], [0.018, 0.1], [0, 0.1]], ["#a8776a", "#a8776a", BRASS, GRAPHITE]);
        for (let i = 0; i < 5; i++) {
          const a = i * 1.2566 + 0.3, c = Math.cos(a), s = Math.sin(a), end: V = [c * 0.06, 0.29 + (i % 2) * 0.02, s * 0.06];
          rod([[[c * 0.01, 0.108, s * 0.01], 0.0025], [end, 0.0025], [end, 0]], OAK);
        }
        break;
      case "service": // A brass call bell.
        lathe(0, 12, [[0.047, 0], [0.047, 0.012], [0, 0.012]], [GRAPHITE, GRAPHITE]);
        lathe(0.012, 12, [[0.039, 0], [0.035, 0.02], [0.014, 0.035], [0.006, 0.037], [0.006, 0.046], [0, 0.048]], [BRASS, BRASS, BRASS, GRAPHITE, GRAPHITE]);
    }
  });

  // Cut greenery: an ikebana branch for salons, upright stems elsewhere.
  put(-0.1, 1.12, 0, () => {
    if (family === "salon") {
      lathe(0, 12, [[0.07, 0], [0.14, 0.045], [0.13, 0.045], [0.1, 0.02], [0, 0.02]], [GRAPHITE, BRASS, GRAPHITE, "#58625f"]);
      const main: readonly V[] = [[0, 0.02, 0], [-0.01, 0.2, 0.04], [0.02, 0.38, 0], [0, 0.54, -0.1], [-0.03, 0.66, -0.24]];
      const low: readonly V[] = [[0.02, 0.02, 0.02], [0.06, 0.15, 0.1], [0.08, 0.26, 0.22]];
      rod(main.map((p, i) => [p, 0.009 - i * 0.00225] as const), BRANCH);
      rod(low.map((p, i) => [p, 0.006 - i * 0.003] as const), BRANCH);
      const between = (p: V, q: V): V => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      for (const [x, y, z] of [main[2]!, between(main[2]!, main[3]!), main[3]!, between(main[3]!, main[4]!), main[4]!, between(low[1]!, low[2]!), low[2]!]) {
        lathe(y - 0.004, 5, [[0.007, 0], [0.02, 0.014], [0, 0.024]], [BLOSSOM, PAPER], x, z);
      }
      for (const turn of [0.5, 1.9, 3.6, 5.2]) leaf([0, 0.024, 0], turn, 0.75, 0.2, 0.05, LEAF, LEAF_UNDER);
      return;
    }
    const olive = family === "travel";
    const glaze = olive ? STONE : family === "clinic" ? CELADON : INK;
    lathe(0, 12, [[0.05, 0], [0.085, 0.07], [0.06, 0.17], [0.04, 0.21], [0.034, 0.21], [0.03, 0.17], [0, 0.17]],
      [glaze, glaze, glaze, PAPER, GRAPHITE, GRAPHITE]);
    const stems = olive ? 3 : 4, leaves = olive ? 6 : 4;
    for (let i = 0; i < stems; i++) {
      const a = i * Math.PI * 2 / stems + 0.5, c = Math.cos(a), s = Math.sin(a), high = (olive ? 0.62 : 0.5) - (i % 3) * 0.06;
      const neck: V = [c * 0.015, 0.215, s * 0.015], end: V = [c * 0.15, high, s * 0.15];
      rod([[[c * 0.008, 0.17, s * 0.008], 0.005], [neck, 0.0045], [end, 0.002]], BRANCH);
      for (let j = 0; j < leaves; j++) {
        const t = (j + 1) / leaves, last = j === leaves - 1;
        leaf([neck[0] + (end[0] - neck[0]) * t, neck[1] + (end[1] - neck[1]) * t, neck[2] + (end[2] - neck[2]) * t],
          last ? a : a + (j % 2 ? 1.1 : -1.1), last ? 0.6 : 0.3, olive ? 0.11 : 0.15, olive ? 0.026 : 0.075,
          olive ? OLIVE : LEAF, olive ? OLIVE_UNDER : LEAF_UNDER);
      }
    }
  });
  return out;
}

/** Reception dressing on every given neutral counter, `y` being the floor. One mesh, one draw, the same on both render tiers. */
export function galleryReception(
  THREE: typeof T, y: number, bays: readonly Bay[],
): T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> {
  const colors = new Map<string, Rgb>();
  const rgb = (hex: string) => {
    let value = colors.get(hex);
    if (!value) { const { r, g, b } = new THREE.Color(hex); colors.set(hex, value = [r, g, b]); }
    return value;
  };
  const position: number[] = [], normal: number[] = [], color: number[] = [];
  for (const bay of bays) {
    const verts = counterVertices(familyOf(bay.category), rgb), f = bay.facing < 0 ? -1 : 1;
    // A half turn (x and z together), not a mirror, keeps the winding for either facing.
    for (let i = 0; i < verts.length; i += 9) {
      position.push(bay.x + f * verts[i]!, y + verts[i + 1]!, bay.z + f * verts[i + 2]!);
      normal.push(f * verts[i + 3]!, verts[i + 4]!, f * verts[i + 5]!);
      color.push(verts[i + 6]!, verts[i + 7]!, verts[i + 8]!);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, fog: false }));
  mesh.name = "gallery-reception";
  return mesh;
}
