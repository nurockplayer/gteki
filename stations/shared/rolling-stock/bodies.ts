// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
/** Car bodies from the CAD models. A vehicle series is one lead car and one middle car, in `apps/web/public/trains/`;
 * a line is a livery: colours by the role each GLB material records. The door leaves are in doors.ts. Grand's trains.ts builds the interior. */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { material } from "../finish.ts";
import type { Series } from "./series.ts";

/** A role left out keeps the colour stored in the GLB. */
export type Livery = Readonly<Record<string, number>>;
export const LIVERIES = {
  saikyo: { band: 0x1f9d62, face_panel: 0x1f9d62 },
  keihin: { band: 0x1aa3de, face_panel: 0x1aa3de },
  // The Chūō face keeps a white centre; only the corners carry the orange.
  chuo: { band: 0xf26a21, face_panel: 0xf1f1ee, face_corners: 0xf26a21 },
  // The E235 has no waist band: the colour is on the panel over each door, the fade beside it and the lower face.
  // Yellow-green No. 6 as it reads on the car (about #7bab4f), not the brighter line colour of the signs.
  yamanote: { accent: 0x7bab4f, accent_fade: 0x8bb26a, face_panel: 0x7bab4f },
} as const satisfies Record<string, Livery>;
export type LiveryId = keyof typeof LIVERIES;
/** The series each livery is painted on; a line only wears a livery of its own series. */
export const LIVERY_SERIES: Record<LiveryId, Series> = { saikyo: "e233", keihin: "e233", chuo: "e233", yamanote: "e235" };
/** Liveries whose door leaves carry the line colour. The leaves are drawn by doors.ts. */
const DOOR: Partial<Record<LiveryId, number>> = { yamanote: LIVERIES.yamanote.accent };
export const isLivery = (s: string | null): s is LiveryId => !!s && s in LIVERIES;

/** What a car GLB records about itself, in its own frame: metres, rail top at y = 0, cab toward +z. */
export interface CarInfo { doors_z: number[]; door_y?: [number, number]; cab_depth?: number; display?: { y: number; z: number; w: number; h: number }; band_y?: [number, number] }
type Kind = "lead" | "mid";
interface Piece { role: string; bucket: string; color: THREE.Color; geometry: THREE.BufferGeometry }
interface Model { pieces: Piece[]; info: CarInfo }
const models = new Map<string, Model>(), merged = new Map<string, Map<string, THREE.BufferGeometry>>(), wear: Partial<Record<string, LiveryId>> = {};

const skin = {
  metal: () => material("metal", { metal: 0.85, rough: 0.34, local: true, side: THREE.DoubleSide }),
  paint: () => material("plain", { rough: 0.44, local: true, side: THREE.DoubleSide }),
  lit: () => material("plain", { emit: 1.7, local: true }),
};
/** What the bare metal of every body reflects. A scene without an `environment` has to give it one, or stainless steel renders almost black. */
export const reflect = (env: THREE.Texture) => {
  // At full strength the sides come out as white as the platform doors beside them.
  Object.assign(skin.metal(), { envMap: env, envMapIntensity: 0.5 });
};
let pane: THREE.MeshPhysicalMaterial | undefined;
/** Tinted from outside only, so a rider looking out still sees the scenery clearly. */
const glazing = () => (pane ??= new THREE.MeshPhysicalMaterial({ roughness: 0.05, metalness: 0, transparent: true, opacity: 0.74, depthWrite: false, envMapIntensity: 1.6, vertexColors: true }));

function read(scene: THREE.Object3D): Model {
  scene.updateMatrixWorld(true);
  const pieces: Piece[] = [];
  let info: CarInfo | undefined;
  scene.traverse(o => {
    info ??= (o.userData.gteki as { train?: CarInfo } | undefined)?.train;
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshStandardMaterial, role = String(m.userData.role ?? m.name), kind = String(m.userData.kind ?? "opaque");
    const geometry = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(geometry.attributes)) if (name !== "position" && name !== "normal") geometry.deleteAttribute(name);
    const bucket = (o.name.startsWith("VIS_pantograph") ? "+" : "") + (kind === "opaque" ? (m.metalness > 0.5 ? "metal" : "paint") : kind);
    pieces.push({ role, bucket, color: m.color.clone(), geometry });
  });
  if (!info) throw new Error("car GLB without extras.gteki.train");
  return { pieces, info };
}

