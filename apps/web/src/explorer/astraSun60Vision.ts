// Approach to Sunshine Vision on the right, 2026-12-21 JST. See docs/qa/ikebukuro-delivery.md
// for the access photos and current store directory. Approximate bays and original screen artwork.
// No implied door, directional arrow or connection to the underground passage.
import * as THREE from "three";
import type { Sun60Run } from "./astraSun60Shops.ts";

interface Batch {
  prism(corners: THREE.Vector2[], y0: number, y1: number, color: THREE.Color, seed: number): void;
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color, seed: number): void;
}

function paint(c: CanvasRenderingContext2D) {
  const rect = (x: number, y: number, w: number, h: number, color: string | CanvasGradient) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const label = (x: number, y: number, size: number, color: string, text: string, width: number) => {
    c.fillStyle = color;
    c.textAlign = "center";
    c.font = 'bold ' + size + 'px "Helvetica Neue", Arial, "Hiragino Kaku Gothic ProN", sans-serif';
    c.fillText(text, x, y, width);
  };
  rect(0, 0, 1024, 512, "#162534");
  // The screen, with a blue hour skyline, a thin ticker and a pixel grid.
  const sky = c.createLinearGradient(0, 0, 0, 286);
  sky.addColorStop(0, "#032566");
  sky.addColorStop(.48, "#267fd0");
  sky.addColorStop(.9, "#edaca6");
  rect(6, 6, 564, 288, sky);
  for (let i = 0; i < 95; i++) rect(12 + (i * 83 % 551), 14 + (i * 53 % 120), 1.8, 1.8, "#a9eaff");
  for (let i = 0; i < 26; i++) {
    const x = 7 + i * 21.6, h = i === 20 ? 168 : 24 + 58 * Math.sin(17*i)**2;
    rect(x, 271-h, 22, h, i % 2 ? "#143b70" : "#0a2852");
    for (let j = 5; j < h; j += 7) for (let k = 3; k < 20; k += 5) {
      if ((j * k + i) % 5 < 2) rect(x+k, 271-j, 2.8, 2, (k+i) % 3 ? "#f8cc86" : "#7ebdf3");
    }
  }
  label(234, 121, 57, "#fbfbff", "Sunshine City", 389);
  label(233, 153, 15, "#c7ebff", "I K E B U K U R O    /    T O K Y O", 354);
  rect(6, 270, 564, 25, "#152f97");
  label(300, 289, 16, "#e9f6ff", "サンシャインシティ     ·     Sunshine Vision", 420);
  for (let i = 8; i < 265; i += 3) rect(7, i, 562, 1, "#172c5b25");
  rect(577, 0, 447, 144, "#038c8b");
  label(800, 112, 115, "white", "ニトリ", 390);
  rect(577, 148, 447, 88, "#faf2de");
  label(800, 214, 67, "#0763b9", "Sunshine City", 411);
  rect(577, 240, 447, 65, "#163f89");
  label(800, 286, 39, "white", "Sunshine City", 400);
  // Stone clad soffit, metal mullions, merchandise silhouettes inside warm glass.
  const glass = c.createLinearGradient(0, 313, 0, 512);
  glass.addColorStop(0, "#3c3740");
  glass.addColorStop(.32, "#ffe3ae");
  glass.addColorStop(.57, "#ae896d");
  glass.addColorStop(1, "#493f3d");
  rect(0, 312, 1024, 200, glass);
  for (let x = 0; x < 1024; x += 128) {
    rect(x+8, 331, 98, 4, "#fff6da");
    rect(x+41, 353, 64, 2, "#fff9da");
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 5; k++) {
        const h = 11 + (x+j*7+k*3) % 10;
        rect(x+17+k*20, 412+j*27-h, 19, h, ["#baa28a", "#b3684e", "#eee2cf", "#5a6464"][(k+j+x/128)%4]!);
      }
      rect(x+14, 412+j*27, 105, 4, "#534333");
    }
    rect(x, 313, 8, 199, "#332e2e");
    rect(x+7, 313, 2, 199, "#bfad97");
    rect(x+11, 313, 42, 199, "#9ba5b027");
  }
}

