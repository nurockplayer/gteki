// Commercial corners at Ikebukuro East five-way, 2026-12-21 JST. Source photos and limits in
// docs/qa/ikebukuro-delivery.md. Visual dressing only, with no new doors, POIs or walkable surfaces.
import type * as Three from "three";

type P = [x: number, y: number, z: number];
type Rect = readonly [x: number, y: number, width: number, height: number];

/** Renderer x/z, in walking order from the five-way corner into 60-dori. Outward normal is (dz, -dx). */
const cafe = [[250.901, 35.273], [251.209, 33.552], [254.642, 27.378], [267.617, 22.611]] as const;
/** Renderer y of the dressing: clear of the 35.9 frontage top and of grade 31.6 + 4.1. */
const Y = { base: 35.95, sill: 37.05, head: 39.45, top: 40.25 } as const;
/** Window bays per edge segment; the 1.7 m return at the corner stays plain ceramic. */
const north = [[259.648, 7.920], [254.567, 7.626], [250.443, 4.761], [250.712, -4.820]] as const;
const BAYS = [0, 3, 6] as const;

// Atlas cells in 512 units.
const white: Rect = [500, 4, 4, 4], tile: Rect = [0, 0, 128, 128], name: Rect = [136, 0, 360, 72];
const windows: readonly Rect[] = [[0, 136, 168, 200], [176, 136, 168, 200]];
const canvasCell: Rect = [352, 136, 152, 96], valance: Rect = [352, 240, 152, 40];

