// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type * as THREE from "three";
import type { StationKit } from "../../shared/plateau-city/station.ts";

type Series = "E7" | "N700S";
type Three = StationKit["T"];

// One atlas per series. The inset leaves the bevel of the navy GLB plate exposed.
function numbers(T: Three) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#142941";
  ctx.fillRect(0, 0, 512, 512);
  ctx.font = "bold 87px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff";
  for (let i = 0; i < 16; i++) ctx.fillText(String(i + 1), 128 * (i % 4) + 64, 128 * Math.floor(i / 4) + 68);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({ map });
  return (n: number, cab: boolean) => {
    const positions: number[] = [], uv: number[] = [], indices: number[] = [];
    const u = ((n - 1) % 4 + .5) / 4, v = 1 - (Math.floor((n - 1) / 4) + .5) / 4;
    for (const side of [-1, 1]) for (const z of cab ? [-10.1] : [-10.1, 10.1]) {
      const base = positions.length / 3;
      for (const y of [-1, 1]) for (const dx of [-1, 1]) {
        positions.push(side * 1.704, 2.82 + y * .104, z - side * dx * .14);
        uv.push(u + dx * .121, v + y * .12);
      }
      indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
    const geom = new T.BufferGeometry();
    geom.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geom.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    const plate = new T.Mesh(geom, material);
    plate.name = "car-number-" + n;
    return plate;
  };
}

function tailLights(cab: THREE.Object3D) {
  cab.traverse(o => {
    const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!mesh.isMesh) return;
    const { name } = mesh.material;
    if (name !== "headlamp" && name !== "marker") return;
    const mat = mesh.material = mesh.material.clone();
    const red = name === "marker";
    mat.name = "tail-" + name;
    mat.color.setHex(red ? 0xfe2818 : 0x445467);
    mat.emissive.setHex(red ? 0xff1006 : 0);
    mat.emissiveIntensity = red ? 2 : 0;
  });
}

// The parts in each GLB overlap at the origin. Only attach the selected body and roof kit.
export async function addExpress({ T, ctx, g, low, b }: StationKit, series: Series, tracks: number[]) {
  const east = series === "E7", count = east ? 12 : 16;
  const tiers = low ? ["mid", "far"] : ["near", "mid", "far"];
  const parts = await Promise.all(tiers.map(async tier =>
    (await ctx.loadGlb(`kit/express/${series}-${tier}.glb`)).scene));
  const number = numbers(T);
  const formation = new T.Group();
  formation.name = series;
  for (let i = 0; i < count; i++) {
    const n = count - i, cab = n === count || n === 1;
    const green = east ? n === 11 : n >= 8 && n <= 10;
    const body = cab ? "cab" : green ? "green" : "coach";
    const roof = east ? n === 3 ? "pantograph" : n === 7 ? "pantograph_folded" : null
      : n === 5 || n === 12 ? "pantograph" : null;
    const car = new T.LOD();
    car.name = series + "-" + n;
    car.position.z = (i - (count - 1) / 2) * 25;
    if (i === 0) car.rotation.y = Math.PI;
    const plate = number(n, cab);
    for (const [k, library] of parts.entries()) {
      const level = new T.Group();
      const shell = library.getObjectByName(body)!.clone();
      if (n === 1) tailLights(shell);
      level.add(shell);
      if (roof) {
        const equipment = library.getObjectByName(roof)!.clone();
        if (n === 12) equipment.rotation.y = Math.PI;
        level.add(equipment);
      }
      if (tiers[k] !== "far") level.add(plate.clone());
      level.visible = k === 0;
      car.addLevel(level, k === 0 ? 0 : tiers[k] === "far" ? 48 : 22, .1);
    }
    formation.add(car);
  }
  const centre = east ? 10 : -5, half = count * 12.5 + 5;
  for (const [index, x] of tracks.entries()) {
    const train = index ? formation.clone() : formation;
    train.position.set(x, 8.2, centre);
    g.add(train);
    for (const side of [-1, 1]) b.box(x + side * .72, 8.1625, centre, .09, .125, half * 2, 0x868383, "metal");
    for (let z = centre - half; z <= centre + half; z += .65) b.box(x, 8.075, z, 2.5, .05, .24, 0x77726d, "stone");
  }
}