export function sun60Vision(frontage: Batch, runs: readonly Sun60Run[], grade: number) {
  const end = runs.at(-1);
  if (!end || end.b.x < 469 || runs.length < 3) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 1024; canvas.height = 512;
  const c = canvas.getContext("2d");
  if (!c) return null;
  paint(c);
  const u = end.b.clone().sub(end.a).normalize(), n = new THREE.Vector2(-u.y, u.x);
  const plan = (x: number, v: number) => end.b.clone().addScaledVector(u, x).addScaledVector(n, v);
  const point = (x: number, v: number, y: number) => {
    const p = plan(x, v);
    return new THREE.Vector3(p.x, grade + y, p.y);
  };
  const width = end.b.distanceTo(runs[0]!.a);
  const positions: number[] = [], uv: number[] = [];
  // Left and right edges in plan as seen from the street, then height and atlas bounds.
  const panel = (x: number, v: number, x2: number, v2: number, y: number, h: number,
    l: number, t: number, r: number, b: number, rotate = false) => {
    const corners = [point(x,v,y), point(x2,v2,y), point(x2,v2,y+h), point(x,v,y+h)];
    const pixels = [[l,b],[r,b],[r,t],[l,t]];
    for (const i of [0,1,2,0,2,3]) {
      const a = pixels[(i + (rotate ? 1 : 0)) % 4]!;
      positions.push(...corners[i]!.toArray());
      uv.push(a[0]! / 1024, 1 - a[1]! / 512);
    }
  };
  const box = (a: number, b: number, v: number, w: number, y: number, h: number, color: number) =>
    frontage.prism([plan(a,v), plan(b,v), plan(b,w), plan(a,w)], grade+y, grade+y+h, new THREE.Color(color), -1);
  const stone = 0xe7dac7, shadow = 0x463f3c;
  box(-width, 0, 8.64, 9.05, -.06, 9.6, stone);
  for (const y of [3.4, 8.6, 9.4]) box(-width, 0, 8.54, 8.67, y, .11, shadow);
  for (let x = -.3; x > -width; x -= 2.4) box(x-.03, x, 8.6, 8.65, 0, 9.4, 0x93847b);
  const bay = (width - 14) / 3;
  for (let i = 0; i < 3; i++) {
    const x = -14 - i * bay;
    panel(x,8.5,x-bay,8.5,.15,3.35,1,314,1022,509);
    panel(x,8.5,x-bay,8.5,5.25,2.88,1,314,1022,431);
    box(x-.34,x,8.1,8.62,.01,8.35,stone);
  }
  box(-width,-14,7.56,8.68,3.4,1.56,0xc6c0aa);
  box(-width,-14,7.54,7.57,3.5,1.36,0x036f69);
  panel(-22,7.52,-27,7.52,3.56,1.25,580,4,1020,140);
  box(-width+.16,-width+.46,6.98,8.79,5.6,4.95,0x325957);
  for (const side of [-1, 1]) {
    const x = -width + .31 + side * .17;
    panel(x,7.88+.87*side,x,7.88-.87*side,5.66,4.82,580,4,1020,140,true);
  }
  // Square to the approach just enough to read from the centreline.
  box(-14,0,7.03,8.7,8.18,.54,stone);
  frontage.quad(point(-14,7.03,8.18),point(0,7.03,8.18),point(0,8.68,8.18),point(-14,8.68,8.18),new THREE.Color(0xffefce),-1);
  box(-12.7,-11.8,7.48,8.38,0,8.22,stone);
  panel(-11.77,7.45,-12.73,7.45,1.28,.34,580,243,1021,302);
  panel(-1.02,7.36,-10.88,8.39,2.69,5.2,0,0,575,301);
  panel(-.04,7.33,-1.02,7.35,1.84,6.1,580,150,1022,234,true);
  box(-1.03,0,7.41,8.64,0,8.2,stone);
  box(-11,-1,8.45,8.64,2.54,5.45,shadow);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "sun60-vision";
  mesh.userData.astraSkin = false;
  mesh.raycast = () => {};
  return { mesh, dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); map.dispose(); } };
}