function cornerAtlas(THREE: typeof Three, low: boolean, random: () => number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = low ? 512 : 1024;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(canvas.width / 512, 0, 0, canvas.width / 512, 0, 0);
  const rect = (x: number, y: number, w: number, h: number, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  };
  const poly = (points: number[], fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
    ctx.fill();
  };
  const fade = (x0: number, y0: number, x1: number, y1: number, from: string, to: string) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    return g;
  };
  const glow = (x: number, y: number, r: number, colour: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colour);
    g.addColorStop(1, "#ffe9b000");
    rect(x - r, y - r, 2 * r, 2 * r, g);
  };
  rect(0, 0, 512, 512, "#ffffff");

  // Cream glazed ceramic: 4 x 4 tiles with a soft highlight and uneven firing.
  rect(0, 0, 128, 128, "#d3c8b0");
  for (let i = 0; i < 16; i++) {
    const x = (i % 4) * 32 + 1, y = Math.floor(i / 4) * 32 + 1;
    rect(x, y, 30, 30, ["#efe6d1", "#ebe1ca", "#f2ead7", "#e8dec8"][Math.floor(random() * 4)]!);
    rect(x, y, 30, 30, fade(x, y, x + 30, y + 30, "#ffffff5c", "#b9a98a30"));
    rect(x + 3, y + 3, 15, 2, "#ffffff66");
  }

  // Name plaque: plain typeset text on the band.
  rect(136, 0, 360, 72, "#f3ecda");
  for (const [inset, colour] of [[5, "#1d3266"], [7, "#f3ecda"]] as const) rect(136 + inset, inset, 360 - 2 * inset, 72 - 2 * inset, colour);
  ctx.fillStyle = "#1b2f66";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = 'italic 600 44px "GTEki Sign JP", serif';
  ctx.fillText("Milky Way", 316, 38, 320);

  // Lit dining room behind the glass. The room is drawn in one-point perspective so the flat pane reads recessed.
  windows.forEach(([ox, oy, w, h], v) => {
    const bx = ox + 30 + v * 10, by = oy + 34, bw = 98, bh = 104, r = ox + w, b = oy + h;
    rect(ox, oy, w, h, "#caa060");
    poly([ox, oy, r, oy, bx + bw, by, bx, by], "#8d6c49");
    poly([ox, oy, bx, by, bx, by + bh, ox, b], "#dcb982");
    poly([r, oy, r, b, bx + bw, by + bh, bx + bw, by], "#c59c66");
    poly([ox, b, bx, by + bh, bx + bw, by + bh, r, b], "#7c5b40");
    rect(bx, by, bw, bh, fade(bx, by, bx, by + bh, "#f6dda6", "#d8ae72"));
    // Back counter, shelf and a framed panel.
    rect(bx + 6, by + 22, 34, 26, "#e9d8b4");
    rect(bx + 8, by + 24, 30, 22, v ? "#7f97b4" : "#b98f73");
    rect(bx + 50, by + 30, 42, 3, "#6f4f38");
    for (let i = 0; i < 6; i++) rect(bx + 52 + i * 6.5, by + 20 + random() * 4, 3, 10 - random() * 3, ["#d8e4d2", "#b7673f", "#f4eedb"][i % 3]!);
    rect(bx + 4, by + 66, bw - 8, 38, "#684833");
    rect(bx + 4, by + 66, bw - 8, 3, "#c9a77a");
    // Ceiling coffers converge on the back wall, then pendants at three depths.
    for (let i = 1; i < 4; i++) {
      const t = i / 4, x0 = ox + (bx - ox) * t, y0 = oy + (by - oy) * t;
      rect(x0, y0, w - (w - bw) * t, 1.5, "#6f5237");
    }
    for (const [u, depth] of [[0.24, 0.1], [0.68, 0.38], [0.44, 0.72]] as const) {
      const scale = 1 - depth * 0.42, x = ox + (bx - ox) * depth + u * (w - (w - bw) * depth);
      const y = oy + (by - oy) * depth + 30 * scale;
      rect(x - 0.5, y - 30 * scale, 1, 30 * scale, "#4b3a2b");
      glow(x, y, 30 * scale, "#fff6d2e8");
      rect(x - 5 * scale, y - 3 * scale, 10 * scale, 5 * scale, "#fffbe8");
    }
    // Window tables: dark tops, pale chairs backed onto the glass, a small lamp on each.
    for (const x of [ox + 44 - v * 6, ox + 122 - v * 4]) {
      const y = oy + 158;
      for (const side of [-1, 1]) {
        const c = x + side * 26;
        rect(c - 9, y - 26, 18, 25, "#f5f0e3");
        rect(c - 9, y - 26, 18, 3, "#ffffff");
        rect(c - 7, y - 20, 14, 2, "#d9d0bd");
        rect(c - 8, y - 1, 2, 30, "#e2dac8");
        rect(c + 6, y - 1, 2, 30, "#e2dac8");
      }
      rect(x - 19, y - 9, 38, 5, "#3f2c20");
      rect(x - 19, y - 9, 38, 1.5, "#a17a55");
      rect(x - 1.5, y - 4, 3, 34, "#35261c");
      glow(x, y - 17, 15, "#fff1c0d0");
      rect(x - 2, y - 17, 4, 8, "#fff8dc");
    }
    // Low glazed rail, reveal shadow under the head and at the left jamb, a faint sky streak on the glass.
    rect(ox, b - 22, w, 2, "#e8dcc0");
    rect(ox, oy, w, 30, fade(ox, oy, ox, oy + 30, "#10182ea8", "#10182e00"));
    rect(ox, oy, 12, h, fade(ox, oy, ox + 12, oy, "#10182e70", "#10182e00"));
    poly([ox + 96, oy, ox + 132, oy, ox + 62, b, ox + 26, b], "#dcecff17");
    for (const [x, y, a, c] of [[ox, oy, w, 3], [ox, b - 3, w, 3], [ox, oy, 3, h], [r - 3, oy, 3, h], [ox, oy + 46, w, 2],
      [ox + w / 2 - 1, oy, 2, h]] as const) rect(x, y, a, c, "#1c2f5a");
  });

  // Awning cloth with fold shading and cream piping, then a scalloped valance cut out with alpha.
  const [ax, ay, aw, ah] = canvasCell;
  rect(ax, ay, aw, ah, fade(ax, ay, ax, ay + ah, "#2d4f9c", "#17295e"));
  for (let i = 0; i < 8; i++) {
    rect(ax + i * 19, ay, 9.5, ah, "#ffffff0d");
    rect(ax + i * 19 + 17.5, ay, 1.5, ah, "#0a12303d");
  }
  rect(ax, ay, aw, 7, "#0b153670");
  rect(ax, ay + ah - 9, aw, 2, "#ece2c8");
  rect(ax, ay + ah - 4, aw, 1, "#ece2c8a0");
  const [vx, vy, vw, vh] = valance;
  rect(vx, vy, vw, vh, "#1a2f68");
  rect(vx, vy + 2, vw, 2, "#ece2c8");
  ctx.clearRect(vx - 2, vy + 20, vw + 4, vh - 18);
  for (let i = 0; i < 8; i++) {
    for (const [radius, colour] of [[9.5, "#ece2c8"], [8, "#1a2f68"]] as const) {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(vx + 19 * (i + 0.5), vy + 20, radius, 0, Math.PI);
      ctx.fill();
    }
  }
  // Dark fascia with a thin amber edge on the opposite corner. All text is
  // typeset here. The glass is a painted reflection over a softly lit interior.
  rect(0, 340, 336, 78, "#372e2d");
  ctx.font = '900 53px sans-serif';
  ctx.fillStyle = "#fff9ed";
  ctx.fillText("ZETTERIA", 168, 380, 312);
  rect(0, 426, 332, 85, fade(0, 426, 0, 511, "#21252a", "#606778"));
  for (let k = 0; k < 5; k++) {
    const x = k * 66;
    rect(x + 4, 430, 61, 76, fade(x, 432, x + 29, 506, k % 2 ? "#877365" : "#555459", "#27313d"));
    rect(x + 5, 432, 58, 2, "#141619");
    rect(x + 9, 440, 49, 2, "#fff5d852");
    if (k % 3) for (let j = 0; j < 12; j++) rect(x + 5, 435 + j * 3, 59, 1, "#171c2350");
  }
  for (const x of [342, 428]) {
    rect(x, 344, 81, 165, fade(x, 344, x, 503, "#352524", "#efbd75"));
    for (let i = 0; i < 3; i++) {
      const u = x + 13 + i * 26;
      glow(u, 363 + i * 4, 24, "#ffce78c0");
      rect(u - 3, 361 + i * 4, 7, 3, "#fff8c9");
      rect(u - 9, 387, 21, 16, i === 1 ? "#eb9b4a" : "#ffeec2");
      for (let j = 0; j < 4; j++) rect(u - 8, 390 + j * 3, 10 + random() * 8, 1.2, "#785339");
    }
    rect(x, 415, 81, 5, "#583829");
    rect(x, 433, 81, 76, x === 342 ? "#acb5b1" : "#50413b");
    rect(x, 437, 81, 2, "#e6d7b4");
    poly([x, 344, x + 50, 344, x + 13, 506, x, 506], "#9fc5e234");
    rect(x, 344, 81, 24, fade(x, 344, x, 368, "#111623b0", "#11162300"));
  }
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = low ? 2 : 4;
  return atlas;
}

