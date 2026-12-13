// Astra parity (2026-12-14 JST, #2204): Ikebukuro Central B1 (the concourse around the JR Central gates) in the
// Yamanote rally's look, like the Shinjuku B1 slice (astraB1.ts): honed grey stone floor with a soft
// reflection on the high tier, an off-white panel soffit with rows of cased luminaires instead of the bare
// tubes, ivory piers and walls on a dark skirt. Ikebukuro draws each role as one station-wide mesh, so
// the floor and soffit are overlays cut to the Central hall (fading out at its edges) and the skirts are
// skin bands limited to it; the rest of the station keeps the global skin. Look only: walk,
// collision, routes and POIs are untouched. `?floor=sheen` leaves out the reflection, as on Shinjuku.
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { astraShellMark, markAstraShell, type AstraShellBand } from "@gteki/scene-api";
import { astraFinishFor, astraNoiseGLSL } from "./astraSkin.ts";
import { ceilingIndex, eyeLevelMirror, luminaireGrid, luminaires, mirrorFloor, HOUSING_LENGTH, ROW_PITCH } from "./astraKit.ts";

/** The hall runs 20° off east (central-look.ts alongX/alongY), i.e. (cos 20°, sin 20°) in renderer x/z. */
const AXIS = new THREE.Vector2(Math.cos(Math.PI / 9), Math.sin(Math.PI / 9));
/** A rectangle in hall coordinates: along = (x, z)·axis, across = (x, z)·(−axis.z, axis.x). */
export type HallRect = { axis: THREE.Vector2; along: [number, number]; across: [number, number] };
/**
 * The Central B1 concourse in the renderer frame (z = −ENU y), floor at 27.91 m: the diagonal hall from the
 * Central West end past both JR Central gates to the Central passage (c_w, c_mid, g_jr_c1, g_jr_c2, c_g2,
 * c_c), stopping short of the East concourse (c_e1, raised floor) and the west corridor south of it.
 */
export const CENTRAL_B1: HallRect & { floorY: number } = { axis: AXIS, along: [-100, 5], across: [-78, -40], floorY: 27.91 };
/** Axis-aligned boxes [minX, minZ, maxX, maxZ] for the skin's skirt bands, inside the hall. */
const SKIRT_BOXES: Array<[number, number, number, number]> = [[-64, -92, -9, -58], [-30, -80, 8, -44]];
/** Ceilings this far above the floor belong to the concourse (metres). */
const CEILING_BAND: [number, number] = [2.2, 5];
/** Overlays fade out over this distance inside the hall edge, so the old look meets the new one softly. */
const FADE_M = 1.5;

const hallCoords = (rect: HallRect, x: number, z: number): [number, number] =>
  [x * rect.axis.x + z * rect.axis.y, -x * rect.axis.y + z * rect.axis.x];
/** Whether (x, z) lies in the rect shrunk by `inset` metres. */
export function inHall(rect: HallRect, x: number, z: number, inset = 0): boolean {
  const [a, c] = hallCoords(rect, x, z);
  return a > rect.along[0] + inset && a < rect.along[1] - inset && c > rect.across[0] + inset && c < rect.across[1] - inset;
}

/** Clip a triangle to the rect in plan (Sutherland–Hodgman); returns the clipped polygon (empty when outside). */
export function clipTriangleXZ(tri: readonly THREE.Vector3[], rect: HallRect): THREE.Vector3[] {
  let poly = [...tri];
  const { x: ax, y: az } = rect.axis;
  // Half-planes n·(x, z) ≥ d.
  const planes: Array<[number, number, number]> = [[ax, az, rect.along[0]], [-ax, -az, -rect.along[1]],
    [-az, ax, rect.across[0]], [az, -ax, -rect.across[1]]];
  for (const [nx, nz, at] of planes) {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
      const da = a.x * nx + a.z * nz - at, db = b.x * nx + b.z * nz - at;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) out.push(a.clone().lerp(b, da / (da - db)));
    }
    poly = out;
    if (poly.length < 3) return [];
  }
  return poly;
}

/**
 * World triangles of `mesh` that pass `keep` (world normal, mean height), clipped to the rect and
 * fanned back into triangles; positions are world metres.
 */
