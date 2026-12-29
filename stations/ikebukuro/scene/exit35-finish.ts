// Exit 35 street mouth finish (2026-12-21 JST): a visual-only surround on the authored x35 canopy. A slim satin
// portal and fascia outside the mouth, a soffit lining with recessed strip lights, tiled inner returns on the two
// canopy walls over the street landing, and the identity "35 池袋駅 Ikebukuro" on the street face of the fascia, read
// when turning back from the street. Interpretive dressing: no operator marks, arrows, other exits or shop names.
// Nothing here is walkable, a collider or a camera blocker (the meshes answer no rays), and nothing runs per frame.
// Three draws on the high tier and on the low tier: metal, tile, glow (sign face and lamps share one texture).
import type * as THREE_NS from "three";

type ThreeNS = typeof THREE_NS;
type ToRenderer = (x: number, y: number, z: number) => THREE_NS.Vector3;
type Local = readonly [along: number, across: number, height: number];

/**
 * The canopy frame as authored in scene.ts (`x35`, its `profile` and the street-landing slab): `along` runs from the
 * street mouth down the flight, `across` is to the right of that, heights are TP metres. Copied, not re-surveyed.
 */
export const EXIT35_FRAME = {
  origin: [154, 18.5], along: [-0.792, 0.611], across: [0.611, 0.792],
  /** Street end of the canopy roof and walls. */
  mouth: -3.4,
  /** Where the street landing meets the top tread. The finish stays on the street side of it. */
  landingEnd: -0.035,
  /** The canopy's two walls. */
  left: -4.15, right: 1.7,
  /** Street landing slab and the flat roof above it. */
  floor: 31.265, roof: 34.05,
} as const;

/** The finish's own sizes, metres. `lining` and `soffitDrop` are all the opening gives up. */
export const EXIT35_FINISH = {
  /** How far the portal stands proud of the mouth, towards the street. */
  proud: 0.22,
  /** Post width, outside each wall. */
  post: 0.14,
  /** Fascia height above the roof line; its underside is the roof line, so the opening keeps its full height. */
  fascia: 0.57,
  /** Deepest any wall lining reaches into the opening. */
  lining: 0.04,
  /** Soffit lining below the authored roof. */
  soffitDrop: 0.05,
} as const;

/** ENU of a point in the canopy frame: the same expression as scene.ts `x35`. */
export const exit35Enu = (along: number, across: number, height: number): [number, number, number] => {
  const { origin: o, along: a, across: c } = EXIT35_FRAME;
  return [o[0] + a[0] * along + c[0] * across, o[1] + a[1] * along + c[1] * across, height];
};

/** The words on the fascia, in reading order. */
export const EXIT35_IDENTITY = { number: "35", ja: "池袋駅", en: "Ikebukuro" } as const;

const FONT = '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", system-ui, sans-serif';
/** Sign canvas: the top `SIGN_ROWS` of `ATLAS_ROWS` hold the fascia face, the rest is plain white for the lamps. */
const SIGN_ROWS = 160, ATLAS_ROWS = 192, SIGN_V0 = 1 - SIGN_ROWS / ATLAS_ROWS;
const TILE = { long: 0.6, tall: 0.3 } as const;

