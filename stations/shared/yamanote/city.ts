import * as T from "three";
import { Kit, type Platform } from "./kit.ts";
import { ink, nameplate, poster } from "./graphics.ts";

export function city(spec: Platform) {
  const b = new Kit(spec),
    h = b.half;
  const atmosphere = new T.Mesh(
    new T.SphereGeometry(155, 40, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { day: { value: b.day ? 1 : 0 } },
      vertexShader: `varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 dir;
      uniform float day;
      void main(){
        vec3 v=normalize(dir);float sky=max(v.y,0.);
        vec3 top=mix(vec3(.006,.013,.055),vec3(.12,.34,.61),day);
        vec3 horizon=mix(vec3(.18,.24,.51),vec3(1.,.55,.25),day);
        vec3 rgb=mix(horizon,top,smoothstep(0.,.55,sky));
        float sun=max(dot(v,normalize(vec3(-.59,.18,-.8))),0.);
        rgb+=day*vec3(1.,.61,.23)*(pow(sun,18.)*.72+smoothstep(.9992,.9997,sun));
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
      }`,
    }),
  );
  b.root.add(atmosphere);
  let seed = b.day ? 413 : 805;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const palettes = b.day ? [0xa69487, 0xb7aca4, 0x596479, 0xc19d8c] : [0x182333, 0x122536, 0x21355a, 0x353448];
  for (let i = 0; i < 64; i++) {
    const a = i * 2.39996,
      dist = 41 + rand() * 39,
      x = Math.cos(a) * dist,
      z = Math.sin(a) * dist;
    const w = 5 + rand() * 8,
      ht = 6 + rand() ** 2 * (b.day ? 20 : 41);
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
  b.box(0, -1.2, 0, 205, 0.32, 205, 0x303946, "asphalt");
  // The island opposite, repeated gantries and catenary keep their parallax at walking speed.
  for (const s of [-1, 1]) {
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
    for (let z = -40; z < 48; z += 21) {
      b.box(0, 7.39, z, 2 * (h + 3.86), 0.134, 0.186, steel);
      b.box(0, 7.99, z, 2 * (h + 3.86), 0.134, 0.186, steel);
      for (let x = 0; x < h + 3.68; x += 0.61)
        b.box(s * x, 7.68, z, 0.88, 0.073, 0.075, steel, "paint", Math.round(x / 0.61) % 2 ? 0.77 : -0.77);
    }
    for (let i = -3; i < 4; i++) {
      const z = 12 * i,
        px = s * (h + 14.5);
      const text = ["珈琲", "旅と本", "東京", "光画", "ホテル", "夜空", "百貨店"][i + 3]!;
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
