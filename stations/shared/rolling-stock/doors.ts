// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Sliding door leaves for the car bodies: the skin, the material that slides them and the instanced mesh. */
import * as THREE from "three";

/** Smoked glass, with a rubber seal and the reflection of the platform lights. */
export const pane = (g: CanvasRenderingContext2D, w: number, h: number) => {
  g.fillStyle = "#303941"; g.fillRect(0, 0, w, h);
  const r = h * 0.035;
  g.beginPath(); g.roundRect(r, r, w - 2 * r, h - 2 * r, r * 1.4); g.clip();
  const tint = g.createLinearGradient(0, 0, 0, h);
  tint.addColorStop(0, "#132128"); tint.addColorStop(0.36, "#3e5662"); tint.addColorStop(0.67, "#25363f"); tint.addColorStop(1, "#506671");
  g.fillStyle = tint; g.fillRect(0, 0, w, h);
  g.fillStyle = "#deedf122"; g.transform(1, 0, -0.42, 1, h * 0.36, 0);
  g.fillRect(w * 0.21, 0, w * 0.15, h); g.fillRect(w * 0.39, 0, w * 0.04, h);
  g.fillStyle = "#e7faff66"; g.fillRect(-h, h * 0.15, w + 2 * h, h * 0.013);
};
let doorSkin: THREE.CanvasTexture | undefined;
function carDoor() {
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  canvas.width = 192; canvas.height = 544;
  g.fillStyle = "#e7ebed"; g.fillRect(0, 0, 192, 544);
  for (const edge of [0, 189]) { g.fillStyle = "#343a40"; g.fillRect(edge, 0, 3, 544); }
  for (const stripe of [5, 178]) { g.fillStyle = "#ffbd16"; g.fillRect(stripe, 291, 9, 253); }
  g.translate(28, 48);
  g.beginPath(); g.roundRect(0, 0, 136, 232, 16); g.clip(); pane(g, 136, 232);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return map;
}

/** The instance carries its full travel in metres. The shared opening is a fraction in [0, 1]. */
export type LeafSkin = "car" | "plain" | "band";
/** `band` is the painted line colour on a car body's doors: the body's own paint finish, so the two read as one stripe. */
export function doorMaterial(open: { value: number }, skin: LeafSkin = "car"): THREE.MeshStandardMaterial {
  const car = skin === "car";
  const m = new THREE.MeshStandardMaterial(skin === "band" ? { metalness: 0, roughness: 0.44 } : { metalness: car ? 0.35 : 0.6, roughness: 0.38 });
  if (car) {
    // Leaving a station can free the shared canvas while the texture is still cached.
    if (!doorSkin?.image.width) doorSkin = carDoor();
    m.map = doorSkin;
  }
  m.onBeforeCompile = s => {
    s.uniforms.uOpen = open;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float aSlide;uniform float uOpen;")
      .replace("#include <project_vertex>", `vec4 mvPosition=vec4(transformed,1.);
        #ifdef USE_INSTANCING
        mvPosition=instanceMatrix*mvPosition;
        #endif
        mvPosition.z+=aSlide*uOpen;mvPosition=modelViewMatrix*mvPosition;gl_Position=projectionMatrix*mvPosition;`);
  };
  m.customProgramCacheKey = () => "grand-door";
  return m;
}
export interface Leaf { x: number; y: number; z: number; w: number; h: number; d: number; slide: number; color: number }
export function leaves(list: Leaf[], mat: THREE.Material): THREE.InstancedMesh {
  const g = new THREE.BoxGeometry(), mesh = new THREE.InstancedMesh(g, mat, list.length), t = new THREE.Matrix4(), c = new THREE.Color();
  g.setAttribute("aSlide", new THREE.InstancedBufferAttribute(new Float32Array(list.map(l => l.slide)), 1));
  list.forEach((l, i) => { mesh.setMatrixAt(i, t.makeScale(l.w, l.h, l.d).setPosition(l.x, l.y, l.z)); mesh.setColorAt(i, c.set(l.color)); });
  mesh.receiveShadow = true; mesh.userData.noAO = true;
  return mesh;
}