function paintSign(width: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const k = width / 2048, c = document.createElement("canvas");
  c.width = width;
  c.height = Math.round(ATLAS_ROWS * k);
  const g = c.getContext("2d");
  if (!g) return null;
  const rows = SIGN_ROWS * k, mid = rows / 2;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#15181b";
  g.fillRect(0, 0, c.width, rows);
  const ja = `700 ${Math.round(92 * k)}px ${FONT}`, en = `500 ${Math.round(66 * k)}px ${FONT}`;
  g.textBaseline = "middle";
  g.font = ja;
  const jaWidth = g.measureText(EXIT35_IDENTITY.ja).width;
  g.font = en;
  const enWidth = g.measureText(EXIT35_IDENTITY.en).width;
  const plate = 150 * k, gap = 44 * k;
  let x = (c.width - (plate + gap + jaWidth + gap * 0.8 + enWidth)) / 2;
  // Exit number on a plain yellow plate, the usual exit-sign convention; no operator mark.
  g.fillStyle = "#f0c02c";
  const top = mid - 54 * k, radius = 12 * k;
  g.beginPath();
  if (typeof g.roundRect === "function") g.roundRect(x, top, plate, 108 * k, radius);
  else g.rect(x, top, plate, 108 * k);
  g.fill();
  g.fillStyle = "#15181b";
  g.textAlign = "center";
  g.font = `800 ${Math.round(92 * k)}px ${FONT}`;
  g.fillText(EXIT35_IDENTITY.number, x + plate / 2, mid + 3 * k);
  g.textAlign = "left";
  g.fillStyle = "#f4f5f3";
  x += plate + gap;
  g.font = ja;
  g.fillText(EXIT35_IDENTITY.ja, x, mid + 2 * k);
  x += jaWidth + gap * 0.8;
  g.font = en;
  g.fillText(EXIT35_IDENTITY.en, x, mid + 5 * k);
  return c;
}

/** One glazed tile with its grout joint; repeats every `TILE.long` × `TILE.tall`. */
export function paintExit35Tile(size: number, hall = false): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = size * 2;
  c.height = size;
  const g = c.getContext("2d");
  if (!g) return null;
  const joint = Math.max(1, Math.round(size / (hall ? 30 : 48)));
  g.fillStyle = hall ? "#82776f" : "#b9b7b0";
  g.fillRect(0, 0, c.width, c.height);
  const glaze = g.createLinearGradient(0, 0, 0, c.height);
  glaze.addColorStop(0, hall ? "#fffcf6" : "#ecebe5");
  if (hall) glaze.addColorStop(0.1, "#f4eee6");
  glaze.addColorStop(1, hall ? "#e2d6cc" : "#e2e1da");
  g.fillStyle = glaze;
  g.fillRect(joint, joint, c.width - 2 * joint, c.height - 2 * joint);
  return c;
}

interface Batch { positions: number[]; uvs: number[]; colors: number[] }
const batch = (): Batch => ({ positions: [], uvs: [], colors: [] });

/**
 * @param low phone tier: Lambert in place of Standard, half-size textures, and the soffit keeps only its head band
 *   and cross light (the authored canopy lamps stay visible either way).
 * @param toRenderer the scene's ENU → renderer transform. Defaults to the plain axis swap (x, z, −y); the host
 *   should pass the one it built its canopy with.
 */
