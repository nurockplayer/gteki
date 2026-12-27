// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as THREE from "three";
import type { StationKit } from "../../shared/plateau-city/station.ts";

type Three = typeof THREE;
type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
type Point = [number, number, number];
type Select = (slot: number, x: number, y: number, z: number) => boolean;

// E5-Game encodes the 22 Blender material slots at texel centres. Keep both
// PBR atlases (including the original roughness, metalness and clearcoat maps).
class Batch {
  positions: number[] = [];
  normals: number[] = [];
  uv: number[] = [];
  indices: number[] = [];

  vertex(slot: number, p: Point, n: Point) {
    this.positions.push(...p);
    this.normals.push(...n);
    this.uv.push((slot + .5) / 22, .5);
    return this.positions.length / 3 - 1;
  }

  // Isolate whole indexed triangles of a fitting, retaining its custom normals.
  // The opposite vestibule is rotated, so the destination lettering stays readable.
  copy(g: THREE.BufferGeometry, select: Select, offsets: number[], turn = 1, override?: number) {
    const p = g.getAttribute("position"), n = g.getAttribute("normal"), uv = g.getAttribute("uv"), index = g.index!;
    const remap = new Map<number, number>(), first = this.indices.length;
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      const slot = override ?? Math.floor(uv.getX(a) * 22);
      const matches = (v: number) => select(slot, Math.abs(p.getX(v)), p.getY(v), p.getZ(v));
      if (!matches(a) || !matches(index.getX(i + 1)) || !matches(index.getX(i + 2))) continue;
      for (let j = i; j < i + 3; j++) {
        const v = index.getX(j);
        if (!remap.has(v)) remap.set(v, this.vertex(slot,
          [turn * p.getX(v), p.getY(v), turn * p.getZ(v) + offsets[0]!],
          [turn * n.getX(v), n.getY(v), turn * n.getZ(v)]));
        this.indices.push(remap.get(v)!);
      }
    }
    const start = this.positions.length / 3 - remap.size, end = this.indices.length;
    for (let k = 1; k < offsets.length; k++) {
      const dz = offsets[k]! - offsets[0]!;
      for (let v = start; v < start + remap.size; v++) {
        const i = 3 * v;
        this.positions.push(this.positions[i]!, this.positions[i + 1]!, this.positions[i + 2]! + dz);
        this.normals.push(this.normals[i]!, this.normals[i + 1]!, this.normals[i + 2]!);
        this.uv.push(this.uv[v * 2]!, .5);
      }
      for (let i = first; i < end; i++) this.indices.push(this.indices[i]! + k * remap.size);
    }
  }

  geometry(T: Three) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("normal", new T.Float32BufferAttribute(this.normals, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.indices);
    return g;
  }
}

// E5.py loft at s=24.88. Extrude the actual welded end contour. The cap
// belongs to the porcelain slot too, so read the perimeter once from +X.
function barrel(pearl: Batch, finish: Batch, metal: Part, paint: Part) {
  const contour = new Map<number, number>([[.235, 0], [3.6, 0]]);
  for (const { geometry } of [metal, paint]) {
    const p = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
    for (let i = 0; i < p.count; i++) {
      if (p.getZ(i) > -12.379 || p.getX(i) <= 0 || uv.getX(i) * 22 >= 3) continue;
      const y = p.getY(i);
      if (y > .235 && y < 3.6) contour.set(y, p.getX(i));
    }
  }
  const rows = [...contour].sort(([a], [b]) => a - b);
  for (const side of [-1, 1]) {
    const edge = rows.map(([y, x], i) => {
      const [ay, ax] = rows[i - 1] ?? [y, -rows[1]![1]];
      const [by, bx] = rows[i + 1] ?? [y, -rows[i - 1]![1]];
      const length = Math.hypot(by - ay, bx - ax);
      const normal: Point = [side * (by - ay) / length, (ax - bx) / length, 0];
      return { x: side * x, y, normal };
    });
    for (let i = 1; i < edge.length; i++) {
      const a = edge[i - 1]!, b = edge[i]!, mid = (a.y + b.y) / 2;
      const slot = mid < 1.749 ? 2 : mid < 1.937 ? 1 : 0;
      const batch = slot === 0 ? pearl : finish;
      const v = batch.positions.length / 3;
      for (const row of [a, b]) for (const z of [-12.38, 12.38]) batch.vertex(slot, [row.x, row.y, z * side], row.normal);
      batch.indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
      for (const end of [-1, 1]) {
        const z = 12.38 * end, n: Point = [0, 0, end];
        const c = finish.vertex(2, [0, 1.749, z], n);
        finish.vertex(2, [a.x, a.y, z], n);
        finish.vertex(2, [b.x, b.y, z], n);
        finish.indices.push(c, c + (side === end ? 1 : 2), c + (side === end ? 2 : 1));
      }
    }
  }
}

