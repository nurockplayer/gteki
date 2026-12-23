// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { metroScale, railCentre } from "./ikebukuroMetroScale.ts";

// Illustrative finishes sampled from the five rooms. Local coordinates only.
// A single static, closed consist per room. Both cabs have the same neutral lamps.
const stock = {
  M25:  { x: -5.8, ...metroScale.M25, body: 0xed3442, belt: 0xed3442, pin: 0xfff4da, sash: 0xc62439, seat: 0xbd4761, lamp: 0xffedd0 },
  Y09:  { x:  5.8, ...metroScale.Y09, body: 0xd4d3c7, belt: 0xc1a470, pin: 0x344d48, sash: 0xdedbcf, seat: 0x528576, lamp: 0xfff2d9 },
  F09:  { x: -5.8, ...metroScale.F09, body: 0xafb9bf, belt: 0xa35832, pin: 0xf7c47a, sash: 0x303b49, seat: 0xbd7049, lamp: 0xffe9cc },
  TJ01: { x: -2, first: -15, cars: 8, body: 0xe3e4de, belt: 0x25487e, pin: 0x72c6e8, sash: 0xe3e4de, seat: 0x4168a1, lamp: 0xfff3d9 },
  SI01: { x: -6, first: -15, cars: 8, body: 0xe8edf0, belt: 0x006aac, pin: 0xfac535, sash: 0x006aac, seat: 0x18879e, lamp: 0xecfcff },
};

// Five hand-shaped noses, all drawn on the end of a 20 m car: half width of the
// front, tip, plan bow, windscreen rake, chin tuck and the edge of the middle bay.
const cabs = {
  M25:  { width: 1.1,  tip: 9.99,  bow: .3,  rake: .07, chin: .1,  split: .4 },
  Y09:  { width: 1.17, tip: 9.88,  bow: .12, rake: .08, chin: .05, split: .36 },
  F09:  { width: 1.17, tip: 9.93,  bow: .2,  rake: .1,  chin: .06, split: .12 },
  TJ01: { width: 1.27, tip: 9.83,  bow: .03, rake: .02, chin: 0,   split: .36 },
  SI01: { width: 1.14, tip: 10.08, bow: .32, rake: .11, chin: .16, split: .46 },
};

type Code = keyof typeof stock;
type Point = [number, number, number];
type Surface = (u: number, y: number, offset: number) => Point;
const sides = [-1, 1] as const;
const rubber = 0x17222d, gunmetal = 0x354454, nickel = 0xb1bec7, glint = 0xe8f2f3;
const half = 1.37, cabEnd = 9.56;

// Bake a single car in metres, with separate finishes for the shell, interior
// and glazing. Each quad has a two-stop linear colour ramp. Shallow folds share
// a blended normal, so rolled roofs and bowed noses read as curves.
class Panels {
  positions: number[] = [];
  colors: number[] = [];
  indices: number[] = [];
  faces: { normal: THREE.Vector3; corners: string[] }[] = [];
  // Set when everyone sees this part from one height. A closed box then needs
  // no lid above that height and no underside below it.
  eye: number | undefined;