export function buildExit35Finish(THREE: ThreeNS, low: boolean,
  toRenderer: ToRenderer = (x, y, z) => new THREE.Vector3(x, z, -y)) {
  const F = EXIT35_FRAME, S = EXIT35_FINISH;
  const at = (p: Local) => toRenderer(...exit35Enu(p[0], p[1], p[2]));
  const origin = at([0, 0, 0]);
  const axes = [at([1, 0, 0]).sub(origin), at([0, 1, 0]).sub(origin), at([0, 0, 1]).sub(origin)];
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), want = new THREE.Vector3(), colour = new THREE.Color();
  const metal = batch(), tile = batch(), glow = batch();

  /** A quad seen from the side `facing` points to (frame axes); corners in order around it, uv per corner. */
  const quad = (into: Batch, corners: readonly [Local, Local, Local, Local], facing: Local, hex: number,
    uv: readonly (readonly [number, number])[] = [[0, 0], [0, 0], [0, 0], [0, 0]]) => {
    const p = corners.map(at);
    want.set(0, 0, 0).addScaledVector(axes[0]!, facing[0]).addScaledVector(axes[1]!, facing[1]).addScaledVector(axes[2]!, facing[2]);
    const flip = ab.subVectors(p[1]!, p[0]!).cross(ac.subVectors(p[2]!, p[0]!)).dot(want) < 0;
    colour.setHex(hex);
    for (const i of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
      into.positions.push(p[i]!.x, p[i]!.y, p[i]!.z);
      into.uvs.push(uv[i]![0], uv[i]![1]);
      into.colors.push(colour.r, colour.g, colour.b);
    }
  };
  /** A closed metal box; the top is a shade lighter and the underside a shade darker, like a brushed section. */
  const box = (a0: number, a1: number, c0: number, c1: number, h0: number, h1: number, hex: number) => {
    const shade = (f: number) => colour.setHex(hex).multiplyScalar(f).getHex();
    const side = shade(1), top = shade(1.08), under = shade(0.9);
    quad(metal, [[a0, c0, h0], [a0, c1, h0], [a0, c1, h1], [a0, c0, h1]], [-1, 0, 0], side);
    quad(metal, [[a1, c0, h0], [a1, c1, h0], [a1, c1, h1], [a1, c0, h1]], [1, 0, 0], side);
    quad(metal, [[a0, c0, h0], [a1, c0, h0], [a1, c0, h1], [a0, c0, h1]], [0, -1, 0], side);
    quad(metal, [[a0, c1, h0], [a1, c1, h0], [a1, c1, h1], [a0, c1, h1]], [0, 1, 0], side);
    quad(metal, [[a0, c0, h1], [a1, c0, h1], [a1, c1, h1], [a0, c1, h1]], [0, 0, 1], top);
    quad(metal, [[a0, c0, h0], [a1, c0, h0], [a1, c1, h0], [a0, c1, h0]], [0, 0, -1], under);
  };

  // Linings stop this far short of the authored roof and walls, so no two faces share a plane.
  const SKIN = 0.004;
  const SATIN = 0xb3b8bb, SOFFIT = 0xd2d4d2, SLOT = 0x2b2d2f;
  const front = F.mouth - S.proud, head = F.roof + S.fascia, ceiling = F.roof - S.soffitDrop;
  const outL = F.left - S.post, outR = F.right + S.post;

  // Portal: a post outside each wall and the fascia above the roof line, with a slim shadow-gap cap.
  box(front, F.mouth, outL, F.left, F.floor, F.roof, SATIN);
  box(front, F.mouth, F.right, outR, F.floor, F.roof, SATIN);
  box(front, F.mouth, outL, outR, F.roof, head, SATIN);
  box(front - 0.03, F.mouth + 0.03, outL - 0.03, outR + 0.03, head + 0.012, head + 0.05, 0xc6cacc);
  // Jamb liners just inside the mouth, closing the tile returns' street edge.
  const jamb = F.mouth + 0.12;
  box(F.mouth, jamb, F.left + SKIN, F.left + S.lining, F.floor, ceiling, SATIN);
  box(F.mouth, jamb, F.right - S.lining, F.right - SKIN, F.floor, ceiling, SATIN);
  // Soffit: a head band across the mouth, and on the high tier a margin along each wall. The authored canopy
  // lamps (0.78 m either side of the frame's centre line) stay exposed between the margins.
  const band = F.mouth + 0.55, margin = 0.45;
  box(F.mouth, band, F.left + SKIN, F.right - SKIN, ceiling, F.roof - SKIN, SOFFIT);
  if (!low) {
    box(band, F.landingEnd, F.left + SKIN, F.left + margin, ceiling, F.roof - SKIN, SOFFIT);
    box(band, F.landingEnd, F.right - margin, F.right - SKIN, ceiling, F.roof - SKIN, SOFFIT);
  }

  // Recessed strip lights: a dark slot in the soffit with the diffuser a hair below it.
  const WHITE: readonly [number, number] = [0.5, SIGN_V0 / 2];
  const lamp = (a0: number, a1: number, c0: number, c1: number) => {
    const g = 0.025;
    quad(metal, [[a0 - g, c0 - g, ceiling - 0.001], [a1 + g, c0 - g, ceiling - 0.001], [a1 + g, c1 + g, ceiling - 0.001], [a0 - g, c1 + g, ceiling - 0.001]], [0, 0, -1], SLOT);
    quad(glow, [[a0, c0, ceiling - 0.002], [a1, c0, ceiling - 0.002], [a1, c1, ceiling - 0.002], [a0, c1, ceiling - 0.002]], [0, 0, -1], 0xfff4e2,
      [WHITE, WHITE, WHITE, WHITE]);
  };
  lamp(F.mouth + 0.26, F.mouth + 0.32, F.left + 0.4, F.right - 0.4);
  if (!low) {
    lamp(band + 0.15, F.landingEnd - 0.2, F.left + 0.2, F.left + 0.26);
    lamp(band + 0.15, F.landingEnd - 0.2, F.right - 0.26, F.right - 0.2);
  }

  // Tiled inner returns on both walls over the street landing, 20 mm proud of the authored wall.
  for (const [c, facing] of [[F.left + 0.02, 1], [F.right - 0.02, -1]] as const) {
    const u0 = 0, u1 = (F.landingEnd - jamb) / TILE.long, v1 = (ceiling - F.floor) / TILE.tall;
    quad(tile, [[jamb, c, F.floor], [F.landingEnd, c, F.floor], [F.landingEnd, c, ceiling], [jamb, c, ceiling]], [0, facing, 0], 0xffffff,
      [[u0, 0], [u1, 0], [u1, v1], [u0, v1]]);
  }

  // Identity on the street face. Turning back from the street one looks along `along`, and `across` is to the
  // right of that, so the text starts at the left wall's side.
  const inset = 0.12, signLow = F.roof + 0.06, signHigh = head - 0.06, face = front - 0.004;
  quad(glow, [[face, outL + inset, signLow], [face, outR - inset, signLow], [face, outR - inset, signHigh], [face, outL + inset, signHigh]], [-1, 0, 0], 0xffffff,
    [[0, SIGN_V0], [1, SIGN_V0], [1, 1], [0, 1]]);

  const geometry = (b: Batch) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.positions, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uvs, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(b.colors, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  };
  const texture = (canvas: HTMLCanvasElement | null, repeat: boolean) => {
    // Without a DOM (node tests, headless tools) a flat pale texel stands in.
    const t = canvas ? new THREE.CanvasTexture(canvas) : new THREE.DataTexture(new Uint8Array([232, 231, 226, 255]), 1, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (canvas && !low) t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  const signMap = texture(paintSign(low ? 1024 : 2048), false), tileMap = texture(paintExit35Tile(low ? 64 : 128), true);
  const materials = {
    metal: low ? new THREE.MeshLambertMaterial({ vertexColors: true })
      : new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.4 }),
    tile: low ? new THREE.MeshLambertMaterial({ map: tileMap })
      : new THREE.MeshStandardMaterial({ map: tileMap, metalness: 0, roughness: 0.32 }),
    // Unlit: the fascia reads as an internally lit sign box and the lamps as diffusers, by day and by night.
    glow: new THREE.MeshBasicMaterial({ map: signMap, vertexColors: true }),
  };
  const group = new THREE.Group();
  group.name = "ikebukuro-x35-finish";
  const meshes = ([["metal", metal], ["tile", tile], ["glow", glow]] as const).map(([part, b]) => {
    const mesh = new THREE.Mesh(geometry(b), materials[part]);
    mesh.name = `ikebukuro-x35-finish-${part}`;
    mesh.userData.gteki_role = "stairs_ramps"; // like the canopy it dresses: the host's stairwell cut leaves it whole
    mesh.userData.gteki_source = "procedural";
    mesh.raycast = () => {}; // visual only: never a floor, wall or camera hit
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  });
  group.matrixAutoUpdate = false;
  group.updateMatrixWorld(true);
  return {
    group,
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const material of Object.values(materials)) material.dispose();
      signMap.dispose();
      tileMap.dispose();
      group.removeFromParent();
    },
  };
}