// Upper barrel inverse of crown(s,q) at full beam. Project ink onto the
// curved skin, including on the opposite side where reading direction flips.
function width(y: number) {
  return y < 1.749 ? 1.657 + (1.749 - y) * .0095 : 1.657 * Math.sqrt(1 - ((y - 1.749) / 1.851) ** (1 / .375));
}

const strokes: Record<string, string> = {
  "1": "134048 1878", "2": "0210607172540878", "3": "02106071726334647577681807",
  "4": "5850 500575", "5": "70000353647577681807", "6": "716020010718687574631304",
  "7": "007028", "8": "14647577681807051403112050717364", "9": "071868777160100103146473",
  "E": "70000878 0454", "-": "1464",
};

function lettering(batch: Batch, text: string, z: number, y: number, size: number, slot: number, depth: number) {
  const unit = size / 8;
  for (const side of [-1, 1]) for (let k = 0; k < text.length; k++) {
    const center = z - side * (k - (text.length - 1) / 2) * size * .77;
    for (const path of strokes[text[k]!]!.split(" ")) {
      for (let i = 2; i < path.length; i += 2) {
        const u = +path[i - 2]!, v = +path[i - 1]!, du = +path[i]! - u, dv = +path[i + 1]! - v;
        const length = Math.hypot(du, dv), base = batch.positions.length / 3;
        for (const t of [-.42 / length, 1 + .42 / length]) for (const w of [-.64 / length, .64 / length]) {
          const h = y + (4 - v - t * dv - w * du) * unit;
          const slope = (width(h - .001) - width(h + .001)) / .002, l = Math.hypot(1, slope);
          batch.vertex(slot, [side * (width(h) + depth), h, center - side * (u + t * du - w * dv - 3.5) * unit * .62],
            [side / l, slope / l, 0]);
        }
        batch.indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      }
    }
  }
}

// Reuse the E514 lamp housing and clear optical cover. Move the two garnet
// discs to the emissive draw, and put the four unlit projectors in black frit.
function tail(T: Three, master: THREE.Group, finish: Part, light: Part) {
  const car = master.clone();
  const skin = new Batch(), markers = new Batch();
  const red: Select = (id, _x, _y, z) => id === 14 && z > 0;
  markers.copy(finish.geometry, red, [0]);
  skin.copy(finish.geometry, (id, x, y, z) =>
    !red(id, x, y, z) && !(id === 16 && z < -3) && !(id === 4 && z < -3), [0]);
  skin.copy(light.geometry, () => true, [0], 1, 5);
  lettering(skin, "1", -3.583, 2.84, .122, 16, .014);
  lettering(skin, "E523-1", -4.01, 1.299, .071, 4, .009);
  car.traverse(o => {
    const m = o as Part;
    if (m.material === finish.material) m.geometry = skin.geometry(T);
    if (m.material === light.material) {
      m.geometry = markers.geometry(T);
      m.material = light.material.clone();
      m.material.name = "E5 tail markers";
      m.material.color.setHex(0x982826);
      m.material.emissive.setHex(0xff1006);
    }
  });
  return car;
}

