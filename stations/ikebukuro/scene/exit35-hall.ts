// SPDX-License-Identifier: Apache-2.0
// Exit 35 from the B1 bend to stair017. JR East JRE Media IMG_1505, viewed 2026-12-29 JST.
// The lining follows the B1 shell, including the doorway recess. Finishes and art are illustrative.
import type * as THREE from "three";
import { exit35Enu, paintExit35Tile } from "./exit35-finish.ts";
import { X35_LOWER } from "./exit35-rails.ts";

type Point = readonly [along: number, across: number, aboveFloor: number];
type Rect = readonly [x: number, y: number, w: number, h: number];

// Landscape edition of the passage's City Lights poster, the yellow number plate and ribbed steel.
// Keep a white patch at bottom right for the untextured portions of this same draw.
function hallSheet() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 512, 256);
  const sky = g.createLinearGradient(0, 0, 0, 240);
  sky.addColorStop(0, "#263577");
  sky.addColorStop(.4, "#9463ac");
  sky.addColorStop(.72, "#ff9777");
  sky.addColorStop(1, "#ffde8a");
  g.fillStyle = sky;
  g.fillRect(0, 0, 384, 240);
  g.fillStyle = "#ffedab";
  g.beginPath();
  g.arc(285, 130, 62, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 24; i++) {
    const y = i === 17 ? 93 : 136 + (i * 31) % 54;
    g.fillStyle = i % 3 ? "#27345c" : "#414278";
    g.fillRect(i * 16, y, 16, 240 - y);
    for (let j = y + 5; j < 210; j += 8) {
      g.fillStyle = (j + i) % 3 ? "#ffcf78" : "#93cfe5";
      g.fillRect(i * 16 + 3, j, 4, 3);
      g.fillRect(i * 16 + 10, j, 3, 3);
    }
  }
  g.fillStyle = "#fff9dc";
  g.font = "bold 42px sans-serif";
  g.fillText("まちの灯り展", 18, 60);
  g.font = "bold 20px sans-serif";
  g.fillText("C I T Y   L I G H T S", 22, 88);
  g.fillRect(0, 216, 384, 24);
  g.fillStyle = "#202648";
  g.font = "bold 15px sans-serif";
  g.fillText("池袋    I K E B U K U R O", 186, 233);

  g.fillStyle = "#ffcf25";
  g.fillRect(392, 0, 120, 64);
  g.fillStyle = "#181a20";
  g.font = "bold 19px sans-serif";
  g.fillText("出口", 397, 29);
  g.font = "bold 16px sans-serif";
  g.fillText("Exit", 399, 48);
  g.font = "bold 54px sans-serif";
  g.fillText("35", 437, 52);
  const sheen = g.createLinearGradient(392, 80, 512, 80);
  for (const [p, ink] of [[0, "#262b32"], [.38, "#777f89"], [.56, "#bccbdc"], [1, "#373c43"]] as const)
    sheen.addColorStop(p, ink);
  g.fillStyle = sheen;
  g.fillRect(392, 80, 120, 120);
  g.fillStyle = "#11192391";
  for (let x = 392; x < 512; x += 3) g.fillRect(x, 80, 1, 120);
  return canvas;
}