export function buildFivewayCorners(THREE: typeof Three, low: boolean): { group: Three.Group; dispose(): void } {
  let seed = 60;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const atlas = cornerAtlas(THREE, low, random);
  const vertices: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  // a, b, c, d = bottom-left, bottom-right, top-right, top-left as read from the street.
  const quad = (a: P, b: P, c: P, d: P, colour: number, [x, y, w, h]: Rect = white, shade = 1) => {
    const i = vertices.length / 3;
    tint.set(colour).multiplyScalar(shade);
    for (const p of [a, b, c, d]) {
      vertices.push(...p);
      colors.push(tint.r, tint.g, tint.b);
    }
    const u = (x + 0.75) / 512, s = (x + w - 0.75) / 512, v = 1 - (y + 0.75) / 512, t = 1 - (y + h - 0.75) / 512;
    uv.push(u, t, s, t, s, v, u, v);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  function facade(E: typeof cafe | typeof north) {
    const lengths = [0, 1, 2].map((k) => Math.hypot(E[k + 1]![0] - E[k]![0], E[k + 1]![1] - E[k]![1]));
    const normals = [0, 1, 2].map((k) => [(E[k + 1]![1] - E[k]![1]) / lengths[k]!, -(E[k + 1]![0] - E[k]![0]) / lengths[k]!] as const);
    // Edge vertex pushed out by `off` metres; the two inner vertices are mitred so offsets stay closed round the corner.
    const corner = (i: number, off: number) => {
      const a = normals[Math.max(i - 1, 0)]!, b = normals[Math.min(i, 2)]!;
      const f = off / (1 + a[0] * b[0] + a[1] * b[1]);
      return [E[i]![0] + (a[0] + b[0]) * f, E[i]![1] + (a[1] + b[1]) * f] as const;
    };
    /** Point on segment k at `m` metres from its start, `off` metres out from the PLATEAU face. */
    const at = (k: number, m: number, off: number, y: number): P => {
      const a = corner(k, off), b = corner(k + 1, off), t = m / lengths[k]!;
      return [a[0] + (b[0] - a[0]) * t, y, a[1] + (b[1] - a[1]) * t];
    };
    // Seen from outside, the edge runs right to left, so the larger distance is the left-hand side of a face.
    const face = (k: number, m0: number, m1: number, y0: number, y1: number, off: number, colour: number, cell = white, shade = 1) =>
      quad(at(k, m1, off, y0), at(k, m0, off, y0), at(k, m0, off, y1), at(k, m1, off, y1), colour, cell, shade);
    // Proud moulding: front, top, soffit and both returns. Its back is on the wall.
    const slab = (k: number, m0: number, m1: number, y0: number, y1: number, off: number, colour: number) => {
      face(k, m0, m1, y0, y1, off, colour);
      quad(at(k, m1, off, y1), at(k, m0, off, y1), at(k, m0, 0.02, y1), at(k, m1, 0.02, y1), colour, white, 1.12);
      quad(at(k, m1, 0.02, y0), at(k, m0, 0.02, y0), at(k, m0, off, y0), at(k, m1, off, y0), colour, white, 0.55);
      for (const m of [m0, m1]) quad(at(k, m, 0.02, y0), at(k, m, off, y0), at(k, m, off, y1), at(k, m, 0.02, y1), colour, white, 0.82);
    };
    return { lengths, at, face, slab };
  }

  const { lengths, at, face, slab } = facade(cafe);
  const cream = 0xf0e8d4, blue = 0x1d3266, rows = [Y.base, Y.sill, (Y.sill + Y.head) / 2, Y.head, Y.top];
  for (let k = 0; k < 3; k++) {
    const length = lengths[k]!, bays = BAYS[k]!;
    // Ceramic cladding in ~1.15 m square sheets: the band and the head everywhere, the full height on the plain return.
    const sheets = Math.max(1, Math.round(length / 1.15));
    for (let i = 0; i < sheets; i++) for (let j = 0; j < 4; j++) {
      if (bays && (j === 1 || j === 2)) continue;
      face(k, i * length / sheets, (i + 1) * length / sheets, rows[j]!, rows[j + 1]!, 0.03, 0xffffff, tile, j === 3 ? 0.96 : 1);
    }
    slab(k, 0, length, Y.base, Y.base + 0.07, 0.1, 0xcabfa6);
    slab(k, 0, length, Y.sill - 0.02, Y.sill + 0.08, 0.15, blue);
    slab(k, 0, length, Y.top - 0.16, Y.top - 0.1, 0.1, blue);
    slab(k, 0, length, Y.top - 0.1, Y.top, 0.17, cream);
    if (!bays) continue;
    const pitch = length / bays, y0 = Y.sill + 0.08;
    for (let i = 0; i < bays; i++) {
      const m = i * pitch;
      face(k, m + 0.07, m + pitch - 0.07, y0, Y.head, 0.05, 0xffffff, windows[(i + k) % 2]);
      // Warm downlight strip at the window head, under the awning.
      slab(k, m + 0.2, m + pitch - 0.2, Y.head - 0.07, Y.head, 0.09, 0xffe4ac);
      // Awning: sloped cloth from the head to 0.98 m out, with a hanging scalloped valance.
      quad(at(k, m + pitch, 0.98, 39.2), at(k, m, 0.98, 39.2), at(k, m, 0.06, 39.74), at(k, m + pitch, 0.06, 39.74), 0xffffff, canvasCell);
      face(k, m, m + pitch, 38.96, 39.2, 0.98, 0xffffff, valance);
    }
    for (let i = 0; i <= bays; i++) {
      const m = Math.min(Math.max(i * pitch, 0.07), length - 0.07);
      slab(k, m - 0.07, m + 0.07, y0, Y.head, 0.13, blue);
    }
  }
  // Closed awning cheeks at the corner return and at the far end of the 60-dori face.
  for (const [k, m] of [[1, 0], [2, lengths[2]!]] as const) {
    quad(at(k, m, 0.06, 39.2), at(k, m, 0.98, 39.2), at(k, m, 0.06, 39.74), at(k, m, 0.06, 39.74), 0x21397a, white, 0.8);
  }
  // Plain-text name on the ceramic band: once on the diagonal that faces the crossing, once just inside 60-dori.
  for (const [k, mid] of [[1, lengths[1]! / 2], [2, 4.3]] as const) {
    face(k, mid - 1.75, mid + 1.75, Y.base + 0.2, Y.base + 0.9, 0.045, 0xffffff, name);
  }

  // Both sides of the entrance can be recognised from the crossing. Keep
  // the blue canopy on the lower face clear of the unnamed shutters.
  for (const k of [1, 2]) {
    const w = lengths[k]!;
    quad(at(k,w,.62,34.73), at(k,0,.62,34.73), at(k,0,.04,35.16), at(k,w,.04,35.16),0xffffff,canvasCell);
    face(k,0,w,34.58,34.73,.62,0xffffff,valance);
  }
  const left = facade(north);
  for (let k = 0; k < 3; k++) {
    const w = left.lengths[k]!, bays = Math.round(w / 1.55);
    // Recessed bays behind an amber drip edge and broad panel piers.
    left.slab(k, 0, w, 31.49, 35.92, .055, 0x382c29);
    left.slab(k, 0, w, 34.73, 35.92, .38, 0x372e2d);
    left.slab(k, 0, w, 34.77, 34.86, .402, 0xf1a347);
    left.slab(k, 0, w, 35.9, 36.01, .42, 0x524c48);
    const h = Math.min(4.72, w - .28);
    left.face(k, (w-h)/2, (w+h)/2, 34.89, 35.89, .395, 0xffffff, [3,344,330,70]);
    const pitch = (w - .28) / bays;
    for (let i = 0; i < bays; i++) {
      const m = .14 + i * pitch;
      left.face(k, m + .04, m + pitch - .04, 31.94, 34.66, .075, 0xffffff,
        [i % 3 ? 344 : 430, 346, 77, 160]);
      left.slab(k, m - .04, m + .04, 31.92, 34.73, .116, 0x211f21);
      left.slab(k, m + .08, m + pitch - .08, 34.63, 34.68, .205, 0xffdf9b);
    }
    left.slab(k, 0, w, 31.88, 31.96, .15, 0xa37b5a);
    for (let i = 0; i < 5; i++) {
      const y = 36.01 + i * 3.35;
      left.face(k, 0, w, y, y + 3.35, .04, 0xbdb4ab);
      left.face(k, .24, w - .24, y + .29, y + 2.30, .065, 0xffffff, [2,428,328,81]);
      left.slab(k, .22, w - .22, y + .22, y + .31, .12, 0x544c47);
      left.slab(k, 0, w, y + 2.31, y + 2.40, .16, 0x635a53);
      left.slab(k, 0, .22, y, y + 3.35, .15, 0x9d958d);
      left.slab(k, w - .22, w, y, y + 3.35, .15, 0xc7c0b9);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, map: atlas, side: THREE.DoubleSide, alphaTest: 0.42, toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "fiveway-storefronts";
  mesh.raycast = () => {};
  const group = new THREE.Group();
  group.name = "ikebukuro-fiveway-corners";
  group.userData = { visual_only: true, navigation_use: "NOT_FOR_ROUTING" };
  group.add(mesh);
  return {
    group,
    dispose() {
      group.removeFromParent();
      geometry.dispose();
      material.dispose();
      atlas.dispose();
    },
  };
}
