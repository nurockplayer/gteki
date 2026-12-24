import * as T from "three";
import { Kit, type Platform } from "./kit.ts";
import { ink, nameplate, poster } from "./graphics.ts";

export function stationSky(day: boolean) {
  const atmosphere = new T.Mesh(
    new T.SphereGeometry(155, 40, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { day: { value: day ? 1 : 0 } },
      vertexShader: `varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`,
      fragmentShader: `varying vec3 dir;
      uniform float day;
      void main(){
        vec3 v=normalize(dir);float sky=max(v.y,0.);
        vec3 top=mix(vec3(.006,.013,.055),vec3(.23,.39,.65),day);
        vec3 horizon=mix(vec3(.18,.24,.51),vec3(1.34,.91,.61),day);
        vec3 rgb=mix(horizon,top,smoothstep(0.,.55,sky));
        float sun=max(dot(v,normalize(vec3(1.,.36,-1.42))),0.);
        rgb+=day*vec3(1.,.69,.34)*(pow(sun,32.)*.65+pow(sun,1450.)*2.5+smoothstep(.99976,.99992,sun)*5.);
        rgb+=vec3(.20,.11,.19)*(1.-day)*pow(max(0.,1.-sky),7.);
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
      }`,
    }),
  );
  atmosphere.frustumCulled = false;
  return atmosphere;
}

