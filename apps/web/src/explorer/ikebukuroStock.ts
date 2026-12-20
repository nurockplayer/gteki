// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";

// Illustrative finishes sampled from the five rooms. Local coordinates only.
// A single static, closed consist per room. Both cabs have the same neutral lamps.
const stock = {
  M25:  { x: -5.8, first: 42.5, cars: 5, body: 0xed3442, belt: 0xed3442, pin: 0xfff4da, sash: 0xc62439, seat: 0xbd4761, lamp: 0xffedd0 },
  Y09:  { x:  5.8, first: 72.5, cars: 8, body: 0xd4d3c7, belt: 0xc1a470, pin: 0x344d48, sash: 0xdedbcf, seat: 0x528576, lamp: 0xfff2d9 },
  F09:  { x: -5.8, first: 72.5, cars: 8, body: 0xafb9bf, belt: 0xa35832, pin: 0xf7c47a, sash: 0x303b49, seat: 0xbd7049, lamp: 0xffe9cc },
  TJ01: { x: -2, first: -15, cars: 8, body: 0xe3e4de, belt: 0x25487e, pin: 0x72c6e8, sash: 0xe3e4de, seat: 0x4168a1, lamp: 0xfff3d9 },
  SI01: { x: -6, first: -15, cars: 8, body: 0xe8edf0, belt: 0x006aac, pin: 0xfac535, sash: 0x006aac, seat: 0x18879e, lamp: 0xecfcff },
};

type Code = keyof typeof stock;
type Point = [number, number, number];
type Surface = (u: number, y: number, offset: number) => Point;
const sides = [-1, 1] as const;
const rubber = 0x17222d, gunmetal = 0x354454, nickel = 0xb1bec7, glint = 0xe8f2f3;
const half = 1.37, end = 9.56, pitch = 20;