const SERIES: readonly Series[] = ["e233", "e235"];
const fetched = async (file: string) => (await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}trains/${file}`)).scene as THREE.Object3D;
/** Load the car bodies before the first train is built. `as` dresses a line in another livery, to compare them.
 * `series` leaves out the bodies a scene never shows. */
export async function loadShells(as: Partial<Record<string, LiveryId>> = {}, load: (file: string) => Promise<THREE.Object3D> = fetched, series: readonly Series[] = SERIES) {
  for (const line of Object.keys(wear)) delete wear[line];
  Object.assign(wear, as);
  await Promise.all(series.flatMap(s => (["lead", "mid"] as const).map(async k => {
    const key = `${s}-${k}`;
    if (!models.has(key)) models.set(key, read(await load(`${key}.glb`)));
  })));
}

/** One geometry per bucket, with the livery baked into vertex colours: a train is a handful of draws whatever it wears. */
function dressed(series: Series, kind: Kind, id: LiveryId) {
  const key = `${series}-${kind}-${id}`, hit = merged.get(key);
  if (hit) return hit;
  const livery: Livery = LIVERIES[id], groups = new Map<string, THREE.BufferGeometry[]>(), c = new THREE.Color();
  for (const p of models.get(`${series}-${kind}`)!.pieces) {
    const g = p.geometry.clone(), n = g.attributes.position!.count, rgb = new Float32Array(n * 3);
    if (p.role in livery) c.set(livery[p.role]!); else c.copy(p.color);
    for (let i = 0; i < n; i++) rgb.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
    groups.set(p.bucket, [...(groups.get(p.bucket) ?? []), g]);
  }
  const out = new Map([...groups].map(([bucket, list]) => [bucket, mergeGeometries(list)!] as const));
  // Every train of this livery draws these, so leaving a ride must not free them (dispose in Grand's kit.ts).
  for (const g of out.values()) g.userData.shared = true;
  merged.set(key, out);
  return out;
}

export interface Shell { livery: Livery; display?: CarInfo["display"]; band?: [number, number]; door?: number; /** Top of the door opening above the rail. */ doorTop?: number;
  /** Add the bodies of these cars: `z` is the car centre, `end` −1 for a cab facing −z, +1 for one facing +z. */
  add(to: THREE.Group, cars: readonly { z: number; end: -1 | 0 | 1; pantograph: boolean }[]): void }
/** The body for this line's trains, or nothing when no livery is named after the line or its GLBs are not loaded. */
export function shell(line: string): Shell | undefined {
  const series = isLivery(line) ? LIVERY_SERIES[line] : undefined, lead = series && models.get(`${series}-lead`);
  if (!series || !lead || !models.has(`${series}-mid`)) return undefined;
  const worn = wear[line], id: LiveryId | undefined = worn && LIVERY_SERIES[worn] === series ? worn : isLivery(line) ? line : undefined;
  if (!id || LIVERY_SERIES[id] !== series) return undefined;
  return {
    livery: LIVERIES[id], display: lead.info.display, band: lead.info.band_y, door: DOOR[id], doorTop: lead.info.door_y?.[1],
    add(to, cars) {
      const t = new THREE.Object3D();
      for (const kind of ["lead", "mid"] as const) for (const [bucket, geometry] of dressed(series, kind, id)) {
        const extra = bucket.startsWith("+"), name = extra ? bucket.slice(1) : bucket;
        const list = cars.filter(c => (kind === "lead") === (c.end !== 0) && (!extra || c.pantograph));
        if (!list.length) continue;
        const clear = name === "glass", lit = name === "lit";
        const mat = clear ? glazing() : skin[name as keyof typeof skin]();
        mat.vertexColors = true;
        const mesh = new THREE.InstancedMesh(geometry, mat, list.length);
        list.forEach((c, i) => { t.position.set(0, 0, c.z); t.rotation.y = c.end < 0 ? Math.PI : 0; t.updateMatrix(); mesh.setMatrixAt(i, t.matrix); });
        mesh.castShadow = !clear && !lit; mesh.receiveShadow = !clear;
        if (clear) mesh.renderOrder = 4;
        mesh.computeBoundingSphere(); mesh.name = `shell-${kind}-${bucket}`;
        to.add(mesh);
      }
    },
  };
}