export function hallTriangles(mesh: THREE.Mesh, rect: HallRect, keep: (normal: THREE.Vector3, y: number) => boolean): number[] {
  mesh.updateWorldMatrix(true, false);
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, index = mesh.geometry.index;
  const count = index ? index.count : pos.count;
  const out: number[] = [];
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
    const [a, b, c] = tri as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const hall = tri.map((v) => hallCoords(rect, v.x, v.z));
    if (hall.every(([u]) => u < rect.along[0]) || hall.every(([u]) => u > rect.along[1]) ||
      hall.every(([, v]) => v < rect.across[0]) || hall.every(([, v]) => v > rect.across[1])) continue;
    n.subVectors(b, a).cross(e.subVectors(c, a));
    if (n.lengthSq() < 1e-12) continue;
    n.normalize();
    if (!keep(n, (a.y + b.y + c.y) / 3)) continue;
    const poly = clipTriangleXZ(tri, rect);
    // Keep the source winding: the fan of a clipped polygon turns the same way as its triangle.
    for (let k = 1; k + 1 < poly.length; k++) for (const v of [poly[0]!, poly[k]!, poly[k + 1]!]) out.push(v.x, v.y, v.z);
  }
  return out;
}

const edgeGLSL = /* glsl */ `
  uniform vec4 ikbRect;
  uniform vec2 ikbAxis;
  // 1 inside the hall, 0 at its edge: the overlays hand over to the station's own look.
  float ikbEdge(vec2 p){
    vec2 h = vec2(dot(p, ikbAxis), dot(p, vec2(-ikbAxis.y, ikbAxis.x)));
    vec2 d = min(h-ikbRect.xy, ikbRect.zw-h);
    return smoothstep(0., ${FADE_M.toFixed(2)}, min(d.x, d.y));
  }`;
const rectUniforms = (rect: HallRect) => ({
  ikbRect: { value: new THREE.Vector4(rect.along[0], rect.across[0], rect.along[1], rect.across[1]) },
  ikbAxis: { value: rect.axis },
});

/**
 * Honed grey stone over the skin's warm day tile: a multiply pass, so the bake, grout and lamp pools stay.
 * The high tier keeps a lighter tint because the floor mirror takes the stone down another stop.
 */