export function city(spec: Platform) {
  const b = new Kit(spec),
    h = b.half;
  b.root.add(stationSky(b.day));
  let seed = b.day ? 413 : 805;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const palettes = b.day ? [0xa69487, 0xb7aca4, 0x596479, 0xc19d8c] : [0x182333, 0x122536, 0x21355a, 0x353448];
  for (let i = 0; i < 64; i++) {
    const a = i * 2.39996,
      dist = 41 + rand() * 39,
      rawX = Math.cos(a) * dist,
      z = Math.sin(a) * dist,
      x = z < -spec.length / 2 && Math.abs(rawX) < 15 ? Math.sign(rawX) * 23 : rawX;
    const w = 5 + rand() * 8,
      ht = 6 + rand() ** 2 * (b.day ? (x > 0 && z < 0 ? 7 : 20) : 41);
    const col = palettes[i % 4]!;
    b.box(x, ht * 0.5 - 3, z, w, ht, w, col);
    b.box(x + 0.5, ht - 2.51, z, 3 + rand() * 2, 1.6, 3, 0x405466);
    if (i % 4 === 0) {
      b.rod(x, ht - 1, z, 0.05, 5, 0x263548);
      b.box(x, ht + 1.49, z, 0.21, 0.19, 0.21, 0xff4735, "lit");
    }
    for (const s of [(Math.sign(-x) * Math.PI) / 2, z > 0 ? Math.PI : 0]) {
      const along = Math.sin(s),
        front = Math.cos(s);
      const rows = Math.floor(ht / 2.84);
      for (let j = 0; j < rows; j++) {
        const y = ht - 4 - j * 2.84;
        b.box(
          x + along * (w * 0.5 + 0.02),
          y,
          z + front * (w * 0.5 + 0.02),
          w * 0.935,
          1.53,
          0.06,
          b.day ? 0x505771 : 0x0c1523,
          "paint",
          0,
          s,
        );
        for (let k = -2; k <= 2; k++) {
          if (rand() > (b.day ? 0.22 : 0.55)) {
            b.box(
              x + along * (w * 0.5 + 0.06) + front * k * w * 0.187,
              y,
              z + front * (w * 0.5 + 0.06) - along * k * w * 0.187,
              w * 0.161,
              1.32,
              0.04,
              b.day ? 0x54566a : 0x172330,
              "alloy",
              0,
              s,
            );
            continue;
          }
          const lit = [0x748ea9, 0xffda99, 0xa1bfe1, 0xd0f1fd, 0xefb291][Math.floor(rand() * 5)]!;
          b.box(
            x + along * (w * 0.5 + 0.06) + front * k * w * 0.187,
            y,
            z + front * (w * 0.5 + 0.06) - along * k * w * 0.187,
            w * 0.136,
            1.16,
            0.04,
            lit,
            "lit",
            0,
            s,
          );
        }
      }
    }
  }
  // Keep the street slab clear of the platform stair and the roof of the B1 hall.
  const cut = -spec.length / 2;
  b.box(0, -1.2, (102.5 + cut) / 2, 205, 0.32, 102.5 - cut, 0x303946, "asphalt");
  for (const sign of [-1, 1]) b.box(sign * 52.5, -1.2, (cut - 102.5) / 2, 100, 0.32, 102.5 + cut, 0x303946, "asphalt");
  // The island opposite, repeated gantries and catenary keep their parallax at walking speed.
  for (const s of [-1, 1]) {
    if (s > 0 && b.day) {
      shoppingStreet(b, rand);
      continue;
    }
    const x = s * (h + 7.6);
    b.box(x, -0.313, 0, 7, 0.595, 102, 0x555b61);
    b.box(x, 3.815, 0, 7.9, 0.332, 104, b.day ? 0xb2b8b6 : 0x475874, "alloy");
    b.box(x - s * 3.22, 0.008, 0, 0.36, 0.044, 102, 0xeeaf2c);
    b.box(x - s * 3.28, 0.586, 0, 0.21, 1.176, 102, 0xb6c5ca);
    b.box(x - s * 3.28, 0.836, 0, 0.23, 0.095, 102, 0x80bd3d);
    b.box(x - s * 3.28, 1.19, 0, 0.27, 0.058, 102, 0x434f59, "alloy");
    for (let z = -47; z < 49; z += 4) {
      b.box(x - s * 3.28, 0.597, z, 0.29, 1.21, 0.092, 0x384553);
      b.box(x - s * 2.38, 3.58, z, 0.33, 0.106, 3.868, 0xffedd2, "lit");
      b.box(x - s * 1.83, 3.671, z, 0.048, 0.16, 4, 0x576574);
    }
    for (let i = -5; i <= 5; i++) {
      const z = i * 8.4;
      b.box(x, 1.85, z, 0.35, 3.7, 0.436, b.day ? 0x3a727d : 0x94a6b4);
      b.box(x, 3.54, z, 7.5, 0.28, 0.162, 0x6c717a);
      if (i % 2 === 0) nameplate(b, x - s * 1.46, 2.299, z, Math.PI / 2, 3.2);
      else {
        b.box(x, 1.34, z + 2, 0.21, 2.68, 3.65, 0x1d2937);
        for (const t of [-1, 1]) {
          const n = Math.abs(i + (t + 1) / 2) % 3;
          b.face(
            x - s * 0.116,
            1.4,
            z + 2 + t * 0.87,
            1.601,
            2.338,
            (-s * Math.PI) / 2,
            "print" + n,
            (g) => poster(g, n),
            384,
          );
        }
      }
      const pole = s * (h + 3.75);
      b.rod(pole, 3.38, z, 0.087, 8.6, steel);
      b.box(pole - s, 6.57, z, 2.61, 0.102, 0.143, steel);
      b.box(pole - s * 0.79, 5.86, z, 2.13, 0.081, 0.09, steel, "paint", -s * 0.77);
      b.box(pole - s * 1.82, 5.936, z, 0.037, 1.24, 0.038, 0x273139);
    }
    for (const y of [5.36, 6.47, 7.02]) b.box(s * (h + 1.94), y, 0, 0.028, 0.027, 150, 0x101824);
    if (s < 0)
      for (let z = -40; z < 48; z += 21) {
        b.box(0, 7.39, z, 2 * (h + 3.86), 0.134, 0.186, steel);
        b.box(0, 7.99, z, 2 * (h + 3.86), 0.134, 0.186, steel);
        for (let x = -h - 3.42; x < h + 3.68; x += 0.61)
          b.box(x, 7.68, z, 0.88, 0.073, 0.075, steel, "paint", Math.round(x / 0.61) % 2 ? 0.77 : -0.77);
      }
    for (let i = -3; i < 4; i++) {
      const z = 12 * i,
        px = s * (h + 14.5);
      const text = ["珈琲", "旅と本", "東京", "光画", "ホテル", "夜空", "百貨店"][i + 3]!;
      b.box(px, 1.3, z, 4.5, 10.6, 10.9, b.day ? 0x9b8f8b : 0x243043);
      for (let floor = 0; floor < 3; floor++) {
        const y = floor * 2.83 - 1.32;
        b.box(px - s * 2.26, y, z, 0.06, 1.95, 10.53, 0x1c2530);
        for (let bay = 0; bay < 7; bay++) {
          b.box(px - s * 2.31, y, z + (bay - 3) * 1.49, 0.05, 1.69, 1.37, rand() > 0.49 ? 0xf4c596 : 0x304662, "lit");
        }
      }
      b.box(px, 7.33, z, 0.41, 6.5, 2.24, 0x27303d);
      b.face(
        px - s * 0.213,
        7.33,
        z,
        2.06,
        6.32,
        (-s * Math.PI) / 2,
        "neon" + text,
        (g) => {
          g.fillStyle = ["#b82348", "#2259aa", "#178680", "#cc5323", "#ba366b", "#2d4a91", "#79264c"][i + 3]!;
          g.fillRect(0, 0, 1000, 3100);
          [...text].forEach((v, j) => ink(g, v, 500, 1534 + (j - (text.length - 1) / 2) * 861, 755, "#fffadc", "center"));
        },
        192,
      );
    }
  }
  return b.build();
}
const steel = 0x454e5a;