  quad(a: Point, b: Point, c: Point, d: Point, bottom: number, top = bottom) {
    const i = this.positions.length / 3;
    this.positions.push(...a, ...b, ...c, ...d);
    const lo = new THREE.Color(bottom), hi = new THREE.Color(top);
    this.colors.push(lo.r, lo.g, lo.b, lo.r, lo.g, lo.b, hi.r, hi.g, hi.b, hi.r, hi.g, hi.b);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    const normal = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])
      .cross(new THREE.Vector3(d[0] - b[0], d[1] - b[1], d[2] - b[2])).normalize();
    this.faces.push({ normal, corners: [a, b, c, d].map(v => v.map(n => Math.round(n * 1e4)).join()) });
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
    if (this.eye === undefined || b > this.eye) this.flat(b, l, r, f, k, color);
    if (this.eye === undefined || t < this.eye) this.flat(t, l, r, f, k, color);
  }

  // A strip standing proud of the bodyside. Its hidden faces are left out.
  trim(s: number, inner: number, outer: number, a: number, b: number, y: number, h: number, color: number, upright = false) {
    this.side(s * outer, a, b, y, h, color);
    if (upright) for (const at of [a, b]) this.face(at, s * inner, s * outer, y, h, color);
    else for (const at of [y, h]) this.flat(at, s * inner, s * outer, a, b, color);
  }

  geometry() {
    const around = new Map<string, THREE.Vector3[]>();
    for (const { normal, corners } of this.faces) for (const key of corners) {
      const list = around.get(key);
      if (list) list.push(normal);
      else around.set(key, [normal]);
    }
    const normals: number[] = [];
    for (const { normal, corners } of this.faces) for (const key of corners) {
      const sum = new THREE.Vector3();
      for (const other of around.get(key) ?? []) {
        const fold = normal.dot(other); // mirrored quads wind the other way
        if (Math.abs(fold) > .82) sum.addScaledVector(other, Math.sign(fold));
      }
      sum.normalize();
      normals.push(sum.x, sum.y, sum.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    return g;
  }
}

// The glazing spans a real opening with recessed jambs and rounded gasket
// corners. The two sides of the car and all the furniture have separate depth.
function windowPane(shell: Panels, glass: Panels, p: Surface, a: number, b: number,
  bottom: number, top: number, radius: number, low: boolean, depth = .035) {
  const l = a + .045, r = b - .045, sill = bottom + .05, head = top - .05;
  for (const [x, y, u, v] of [
    [a, bottom, b, bottom], [b, bottom, b, top], [b, top, a, top], [a, top, a, bottom],
  ] as const) {
    const inset = (i: number, j: number) => p(i === a ? l : r, j === bottom ? sill : head, -depth);
    shell.quad(p(x, y, 0), p(u, v, 0), inset(u, v), inset(x, y), gunmetal, rubber);
  }
  glass.quad(p(l, sill, -depth), p(r, sill, -depth), p(r, head, -depth), p(l, head, -depth), 0x295368, 0x8ac5d8);
  for (const sx of sides) for (const sy of sides) {
    const x = sx < 0 ? l : r, y = sy < 0 ? sill : head;
    const at = (i: number, j: number) => p(x - sx * radius * i, y - sy * radius * j, .001 - depth);
    shell.quad(at(0, 0), at(1, 0), at(.293, .293), at(0, 1), rubber);
  }
  if (!low) {
    const s = Math.min(.14, (r - l) / 5);
    const d = .003 - depth;
    glass.quad(p(l + s, head - .15, d), p(r - s, head - .12, d),
      p(r - s, head - .096, d), p(l + s, head - .116, d), 0xeafcff);
  }
}

export function buildPlatformStock(code: Code, low: boolean) {
  const { x, first, cars, body, belt, pin, sash, seat, lamp } = stock[code];
  const terminal = code === "TJ01" || code === "SI01";
  // Both terminals keep the 20 m car with four doors a side.
  const { pitch, doors } = metroScale[terminal ? "F09" : code];
  const end = pitch / 2 - .44, truck = end - 2.98;
  const red = code === "M25", copper = code === "F09", blue = code === "SI01";
  const rail = terminal ? -.9925 : -.5835, tread = terminal ? .534 : railCentre(code);
  const wheel = terminal ? .34 : .21;
  const shell = new Panels(), cabin = new Panels(), glass = new Panels();
  const nose = new Panels(), lights = new Panels(), windscreens = new Panels(), coupling = new Panels();
  // Ten cars stay within the budget of eight. Nobody can leave the island, so that
  // train does without most of what faces away from it: the outer trim and running
  // gear on its tunnel side, the blind cap of each wheel and the unseen lids above.
  const lean = cars > 8, tunnel = Math.sign(x);
  if (lean) shell.eye = nose.eye = coupling.eye = 1.58;

  // Low skirt, warm floor, doorway thresholds and rolled roof shoulders.
  shell.box(0, -.022, 0, 2.69, .134, end * 2, gunmetal);
  cabin.flat(.05, -half, half, -end, end, 0x908b88);
  cabin.flat(2.32, -half, half, -end, end, 0xebe6db);
  shell.flat(2.68, -1.03, 1.03, -end, end, 0x919fa9);
  for (const s of sides) {
    const skin = s * half, outer = !lean || s !== tunnel;
    shell.quad([-half, 2.36, s * end], [half, 2.36, s * end], [1.34, 2.49, s * end], [-1.34, 2.49, s * end], nickel);
    shell.quad([-1.34, 2.49, s * end], [1.34, 2.49, s * end], [1.25, 2.6, s * end], [-1.25, 2.6, s * end], nickel);
    shell.quad([-1.25, 2.6, s * end], [1.25, 2.6, s * end], [1.03, 2.68, s * end], [-1.03, 2.68, s * end], nickel);
    const side: Surface = (z, y, offset) => [skin + s * offset, y, z];
    const roll = (a: number, b: number, c: number, d: number, color: number) =>
      shell.quad([s * a, b, -end], [s * a, b, end], [s * c, d, end], [s * c, d, -end], color);
    roll(half, 2.36, 1.34, 2.49, red ? body : nickel);
    roll(1.34, 2.49, 1.25, 2.6, red ? body : 0xd0d8dc);
    roll(1.25, 2.6, 1.03, 2.68, 0xa3b0ba);
    if (outer) shell.side(skin, -end, end, -.08, .05, gunmetal, nickel);
    shell.side(skin, -end, end, 2.09, 2.36, body, red ? 0xff6b63 : glint);
    if (outer) {
      shell.side(s * 1.376, -end, end, 2.21, 2.33, red ? pin : belt);
      shell.trim(s, 1.36, 1.404, -end, end, 2.349, 2.387, nickel);
    }
    cabin.flat(2.303, s * .64, s * .9, -end, end, lamp);
    cabin.side(s * 1.3, -end, end, 2.09, 2.32, 0xb6babc, 0xf4ead5);
    if (!low) {
      if (outer) shell.trim(s, .888, .933, .11 - end, end - .11, 2.68, 2.712, nickel);
      cabin.flat(2.055, s * 1.02, s * 1.35, 1.56 - end, end - 1.56, 0xbecacd);
      shell.box(s * 1.017, 2.052, 0, .03, .044, 2 * end - 3.12, glint);
    }

    // Leaves sit 22 mm inside the skin, between proud posts and a drip rail.
    const inset = half - .022;
    const door: Surface = (z, y, offset) => [s * (inset + offset), y, z];
    // Shut double doors on even centres down the whole train, 6 m apart on M25
    // and 5 m elsewhere. On the islands each pair lands behind a glazed opening.
    for (const z of doors) {
      const leaf = blue ? pin : red ? 0xd42638 : copper ? 0x9aa6ae : 0xc2cbd1;
      shell.side(s * inset, z - .74, z + .74, .05, .76, leaf, blue ? 0xffdf77 : red ? body : glint);
      shell.side(s * inset, z - .74, z + .74, 1.97, 2.09, leaf);
      if (outer) {
        shell.side(s * 1.356, z - .018, z + .018, .05, 2.09, rubber);
        shell.trim(s, 1.324, 1.408, z - .74, z + .74, .048, .084, nickel);
      }
      for (const k of sides) {
        const c = z + k * .37;
        shell.side(s * inset, c - .37, c - .265, .76, 1.97, leaf);
        shell.side(s * inset, c + .265, c + .37, .76, 1.97, leaf);
        windowPane(shell, glass, door, c - .265, c + .265, .76, 1.97, red ? .19 : .084, low);
        shell.trim(s, 1.34, 1.396, z + k * .735 - .02, z + k * .735 + .02, .05, 2.09, rubber, true);
        if (!low && outer) {
          shell.side(s * 1.359, z + k * .027, z + k * .044, .09, 2.07, glint);
          shell.side(s * 1.354, c - .34, c + .34, .11, .21, gunmetal, nickel);
        }
      }
      cabin.flat(.054, s * .84, s * half, z - .72, z + .72, 0xdab168);
      shell.trim(s, 1.34, 1.414, z - .8, z + .8, 2.088, 2.131, gunmetal);
      // A blank, unlit screen over each door and a slim pole in the vestibule.
      cabin.side(s * 1.288, z - .3, z + .3, 2.115, 2.275, 0x1d2b38, 0x41586a);
      if (!low) for (const k of sides) {
        cabin.face(z + k * .018, s * .3 - .018, s * .3 + .018, .05, 2.32, 0x8b979d, glint);
        cabin.side(s * .3 + k * .018, z - .018, z + .018, .05, 2.32, 0x747f86, nickel);
      }
    }

    // Belt courses break at the door pockets. The red cars get a deep
    // cream waist, the bronze cars a dark continuous window surround.
    for (let bay = 0; bay <= doors.length; bay++) {
      const a = bay ? doors[bay - 1]! + .74 : -end, b = bay < doors.length ? doors[bay]! - .74 : end;
      const wide = bay > 0 && bay < doors.length, z = (a + b) / 2;
      // Either end window fills the crew door of a cab, however long its bay is.
      const l = bay < doors.length ? a + .18 : end - 1.14, r = bay ? b - .18 : 1.14 - end;
      shell.side(skin, a, b, .05, .88, red ? 0xb32038 : 0x828f9c, body);
      if (outer) shell.side(s * 1.375, a, b, red ? .52 : copper ? .32 : .47, .8, red ? pin : belt);
      if (red) {
        // A two-period ribbon runs through the cream waist of each red bay.
        const steps = low ? 8 : 16;
        const wave = (i: number, y: number): Point =>
          [s * 1.381, .66 + .06 * Math.sin(i / steps * Math.PI * 4) + y, a + (b - a) * i / steps];
        for (let i = 0; i < steps; i++) {
          shell.quad(wave(i, -.018), wave(i + 1, -.018), wave(i + 1, .018), wave(i, .018), sash);
        }
      } else if (outer) shell.side(s * 1.38, a, b, blue ? .42 : .72, blue ? .49 : .785, pin);
      shell.side(skin, a, l, .88, 2.09, sash);
      shell.side(skin, r, b, .88, 2.09, sash);
      windowPane(shell, glass, side, l, r, .88, 2.09, red ? .22 : copper ? .14 : .09, low);
      if (outer) shell.trim(s, 1.322, 1.398, l, r, .86, .895, nickel);
      if (wide) shell.box(s * 1.345, 1.48, z, .066, 1.13, .046, copper ? rubber : nickel);
      if (!low) {
        shell.side(s * 1.369, l + .045, r - .045, 1.82, 1.844, nickel);
        // Pressed ribs on the bare-metal cars, fine seams on the painted ones.
        if (outer) for (const y of [.12, .19, .26]) {
          if (red || blue) shell.side(s * 1.38, a, b, y, y + .011, red ? 0x8d2034 : 0x9fb0ba);
          else {
            shell.quad([skin, y, a], [skin, y, b], [s * 1.388, y + .024, b], [s * 1.388, y + .024, a], 0x667481, glint);
            shell.quad([s * 1.388, y + .024, a], [s * 1.388, y + .024, b], [skin, y + .048, b], [skin, y + .048, a], glint, nickel);
          }
        }
      }
    }

    // Longitudinal benches with a shadowed plinth, rolled cushion, slanted
    // back and steel end partitions. Grab loops hang in the window plane.
    for (let bay = 1; bay < doors.length; bay++) {
      const z = (doors[bay - 1]! + doors[bay]!) / 2, bench = (doors[bay]! - doors[bay - 1]!) / 2 - .98;
      const a = z - bench, b = z + bench, loops = Math.floor(bench / .435);
      const pad = (u: number, v: number, w: number, y: number, tint: number, lip: number) =>
        cabin.quad([s * u, v, a], [s * u, v, b], [s * w, y, b], [s * w, y, a], tint, lip);
      pad(.91, .05, .91, .4, 0x4c545f, 0x222f3d);
      pad(.91, .4, .765, .425, 0x343744, seat);
      pad(.765, .425, .78, .52, seat, 0xccbbc0);
      pad(.78, .52, 1.16, .48, seat, 0x3f4253);
      pad(1.16, .48, 1.245, 1.03, 0x35394b, seat);
      pad(1.245, 1.03, 1.32, 1.05, seat, 0xd0bfac);
      for (const k of sides) {
        const at = z + k * (bench + .01);
        cabin.face(at, s * .77, s * 1.32, .14, 1.09, 0x9c9c96, 0xf6efde);
        shell.box(s * .75, 1.17, at, .037, 2.22, .037, nickel);
      }
      shell.box(s * .75, 2.055, z, .038, .038, 2 * bench + .1, nickel);
      for (let i = -loops; i <= loops; i++) {
        if (low && i % 2) continue;
        const at = z + .435 * i;
        cabin.side(s * .75, at - .017, at + .017, 1.84, 2.056, 0xb4a396);
        for (const k of sides) {
          const rim = at + k * .092;
          cabin.quad([s * .75, 1.717, rim], [s * .75, 1.717, rim - k * .029],
            [s * .75, 1.845, at - k * .013], [s * .75, 1.845, at + k * .013], 0xfff7e0);
        }
        cabin.side(s * .75, at - .092, at + .092, 1.7, 1.728, 0xfff7e0);
        if (!low && i < loops) {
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
    const bogie = s * truck, axle = rail + wheel;
    shell.box(0, axle + .08, bogie, 1.82, .15, 2.73, rubber);
    shell.box(0, (axle - .01) / 2, bogie, .83, -axle - .12, 1.02, gunmetal);
    for (const k of sides) {
      if (lean && k === tunnel) continue;
      // Side frame cranked down between the axles.
      for (const [a, b, y, h] of [[-1.27, -.55, .07, -.05], [-.55, .55, -.05, -.05], [.55, 1.27, -.05, .07]] as const) {
        const at = (x: number, y: number, z: number): Point => [k * x, axle + y, bogie + z];
        shell.quad(at(1.02, y - .08, a), at(1.02, h - .08, b), at(1.02, h + .08, b), at(1.02, y + .08, a), gunmetal, 0x687782);
        shell.quad(at(1.02, y + .08, a), at(1.02, h + .08, b), at(.84, h + .08, b), at(.84, y + .08, a), 0x687782);
      }
      if (terminal && !low) {
        // Air spring over the crank, and access covers on the equipment case.
        shell.box(k * .93, axle + .3, bogie, .17, .53, .4, rubber);
        for (const d of [-1.2, 0, 1.2]) {
          shell.side(k * .996, s * 2.19 + d - .52, s * 2.19 + d + .52, -.54, -.17, 0x566673, 0x7b8993);
        }
      }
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

  // Bow every cab in plan, rake its glass and tuck its chin. All five share
  // three bays across the front; their relief and lamps are cut by hand below.
  const flat = code === "TJ01", gold = code === "Y09", gangway = flat || gold;
  const { width, tip, bow, rake, chin, split } = cabs[code];
  const bays = [[-width, -split], [-split, split], [split, width]] as const;
  const front: Surface = (u, y, offset) => {
    const rise = y - .9;
    return [u, y, tip - bow * (u / width) ** 2 - (rise > 0 ? rake * rise : chin * rise * rise) + offset];
  };
  const panel = (a: number, b: number, y: number, h: number, depth: number, tint: number, hi = tint) =>
    nose.quad(front(a, y, depth), front(b, y, depth), front(b, h, depth), front(a, h, depth), tint, hi);
  const band = (y: number, h: number, depth: number, tint: number, hi = tint) => {
    for (const [a, b] of bays) panel(a, b, y, h, depth, tint, hi);
  };
  // A folded moulding across the front that dies into the corner of the body.
  const ridge = (y: number, mid: number, h: number, proud: number, tint: number, hi = tint) => {
    for (const [a, b] of bays) {
      nose.quad(front(a, y, 0), front(b, y, 0), front(b, mid, proud), front(a, mid, proud), tint, hi);
      nose.quad(front(a, mid, proud), front(b, mid, proud), front(b, h, 0), front(a, h, 0), hi);
    }
    for (const s of sides) {
      const e = s * width, x = s * (half + .004);
      nose.quad([x, y, cabEnd], front(e, y, 0), front(e, mid, proud), [x, mid, cabEnd], tint, hi);
      nose.quad([x, mid, cabEnd], front(e, mid, proud), front(e, h, 0), [x, h, cabEnd], hi);
    }
  };
  const post = (u: number, w: number, y: number, h: number, proud: number, tint: number, hi = tint) => {
    panel(u - w / 2, u + w / 2, y, h, proud, tint, hi);
    for (const e of [u - w / 2, u + w / 2]) {
      nose.quad(front(e, y, -.02), front(e, y, proud), front(e, h, proud), front(e, h, -.02), tint);
    }
  };
  // Colour rising from the centre line to both corners, bent at each bay.
  const sweep = (y: number, to: number, h: number, depth: number, tint: number) => {
    const at = (u: number) => y + (to - y) * Math.abs(u) / width;
    for (const s of sides) for (const [a, b] of [[0, split], [split, width]] as const) {
      nose.quad(front(s * a, at(a), depth), front(s * b, at(b), depth),
        front(s * b, at(b) + h, depth), front(s * a, at(a) + h, depth), tint);
    }
  };
  // Lamps have a dark case with real top and bottom edges, then a proud lens.
  const slit = (u: number, y: number, v: number, w: number, t: number) => {
    const e = Math.sign(v - u) * .03, k = t + .03;
    nose.quad(front(u - e, y - k, .035), front(v + e, w - k, .035),
      front(v + e, w + k, .035), front(u - e, y + k, .035), rubber, gunmetal);
    for (const j of [-k, k]) {
      nose.quad(front(u - e, y + j, 0), front(v + e, w + j, 0), front(v + e, w + j, .035), front(u - e, y + j, .035), nickel);
    }
    lights.quad(front(u, y - t, .047), front(v, w - t, .047), front(v, w + t, .047), front(u, y + t, .047), 0xadc9d4, lamp);
  };
  const drum = (into: Panels, u: number, y: number, radius: number, proud: number, rim: number, tint: number) => {
    const steps = low ? 8 : 16;
    const at = (i: number, depth: number) => {
      const t = i / steps * Math.PI * 2;
      return front(u + radius * Math.cos(t), y + radius * Math.sin(t), depth);
    };
    for (let i = 0; i < steps; i++) nose.quad(at(i, 0), at(i + 1, 0), at(i + 1, proud), at(i, proud), rim);
    for (let i = 0; i < steps; i += 2) {
      into.quad(front(u, y, proud), at(i, proud), at(i + 1, proud), at(i + 2, proud), tint);
    }
  };

  const apron = blue ? pin : gold ? belt : body;
  const mask = flat ? belt : red ? 0x971f34 : blue ? belt : rubber;
  band(-.08, .18, 0, rubber, gunmetal);
  band(.18, .5, 0, apron);
  band(.5, .9, 0, apron);
  band(.9, 1.01, 0, mask);
  band(2.16, 2.36, 0, mask, red ? body : gunmetal);
  const brow = (u: number): Point => [u * .94, 2.57, cabEnd + (front(u, 2.36, 0)[2] - cabEnd) * .62];
  const crown = (u: number): Point => [u * 1.03 / width, 2.68, cabEnd];
  const plough = (u: number) => front(u * .92, terminal ? -.34 : -.2, -.12);
  for (const [a, b] of bays) {
    nose.quad(front(a, 2.36, 0), front(b, 2.36, 0), brow(b), brow(a), body);
    nose.quad(brow(a), brow(b), crown(b), crown(a), body, nickel);
    nose.quad(plough(a), plough(b), front(b, -.08, 0), front(a, -.08, 0), rubber, gunmetal);
  }
  for (const s of sides) {
    const e = s * width;
    for (const [y, h, tint] of [[-.08, .18, gunmetal], [.18, .5, apron], [.5, .9, apron], [.9, 2.36, mask]] as const) {
      nose.quad([s * half, y, cabEnd], front(e, y, 0), front(e, h, 0), [s * half, h, cabEnd], tint);
    }
    nose.quad([s * half, 2.36, cabEnd], front(e, 2.36, 0), brow(e), crown(e), body);
  }

  // Glass sits 75 mm behind the surround, above a continuous sill moulding.
  for (const [a, b] of bays) {
    if (copper && a === -split) panel(a, b, 1.01, 2.16, 0, mask);
    else windowPane(nose, windscreens, front, a, b, 1.01, 2.16, red ? .2 : gangway && a === -split ? .07 : .11, low, .075);
  }
  ridge(.9, .955, 1.01, .04, red ? pin : blue ? belt : gunmetal, red ? pin : nickel);
  if (red) {
    // Round-eyed and soft: cream waist, two sizes of lamp, slim bright pillars.
    ridge(.52, .66, .8, .03, pin);
    for (const s of sides) {
      post(s * split, .045, 1.03, 2.14, .012, nickel);
      drum(nose, s * .78, .7, .158, .07, nickel, rubber);
      drum(lights, s * .78, .7, .115, .09, nickel, lamp);
      drum(nose, s * .5, .7, .085, .055, nickel, rubber);
      drum(lights, s * .5, .7, .055, .07, nickel, lamp);
    }
  } else if (blue) {
    // The longest nose: blue wings lift across the yellow chin to slim lamps.
    sweep(.24, .56, .12, .012, belt);
    sweep(.385, .705, .025, .014, glint);
    for (const s of sides) {
      post(s * split, .05, 1.03, 2.14, .012, rubber);
      slit(s * .5, .8, s * 1.08, .86, .03);
    }
  } else if (copper) {
    // Black visor, a central spine and a layered bronze chevron.
    ridge(2.17, 2.2, 2.34, .07, rubber, gunmetal);
    post(0, .1, 1.01, 2.16, .05, belt, pin);
    sweep(.3, .56, .13, .02, belt);
    sweep(.24, .5, .03, .02, pin);
    for (const s of sides) slit(s * .52, .66, s * 1.08, .8, .045);
  } else {
    // End doors stand off the face with a framed leaf, hinges and handrails.
    ridge(2.17, 2.2, 2.34, .055, mask, gunmetal);
    if (flat) {
      ridge(.47, .635, .8, .025, belt);
      band(.72, .785, .028, pin);
      for (const y of [-.02, .045, .11]) ridge(y, y + .025, y + .05, .05, gunmetal, nickel);
    } else {
      ridge(.42, .45, .48, .025, pin);
      ridge(.2, .23, .26, .025, 0xf0ddba);
    }
    panel(-split, split, .18, .9, .045, flat ? body : 0xe5dcc8, glint);
    post(0, .5, .3, .78, .058, flat ? 0xc5ced1 : 0xd4c3a2);
    for (const s of sides) {
      for (const [y, h] of [[.18, .9], [.9, 2.17]] as const) post(s * split, .06, y, h, .075, flat ? nickel : pin);
      if (flat) {
        slit(s * .62, .69, s * .84, .69, .075);
        slit(s * .93, .69, s * 1.16, .69, .075);
      } else for (const y of [.62, .77]) slit(s * .83, y, s * 1.09, y, .035);
      if (!low) {
        post(s * .45, .022, .22, .86, .085, glint);
        for (const y of [.34, .72, 1.3, 1.84]) post(s * (split - .055), .05, y, y + .07, .07, gunmetal);
      }
    }
  }
  for (const s of sides) if (!low) {
    // Folded wipers and the grab bars on either side of the crew door.
    const u = .77 * s, v = u - .23 * s;
    nose.quad(front(u, 1.04, .043), front(u + .028, 1.04, .043), front(v + .028, 1.47, .02), front(v, 1.47, .02), rubber);
    panel(v, v + .028, 1.25, 1.79, .022, rubber);
    for (const z of [8.34, 9.47]) nose.trim(s, 1.37, 1.406, z - .014, z + .014, .92, 1.76, glint, true);
    for (const z of [8.39, 9.42]) nose.side(s * 1.39, z - .006, z + .006, .1, 2.06, rubber);
  }
  // Cab fittings show through the screens: desk, hood, seat and a shut door
  // in the compartment bulkhead with its dim, blank window.
  nose.box(0, .84, 9.2, 2.1, .4, .5, gunmetal);
  nose.box(.55, 1.09, 9.3, .72, .1, .26, rubber);
  nose.box(-.32, 1.1, 9.24, .1, .12, .1, nickel);
  nose.box(.55, .98, 8.74, .47, .68, .11, seat);
  nose.box(.55, 1.4, 8.74, .27, .16, .09, seat);
  nose.face(8.48, -half + .025, half - .025, .05, 2.32, rubber, 0x536376);
  nose.face(8.488, -.75, -.05, .05, 2.02, 0x5d6a73, 0x87949b);
  lights.face(8.496, -.6, -.2, 1.16, 1.84, 0x6b6b61, 0xb0a88f);
  lights.flat(2.29, -.83, .83, 8.78, 8.96, lamp);
  // Shank, coupler head with a stepped face, and capped side connections.
  nose.box(0, -.155, tip - .02, .3, .17, .5, rubber);
  nose.box(0, -.155, tip + .25, .4, .25, .1, 0x5c6265);
  if (!low) {
    nose.box(.09, -.155, tip + .31, .13, .15, .03, nickel);
    nose.face(tip + .302, -.15, -.03, -.22, -.09, rubber);
    for (const s of sides) nose.box(s * .36, -.13, tip + .02, .08, .12, .16, 0x727f87);
  }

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
  const ends = [new THREE.Matrix4().makeTranslation(0, 0, first + end - cabEnd),
    new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, centers[cars - 1]! - end + cabEnd)];
  const gaps = centers.slice(1).map(z => new THREE.Matrix4().makeTranslation(0, 0, z + pitch / 2));
  const wheels: THREE.Matrix4[] = [];
  for (const z of centers) for (const s of sides) for (const k of sides) for (const d of sides) {
    wheels.push(new THREE.Matrix4().makeRotationZ(Math.PI / 2)
      .setPosition(s * tread, rail + wheel, z + k * truck + d * .97));
  }
  const steps = low ? 8 : 16, disc = new THREE.CylinderGeometry(wheel, wheel, .13, steps);
  // The index lists the tread, the cap turned to -X and then the one turned to +X.
  if (lean) disc.setIndex(Array.from(disc.index!.array).slice(0, 9 * steps));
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
  batch("stock-wheels", disc, tyre, wheels);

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