// Bake a single car in metres, with separate finishes for the shell, interior
// and glazing. Each quad has its own normals and a two-stop linear colour ramp.
class Panels {
  positions: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  quad(a: Point, b: Point, c: Point, d: Point, bottom: number, top = bottom) {
    const i = this.positions.length / 3;
    this.positions.push(...a, ...b, ...c, ...d);
    const lo = new THREE.Color(bottom), hi = new THREE.Color(top);
    this.colors.push(lo.r, lo.g, lo.b, lo.r, lo.g, lo.b, hi.r, hi.g, hi.b, hi.r, hi.g, hi.b);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  side(x: number, a: number, b: number, y: number, h: number, color: number, top = color) {
    this.quad([x, y, a], [x, y, b], [x, h, b], [x, h, a], color, top);
  }

  face(z: number, a: number, b: number, y: number, h: number, color: number, top = color) {
    this.quad([a, y, z], [b, y, z], [b, h, z], [a, h, z], color, top);
  }

  flat(y: number, a: number, b: number, z: number, to: number, color: number) {
    this.quad([a, y, z], [b, y, z], [b, y, to], [a, y, to], color);
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    const l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2, f = z - d / 2, k = z + d / 2;
    for (const at of [l, r]) this.side(at, f, k, b, t, color);
    for (const at of [f, k]) this.face(at, l, r, b, t, color);
    for (const at of [b, t]) this.flat(at, l, r, f, k, color);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

// The glazing spans a real opening with recessed jambs and rounded gasket
// corners. The two sides of the car and all the furniture have separate depth.
function windowPane(shell: Panels, glass: Panels, p: Surface, a: number, b: number,
  bottom: number, top: number, radius: number, low: boolean) {
  const l = a + .045, r = b - .045, sill = bottom + .05, head = top - .05;
  for (const [x, y, u, v] of [
    [a, bottom, b, bottom], [b, bottom, b, top], [b, top, a, top], [a, top, a, bottom],
  ] as const) {
    const inset = (i: number, j: number) => p(i === a ? l : r, j === bottom ? sill : head, -.035);
    shell.quad(p(x, y, 0), p(u, v, 0), inset(u, v), inset(x, y), gunmetal, rubber);
  }
  glass.quad(p(l, sill, -.035), p(r, sill, -.035), p(r, head, -.035), p(l, head, -.035), 0x295368, 0x8ac5d8);
  for (const sx of sides) for (const sy of sides) {
    const x = sx < 0 ? l : r, y = sy < 0 ? sill : head;
    const at = (i: number, j: number) => p(x - sx * radius * i, y - sy * radius * j, -.034);
    shell.quad(at(0, 0), at(1, 0), at(.293, .293), at(0, 1), rubber);
  }
  if (!low) {
    const s = Math.min(.14, (r - l) / 5);
    glass.quad(p(l + s, head - .15, -.032), p(r - s, head - .12, -.032),
      p(r - s, head - .096, -.032), p(l + s, head - .116, -.032), 0xeafcff);
  }
}

export function buildPlatformStock(code: Code, low: boolean) {
  const { x, first, cars, body, belt, pin, sash, seat, lamp } = stock[code];
  const terminal = code === "TJ01" || code === "SI01";
  const red = code === "M25", copper = code === "F09", blue = code === "SI01";
  const rail = terminal ? -.9925 : -.5835, gauge = terminal ? .534 : .625;
  const wheel = terminal ? .34 : .21;
  const shell = new Panels(), cabin = new Panels(), glass = new Panels();
  const nose = new Panels(), lights = new Panels(), windscreens = new Panels(), coupling = new Panels();

  // Low skirt, warm floor, doorway thresholds and rolled roof shoulders.
  shell.box(0, -.022, 0, 2.69, .134, end * 2, gunmetal);
  cabin.flat(.05, -half, half, -end, end, 0x908b88);
  cabin.flat(2.32, -half, half, -end, end, 0xebe6db);
  shell.flat(2.68, -1.03, 1.03, -end, end, 0x919fa9);
  for (const s of sides) {
    const skin = s * half;
    shell.quad([-half, 2.36, s * end], [half, 2.36, s * end], [1.34, 2.49, s * end], [-1.34, 2.49, s * end], nickel);
    shell.quad([-1.34, 2.49, s * end], [1.34, 2.49, s * end], [1.25, 2.6, s * end], [-1.25, 2.6, s * end], nickel);
    shell.quad([-1.25, 2.6, s * end], [1.25, 2.6, s * end], [1.03, 2.68, s * end], [-1.03, 2.68, s * end], nickel);
    const side: Surface = (z, y, offset) => [skin + s * offset, y, z];
    const roll = (a: number, b: number, c: number, d: number, color: number) =>
      shell.quad([s * a, b, -end], [s * a, b, end], [s * c, d, end], [s * c, d, -end], color);
    roll(half, 2.36, 1.34, 2.49, red ? body : nickel);
    roll(1.34, 2.49, 1.25, 2.6, red ? body : 0xd0d8dc);
    roll(1.25, 2.6, 1.03, 2.68, 0xa3b0ba);
    shell.side(skin, -end, end, -.08, .05, gunmetal, nickel);
    shell.side(skin, -end, end, 2.09, 2.36, body, red ? 0xff6b63 : glint);
    shell.side(s * 1.376, -end, end, 2.21, 2.33, red ? pin : belt);
    shell.box(s * 1.382, 2.368, 0, .044, .038, end * 2, nickel);
    cabin.flat(2.303, s * .64, s * .9, -end, end, lamp);
    cabin.side(s * 1.3, -end, end, 2.09, 2.32, 0xb6babc, 0xf4ead5);
    if (!low) {
      shell.box(s * .91, 2.695, 0, .045, .03, 18.9, nickel);
      cabin.flat(2.055, s * 1.02, s * 1.35, -8, 8, 0xbecacd);
      shell.box(s * 1.017, 2.052, 0, .03, .044, 16, glint);
    }

    // Four shut double doors on 5 m centres. On the islands the pairs land
    // at multiples of five in room Z, behind the existing glazed leaves.
    for (const z of [-7.5, -2.5, 2.5, 7.5]) {
      const leaf = blue ? pin : red ? 0xd42638 : copper ? 0x9aa6ae : 0xc2cbd1;
      shell.side(skin, z - .74, z + .74, .05, .76, leaf, blue ? 0xffdf77 : red ? body : glint);
      shell.side(skin, z - .74, z + .74, 1.97, 2.09, leaf);
      shell.side(s * 1.378, z - .018, z + .018, .05, 2.09, rubber);
      shell.box(s * 1.366, .066, z, .084, .035, 1.48, nickel);
      for (const k of sides) {
        const c = z + k * .37;
        shell.side(skin, c - .37, c - .265, .76, 1.97, leaf);
        shell.side(skin, c + .265, c + .37, .76, 1.97, leaf);
        windowPane(shell, glass, side, c - .265, c + .265, .76, 1.97, red ? .19 : .084, low);
        shell.box(s * 1.374, 1.07, z + k * .735, .044, 2.04, .04, rubber);
        if (!low) {
          shell.side(s * 1.381, z + k * .027, z + k * .044, .09, 2.07, glint);
          shell.side(s * 1.376, c - .34, c + .34, .11, .21, gunmetal, nickel);
        }
      }
      cabin.flat(.054, s * .84, s * half, z - .72, z + .72, 0xdab168);
      shell.box(s * 1.393, 2.112, z, .042, .038, 1.6, gunmetal);
    }

    // Belt courses break at the door pockets. The red cars get a deep
    // cream waist, the bronze cars a dark continuous window surround.
    for (const z of [-10, -5, 0, 5, 10]) {
      const a = Math.max(-end, z - 1.76), b = Math.min(end, z + 1.76);
      const wide = z > -10 && z < 10;
      const l = a + .18, r = b - .18;
      shell.side(skin, a, b, .05, .88, red ? 0xb32038 : 0x828f9c, body);
      shell.side(s * 1.375, a, b, red ? .52 : copper ? .32 : .47, .8, red ? pin : belt);
      shell.side(s * 1.38, a, b, blue ? .42 : .72, blue ? .49 : .785, red ? body : pin);
      shell.side(skin, a, l, .88, 2.09, sash);
      shell.side(skin, r, b, .88, 2.09, sash);
      windowPane(shell, glass, side, l, r, .88, 2.09, red ? .22 : copper ? .14 : .09, low);
      shell.box(s * 1.36, .877, (a + b) / 2, .076, .035, r - l, nickel);
      if (wide) shell.box(s * 1.345, 1.48, z, .066, 1.13, .046, copper ? rubber : nickel);
      if (!low) {
        shell.side(s * 1.369, l + .045, r - .045, 1.82, 1.844, nickel);
        for (const y of [.27, .32, .37]) shell.side(s * 1.382, a, b, y, y + .013, red ? 0x9e283a : 0x768996);
      }
    }

    // Longitudinal benches with a shadowed plinth, rolled cushion, slanted
    // back and steel end partitions. Grab loops hang in the window plane.
    for (const z of [-5, 0, 5]) {
      const a = z - 1.52, b = z + 1.52;
      const pad = (u: number, v: number, w: number, y: number, tint: number, lip: number) =>
        cabin.quad([s * u, v, a], [s * u, v, b], [s * w, y, b], [s * w, y, a], tint, lip);
      pad(.91, .05, .91, .4, 0x4c545f, 0x222f3d);
      pad(.91, .4, .765, .425, 0x343744, seat);
      pad(.765, .425, .78, .52, seat, 0xccbbc0);
      pad(.78, .52, 1.16, .48, seat, 0x3f4253);
      pad(1.16, .48, 1.245, 1.03, 0x35394b, seat);
      pad(1.245, 1.03, 1.32, 1.05, seat, 0xd0bfac);
      for (const k of sides) {
        const at = z + k * 1.53;
        cabin.face(at, s * .77, s * 1.32, .14, 1.09, 0x9c9c96, 0xf6efde);
        shell.box(s * .75, 1.17, at, .037, 2.22, .037, nickel);
      }
      shell.box(s * .75, 2.055, z, .038, .038, 3.14, nickel);
      for (let i = -3; i <= 3; i++) {
        if (low && i % 2) continue;
        const at = z + .435 * i;
        cabin.side(s * .75, at - .017, at + .017, 1.84, 2.056, 0xb4a396);
        for (const k of sides) {
          const rim = at + k * .092;
          cabin.quad([s * .75, 1.717, rim], [s * .75, 1.717, rim - k * .029],
            [s * .75, 1.845, at - k * .013], [s * .75, 1.845, at + k * .013], 0xfff7e0);
        }
        cabin.side(s * .75, at - .092, at + .092, 1.7, 1.728, 0xfff7e0);
        if (!low && i < 3) {
          const seam = at + .217;
          cabin.quad([s * 1.155, .49, seam], [s * 1.155, .49, seam + .014],
            [s * 1.24, 1.03, seam + .014], [s * 1.24, 1.03, seam], 0x394254, seat);
        }
      }
    }

    const z = s * 4.6;
    shell.box(0, 2.8, z, 1.53, .24, 3.1, 0x84929f);
    shell.box(0, 2.93, z, 1.57, .045, 3.16, nickel);
    if (!low) for (let i = -5; i <= 5; i++) {
      shell.flat(2.956, -.65, .65, z + i * .24 - .074, z + i * .24 + .074, gunmetal);
    }
    const bogie = s * 6.58, axle = rail + wheel;
    shell.box(0, axle + .08, bogie, 1.82, .15, 2.73, rubber);
    shell.box(0, (axle - .01) / 2, bogie, .83, -axle - .12, 1.02, gunmetal);
    for (const k of sides) {
      shell.box(k * .94, axle + .04, bogie, .16, .17, 2.54, gunmetal);
      if (!low) for (const d of sides) {
        shell.box(k * 1.044, axle + .028, bogie + d * .97, .092, .16, .28, 0x727f87);
      }
    }
    shell.box(0, terminal ? -.35 : -.24, s * 2.19, 1.98, terminal ? .48 : .26, 3.76, gunmetal);
  }

  // Recessed rubber gangways and corrugations only between adjacent cars.
  // The positive-Z end is modelled once, then rotated for the other cab.
  for (const s of sides) {
    coupling.face(s * .44, -half, half, -.08, 2.36, gunmetal);
    coupling.side(s * .97, -.44, .44, .03, 2.36, rubber);
    if (!low) for (let i = -3; i <= 3; i++) {
      coupling.box(s * .998, 1.195, i * .11, .062, 2.33, .044, gunmetal);
    }
  }
  coupling.flat(2.36, -.97, .97, -.44, .44, gunmetal);
  coupling.box(0, -.12, 0, .4, .21, .88, rubber);

  // Sculpt the cheeks and brow around the sloped windscreen. Split cabs,
  // apron colours and lamp clusters are intentionally distinct by room.
  const flat = code === "TJ01", gold = code === "Y09";
  const width = flat ? 1.26 : red ? 1.06 : 1.16;
  const tip = 9.84, rake = flat ? .025 : blue ? .115 : .08;
  const front: Surface = (u, y, offset) => [u, y, tip - rake * (y - .9) + offset];
  const panel = (a: number, b: number, y: number, h: number, depth: number, tint: number, hi = tint) =>
    nose.quad(front(a, y, depth), front(b, y, depth), front(b, h, depth), front(a, h, depth), tint, hi);
  const apron = blue ? pin : gold ? belt : body;
  const mask = flat ? belt : red ? 0x971f34 : blue ? belt : rubber;
  for (const s of sides) {
    const cheek = (y: number, h: number, tint: number) =>
      nose.quad([s * half, y, end], front(s * width, y, 0), front(s * width, h, 0), [s * half, h, end], tint);
    cheek(-.08, .18, gunmetal);
    cheek(.18, .9, apron);
    cheek(.9, 2.36, mask);
    nose.quad([s * half, 2.36, end], front(s * width, 2.36, 0),
      [s * .99, 2.58, 9.64], [s * 1.03, 2.68, end], body);
  }
  nose.quad(front(-width, 2.36, 0), front(width, 2.36, 0), [.99, 2.58, 9.64], [-.99, 2.58, 9.64], body);
  nose.quad([-.99, 2.58, 9.64], [.99, 2.58, 9.64], [1.03, 2.68, end], [-1.03, 2.68, end], nickel);
  panel(-width, width, -.08, .18, 0, rubber, gunmetal);
  panel(-width, width, .18, .9, 0, apron);
  panel(-width, width, .9, 1.01, 0, mask);
  panel(-width, width, 2.16, 2.36, 0, mask, gunmetal);
  panel(-width, width, .31, copper ? .69 : .49, .008, red ? pin : belt);
  panel(-width, width, .48, .535, .013, pin);
  if (flat || gold) {
    panel(-.355, .355, .18, 1.01, .021, mask);
    windowPane(nose, windscreens, front, -.355, .355, 1.01, 2.16, .07, low);
  }
  for (const s of sides) {
    const split = flat || gold ? .355 : copper ? .14 : .032;
    windowPane(nose, windscreens, front, s < 0 ? -width : split, s < 0 ? -split : width,
      1.01, 2.16, red ? .23 : .1, low);
    if (!flat && !gold) panel(0, s * split, 1.01, 2.16, 0, mask);
    if (!low) {
      const u = .77 * s;
      nose.quad(front(u, 1.04, .033), front(u + .028, 1.04, .033),
        front(u - .23 * s + .028, 1.47, .033), front(u - .23 * s, 1.47, .033), rubber);
      panel(u - .23 * s, u - .23 * s + .028, 1.25, 1.79, .041, rubber);
    }
    const h = gold || copper ? 2.258 : .714;
    const center = s * (width - (blue ? .19 : .295));
    const span = blue ? .115 : red ? .15 : .226;
    panel(center - span - .04, center + span + .04, h - .096, h + .096, .019, rubber, gunmetal);
    for (const k of sides) {
      const a = center + k * .018, b = center + k * span;
      lights.quad(front(a, h - .048, .026), front(b, h - .048, .026),
        front(b, h + .048, .026), front(a, h + .048, .026), 0xadc9d4, lamp);
    }
    nose.box(s * .78, -.11, 9.6, .71, .28, .44, gunmetal);
  }
  // Dash and opaque compartment partition visible through the cab glass.
  nose.box(0, .885, 9.395, 2.37, .42, .62, gunmetal);
  nose.face(8.48, -half + .025, half - .025, .05, 2.32, rubber, 0x536376);
  lights.flat(2.29, -.83, .83, 8.78, 8.96, lamp);
  nose.box(0, -.155, 9.78, .32, .18, .48, rubber);
  nose.box(0, -.155, 10.04, .44, .23, .08, 0x5c6265);

  const root = new THREE.Group();
  root.name = "ikebukuro-stock-" + code;
  root.position.x = x;
  const finish = { side: THREE.DoubleSide, vertexColors: true } as const;
  const metal = low ? new THREE.MeshLambertMaterial(finish)
    : new THREE.MeshStandardMaterial({ ...finish, roughness: .39, metalness: .22 });
  const light = new THREE.MeshBasicMaterial({ ...finish, toneMapped: false });
  const tint = new THREE.MeshBasicMaterial({
    ...finish, transparent: true, opacity: .31, depthWrite: false, toneMapped: false,
  });
  tint.forceSinglePass = true;
  const tyre = new THREE.MeshLambertMaterial({ color: 0x505c66 });
  const centers = Array.from({ length: cars }, (_, i) => first - pitch * i);
  const sections = centers.map(z => new THREE.Matrix4().makeTranslation(0, 0, z));
  const ends = [sections[0]!, new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, centers[cars - 1]!)];
  const gaps = centers.slice(1).map(z => new THREE.Matrix4().makeTranslation(0, 0, z + pitch / 2));
  const wheels: THREE.Matrix4[] = [];
  for (const z of centers) for (const s of sides) for (const k of sides) for (const d of sides) {
    wheels.push(new THREE.Matrix4().makeRotationZ(Math.PI / 2)
      .setPosition(s * gauge, rail + wheel, z + k * 6.58 + d * .97));
  }
  function batch(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, transforms: THREE.Matrix4[]) {
    const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
    mesh.name = name;
    transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    root.add(mesh);
  }
  batch("stock-body", shell.geometry(), metal, sections);
  batch("stock-interior", cabin.geometry(), light, sections);
  batch("stock-windows", glass.geometry(), tint, sections);
  batch("stock-gangways", coupling.geometry(), metal, gaps);
  batch("stock-cabs", nose.geometry(), metal, ends);
  batch("stock-lamps", lights.geometry(), light, ends);
  batch("stock-windscreens", windscreens.geometry(), tint, ends);
  batch("stock-wheels", new THREE.CylinderGeometry(wheel, wheel, .13, low ? 8 : 16), tyre, wheels);

  const materials = new Set<THREE.Material>([metal, light, tint, tyre]);
  return {
    root,
    dispose() {
      root.removeFromParent();
      for (const mesh of root.children) {
        if (mesh instanceof THREE.InstancedMesh) {
          mesh.geometry.dispose();
          mesh.dispose();
        }
      }
      root.clear();
      for (const material of materials) material.dispose();
      materials.clear();
    },
  };
}
