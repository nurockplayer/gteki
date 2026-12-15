// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { AccessPoint, StoreAccess, StoreDoor } from "./storeAccess.ts";

/**
 * Store access overlay, in the existing explorer scene: each modeled door as a polished amber cut-metal frame with a
 * lit glass threshold and a screen-facing label led by its level ("1F 明治通り口" / "1F Meiji-dori entrance"), and
 * the authored street approach, if the data has one, as a discrete dashed amber stroke. Amber keeps it apart from
 * the cyan verified route.
 *
 * Everything stands on the data's own points: the frame's sill is the door point at its authored height, turned to
 * its inward direction; dashes follow the approach polyline vertex for vertex. Doors with no committed source get a
 * muted frame and a dashed label border, so they never read like a sourced door.
 *
 * Nothing is pickable or animated, nothing in the scene is changed, and dispose() frees every geometry, material and
 * texture it made. Override-material passes (GTAO, ID masks) skip the transparent parts.
 */

export const STORE_ACCESS_RENDER_ORDER = 34;

const DOOR = { width: 3.2, height: 3, bar: 0.2, depth: 0.32 } as const;
const LABEL = { height: 1.4, lift: 1.2, res: 2, font: 30, padX: 18, pillH: 50 } as const;
const DASH = { length: 1.8, gap: 1.3, width: 0.5, casing: 0.9, lift: 0.08 } as const;
/** Half-width of the framed ground area around the chosen door, metres. */
const FRAME_RADIUS = 9;

export const ACCESS_AMBER = 0xffa62b;
const SOURCED = { metal: 0xe2a13c, emissive: 0x5c3000, glass: 0xfff0c8, glow: 0xffc463 } as const;
const MODELED = { metal: 0xa9927a, emissive: 0x241608, glass: 0xe9e2d6, glow: 0xd8b98a } as const;

export type StoreAccessView = { box: THREE.Box3; dispose(): void };

export function mountStoreAccess(scene: THREE.Scene, access: StoreAccess, index: number, lang: "ja" | "en"): StoreAccessView {
  const group = new THREE.Group();
  group.name = "store-access";
  group.raycast = noRaycast;
  const owned: { dispose(): void }[] = [];
  const chosen = access.doors[index] ? index : 0;
  access.doors.forEach((door, i) => group.add(doorMarker(door, i === chosen, lang, owned)));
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
  box.max.set(x + FRAME_RADIUS, y + DOOR.height + LABEL.lift + LABEL.height, z + FRAME_RADIUS);
  return box;
}

function doorMarker(door: StoreDoor, chosen: boolean, lang: "ja" | "en", owned: { dispose(): void }[]): THREE.Group {
  const tone = door.source ? SOURCED : MODELED;
  const root = new THREE.Group();
  root.name = `store-access-door:${door.level}`;
  root.raycast = noRaycast;
  const [x, y, z] = door.point;
  const [ix, iz] = door.inward ?? [0, 1];
  root.position.set(x, y, z);
  // Local +z is the inward direction, local x runs along the facade.
  root.rotation.y = Math.atan2(ix, iz);

  const { width: W, height: H, bar: B, depth: D } = DOOR;
  // Cut-metal frame: two jambs, a lintel and a chamfer strip inside the lintel, one merged draw.
  const parts = [
    box(B, H, D, -W / 2 + B / 2, H / 2, 0),
    box(B, H, D, W / 2 - B / 2, H / 2, 0),
    box(W, B, D, 0, H - B / 2, 0),
    box(W - 2 * B, B * 0.35, D * 0.6, 0, H - B - B * 0.175, 0),
  ];
  const frameGeometry = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  const metal = new THREE.MeshStandardMaterial({ color: tone.metal, metalness: door.source ? 0.85 : 0.35, roughness: door.source ? 0.28 : 0.6, emissive: tone.emissive, emissiveIntensity: chosen ? 1 : 0.6 });
  const frame = part(new THREE.Mesh(frameGeometry, metal), "store-access-frame", 0);
  owned.push(frameGeometry, metal);

  // Light glass in the opening.
  const glassGeometry = new THREE.PlaneGeometry(W - 2 * B, H - B);
  glassGeometry.translate(0, (H - B) / 2, 0);
  const glass = new THREE.MeshBasicMaterial({ color: tone.glass, transparent: true, opacity: chosen ? 0.3 : 0.18, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
  const pane = transparent(new THREE.Mesh(glassGeometry, glass), "store-access-glass", 1);
  owned.push(glassGeometry, glass);

  // Lit threshold on the floor, straddling the door line; drawn through the street so a B1 door still shows.
  const glowGeometry = new THREE.PlaneGeometry(W, 1.8);
  glowGeometry.rotateX(-Math.PI / 2);
  glowGeometry.translate(0, 0.03, 0);
  const glowMaterial = new THREE.MeshBasicMaterial({ color: tone.glow, transparent: true, opacity: chosen ? 0.55 : 0.32, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  const glow = transparent(new THREE.Mesh(glowGeometry, glowMaterial), "store-access-threshold", 2);
  owned.push(glowGeometry, glowMaterial);

  root.add(frame, pane, glow);
  const label = labelSprite(door.name[lang] || door.name.ja, !!door.source, owned);
  if (label) {
    // Just outside the door line, above the lintel.
    label.position.set(0, H + LABEL.lift + LABEL.height / 2, -0.4);
    root.add(label);
  }
  root.updateMatrixWorld(true);
  return root;
}

function labelSprite(text: string, sourced: boolean, owned: { dispose(): void }[]): THREE.Sprite | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const R = LABEL.res;
  const font = `700 ${LABEL.font * R}px system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", "Segoe UI", sans-serif`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width + 2 * LABEL.padX * R);
  const h = LABEL.pillH * R;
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
  ctx.fillText(text, w / 2, h / 2 + R);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  owned.push(texture, material);
  const sprite = transparent(new THREE.Sprite(material), "store-access-label", 4);
  sprite.scale.set(LABEL.height * w / h, LABEL.height, 1);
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

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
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
