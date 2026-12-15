// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { AccessPoint, StoreAccess, StoreDoor } from "./storeAccess.ts";

/**
 * Store access overlay, in the existing explorer scene: each sourced door as a schematic glass storefront (bronze
 * casing on jamb shoes, satin reveals, bi-parting sliding leaves, ribbed stone sill, warm inset; three merged draws)
 * with a few muted threshold ribs outside the sill, a screen-facing label led by its level ("1F 明治通り口" /
 * "1F Meiji-dori entrance"; close up only the chosen door's, compact and just above the lintel), and the
 * authored street approach, if the data has one, as a discrete dashed amber stroke. Amber keeps it apart from the
 * cyan verified route. `closeUp` tells the camera how to look at the chosen door from outside it.
 *
 * Everything stands on the data's own points: the frame's sill is the door point at its authored height, turned to
 * its inward direction; dashes follow the approach polyline vertex for vertex. Doors with no committed source keep
 * the plain muted frame and a dashed label border, so they never read like a sourced door.
 *
 * Nothing is pickable or animated, nothing in the scene is changed, and dispose() frees every geometry, material and
 * texture it made. Override-material passes (GTAO, ID masks) skip the transparent parts.
 */

export const STORE_ACCESS_RENDER_ORDER = 34;

const DOOR = { width: 3.2, height: 3, bar: 0.2, depth: 0.32 } as const;
/**
 * Door labels (2026-12-16 JST). Close up, the chosen door's pill is at most `maxW` wide and `minH`..`maxH` high (its
 * aspect follows the text; a long name is set in a smaller font rather than cut), `gap` above the lintel. With the
 * whole approach framed (`full`) every label keeps the overview size, `full` metres high.
 */
const LABEL = { minH: 0.36, maxH: 0.46, maxW: 3.3, gap: 0.12, full: 1.4, fullLift: 0.8, res: 2, font: 30, padX: 18, pillH: 50 } as const;
const DASH = { length: 1.8, gap: 1.3, width: 0.5, casing: 0.9, lift: 0.08 } as const;
/** Half-width of the framed ground area around the chosen door, metres. */
const FRAME_RADIUS = 9;
/**
 * Close-up look at the chosen door (2026-12-16 JST): from outside it (against `inward`), turned `side` along the
 * facade and raised `pitch` above level, radians. The framed block runs from the sill to the top of the close-up
 * label: `centre` metres above the sill, `half` its half-extent (m) on screen, so the label sits inside the frame.
 */
const CLOSE_UP = { side: 0.42, pitch: 0.2, centre: 1.78, half: 1.95 } as const;
/** Render-order lift for the chosen door: it draws after the atlas overlay and after every other door. */
const CHOSEN_ORDER = 8;

export const ACCESS_AMBER = 0xffa62b;
const SOURCED = { metal: 0xe2a13c, emissive: 0x2a1d0c, glass: 0xbcd3da, glow: 0xd9b27a } as const;
const MODELED = { metal: 0xa9927a, emissive: 0x241608, glass: 0xe9e2d6, glow: 0xa89a86 } as const;
/**
 * Sourced storefront finishes: champagne bronze casing, satin aluminium reveals and leaves, warm grey seals, a honed
 * stone sill and jamb shoes, warm light. Light enough to read as metal under the overview's even light.
 */
const FINISH = { bronze: 0xc9a46a, alu: 0xd3d5d2, seal: 0x4a443b, stone: 0x8a837a, shoe: 0x5e564b, warm: 0xffd49a, white: 0xf4f7f8 } as const;

/** Unsourced chosen door, close up: muted warm metal, cool slate pane, face tones (top, bottom, side, back, front). */
const XRAY = { metal: 0x9a8566, glass: 0x5f7385, glassOpacity: 0.62, frameOpacity: 0.94, shade: { top: 1.18, bottom: 0.62, side: 0.8, back: 0.7, front: 1 } } as const;
/** Sourced chosen door, close up: understated face tones, so the satin and champagne finishes keep their form. */
const SATIN_SHADE = { top: 1.08, bottom: 0.7, side: 0.86, back: 0.8, front: 1 } as const;

/** Where to look at the chosen door from: block centre and half-extent (m), and the unit direction from it to the camera. */
export type StoreAccessView = {
  box: THREE.Box3;
  closeUp: { center: THREE.Vector3; radius: number; offset: THREE.Vector3 } | null;
  dispose(): void;
};