// The cabinet doors sit on the compound curve below the stripe. Interpolate
// the sill measurements from E5.py rather than hanging flat panels off it.
function skirts(batch: Batch, side: number, far: boolean) {
  const points = [[.39, 1.599], [.46, 1.62], [.57, 1.641], [.68, 1.6555], [.77, 1.662], [.827, 1.664]] as const;
  const strip = (a: number, b: number, start: number, end: number, thick: number) => {
    for (let i = start; i <= end; i++) {
      const [y, x] = points[i]!, v = batch.positions.length / 3;
      for (const z of [a, b]) batch.vertex(18, [side * (x + .003), y, side * z], [side, 0, 0]);
      if (start === end) {
        for (const z of [a, b]) batch.vertex(18, [side * (x + .004), y + thick, side * z], [side, 0, 0]);
      }
      if (i < end || start === end) batch.indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
  };
  for (const row of [0, 5]) strip(-12.32, 12.32, row, row, .01);
  for (let i = -8; i <= 8; i++) {
    const z = i * 1.54;
    strip(z - .006, z + .006, 0, 5, 0);
    if (!far) for (const row of [1, 4]) for (const d of [-.067, .067]) strip(z + d - .02, z + d + .02, row, row, .023);
  }
}

function coach(T: Three, metal: Part, paint: Part, green: boolean, far: boolean) {
  const group = new T.Group(), pearl = new Batch(), finish = new Batch();
  barrel(pearl, finish, metal, paint);
  const count = green ? 14 : 18, pitch = green ? 1.16 : 1.04;
  // Master saloon aperture at z=-5.15, including reveal, EPDM, steel,
  // sunblind header and smoked glazing. Both sides are in the source mesh.
  const windows = Array.from({ length: count }, (_, i) => 5.15 + (i - (count - 1) / 2) * pitch);
  const aperture: Select = (id, _x, y, z) => [3, 5, 6, 8, 9].includes(id) && z > -5.45 && z < -4.85 && y > 2;
  const vestibule: Select = (id, _x, y, z) =>
    (z > -3.34 && z < -2.34 && id > 2 && id !== 21 && y > 1.075) ||
    (z > -4.8 && z < -3.38 && y > 2.7 && [5, 9, 17, 20].includes(id));
  for (const [batch, src] of [[pearl, metal], [finish, paint]] as const) {
    batch.copy(src.geometry, aperture, windows);
    for (const side of [-1, 1]) batch.copy(src.geometry, vestibule, [side * (10.85 + 2.84)], side);
  }
  for (const side of [-1, 1]) {
    // The rear bogie has axle centres at -9.85 and -7.35. Reuse its frame,
    // wheelsets and half gangway at either end of the intermediate coach.
    pearl.copy(metal.geometry, (id, x, y, z) =>
      (id === 21 && z < -12.35) || ((id === 21 || id === 9) && x < 1.1 && y < .9 && z < -6.8 && z > -11.1), [0], side);
    skirts(finish, side, far);
  }
  // Pair of recessed four-slat intakes, spacing of the master centred at -8.795.
  finish.copy(paint.geometry, (id, x, y, z) => z > -10.14 && z < -7.45 && y > .45 && y < .78 &&
    (id === 19 || id === 13 || (id === 2 && x > 1.62 && Math.abs((y - .521) / .073 - Math.round((y - .521) / .073)) < .1)),
    [8.795 - 4.62, 8.795 + 4.62]);
  if (green) {
    // Four lobes of the Green Car symbol, beside the destination display.
    for (const side of [-1, 1]) for (const z of [-8.88, 8.88]) for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2, v = finish.positions.length / 3;
      for (const [u, t] of [[.01, 0], [.107, -.073], [.14, 0], [.107, .073]] as const) {
        const y = 2.85 + u * Math.cos(a) - t * Math.sin(a);
        finish.vertex(17, [side * (width(y) + .009), y, z + side * (u * Math.sin(a) + t * Math.cos(a))], [side * .85, .53, 0]);
      }
      finish.indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }
  group.name = green ? "E5-Green" : "E5-ordinary";
  const body = new T.Mesh(pearl.geometry(T), metal.material);
  body.name = "E5-coach-body";
  group.add(body, new T.Mesh(finish.geometry(T), paint.material));
  return group;
}

// Streamlined noise barriers either side of the collector. The trailing
// collector works the wire, the other folds down inside its fairing.
function pantograph(T: Three, metal: Part, raised: boolean, far: boolean) {
  const batch = new Batch();
  for (const side of [-1, 1]) {
    const profile = [[-4.8, 3.49], [-4, 3.69], [-2.4, 4.24], [-1.85, 4.32],
      [1.85, 4.32], [2.4, 4.24], [4, 3.69], [4.8, 3.49]] as const;
    let prev = -1;
    for (const [z, h] of profile) {
      const x = .99 - Math.max(0, Math.abs(z) - 2) * .11;
      const v = batch.positions.length / 3;
      for (const [dx, y, nx, ny] of [[-.11, 3.21, -1, 0], [-.08, h - .06, -1, .15], [-.035, h, 0, 1],
        [.025, h, 0, 1], [.07, h - .07, 1, .15], [.13, 3.18, 1, 0]] as const) {
        batch.vertex(0, [side * (x + dx), y, side * z], [side * nx, ny, 0]);
      }
      if (prev >= 0) for (let j = 0; j < 5; j++) {
        const a = prev + j, b = v + j;
        batch.indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
      prev = v;
    }
  }
  const rod = (a: Point, b: Point, r: number, slot = 21) => {
    const start = new T.Vector3(...a), end = new T.Vector3(...b);
    const g = new T.CylinderGeometry(r, r, start.distanceTo(end), far ? 5 : 9);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), end.clone().sub(start).normalize()));
    g.translate(...start.lerp(end, .5).toArray());
    batch.copy(g, () => true, [0], 1, slot);
    g.dispose();
  };
  for (const side of [-1, 1]) {
    for (const z of [-1.12, 1.12]) {
      rod([side * .43, 3.48, z], [side * .43, 3.82, z], .076, 9);
      if (!far) for (let i = 0; i < 4; i++) {
        const y = 3.62 + i * .046;
        rod([side * .43, y, z], [side * .43, y + .026, z], .126, 8);
      }
    }
    rod([side * .43, 3.82, -1.25], [side * .43, 3.82, 1.25], .068);
  }
  const knee: Point = [0, raised ? 4.61 : 3.96, raised ? .76 : .99], h = raised ? 5.28 : 4.09;
  rod([-.53, 3.82, -1.12], [.53, 3.82, -1.12], .088);
  rod([0, 3.82, -1.12], knee, .076);
  rod(knee, [0, h, -.66], .052);
  rod([-.09, knee[1], knee[2]], [.09, knee[1], knee[2]], .108, 9);
  for (const z of [-.76, -.56]) {
    rod([-.75, h, z], [.75, h, z], .035, 9);
    for (const s of [-1, 1]) rod([s * .75, h, z], [s * .93, h - .13, z], .027, 9);
  }
  const mesh = new T.Mesh(batch.geometry(T), metal.material);
  mesh.name = "E5-pantograph";
  mesh.position.z = raised ? -4.7 : 4.7;
  return mesh;
}