// Low buildings on the sunward side leave a clear gap above the railway.
// The shops, wires and near tree crowns sit at different depths.
function shoppingStreet(b: Kit, rand: () => number) {
  const h = b.half;
  const signs = ["東口音楽館", "東京堂書店", "カラオケ", "光写真館", "池袋眼科", "喫茶 夕凪", "不動産", "北口薬局"];
  const colors = ["#bf4639", "#2a5870", "#b6382a", "#295584", "#13858d", "#bc5723", "#453f79", "#278255"];
  const dark = 0x374049;
  for (let i = -6; i < 6; i++) {
    const x = h + 14 + rand() * 3,
      z = i * 9.4,
      y = 3.3 + rand() * 2.45;
    const n = (i + 8) % 8;
    b.box(x + 3, y / 2 - 2, z, 6, y + 4, 9.27, [0xddcbb2, 0xbdb099, 0xc5bdb9, 0xd1cec0][n % 4]!);
    b.box(x + 3, y + 0.07, z, 6.24, 0.17, 9.42, 0x7a7878, "alloy");
    b.box(x + 2, y + 0.45, z + 2, 2, 0.85, 2.7, 0x7d7974);
    for (let row = 0; row < 2; row++) {
      const at = y - 1.23 - row * 2.56;
      b.box(x - 0.04, at, z, 0.09, 1.65, 8.83, dark);
      for (let j = -3; j <= 3; j++) {
        b.box(x - 0.105, at, z + j * 1.247, 0.08, 1.47, 1.133, rand() > 0.82 ? 0xe2b981 : 0x647282, "alloy");
        b.box(x - 0.159, at, z + j * 1.247, 0.04, 1.5, 0.038, 0xc4c7c7);
      }
      b.box(x - 0.3, at - 0.88, z, 0.77, 0.095, 9.28, 0x969083, "alloy");
    }
    b.box(x - 0.42, y - 0.51, z - 1.5, 0.23, 1.26, 5.94, 0x6b6d72);
    b.face(
      x - 0.544,
      y - 0.51,
      z - 1.5,
      5.78,
      1.14,
      -Math.PI / 2,
      "shop" + n,
      (g) => {
        g.fillStyle = colors[n]!;
        g.fillRect(0, 0, 1000, 200);
        ink(g, signs[n]!, 500, 86, 119, "#fffbdf", "center", 920, 900);
        ink(g, "I K E B U K U R O     ・     T O K Y O", 500, 170, 23, "#ffebc6", "center");
      },
      512,
    );
    b.box(x - 0.67, y - 1.97, z + 3.21, 0.9, 3.6, 0.2, 0x545457);
    b.face(
      x - 0.67,
      y - 1.97,
      z + 3.325,
      0.85,
      3.51,
      0,
      "tower" + n,
      (g) => {
        g.fillStyle = colors[n]!;
        g.fillRect(0, 0, 1000, 4130);
        [...signs[n]!].forEach((c, j) => ink(g, c, 500, 470 + j * 737, 665, "white", "center"));
      },
      128,
    );
    for (let j = 0; j < 5; j++) b.box(x - 0.38, y + 0.33, z - 3.95 + j * 1.97, 0.025, 0.64, 0.035, dark);
    b.box(x - 0.38, y + 0.61, z, 0.035, 0.042, 8.1, dark);
  }
  for (let z = -46; z < 50; z += 13.5) {
    const x = h + 4.26;
    b.rod(x, 3.14, z, 0.094, 8.25, 0x584f49);
    for (const y of [4.64, 5.38, 6.68]) {
      b.box(x - 0.87, y, z, 3.44, 0.086, 0.091, dark);
      for (const dx of [-2.22, -0.61, 0.37]) b.rod(x + dx, y + 0.123, z, 0.061, 0.24, 0x9a8e83);
    }
    b.box(x - 0.96, 5.99, z, 2.68, 0.06, 0.075, dark, "alloy", -0.55);
    for (const dz of [-0.35, 0.35]) b.rod(x + 0.29, 4.86, z + dz, 0.245, 0.94, 0x605d5a);
    for (const y of [2.93, 3.36, 3.58]) b.box(x, y, z, 0.085, 0.08, 1.33, 0x413d39);
    b.rod(x + 2.6, 2.02, z - 4, 0.071, 6.11, 0x5b544c);
  }
  for (const y of [2.94, 3.36, 3.58, 4.71, 5.47, 6.83]) {
    b.box(h + 4.29, y, 0, 0.027, 0.032, 127, 0x241e21);
    if (y > 4) b.box(h + 2.04, y + 0.045, 0, 0.021, 0.022, 132, 0x29252c);
  }
  // Layer irregular sprays of leaves so the skyline can show through each crown.
  const leaves = document.createElement("canvas");
  leaves.width = leaves.height = 256;
  const ctx = leaves.getContext("2d")!;
  for (let i = 0; i < 640; i++) {
    const angle = rand() * Math.PI * 2;
    const r = rand() ** 0.68 * 111;
    const value = Math.round(90 + rand() * 161);
    ctx.fillStyle = "rgb(" + value + "," + value + "," + value + ")";
    ctx.beginPath();
    ctx.ellipse(
      128 + Math.cos(angle) * r,
      128 + Math.sin(angle) * r,
      4 + rand() * 9,
      2.2 + rand() * 4,
      angle + rand(),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  const foliage = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({ map: new T.CanvasTexture(leaves), alphaTest: 0.4, side: T.DoubleSide }),
    19 * 34,
  );
  const t = new T.Object3D();
  for (let i = 0; i < 19; i++) {
    const x = h + 8.5 + rand() * 2.3,
      z = (i - 9) * 5.25,
      y = rand() * 1.55;
    b.rod(x, -0.32, z, 0.158, 3.25, 0x574438);
    for (let j = 0; j < 34; j++) {
      t.position.set(x + rand() * 2.5 - 1.25, y + rand() * 1.51 - 1, z + rand() * 3.15 - 1.6);
      t.rotation.set(rand() * 0.54 - 0.27, rand() * 3.14, rand() * 0.73);
      t.scale.setScalar(1.35 + 1.19 * rand());
      t.updateMatrix();
      foliage.setMatrixAt(i * 34 + j, t.matrix);
      foliage.setColorAt(i * 34 + j, new T.Color([0x6b763e, 0x8a9237, 0x455f2e, 0x9b994c][j % 4]!));
    }
  }
  b.root.add(foliage);
}