function stoneTint(rect: HallRect, mirror: boolean) {
  return new THREE.ShaderMaterial({
    name: "astra-ikb-stone",
    uniforms: { ...rectUniforms(rect), tint: { value: mirror ? new THREE.Vector3(0.8, 0.86, 0.95) : new THREE.Vector3(0.71, 0.77, 0.85) } },
    vertexShader: /* glsl */ `
      varying vec3 world;
      void main(){
        world = (modelMatrix*vec4(position,1.)).xyz;
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world;
      uniform vec3 tint;
      ${edgeGLSL}
      ${astraNoiseGLSL}
      void main(){
        vec2 p = world.xz;
        // Slabs vary a little in tone, like honed granite; the cloud is broad, never a pattern.
        float cloud = noise(p*.35)*.6+noise(p*1.7)*.4;
        vec3 m = tint*(.95+.09*cloud);
        gl_FragColor = vec4(mix(vec3(1.), m, ikbEdge(p)), 1.);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    // result = floor * tint (no colour-space step: a ratio, not a colour).
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
}

/**
 * The rally's concourse soffit in an off-white, a hair warm: a 0.6 m panel grid along the hall with
 * fine seams, lit evenly with a gentle lift under each luminaire row; it fades into the old ceiling at the hall edge.
 */
function soffit(rect: HallRect, rowOffset: number) {
  return new THREE.ShaderMaterial({
    name: "astra-ikb-soffit",
    uniforms: { ...rectUniforms(rect), axis: { value: AXIS }, rowOffset: { value: rowOffset } },
    vertexShader: /* glsl */ `
      varying vec3 world;
      void main(){
        world = (modelMatrix*vec4(position,1.)).xyz;
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 world;
      uniform vec2 axis;
      uniform float rowOffset;
      ${edgeGLSL}
      ${astraNoiseGLSL}
      void main(){
        vec2 p = world.xz;
        float along = dot(p, axis), across = dot(p, vec2(-axis.y, axis.x));
        vec2 g = vec2(along, across)/.6;
        vec2 d = abs(fract(g)-.5)*.6;
        vec2 w = fwidth(g)*.6;
        float seam = max(1.-smoothstep(.004, .004+w.x*1.5, .3-d.x), 1.-smoothstep(.004, .004+w.y*1.5, .3-d.y));
        float tone = .97+.05*hash(floor(g))+.03*noise(p*.8);
        float row = abs(mod(across-rowOffset+${(ROW_PITCH / 2).toFixed(2)}, ${ROW_PITCH.toFixed(2)})-${(ROW_PITCH / 2).toFixed(2)});
        float lit = .8+.28*exp(-row*row*.9);
        vec3 c = vec3(.6,.588,.556)*tone*lit*(1.-.22*seam);
        float dist = distance(world, cameraPosition);
        c = mix(c, vec3(.27,.26,.237), smoothstep(5.,48.,dist)*.33);
        gl_FragColor = vec4(c, ikbEdge(p));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}

/** The kit's mirror strength here: Ikebukuro's lamps sit lower over a paler stone, so the full sheen reads wet. */
const MIRROR_STRENGTH = 0.7;

/**
 * Fade the kit's floor mirror out at the hall edge and soften it (its shader is the kit's; patched in place,
 * or left whole when its text has changed).
 */
function fadeMirror(mirror: Reflector, rect: HallRect): boolean {
  const material = mirror.material as THREE.ShaderMaterial;
  const [head, main] = material.fragmentShader.split("void main(){");
  if (!head || !main || !main.includes("vec2 p = world.xz;")) return false;
  Object.assign(material.uniforms, rectUniforms(rect));
  material.fragmentShader = `${head}${edgeGLSL}\nvoid main(){` +
    main.replace(/\bstrength\b/g, "ikbStrength").replace("vec2 p = world.xz;", `vec2 p = world.xz;\n        float ikbStrength = strength*ikbEdge(p)*${MIRROR_STRENGTH.toFixed(2)};`);
  return true;
}

/** The dark skirt as skin bands (axis-aligned boxes only, so two boxes cover the hall). */
const skirt = (floorY: number, height: number, color: number): AstraShellBand[] =>
  SKIRT_BOXES.map((box) => ({ color, y: [floorY - 0.05, floorY + height], box }));

/**
 * A clone of `material` the skin paints with the dark skirt inside the hall (skin bands, vertical faces
 * only); it keeps the source's finish and cladding panels.
 */
function skirted(material: THREE.Material, bands: AstraShellBand[]): THREE.Material | null {
  if (material instanceof THREE.ShaderMaterial) return null;
  const finish = astraFinishFor(material);
  if (!finish || finish === "lit" || finish === "glass") return null;
  const mark = astraShellMark(material);
  const twin = material.clone();
  twin.name = material.name;
  markAstraShell(twin, { ...(mark?.panels ? { panels: mark.panels } : {}), ...(mark?.lamps ? { lamps: mark.lamps } : {}), finish, bands });
  return twin;
}

/** Hide the old 1.2 m fixture boxes (36 indices each, central-look.ts) whose centre lies in the hall. */
function hideOldFixtures(mesh: THREE.Mesh, rect: HallRect, low: number, high: number): (() => void) | null {
  const geometry = mesh.geometry, index = geometry.index;
  if (!index || index.count % 36) return null;
  mesh.updateWorldMatrix(true, false);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const keep: number[] = [];
  const p = new THREE.Vector3(), c = new THREE.Vector3();
  let hidden = 0;
  for (let o = 0; o < index.count; o += 36) {
    c.set(0, 0, 0);
    for (let k = o; k < o + 36; k++) c.add(p.fromBufferAttribute(pos, index.getX(k)));
    c.multiplyScalar(1 / 36).applyMatrix4(mesh.matrixWorld);
    if (inHall(rect, c.x, c.z) && c.y > low && c.y < high) { hidden++; continue; }
    for (let k = o; k < o + 36; k++) keep.push(index.getX(k));
  }
  if (!hidden) return null;
  geometry.setIndex(keep);
  mesh.userData.astraIkbHiddenFixtures = hidden;
  return () => { geometry.setIndex(index); delete mesh.userData.astraIkbHiddenFixtures; };
}

function overlay(positions: number[], material: THREE.Material, name: string, renderOrder: number) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.renderOrder = renderOrder;
  // Look only: never a walk, camera or skin target.
  mesh.userData.astraSkin = false;
  mesh.raycast = () => {};
  return mesh;
}

/** Dress Ikebukuro Central B1. Returns a disposer that restores every material and fixture and removes what it added. */
export function dressIkebukuroCentral(root: THREE.Object3D, camera: THREE.Camera, search: string, highQuality: boolean): (() => void) | null {
  const byRole = new Map<string, THREE.Mesh>();
  for (const child of root.children) child.traverse((o) => {
    const role = o.userData.gteki_role as string | undefined;
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.visible && role && !byRole.has(role)) byRole.set(role, o);
  });
  const floor = byRole.get("floor"), ceiling = byRole.get("ceiling");
  if (!floor || !ceiling) return null;
  const rect: HallRect = CENTRAL_B1, { floorY } = CENTRAL_B1;
  const added: THREE.Object3D[] = [];
  const owned: Array<{ dispose(): void }> = [];
  const undo: Array<() => void> = [];
  const reflect = highQuality && new URLSearchParams(search).get("floor") !== "sheen";

  // Floor: the walking surface at the concourse datum (gate thresholds and stair landings sit within 6 cm).
  const floorPositions = hallTriangles(floor, rect, (n, y) => n.y > 0.95 && Math.abs(y - floorY) < 0.06);
  const stoneMaterial = stoneTint(rect, reflect);
  owned.push(stoneMaterial);
  const stone = overlay(floorPositions, stoneMaterial, "astra-ikb-stone", 0.9);
  root.attach(stone);
  added.push(stone);
  let mirrorFaded = false;
  if (reflect && floorPositions.length) {
    const flat = new THREE.BufferGeometry();
    flat.setAttribute("position", new THREE.Float32BufferAttribute(floorPositions, 3));
    const source = new THREE.Mesh(flat);
    const mirror = mirrorFloor([source], floorY, "astra-ikb-mirror");
    flat.dispose();
    mirrorFaded = fadeMirror(mirror, rect);
    eyeLevelMirror(mirror, camera, floorY - 0.5, floorY + 5.5);
    // Only while the eye is in or near the hall: from the far gates it is in view but never seen, and each
    // reflection pass draws the station again.
    const draw = mirror.onBeforeRender, strength = (mirror.material as THREE.ShaderMaterial).uniforms.strength!;
    mirror.onBeforeRender = function (renderer, scene, eye, geometry, material, group) {
      if (eye === camera && !inHall(rect, eye.position.x, eye.position.z, -12)) { strength.value = 0; return; }
      draw.call(this, renderer, scene, eye, geometry, material, group);
    };
    root.attach(mirror);
    added.push(mirror);
  }

  // Soffit: the level ceilings over the concourse, 3 mm below the old surface.
  const low = floorY + CEILING_BAND[0], high = floorY + CEILING_BAND[1];
  const ceilingPositions = hallTriangles(ceiling, rect, (n, y) => Math.abs(n.y) > 0.95 && y > low && y < high);
  for (let i = 1; i < ceilingPositions.length; i += 3) ceilingPositions[i]! -= 0.003;
  const rowOffset = 0;
  const soffitMaterial = soffit(rect, rowOffset);
  owned.push(soffitMaterial);
  const soffitMesh = overlay(ceilingPositions, soffitMaterial, "astra-ikb-soffit", 0);
  root.attach(soffitMesh);
  added.push(soffitMesh);

  // Cased luminaires on the rally grid along the hall, only where the soffit is fully drawn.
  const ceilingAt = ceilingIndex([ceiling], low, high);
  const hall = new THREE.Box3();
  for (const a of rect.along) for (const c of rect.across) hall.expandByPoint(new THREE.Vector3(a * AXIS.x - c * AXIS.y, floorY, a * AXIS.y + c * AXIS.x));
  const reach = HOUSING_LENGTH / 2 + 0.2;
  const spots = luminaireGrid(hall, AXIS, ceilingAt, (x, z) =>
    [-1, 1].every((s) => inHall(rect, x + AXIS.x * reach * s, z + AXIS.y * reach * s, FADE_M)), rowOffset);
  if (spots.length) {
    const fixtures = luminaires(spots, "astra-ikb");
    root.attach(fixtures);
    added.push(fixtures);
  }
  const fixturesMesh = byRole.get("light_fixtures");
  const restoreFixtures = fixturesMesh ? hideOldFixtures(fixturesMesh, rect, low - 0.6, high) : null;
  if (restoreFixtures) undo.push(restoreFixtures);

  // Piers and walls: ivory on a dark skirt (rally pier skirt 0.41 m, wall skirt 0.3 m) inside the hall.
  const swapped: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
  for (const [role, height, color] of [["barriers", 0.41, 0x3a464d], ["wall", 0.3, 0x424d54]] as const) {
    const mesh = byRole.get(role);
    if (!mesh || Array.isArray(mesh.material)) continue;
    const twin = skirted(mesh.material, skirt(floorY, height, color));
    if (!twin) continue;
    owned.push(twin);
    swapped.push([mesh, mesh.material]);
    mesh.material = twin;
  }

  root.userData.astraIkebukuro = {
    floorTris: floorPositions.length / 9, ceilingTris: ceilingPositions.length / 9, fixtures: spots.length,
    hiddenFixtures: fixturesMesh?.userData.astraIkbHiddenFixtures ?? 0, mirror: reflect, mirrorFaded, skirts: swapped.length,
  };

  return () => {
    for (const o of added) {
      o.removeFromParent();
      if (o instanceof Reflector) o.dispose();
      else if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) [o.material].flat().forEach((m) => m.dispose());
    }
    for (const [mesh, material] of swapped.reverse()) mesh.material = material;
    for (const f of undo) f();
    for (const resource of owned) resource.dispose();
    delete root.userData.astraIkebukuro;
  };
}

/**
 * Kit columns in Central B1 (ikebukuro_kit_columns, built after the scene) take the same dark skirt.
 * Runs on every dresser pass; meshes already dressed or skinned are skipped. Returns null when nothing changed.
 */
export function dressIkebukuroPiers(root: THREE.Object3D): (() => void) | null {
  const bands = skirt(CENTRAL_B1.floorY, 0.41, 0x3a464d);
  const twins = new Map<THREE.Material, THREE.Material | null>();
  const swapped: Array<[THREE.Mesh, THREE.Material]> = [];
  const bounds = new THREE.Box3();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.gteki_role !== "kit_column" || o.userData.astraIkbPier || Array.isArray(o.material)) return;
    if (o instanceof THREE.InstancedMesh) {
      if (!o.boundingBox) o.computeBoundingBox();
      bounds.copy(o.boundingBox!);
    } else {
      o.geometry.computeBoundingBox();
      bounds.copy(o.geometry.boundingBox!);
    }
    o.updateWorldMatrix(true, false);
    bounds.applyMatrix4(o.matrixWorld);
    const centre = bounds.getCenter(new THREE.Vector3());
    if (!inHall(CENTRAL_B1, centre.x, centre.z) || Math.abs(bounds.min.y - CENTRAL_B1.floorY) > 0.3) return;
    if (!twins.has(o.material)) twins.set(o.material, skirted(o.material, bands));
    const twin = twins.get(o.material);
    o.userData.astraIkbPier = true;
    if (!twin) return;
    swapped.push([o, o.material]);
    o.material = twin;
  });
  if (!swapped.length) return null;
  root.userData.astraIkebukuroPiers = (root.userData.astraIkebukuroPiers ?? 0) + swapped.length;
  return () => {
    for (const [mesh, material] of swapped) { mesh.material = material; delete mesh.userData.astraIkbPier; }
    for (const twin of twins.values()) twin?.dispose();
    root.userData.astraIkebukuroPiers -= swapped.length;
  };
}