export async function addE5({ T, low, ctx, g, b }: StationKit) {
  const tiers = low ? ["mid", "far"] : ["near", "mid", "far"];
  const models = await Promise.all(tiers.map(t => ctx.loadGlb(`assets/E5-${t}.glb`)));
  const fleet = new T.Group();
  fleet.name = "E5";
  g.add(fleet);
  // The GLB origin is at the flange bottom. The tread at ±.72 is 25 mm higher.
  for (const side of [-1, 1]) b.box(34.75 + side * .72, 8.1625, 15, .09, .125, 260, 0x868383, "metal");
  for (let z = -115; z <= 145; z += .65) b.box(34.75, 8.075, z, 2.5, .05, .24, 0x77726d, "stone");

  const cars = Array.from({ length: 10 }, (_, i) => {
    const lod = new T.LOD();
    lod.name = `E5-${10 - i}`;
    lod.position.set(34.75, 8.2, -97.5 + 25 * i);
    if (i === 0) lod.rotation.y = Math.PI;
    fleet.add(lod);
    return lod;
  });
  // Every export embeds the same four finishes and three palette textures.
  // Reuse the far car's resident materials when the closer meshes first appear.
  const palette = (models.at(-1)!.scene.children[0]!.children as Part[]).map(part => part.material);
  for (const [i, { scene }] of models.entries()) {
    const parts = scene.children[0]!.children as [Part, Part, Part, Part];
    parts.forEach((part, slot) => { part.material = palette[slot]!; });
    const [metal, light, , paint] = parts;
    const far = tiers[i] === "far";
    const ordinary = coach(T, metal, paint, false, far);
    const green = coach(T, metal, paint, true, far);
    for (const [j, car] of cars.entries()) {
      const n = 10 - j;
      const model = n === 10 ? scene : n === 1 ? tail(T, scene, paint, light) : n === 9 ? green : ordinary.clone();
      if (n > 1 && n < 10) {
        const ink = new Batch();
        for (const end of [-1, 1]) lettering(ink, String(n), end * (10.85 - .743), 2.84, .122, 16, .014);
        const numeral = new T.Mesh(ink.geometry(T), paint.material);
        numeral.name = `E5-number-${n}`;
        model.add(numeral);
        if (n === 3 || n === 7) model.add(pantograph(T, metal, n === 3, far));
      }
      model.visible = i === 0;
      car.addLevel(model, i === 0 ? 0 : far ? 48 : 22, .1);
    }
  }

  // Three uploads vertex and index buffers on the first draw, not at shader
  // compile time. Touch one triangle per distinct closer mesh while loading.
  const renderer = ctx.renderer;
  if (renderer instanceof T.WebGLRenderer) {
    const upload = new T.Scene(), target = new T.WebGLRenderTarget(1, 1);
    const material = new T.MeshBasicMaterial();
    const ranges = new Map<THREE.BufferGeometry, { start: number; count: number }>();
    const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    try {
      for (const car of cars) for (const { object } of car.levels.slice(0, -1)) {
        object.traverse(o => {
          const geometry = (o as Part).geometry;
          if (!geometry || ranges.has(geometry)) return;
          ranges.set(geometry, { ...geometry.drawRange });
          geometry.setDrawRange(0, 3);
          const mesh = new T.Mesh(geometry, material);
          mesh.frustumCulled = false;
          upload.add(mesh);
        });
      }
      renderer.setRenderTarget(target);
      renderer.render(upload, new T.OrthographicCamera());
    } finally {
      for (const [geometry, range] of ranges) geometry.setDrawRange(range.start, range.count);
      renderer.setRenderTarget(previous, face, mip);
      material.dispose();
      target.dispose();
    }
  }
}