/**
 * `full`: the whole authored approach is framed (overview distance), so every door keeps its overview-size label.
 * Otherwise the chosen door is seen close up: its label is the compact one and the other doors carry none, so no
 * other label can float over it.
 */
export function mountStoreAccess(scene: THREE.Scene, access: StoreAccess, index: number, lang: "ja" | "en", full = false): StoreAccessView {
  const group = new THREE.Group();
  group.name = "store-access";
  group.raycast = noRaycast;
  const owned: { dispose(): void }[] = [];
  const chosen = access.doors[index] ? index : 0;
  access.doors.forEach((door, i) => group.add(doorMarker(door, i === chosen, full, lang, owned)));
  if (access.approach && access.approach.length >= 2) {
    const strokes = approachStrokes(access.approach, owned);
    if (strokes) group.add(...strokes);
  }
  scene.add(group);
  group.updateMatrixWorld(true);
  const box = frameBox(access.doors[chosen]);
  let disposed = false;
  return {
    box,
    closeUp: closeUpOf(access.doors[chosen]),
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      for (const item of owned) item.dispose();
    },
  };
}

/** The chosen door with room for its frame, its label and the last steps of street in front of it. */
function frameBox(door: StoreDoor | undefined): THREE.Box3 {
  const box = new THREE.Box3();
  if (!door) return box;
  const [x, y, z] = door.point;
  box.min.set(x - FRAME_RADIUS, y - 0.5, z - FRAME_RADIUS);
  box.max.set(x + FRAME_RADIUS, y + DOOR.height + LABEL.fullLift + LABEL.full, z + FRAME_RADIUS);
  return box;
}

/** Unit renderer x, z into the store; the frame's own default (+z) when the data gives none or a zero vector. */
function inwardOf(door: StoreDoor): [number, number] {
  const [ix, iz] = door.inward ?? [0, 1];
  const length = Math.hypot(ix, iz);
  return length > 1e-9 ? [ix / length, iz / length] : [0, 1];
}

/**
 * The chosen door seen from its street (or passage) side: against its inward direction, turned a little along the
 * facade so the leaves and reveals read in depth, and a little above eye level. Only the camera uses it.
 */
function closeUpOf(door: StoreDoor | undefined): StoreAccessView["closeUp"] {
  if (!door) return null;
  const [x, y, z] = door.point;
  const [ix, iz] = inwardOf(door);
  // Local +x along the facade (the frame's rotation maps it to (iz, -ix)).
  const cs = Math.cos(CLOSE_UP.side), sn = Math.sin(CLOSE_UP.side);
  const hx = -ix * cs + iz * sn, hz = -iz * cs - ix * sn;
  const cp = Math.cos(CLOSE_UP.pitch);
  return {
    center: new THREE.Vector3(x, y + CLOSE_UP.centre, z),
    radius: CLOSE_UP.half,
    offset: new THREE.Vector3(hx * cp, Math.sin(CLOSE_UP.pitch), hz * cp).normalize(),
  };
}