export function buildExit35Hall(T: typeof THREE, low: boolean,
  toRenderer: (x: number, y: number, z: number) => THREE.Vector3) {
  const batch = () => ({ positions: [] as number[], colors: [] as number[], uv: [] as number[] });
  const tile = batch(), trim = batch(), color = new T.Color();
  const white: Rect = [456, 228, 0, 0];
  // Corners go bottom left to top left around the face. Signed extents flip the texture on the return.
  function face(a: Point, b: Point, c: Point, d: Point, tint: number | readonly number[],
    [u, v, w, h]: Rect = white, out = trim) {
    const corners = [a, b, c, d];
    const points = corners.map(([s, x, y]) => toRenderer(...exit35Enu(s, x, X35_LOWER.floor + y)));
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = points[i]!;
      out.positions.push(p.x, p.y, p.z);
      color.setHex(typeof tint === "number" ? tint : tint[i]!);
      out.colors.push(color.r, color.g, color.b);
      const [s, , y] = corners[i]!;
      if (out === tile) out.uv.push(s / .145, y / .09);
      else out.uv.push((u + (i === 1 || i === 2 ? w : 0)) / 512, 1 - (v + (i < 2 ? h : 0)) / 256);
    }
  }
  const side = (s: number, e: number, x: number, y: number, z: number, ink: number, image?: Rect) =>
    face([s,x,y], [e,x,y], [e,x,z], [s,x,z], ink, image);
  const end = (s: number, l: number, r: number, y: number, z: number, ink: number | readonly number[], image?: Rect) =>
    face([s,l,y], [s,r,y], [s,r,z], [s,l,z], ink, image);
  const flat = (s: number, e: number, l: number, r: number, y: number, ink: number, image?: Rect) =>
    face([s,l,y], [s,r,y], [e,r,y], [e,l,y], ink, image);

  // The parallel walls change direction independently at the bend. Leave the right reveal open.
  // Vertical bands bake the dark foot, poster-height wash and cool daylight at the landing into the tile.
  for (const hand of [1, -1]) {
    const bend = hand > 0 ? 15.315 : 15.612;
    const wall = (s: number) => (hand > 0 ? .937 : -3.501) - hand * .005
      + (s - bend) * (s > bend ? .134 : .00042);
    const runs = [5.16, 7.31, 9.77, 11.4, 13, 14.5, bend, 16.784, 17.706, 19.5, 21, 22.25];
    const levels = (s: number) => {
      const foot = Math.max(0, Math.min(2.2, (9.41 - s) * .514));
      const top = Math.min(4.38, 2.58 + Math.max(0, 9.77 - s) * .473, s > bend ? 2.545 : 4.38);
      return [Math.max(0, foot - .22), foot + .15, foot + .44, (foot + top) / 2, top - .22, top - .055, top];
    };
    const shade = (s: number) => s < 8
      ? [0x434957, 0x8992aa, 0xb5c4e2, 0xe1ecff, 0xf1f8ff, 0xb3bad0, 0x616470]
      : [0x433d38, 0xa09891, 0xc9c4bc, 0xf7efe5, 0xfff8eb, 0xd3ccbd, 0x716f66];
    for (let n = 1; n < runs.length; n++) {
      const s = runs[n - 1]!, e = runs[n]!, x = wall(s), z = wall(e);
      const a = levels(s), b = levels(e), ca = shade(s), cb = shade(e);
      const reveal = hand < 0 && s === 16.784;
      for (let i = reveal ? 4 : 0; i < 6; i++) {
        face([s,x,a[i]!], [e,z,b[i]!], [e,z,b[i+1]!], [s,x,a[i+1]!],
          i === 0 || i === 5 ? 0x464342 : [ca[i]!, cb[i]!, cb[i+1]!, ca[i+1]!], white, i === 0 || i === 5 ? trim : tile);
      }
      if (reveal) face([s,x,1.985], [e,z,1.985], [e,z,b[4]!], [s,x,a[4]!], 0xbab7af, white, tile);
    }
  }

  // The large illuminated print just before the rail returns. Shadow, steel rim, light leak and glass.
  side(13.69, 11.02, .916, .51, 2.18, 0x544e4c);
  side(13.66, 11.05, .886, .55, 2.18, 0x23282e);
  for (const s of [11.05, 13.66]) end(s, .886, .932, .55, 2.18, 0x979ca1);
  flat(11.05, 13.66, .886, .932, .55, 0x646666);
  flat(11.05, 13.66, .886, .932, 2.18, 0xd6dada);
  side(13.615, 11.095, .881, .595, 2.135, 0xffffff, [1, 1, 382, 238]);
  side(13.6, 11.11, .878, .573, .588, 0xfff5e6);

  // Shallow soffit below the diagonal fixture row. Two paired runs draw the eye into the stair opening.
  const wash = [[.934,0x8e867a], [-.1,0xfffbe6], [-1.28,0xa39d93], [-2.55,0xfffbe6], [-3.5,0x8e867a]] as const;
  for (let i = 1; i < wash.length; i++) {
    const [l, a] = wash[i-1]!, [r, b] = wash[i]!;
    face([9.8,l,2.465], [9.8,r,2.465], [15.3,r,2.465], [15.3,l,2.465], [a,b,b,a]);
  }
  for (const s of [9.8, 15.3]) end(s, .934, -3.5, 2.465, 2.58, 0x76746d);
  for (const x of [.64, -1.28, -3.21]) flat(9.8, 15.3, x, x + .026, 2.46, 0x5f5b52);
  for (const x of [-.1, -2.55]) {
    for (const s of [9.89, 11.24, 12.59, 13.94]) {
      flat(s, s + 1.29, x - .13, x + .13, 2.458, 0x686760);
      flat(s, s + 1.29, x - .105, x + .105, 2.427, 0xe0dfd3);
      for (const a of [s, s + 1.29]) end(a, x - .105, x + .105, 2.402, 2.46, 0x868481);
      for (const edge of [x - .105, x + .105]) side(s, s + 1.29, edge, 2.427, 2.46, 0x93958e);
      for (const offset of [-.055, .055]) {
        const c = x + offset;
        flat(s + .03, s + 1.26, c - .025, c + .025, 2.395, 0xffffff);
        for (const edge of [c - .025, c + .025]) side(s + .03, s + 1.26, edge, 2.395, 2.427, 0xfffce8);
      }
    }
  }
  // Number only, projecting from the bend. The existing generated board owns all directions.
  for (const s of [15.12, 15.24]) end(s, .932, .18, 2.06, 2.46, 0x303438);
  flat(15.12, 15.24, .932, .18, 2.06, 0x676561);
  side(15.12, 15.24, .18, 2.06, 2.46, 0x989a94);
  end(15.246, .912, .20, 2.08, 2.44, 0xffffff, [393, 1, 118, 62]);

  // Keep the existing nosings and treads. A recessed shadow under each lip and staggered stone joints.
  for (let i = 0; i < 13; i++) {
    const s = 9.415 - i * X35_LOWER.going, y = (i + 1) * .1694;
    end(s, .925, -.90, y - .039, y - .009, 0x625e58);
    const x = i % 2 ? -.28 : .29;
    end(s, x, x + .009, y - .16, y - .039, 0x88837e);
  }
  // Stainless leading edge and cap on the existing divider alongside the tactile band.
  end(12.115, -.902, -1.012, 0, 1.17, [0x585b5b, 0x858988, 0xf8e8cf, 0xc7c8ba]);
  flat(9.656, 12.115, -.902, -1.012, 1.17, 0xe3dece);
  side(9.656, 12.115, -.901, .11, 1.17, 0x92918b);

  // esc01: follow the surveyed cheek from the incline around each return. The catalog belts, treads,
  // combs and their yellow edges stay in place. Dark enamel below a folded steel lip and rubber crown.
  // Each station gives the outside and inside edges of the lip in section, then the foot of the panel.
  const profile = [
    [4.60,3.753, 4.60,3.68, 4.60,3.045],
    [9.50,1.024, 9.50,.953, 9.50,.32],
    [9.64,.974, 9.64,.904, 9.64,.285],
    [9.77,.952, 9.77,.882, 9.77,.264],
    [11.25,.952, 11.25,.882, 11.25,.28],
    [11.35,.94, 11.33,.872, 11.33,.262],
    [11.44,.917, 11.41,.851, 11.42,.274],
    [11.52,.875, 11.476,.817, 11.505,.306],
    [11.592,.811, 11.534,.769, 11.582,.365],
    [11.64,.727, 11.573,.704, 11.638,.443],
    [11.666,.634, 11.594,.62, 11.666,.535],
  ] as const;
  for (const x of [-1.083, -2.224, -2.448, -3.313]) {
    for (let i = 1; i < profile.length; i++) {
      const [a,h,p,q,f,g] = profile[i-1]!, [b,j,r,t,k,m] = profile[i]!;
      const steel = [0xd4e4fa, 0xf9ffff, 0x939eaa, 0xffffff, 0xb7af9b, 0xf7edd9, 0x9c9a92, 0xe4e5dd, 0x818790, 0x474e55, 0x818790];
      for (const hand of [-1,1]) {
        const z = x + hand * .063;
        face([f,z,g], [k,z,m], [r,z,t], [p,z,q], [0x10131a, 0x11151b, 0x303944, 0x262e39]);
        face([p,z,q], [r,z,t], [b,z,j], [a,z,h], [0x4a545e, 0x555e68, steel[i]!, steel[i-1]!]);
        const edge = x + hand * .035;
        face([a,z,h], [b,z,j], [b,edge,j], [a,edge,h], [steel[i-1]!, steel[i]!, 0x788492, 0x536572]);
      }
      face([a,x-.035,h], [b,x-.035,j], [b,x+.035,j], [a,x+.035,h], 0x13161a);
      if (f >= 11.25) face([f,x-.063,g], [k,x-.063,m], [k,x+.063,m], [f,x+.063,g], 0x414853);
    }
    end(11.666, x-.063, x+.063, .535, .634, 0x292f35);
    for (const z of [x-.083, x+.083]) side(9.76, 11.426, z, .012, .265, 0x303842);
    end(11.426, x-.083, x+.083, .012, .265, 0x58606a);
  }
  for (const [left, right] of [[-1.17,-2.14], [-2.54,-3.23]] as const) {
    flat(12.12, 10.71, left, right, .012, 0xffffff, [393,81,118,118]);
    flat(12.15, 12.12, left, right, .012, 0x27292d);
    flat(10.71, 10.69, left, right, .012, 0xf3b842);
  }

  const group = new T.Group();
  group.name = "ikebukuro-x35-hall";
  const meshes = [tile, trim].map(data => {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(data.positions, 3));
    geometry.setAttribute("color", new T.Float32BufferAttribute(data.colors, 3));
    geometry.setAttribute("uv", new T.Float32BufferAttribute(data.uv, 2));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const map = new T.CanvasTexture(data === tile ? paintExit35Tile(low ? 32 : 64, true)! : hallSheet());
    map.colorSpace = T.SRGBColorSpace;
    if (data === tile) map.wrapS = map.wrapT = T.RepeatWrapping;
    map.anisotropy = low ? 2 : 8;
    const material = new T.MeshBasicMaterial({ map, side: T.DoubleSide, vertexColors: true, toneMapped: false });
    const twin = new T.MeshNormalMaterial({ side: T.DoubleSide, blending: T.NoBlending, transparent: true, opacity: 0 });
    twin.allowOverride = false;
    const mesh = new T.Mesh(geometry, material);
    mesh.name = data === tile ? "x35-hall-tile" : "x35-hall-fittings";
    mesh.userData = { gteki_role: "stairs_ramps", gteki_source: "procedural", gteki_gtao_twin: twin };
    mesh.raycast = () => {};
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return { geometry, map, material, twin };
  });
  group.updateMatrixWorld(true);
  return { group, dispose() {
    for (const m of meshes) {
      m.geometry.dispose();
      m.material.dispose();
      m.map.dispose();
      m.twin.dispose();
    }
    group.removeFromParent();
  } };
}