function doorMarker(door: StoreDoor, chosen: boolean, full: boolean, lang: "ja" | "en", owned: { dispose(): void }[]): THREE.Group {
  const tone = door.source ? SOURCED : MODELED;
  const root = new THREE.Group();
  root.name = `store-access-door:${door.level}`;
  // A door on another level can project across the selected sill in a close-up.
  root.visible = chosen || full;
  root.raycast = noRaycast;
  const [x, y, z] = door.point;
  const [ix, iz] = inwardOf(door);
  root.position.set(x, y, z);
  // Local +z is the inward direction, local x runs along the facade.
  root.rotation.y = Math.atan2(ix, iz);

  const { height: H } = DOOR;
  const sourced = !!door.source;
  const lift = chosen ? CHOSEN_ORDER : 0;
  // Casing, reveals, rails and sill: one merged, vertex-coloured draw. Glass: one. Accents: one. Low metalness so the
  // bronze and satin read as their own colours, not as a near-black mirror of an empty environment.
  // Close up on the chosen door the scene has no reliable lighting, so its casing is unlit with understated face
  // shading from the normals (no lit material reading black). An unsourced one is a quiet x-ray marker over whatever
  // stands in front of it (stairs, railings): overlay, no depth test, never a passage.
  const closeChosen = chosen && !full;
  const xray = closeChosen && !sourced;
  const model = sourced ? storefront() : plainFrame(xray ? XRAY.metal : tone.metal);
  const frameGeometry = merged(model.metal);
  if (closeChosen) shadeFaces(frameGeometry, xray ? XRAY.shade : SATIN_SHADE);
  // The chosen frame is solid (opacity 1, depth written) but sorted with the overlays, after the atlas plates, so no
  // atlas slab or edge drawn through the station shell cuts across it.
  const metal = closeChosen
    ? new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: xray, opacity: xray ? XRAY.frameOpacity : 1, depthTest: !xray, depthWrite: !xray, fog: false, toneMapped: false })
    : new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: sourced ? 0.35 : 0.2, roughness: sourced ? 0.45 : 0.62, emissive: tone.emissive, emissiveIntensity: chosen ? 0.9 : 0.5, transparent: chosen, opacity: 1, depthWrite: true });
  const frameMesh = new THREE.Mesh(frameGeometry, metal);
  const frame = xray ? transparent(frameMesh, "store-access-frame", lift) : part(frameMesh, "store-access-frame", lift);
  owned.push(frameGeometry, metal);

  const glassGeometry = merged(model.glass);
  const glass = xray
    ? new THREE.MeshBasicMaterial({ color: XRAY.glass, transparent: true, opacity: XRAY.glassOpacity, side: THREE.DoubleSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false })
    : sourced
    ? new THREE.MeshStandardMaterial({ color: tone.glass, metalness: 0.05, roughness: 0.08, emissive: 0x16232a, transparent: true, opacity: chosen ? 0.34 : 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false })
    : new THREE.MeshBasicMaterial({ color: tone.glass, transparent: true, opacity: chosen ? 0.22 : 0.14, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
  const pane = transparent(new THREE.Mesh(glassGeometry, glass), "store-access-glass", lift + 1);
  owned.push(glassGeometry, glass);
  root.add(frame, pane);

  if (model.accents.length) {
    // Seal lines, safety bands, reflection streaks, the lintel downlight and the warm inset behind the glass.
    const accentGeometry = merged(model.accents);
    const accentMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: chosen ? 1 : 0.7, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
    root.add(transparent(new THREE.Mesh(accentGeometry, accentMaterial), "store-access-accents", lift + 2));
    owned.push(accentGeometry, accentMaterial);
  }

  // Threshold marker: a few muted ribs on the floor just outside the sill, inside the opening's width. The chosen
  // door's is drawn through the street above (a B1 door keeps its marker in the overview); other doors' are
  // depth-tested, so they never paint over the chosen one.
  const thresholdGeometry = thresholdRibs();
  const thresholdMaterial = new THREE.MeshBasicMaterial({ color: tone.glow, transparent: true, opacity: chosen ? 0.62 : 0.34, depthTest: !chosen, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  root.add(transparent(new THREE.Mesh(thresholdGeometry, thresholdMaterial), "store-access-threshold", lift + 3));
  owned.push(thresholdGeometry, thresholdMaterial);

  // Close up, only the chosen door is labelled; the whole-approach overview labels every door at overview size.
  const label = chosen || full ? labelSprite(door.name[lang] || door.name.ja, sourced, full, owned) : null;
  if (label) {
    // Just outside the door line, just above the lintel (the overview-size label floats higher, as before).
    label.renderOrder += lift;
    label.position.set(0, H + (full ? LABEL.fullLift : LABEL.gap) + label.scale.y / 2, -0.3);
    root.add(label);
  }
  root.updateMatrixWorld(true);
  return root;
}

/** Five slim ribs across the opening (2.6 m), 0.5 m deep in all, on the street side of the sill, 4 cm up. */
function thresholdRibs(): THREE.BufferGeometry {
  const ribs: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) {
    const rib = new THREE.PlaneGeometry(2.6, 0.06);
    rib.rotateX(-Math.PI / 2);
    rib.translate(0, 0.04, -0.46 - k * 0.11);
    ribs.push(rib);
  }
  return merged(ribs);
}

function labelSprite(text: string, sourced: boolean, full: boolean, owned: { dispose(): void }[]): THREE.Sprite | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const R = LABEL.res;
  const fontOf = (px: number) => `700 ${px}px system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", "Segoe UI", sans-serif`;
  let font = fontOf(LABEL.font * R);
  ctx.font = font;
  const h = LABEL.pillH * R;
  const textW = ctx.measureText(text).width;
  let w = Math.ceil(textW + 2 * LABEL.padX * R);
  // Close up the pill is never wider than maxW at its least height: a longer name gets a smaller font, never a cut.
  const maxAspect = LABEL.maxW / LABEL.minH;
  if (!full && w / h > maxAspect) {
    w = Math.floor(maxAspect * h);
    const scale = Math.max(0.4, (w - 2 * LABEL.padX * R) / Math.max(1, textW));
    font = fontOf(Math.floor(LABEL.font * R * scale));
  }
  canvas.width = w;
  canvas.height = h;
  ctx.font = font;
  const line = 3 * R, r = h / 2 - line;
  ctx.beginPath();
  ctx.moveTo(line + r, line);
  ctx.lineTo(w - line - r, line);
  ctx.arc(w - line - r, h / 2, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(line + r, h - line);
  ctx.arc(line + r, h / 2, r, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath();
  ctx.fillStyle = "rgba(24, 14, 2, 0.88)";
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = sourced ? "#ffb23f" : "#c9b08a";
  if (!sourced) ctx.setLineDash([7 * R, 5 * R]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#fff4dc";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, h / 2 + R, w - 2 * LABEL.padX * R);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  owned.push(texture, material);
  const sprite = transparent(new THREE.Sprite(material), "store-access-label", 4);
  // Close up: as tall as the band allows while the pill stays within maxW.
  const height = full ? LABEL.full : THREE.MathUtils.clamp(LABEL.maxW * h / w, LABEL.minH, LABEL.maxH);
  sprite.scale.set(height * w / h, height, 1);
  return sprite;
}

/**
 * Dashes along the approach: flat quads on the polyline itself (lifted a few centimetres), dash phase carried
 * across vertices so a dash bends with the path. A dark casing under each dash keeps it legible on light paving.
 */
function approachStrokes(points: ReadonlyArray<AccessPoint>, owned: { dispose(): void }[]): THREE.Mesh[] | null {
  const dashes = dashGeometry(points, DASH.width);
  const casing = dashGeometry(points, DASH.casing);
  if (!dashes || !casing) {
    dashes?.dispose(); casing?.dispose();
    return null;
  }
  const amber = new THREE.MeshBasicMaterial({ color: ACCESS_AMBER, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  const shade = new THREE.MeshBasicMaterial({ color: 0x1c1004, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  owned.push(dashes, casing, amber, shade);
  return [
    transparent(new THREE.Mesh(casing, shade), "store-access-approach-casing", 0),
    transparent(new THREE.Mesh(dashes, amber), "store-access-approach", 1),
  ];
}

function dashGeometry(points: ReadonlyArray<AccessPoint>, width: number): THREE.BufferGeometry | null {
  const period = DASH.length + DASH.gap;
  const positions: number[] = [];
  const index: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3();
  let travelled = 0;
  for (let i = 1; i < points.length; i++) {
    a.set(...points[i - 1]!);
    b.set(...points[i]!);
    const length = a.distanceTo(b);
    if (length < 1e-6) continue;
    dir.subVectors(b, a).divideScalar(length);
    side.set(-dir.z, 0, dir.x);
    if (side.lengthSq() < 1e-9) side.set(1, 0, 0);
    side.normalize().multiplyScalar(width / 2);
    const start = travelled, end = travelled + length;
    for (let k = Math.floor(start / period); k * period < end; k++) {
      const from = Math.max(k * period, start), to = Math.min(k * period + DASH.length, end);
      if (to - from < 0.05) continue;
      const p = a.clone().addScaledVector(dir, from - start), q = a.clone().addScaledVector(dir, to - start);
      const base = positions.length / 3;
      for (const [c, s] of [[p, -1], [p, 1], [q, 1], [q, -1]] as const) {
        positions.push(c.x + side.x * s, c.y + DASH.lift, c.z + side.z * s);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    travelled = end;
  }
  if (!index.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

type DoorParts = { metal: THREE.BufferGeometry[]; glass: THREE.BufferGeometry[]; accents: THREE.BufferGeometry[] };

/** A door with no committed source: the plain frame and pane it always had, in muted metal, nothing more. */
function plainFrame(metal: number): DoorParts {
  const { width: W, height: H, bar: B, depth: D } = DOOR;
  const glass = new THREE.PlaneGeometry(W - 2 * B, H - B);
  glass.translate(0, (H - B) / 2, 0);
  return {
    metal: [
      cbox(metal, B, H, D, -W / 2 + B / 2, H / 2, 0),
      cbox(metal, B, H, D, W / 2 - B / 2, H / 2, 0),
      cbox(metal, W, B, D, 0, H - B / 2, 0),
      cbox(metal, W - 2 * B, B * 0.35, D * 0.6, 0, H - B - B * 0.175, 0),
    ],
    glass: [glass],
    accents: [],
  };
}

/**
 * A sourced door as a schematic glass storefront inside the same opening (DOOR width and height, sill at the door
 * point): champagne-bronze casing with a proud head fascia and aluminium beads, a stepped satin reveal, the top
 * track, two bi-parting sliding leaves on offset planes, a ribbed threshold plate; seal lines, one safety band per
 * leaf, faint reflection streaks, a downlight line under the head and a warm inset behind the glass. No sign, no
 * mark, no text: those are the store's, and none is drawn.
 */
function storefront(): DoorParts {
  const { width: W, height: H } = DOOR;
  const { bronze, alu, seal, stone, shoe, warm, white } = FINISH;
  const CJ = 0.14, CD = 0.34, CH = 0.26;
  const xi = W / 2 - CJ, yi = H - CH;
  const xo = xi - 0.05, yo = yi - 0.05;
  const metal: THREE.BufferGeometry[] = [
    // Casing: jambs, head and the proud fascia across the head's street face.
    cbox(bronze, CJ, H, CD, -W / 2 + CJ / 2, H / 2, 0),
    cbox(bronze, CJ, H, CD, W / 2 - CJ / 2, H / 2, 0),
    cbox(bronze, W, CH, CD, 0, H - CH / 2, 0),
    cbox(bronze, W, CH * 0.7, 0.05, 0, H - CH * 0.35, -CD / 2 - 0.025),
    // Aluminium beads on the casing face along the opening.
    cbox(alu, 0.03, yi, 0.02, -xi + 0.015, yi / 2, -CD / 2 - 0.01),
    cbox(alu, 0.03, yi, 0.02, xi - 0.015, yi / 2, -CD / 2 - 0.01),
    // Stepped satin reveal, set back from the casing face.
    cbox(alu, 0.05, yi, 0.22, -xi + 0.025, yi / 2, 0.03),
    cbox(alu, 0.05, yi, 0.22, xi - 0.025, yi / 2, 0.03),
    cbox(alu, 2 * xi, 0.05, 0.22, 0, yi - 0.025, 0.03),
    // Top track the leaves hang from.
    cbox(alu, 2 * xo, 0.07, 0.1, 0, yo - 0.035, 0.02),
    // Jamb shoes: darker plinths at the foot of each jamb, so the casing stands on the floor.
    cbox(shoe, CJ, 0.12, CD + 0.04, -W / 2 + CJ / 2, 0.06, 0),
    cbox(shoe, CJ, 0.12, CD + 0.04, W / 2 - CJ / 2, 0.06, 0),
    // Honed stone sill between the shoes, its floor guide channel and satin ribs on the street side.
    cbox(stone, 2 * xi, 0.02, 0.62, 0, 0.01, -0.1),
    cbox(seal, 2 * xo, 0.008, 0.03, 0, 0.024, 0.02),
  ];
  for (let k = 0; k < 5; k++) metal.push(cbox(alu, 2 * xi - 0.06, 0.012, 0.02, 0, 0.026, -0.38 + k * 0.075));

  const glass: THREE.BufferGeometry[] = [];
  const accents: THREE.BufferGeometry[] = [];
  const top = yo - 0.08, bottom = 0.03, h = top - bottom, cy = (top + bottom) / 2;
  // Bi-parting leaves, meeting with a small overlap, on planes a few centimetres apart.
  for (const [x0, x1, zl] of [[-xo, 0.012, -0.01], [-0.012, xo, 0.05]] as const) {
    const mid = (x0 + x1) / 2, lw = x1 - x0, face = zl - 0.024;
    metal.push(
      cbox(alu, 0.045, h, 0.04, x0 + 0.0225, cy, zl),
      cbox(alu, 0.045, h, 0.04, x1 - 0.0225, cy, zl),
      cbox(alu, lw, 0.06, 0.04, mid, top - 0.03, zl),
      cbox(alu, lw, 0.1, 0.04, mid, bottom + 0.05, zl),
    );
    const gw = lw - 0.09, gh = h - 0.16;
    const pane = new THREE.PlaneGeometry(gw, gh);
    pane.translate(mid, bottom + 0.1 + gh / 2, zl);
    glass.push(pane);
    accents.push(
      quad(white, 0.42, gw, 0.06, mid, 1.15, face),
      quad(white, 0.16, 0.06, 1.3, mid - 0.25, 1.9, face, 0.5),
      quad(white, 0.11, 0.025, 1.0, mid + 0.06, 1.8, face, 0.5),
    );
  }
  accents.push(
    // Meeting-stile seal and the brush seal under the track.
    quad(seal, 0.85, 0.014, h, 0, cy, -0.036),
    quad(seal, 0.7, 2 * xo, 0.012, 0, top + 0.004, -0.036),
    // Warm inset behind the glass, a little stronger under the head.
    quad(warm, 0.2, 2 * xo, h, 0, cy, 0.16),
    quad(warm, 0.22, 2 * xo, 0.35, 0, top - 0.2, 0.15),
  );
  // Downlight line in the reveal head's soffit, street side of the track, facing down.
  const line = new THREE.PlaneGeometry(2 * xo - 0.2, 0.04);
  line.rotateX(Math.PI / 2);
  line.translate(0, yo - 0.002, -0.055);
  accents.push(painted(line, warm, 1));
  return { metal, glass, accents };
}

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/** Vertex colour (linear) on every vertex; with `alpha`, an RGBA attribute for the accent draw. */
function painted(g: THREE.BufferGeometry, hex: number, alpha?: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const size = alpha === undefined ? 3 : 4;
  const count = g.getAttribute("position").count;
  const data = new Float32Array(count * size);
  for (let i = 0; i < count; i++) {
    data[i * size] = c.r; data[i * size + 1] = c.g; data[i * size + 2] = c.b;
    if (alpha !== undefined) data[i * size + 3] = alpha;
  }
  g.setAttribute("color", new THREE.BufferAttribute(data, size));
  return g;
}

/** Scales each vertex colour by its face's normal (local frame: +y up, -z the street face), for unlit materials. */
function shadeFaces(g: THREE.BufferGeometry, k: { top: number; bottom: number; side: number; back: number; front: number }): void {
  const normal = g.getAttribute("normal"), color = g.getAttribute("color");
  if (!normal || !color) return;
  for (let i = 0; i < color.count; i++) {
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
    const f = ny > 0.5 ? k.top : ny < -0.5 ? k.bottom : Math.abs(nx) > 0.5 ? k.side : nz < 0 ? k.front : k.back;
    color.setXYZ(i, Math.min(1, color.getX(i) * f), Math.min(1, color.getY(i) * f), Math.min(1, color.getZ(i) * f));
  }
  color.needsUpdate = true;
}

function cbox(hex: number, w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return painted(box(w, h, d, x, y, z), hex);
}

/** A flat accent in the facade plane (local z), optionally tilted in that plane. */
function quad(hex: number, alpha: number, w: number, h: number, x: number, y: number, z: number, tilt = 0): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  if (tilt) g.rotateZ(tilt);
  g.translate(x, y, z);
  return painted(g, hex, alpha);
}

/** One geometry from same-attribute parts; the parts are freed. */
function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!g) throw new Error("store access: door parts do not merge");
  return g;
}

const noRaycast = () => {};

function part<T extends THREE.Object3D>(object: T, name: string, order: number): T {
  object.name = name;
  object.renderOrder = STORE_ACCESS_RENDER_ORDER + order;
  object.raycast = noRaycast;
  return object;
}

/** Transparent overlay parts: a zero draw count during an override-material pass skips them without touching visibility. */
function transparent<T extends THREE.Mesh | THREE.Sprite>(object: T, name: string, order: number): T {
  part(object, name, order);
  object.onBeforeRender = (_renderer, scene, _camera, geometry) => {
    if (scene.overrideMaterial) geometry.drawRange.count = 0;
  };
  object.onAfterRender = (_renderer, _scene, _camera, geometry) => {
    geometry.drawRange.count = Infinity;
  };
  return object;
}
