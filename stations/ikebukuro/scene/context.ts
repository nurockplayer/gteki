// Street-level context layer (issue #39): PLATEAU surface buildings around the exits, built by tools/gis
// (`gis context-glb`), visual only. Truth stays in gteki/*.json; nothing here adds a route, a walkable surface
// or a collider. Uses ctx.THREE so it shares the explorer's three instance.
import type * as THREE_NS from "three";
import type { StationBundle } from "@gteki/schema";
import { stairwellWells } from "../../../apps/web/src/explorer/stairwellCut.ts";
import { fromLocal, X18_FRAME, X18_MOUTH } from "./exit18_mouth.ts";
import { kioskLining } from "./kiosk-lining.ts";
import { EXIT_KIOSKS } from "./exitKiosks.ts";
import { X25_MOUTH } from "./exit25_mouth.ts";
import { ringSides, X32_MOUTH } from "./exit32_mouth.ts";
import { EXIT35_FRAME } from "./exit35-finish.ts";

type ThreeNS = typeof THREE_NS;
type Corners = readonly { point: THREE_NS.Vector3 }[];
type Opening = {
  planes: ((p: THREE_NS.Vector3) => number)[];
  intersectsBounds: (polygon: Corners) => boolean;
  /** Cut only these source triangles (world corners); absent: every triangle. */
  only?: (mesh: THREE_NS.Mesh, triangle: Corners) => boolean;
};

/** The context GLB for a quality level. Both files are listed on the `street-context` asset in station.json. */
export const CONTEXT_GLB = { low: "assets/ikebukuro_context_low.glb", high: "assets/ikebukuro_context_high.glb" } as const;

/**
 * Where the camera must be (renderer y, metres TP) for the context to show, relative to the street floor's
 * render elevation (`streetY`, 32.5 m for Ikebukuro).
 *
 * - below: the highest camera seen walking B1 is about 31.4 m (head at a 29.05 m floor, held under a 31.7 m
 *   ceiling by the follow camera's ceiling blockers), 1.1 m under `streetY`. A walker on the street (or at
 *   the top of an exit stair, 31.3 m at the lowest exit) has the camera at ~32 m or higher in the default
 *   follow pose. So the camera must be within 1 m of the street height.
 * - above: the follow camera sits at most 9 m (max zoom) above the head, ~10 m up at `streetY`; the overview
 *   camera (Explorer.frameAll) sits near 300 m, so 25 m above the street keeps every walking pose and
 *   excludes overview by a wide margin.
 * - the overview orbit can be zoomed down to any height, so `contextVisibleAt` also needs the scene fog:
 *   the explorer removes it in overview (OverviewLook) and the street backdrop always has one while walking.
 */
export const CONTEXT_GATE = { below: 1, above: 25 } as const;

/**
 * Whether the context should be shown for this camera. `streetY` null (no street floor) never shows it.
 * `fogged` is whether the scene has fog this frame (false in overview).
 */
export function contextVisibleAt(cameraY: number, streetY: number | null, fogged = true): boolean {
  if (streetY === null || !fogged || !Number.isFinite(cameraY)) return false;
  return cameraY >= streetY - CONTEXT_GATE.below && cameraY <= streetY + CONTEXT_GATE.above;
}

/** The street floor's render elevation, as the explorer reads it: the highest non-intermediate ordinal-0 floor. */
export function streetRenderY(floors: readonly { ordinal: number | null; intermediate: boolean; renderElevationM: number }[]): number | null {
  const streets = floors.filter((f) => f.ordinal === 0 && !f.intermediate);
  return streets.length ? Math.max(...streets.map((f) => f.renderElevationM)) : null;
}

/** Facade brightness at pavement level, and the height above it where the shading ends. */
const CONTEXT_GROUND_SHADE = 0.68;
const CONTEXT_GROUND_SHADE_M = 12;
/** The road surface: dark enough to read as asphalt against the pale facades. */
export const CONTEXT_ROAD_COLOR = 0x62635f;

/**
 * Pale concrete, unlit by the scene's rig: the station's lights are a faint hemisphere (baked B1 lighting),
 * so a Lambert material would read near-black outside. The shading is a fixed sun and sky term in the
 * shader, so adding the context changes no light count and recompiles nothing else. Its look comes from the
 * explorer's street fog and haze (this material takes fog). Falls back to a flat colour if a shader chunk the
 * patch anchors on is missing in a future three.
 */
export function createContextMaterial(THREE: ThreeNS, options: { color?: number; streetY?: number | null; facade?: boolean } = {}): THREE_NS.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: options.color ?? 0xb9b5ad, side: THREE.DoubleSide });
  // Facades darken toward the pavement, so the walls around an exit are not one flat pale surface (#858 item 4).
  const streetY = options.streetY ?? null;
  const facade = options.facade === true && streetY !== null;
  const groundShade = streetY === null ? "" : `outgoingLight *= mix( ${CONTEXT_GROUND_SHADE.toFixed(2)}, 1.0, smoothstep( ${streetY.toFixed(2)}, ${(streetY + CONTEXT_GROUND_SHADE_M).toFixed(2)}, vCtxY ) );`;
  mat.name = "ctx_concrete";
  mat.onBeforeCompile = (shader) => {
    const v = shader.vertexShader, f = shader.fragmentShader;
    if (!(v.includes("#include <common>") && v.includes("#include <begin_vertex>") && f.includes("#include <common>") && f.includes("#include <opaque_fragment>"))) return;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vCtxN;\nvarying float vCtxY;${facade ? "\nvarying vec3 vCtxPos;" : ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvCtxY = ( modelMatrix * vec4( transformed, 1.0 ) ).y;\nvCtxN = normalize( mat3( modelMatrix ) * normal );${facade ? "\nvCtxPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;" : ""}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vCtxN;\nvarying float vCtxY;${facade ? `
varying vec3 vCtxPos;
float ctxEdge( float edge, float value ) {
  #if __VERSION__ >= 300 || defined( GL_OES_standard_derivatives )
    float w = max( fwidth( value ), 0.0001 );
    return smoothstep( edge - w, edge + w, value );
  #else
    return step( edge, value );
  #endif
}
float ctxBand( float a, float b, float value ) { return ctxEdge( a, value ) - ctxEdge( b, value ); }
float ctxHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
// 1 while a centimetre-scale line still covers pixels, 0 once it would alias (far bays keep only the glass mass).
float ctxDetail( float value ) {
  #if __VERSION__ >= 300 || defined( GL_OES_standard_derivatives )
    return 1.0 - smoothstep( 0.025, 0.1, fwidth( value ) );
  #else
    return 0.5;
  #endif
}
// Bounded interior parallax (2026-12-17 JST): where the ray through a pane, slope s per metre of depth, meets a room
// behind it (floor f, ceiling c, depth d, facade metres). xy along and height at the hit, z 1 soffit / -1 floor /
// 0 back wall, w hit depth over d.
vec4 ctxRoom( vec2 s, float a, float h, float f, float c, float d ) {
  float t = min( d, max( 0.0, s.y > 0.0 ? ( c - h ) / s.y : ( h - f ) / max( - s.y, 0.0001 ) ) );
  return vec4( a + s.x * t, h + s.y * t, t < d ? sign( s.y ) : 0.0, t / d );
}
// Soffit glowing toward the glass, satin floor, back wall with faint 0.9 m panel reveals; unlit rooms stay dusk grey.
vec3 ctxLight( vec4 hit, vec3 lamp, float lit ) {
  float reveal = ( 1.0 - ctxEdge( 0.012, abs( mod( hit.x + 0.45, 0.9 ) - 0.45 ) ) ) * ctxDetail( hit.x );
  float lum = hit.z > 0.5 ? mix( 0.22, 1.0, lit ) * ( 1.0 - 0.55 * hit.w ) : hit.z < -0.5 ? mix( 0.16, 0.34, lit ) * ( 1.0 - 0.4 * hit.w ) : mix( 0.18, 0.62, lit ) * ( 1.0 - 0.2 * reveal );
  return mix( vec3( 0.40, 0.43, 0.48 ), lamp, lit ) * lum;
}` : ""}`)
      .replace(
        "#include <opaque_fragment>",
        [
          "vec3 ctxN = normalize( vCtxN );",
          "if ( ! gl_FrontFacing ) ctxN = - ctxN;",
          "vec3 ctxSun = normalize( vec3( 0.45, 0.75, 0.4 ) );",
          "outgoingLight *= 0.55 + 0.28 * max( dot( ctxN, ctxSun ), 0.0 ) + 0.17 * ( 0.5 + 0.5 * ctxN.y );",
          ...(groundShade ? [groundShade] : []),
          ...(facade ? [`
float ctxHeight = vCtxPos.y - ${streetY!.toFixed(2)};
float ctxFloor = mod( ctxHeight - 4.0, 3.6 );
float ctxAlong = abs( ctxN.x ) > abs( ctxN.z ) ? vCtxPos.z : vCtxPos.x;
float ctxMullion = abs( mod( ctxAlong + 0.9, 1.8 ) - 0.9 );
float ctxWindow = ctxBand( 1.1, 2.5, ctxFloor ) * ctxEdge( 0.075, ctxMullion );
float ctxFrame = max( ctxBand( 1.04, 2.56, ctxFloor ) - ctxWindow, 0.0 );
float ctxSlab = 1.0 - ctxEdge( 0.025, min( ctxFloor, 3.6 - ctxFloor ) );
float ctxWall = 1.0 - step( 0.5, abs( ctxN.y ) );
float ctxGround = ctxEdge( 0.0, ctxHeight ) * ( 1.0 - ctxEdge( 4.0, ctxHeight ) );
float ctxUpper = ctxEdge( 4.0, ctxHeight );
float ctxFine = ctxDetail( ctxAlong ) * ctxDetail( ctxHeight );
float ctxVar = ctxHash( vec2( floor( ( ctxAlong + 0.9 ) / 1.8 ), floor( ( ctxHeight - 4.0 ) / 3.6 ) ) ) - 0.5;
// One key per flat facade plane (its offset and facing), never per fragment: neighbouring blocks differ, a wall is stable.
float ctxKey = ctxHash( vec2( floor( dot( vCtxPos.xz, ctxN.xz ) * 0.25 ), dot( floor( ctxN.xz * 2.0 + 0.5 ), vec2( 1.0, 5.0 ) ) ) );
vec3 ctxTone = mix( vec3( 1.06, 1.02, 0.95 ), vec3( 0.95, 0.98, 1.02 ), step( 0.55, ctxKey ) ) * ( 0.92 + 0.16 * fract( ctxKey * 13.7 ) );
// Upper storeys catch the low sun of the street's duskLight; the pavement stays in shade.
float ctxDusk = smoothstep( 4.0, 30.0, ctxHeight ) * max( dot( ctxN, normalize( vec3( 1.0, 0.36, -1.42 ) ) ), 0.0 );
// Laminated glass reflects a soft sky over a ring of neighbouring blocks; the reflection follows the camera.
vec3 ctxV = normalize( vCtxPos - cameraPosition );
vec3 ctxR = reflect( ctxV, ctxN );
ctxR.y += 0.035 * ctxVar;
float ctxAz = floor( atan( ctxR.z, ctxR.x + 0.0001 ) * 4.0 );
vec3 ctxSky = mix( vec3( 0.86, 0.68, 0.54 ), vec3( 0.30, 0.37, 0.50 ), smoothstep( 0.05, 0.8, ctxR.y ) );
// View slope per metre behind the glass, clamped so grazing views stay within about a bay.
vec2 ctxS = clamp( vec2( abs( ctxN.x ) > abs( ctxN.z ) ? ctxV.z : ctxV.x, ctxV.y ) / max( - dot( ctxV, ctxN ), 0.3 ), -2.5, 2.5 );
float ctxM = mod( ctxAlong + 0.9, 1.8 ) - 0.9;
// A few lit floors per facade, bay by bay; the rest show dim rooms, never a void.
float ctxLit = step( 0.82, ctxHash( vec2( ctxKey * 61.0, floor( ( ctxHeight - 4.0 ) / 3.6 ) ) ) ) * ( 0.75 + 0.5 * ctxVar );
float ctxBayKey = ctxHash( vec2( floor( ( ctxAlong + 3.6 ) / 7.2 ), ctxKey * 17.0 + 3.0 ) );
float ctxOpen = step( 0.2, ctxBayKey );
float ctxShopLit = step( 0.45, ctxBayKey );
vec3 ctxCity = mix( vec3( 0.17, 0.175, 0.18 ), vec3( 0.31, 0.30, 0.29 ), ctxHash( vec2( ctxAz, 3.0 ) ) ) * mix( 0.6, 1.0, smoothstep( -0.5, 0.0, ctxR.y ) );
vec3 ctxEnv = mix( ctxCity, ctxSky, smoothstep( -0.015, 0.015, ctxR.y - 0.03 - 0.14 * ctxHash( vec2( ctxAz, 7.0 ) ) ) );
float ctxRefl = mix( 0.30, 0.88, 0.05 + 0.95 * pow( 1.0 - clamp( dot( - ctxV, ctxN ), 0.0, 1.0 ), 5.0 ) );
float ctxSunLit = 0.9 + 0.12 * max( dot( ctxN, ctxSun ), 0.0 );
// Mullion and sill reveals: 0.12 m deep frames hide the glass on the side away from the camera.
vec3 ctxRevealC = mix( vec3( 0.46, 0.47, 0.49 ), ctxEnv, 0.35 ) * ctxSunLit;
vec3 ctxRoomC = ctxLight( ctxRoom( ctxS, ctxAlong, ctxFloor, 0.15, 3.0, 2.5 + 3.0 * ctxKey ), vec3( 0.90, 0.90, 0.85 ), ctxLit ) * vec3( 0.78, 0.84, 0.86 );
vec3 ctxGlass = mix( ctxRoomC * ( 1.0 + 0.12 * ctxVar ), ctxEnv * vec3( 0.80, 0.88, 0.96 ), ctxRefl ) * ctxSunLit;
ctxGlass *= 1.0 - 0.42 * ctxEdge( 2.34, ctxFloor ) - 0.14 * ( 1.0 - ctxEdge( 0.13, ctxMullion ) ) * ctxFine;
ctxGlass = mix( ctxGlass, ctxRevealC, clamp( ctxBand( 0.075, 0.075 + 0.12 * abs( ctxS.x ), ctxM * sign( ctxS.x ) ) + ctxBand( 1.1, 1.1 + 0.12 * max( ctxS.y, 0.0 ), ctxFloor ), 0.0, 1.0 ) );
float ctxPilaster = 1.0 - ctxEdge( 0.2, abs( mod( ctxAlong + 3.6, 7.2 ) - 3.6 ) );
float ctxStore = ctxBand( 0.4, 2.6, ctxHeight ) * ctxEdge( 0.06, ctxMullion ) * ( 1.0 - ctxPilaster ) * ctxOpen;
float ctxStoreFrame = max( ctxBand( 0.34, 2.66, ctxHeight ) * ( 1.0 - ctxPilaster ) * ctxOpen - ctxStore, 0.0 );
// Ground storey: display recesses 1.4-2.6 m deep under a luminous soffit, or a dim lobby; a few bays are solid stone.
vec3 ctxShop = mix( ctxLight( ctxRoom( ctxS, ctxAlong, ctxHeight, 0.25, 2.75, 1.4 + 1.2 * ctxBayKey ), vec3( 0.98, 0.86, 0.70 ), ctxShopLit ) * 0.9, ctxEnv * 0.85, ctxRefl * 0.75 ) * ctxSunLit * ( 1.0 - 0.35 * ctxEdge( 2.35, ctxHeight ) );
ctxShop = mix( ctxShop, ctxRevealC, ctxBand( 0.06, 0.06 + 0.12 * abs( ctxS.x ), ctxM * sign( ctxS.x ) ) );
ctxShop = mix( ctxShop, vec3( 1.0, 0.84, 0.64 ) * 0.95, 0.75 * ctxShopLit * ctxBand( 2.38, 2.5, ctxHeight ) );
float ctxFascia = ctxBand( 2.8, 3.4, ctxHeight ) * ( 1.0 - ctxPilaster );
float ctxPlinth = ctxBand( 0.0, 0.25, ctxHeight );
// Satin aluminium: lit sill, shaded head under the stone, darker gasket line at the glass.
vec3 ctxAlu = vec3( 0.93, 0.98, 1.05 ) * ( 1.0 + 0.10 * ( 1.0 - ctxEdge( 1.1, ctxFloor ) ) - 0.32 * ctxEdge( 2.5, ctxFloor ) );
ctxAlu *= 1.0 - 0.45 * ctxFine * max( ctxBand( 1.075, 2.525, ctxFloor ) * ctxEdge( 0.05, ctxMullion ) - ctxWindow, 0.0 );
outgoingLight *= mix( vec3( 1.0 ), vec3( 0.87 ) * ctxTone * ( 1.0 - 0.1 * ( 1.0 - ctxOpen ) * ctxFine * ( 1.0 - ctxEdge( 0.008, min( ctxMullion, abs( mod( ctxHeight + 0.45, 0.9 ) - 0.45 ) ) ) ) ), ctxWall * ctxGround );
outgoingLight *= mix( vec3( 1.0 ), ctxTone * mix( vec3( 1.0 ), vec3( 1.16, 1.06, 0.96 ), ctxDusk ) * ( 1.0 + 0.04 * ctxVar ), ctxWall * ctxUpper * ( 1.0 - ctxFrame - ctxWindow ) );
outgoingLight *= mix( vec3( 1.0 ), ctxAlu, ctxWall * ( ctxUpper * ctxFrame + ctxGround * ctxStoreFrame ) );
outgoingLight *= mix( vec3( 1.0 ), vec3( 0.91, 0.89, 0.86 ), ctxWall * ctxFascia );
outgoingLight *= mix( vec3( 1.0 ), vec3( 0.66, 0.66, 0.67 ), ctxWall * ctxPlinth );
outgoingLight = mix( outgoingLight, ctxGlass, ctxWall * ctxUpper * ctxWindow );
outgoingLight = mix( outgoingLight, ctxShop, ctxWall * ctxStore );
outgoingLight *= 1.0 - ctxWall * ( 0.18 * ctxUpper * ctxSlab * ctxFine + 0.45 * ctxBand( 2.7, 2.8, ctxHeight ) * ( 1.0 - ctxPilaster ) );
outgoingLight *= 1.0 - 0.26 * ctxWall * ctxEdge( 0.0, ctxHeight ) * ( 1.0 - smoothstep( 0.0, 0.8, ctxHeight ) );
${kioskLining()}`] : []),
          "#include <opaque_fragment>",
        ].join("\n"),
      );
  };
  mat.customProgramCacheKey = () => `gteki-ctx-concrete:${streetY}:${options.facade === true}`;
  return mat;
}

/**
 * Dress a loaded context GLB: the shared daylight material on every mesh, nothing else changed (names, roles
 * and geometry stay as the GIS tool wrote them). Returns the meshes.
 */
export function dressContext(gltfScene: THREE_NS.Object3D, material: THREE_NS.Material, roadMaterial: THREE_NS.Material = material): THREE_NS.Mesh[] {
  const meshes: THREE_NS.Mesh[] = [];
  gltfScene.traverse((o) => {
    const m = o as THREE_NS.Mesh;
    if (!m.isMesh) return;
    m.material = /^ctx_road_/.test(m.name) ? roadMaterial : material;
    m.castShadow = false;
    m.receiveShadow = false;
    meshes.push(m);
  });
  return meshes;
}

/**
 * Hook the camera of each frame onto an object that is drawn every frame anyway (no extra draw call), and
 * report its height and whether the scene had fog. The hook reads the camera before the frame it is used in,
 * so a gate decision lags the camera by one frame. Returns a disposer that restores the object's own hook.
 */
export function trackCamera(probe: THREE_NS.Object3D): { read(): { y: number; fogged: boolean } | null; dispose(): void } {
  let seen: { y: number; fogged: boolean } | null = null;
  const previous = probe.onBeforeRender;
  probe.onBeforeRender = function (this: THREE_NS.Object3D, renderer, scene, camera, geometry, material, group) {
    seen = { y: camera.matrixWorld.elements[13]!, fogged: scene.fog != null };
    previous.call(this, renderer, scene, camera, geometry, material, group);
  };
  return {
    read: () => seen,
    dispose() {
      probe.onBeforeRender = previous;
    },
  };
}

/**
 * How far from a street node (m, horizontal) a building triangle can still matter to the follow camera: the
 * longest boom (9 m over the head, ~9.3 m with the clearance) plus the few metres a walker can stray from the
 * node on the exit's top landing. Buildings further out cannot be between the walker and the camera.
 */
export const BLOCKER_REACH_M = 20;

/** Where `mesh.layers` puts a blocker that is switched off: no ray the explorer casts (layer 0) tests it. */
const OFF_LAYER = 1;

export interface ContextBlockers {
  /**
   * The StationScene.cameraBlockers entries: one mesh per street node, never in the scene graph, empty until
   * `fill`. The explorer reads cameraBlockers once when buildScene resolves, then builds its camera targets and
   * ray trees from that list, so the meshes must exist then and are filled in place later.
   */
  meshes: THREE_NS.Mesh[];
  /** Fill from the loaded context: the `ctx_bldg_*` triangles within reach of each node. Roads are never used. Returns the triangle count. */
  fill(contextScene: THREE_NS.Object3D): number;
  /** Switch the blockers on (street level) or off (underground, overview): off, no camera ray tests them at all. */
  setActive(on: boolean): void;
  /** Triangles the blockers currently hold. */
  triangles(): number;
  /** Free the geometry and empty the blockers; `fill` does nothing afterwards. */
  dispose(): void;
}

/**
 * Camera-only blockers for the street context's buildings (the follow camera must not end up inside one; the
 * context material is double-sided). Not walkable, not colliders: only meant for `StationScene.cameraBlockers`.
 *
 * The geometry is a spatial subset of the building triangles, one small mesh per street node (`centers`, renderer
 * space), because the explorer ray-tests a mesh against its bounding sphere and box first and builds its triangle
 * tree only at load: a mesh filled later is scanned triangle by triangle, so many small tight meshes keep a ray
 * from scanning the whole district (the high variant has ~120k building triangles; each node's share is a few
 * hundred). The meshes hold world-space positions and stay outside the scene graph, so the overview framing, the
 * label occluders and the sign cut never see them.
 */
export function createContextBlockers(THREE: ThreeNS, centers: readonly THREE_NS.Vector3[], reach: number = BLOCKER_REACH_M): ContextBlockers {
  // One degenerate triangle far below the world: ray-testable (a mesh without positions is not), never hit,
  // rejected by the bounding box on the first test.
  const empty = new THREE.BufferGeometry();
  empty.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9).fill(-1e6), 3));
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  material.name = "ctx_blocker";
  const meshes = centers.map((_, i) => {
    const m = new THREE.Mesh(empty, material);
    m.name = `ctx_blocker_${i}`;
    m.userData.gteki_role = "camera_blocker";
    m.userData.gteki_source = "plateau";
    m.visible = false;
    m.frustumCulled = false;
    m.layers.set(OFF_LAYER);
    return m;
  });
  let disposed = false;
  let held = 0;
  const own = new Set<THREE_NS.BufferGeometry>();

  const release = () => {
    for (const g of own) g.dispose();
    own.clear();
    for (const m of meshes) m.geometry = empty;
    held = 0;
  };

  return {
    meshes,
    fill(contextScene) {
      if (disposed) return 0;
      release();
      contextScene.updateMatrixWorld(true);
      const buckets: number[][] = centers.map(() => []);
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      const r2 = reach * reach;
      contextScene.traverse((o) => {
        const mesh = o as THREE_NS.Mesh;
        if (!mesh.isMesh || !/^ctx_bldg_/.test(mesh.name)) return;
        const pos = mesh.geometry.getAttribute("position");
        const index = mesh.geometry.getIndex();
        const count = Math.floor((index ? index.count : pos.count) / 3);
        const vertex = (t: number, k: number, out: THREE_NS.Vector3) => out.fromBufferAttribute(pos, index ? index.getX(t * 3 + k) : t * 3 + k).applyMatrix4(mesh.matrixWorld);
        for (let t = 0; t < count; t++) {
          vertex(t, 0, a); vertex(t, 1, b); vertex(t, 2, c);
          const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x);
          const z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
          for (let i = 0; i < centers.length; i++) {
            const { x, z } = centers[i]!;
            // Distance from the node to the triangle's horizontal bounding box.
            const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
            if (dx * dx + dz * dz <= r2) buckets[i]!.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
          }
        }
      });
      buckets.forEach((verts, i) => {
        if (verts.length === 0) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts), 3));
        g.computeBoundingSphere();
        g.computeBoundingBox();
        own.add(g);
        meshes[i]!.geometry = g;
        held += verts.length / 9;
      });
      return held;
    },
    setActive(on) {
      for (const m of meshes) m.layers.set(on && !disposed ? 0 : OFF_LAYER);
    },
    triangles: () => held,
    dispose() {
      disposed = true;
      release();
      for (const m of meshes) m.layers.set(OFF_LAYER);
      empty.dispose();
      material.dispose();
    },
  };
}

/** Longest stretch of context cutting between yields to the event loop. */
const YIELD_MS = 8;
/** Triangles whose combined world box pre-selects the openings worth testing. */
const CHUNK_TRIANGLES = 256;

/** Keep visual context out of the station's street-exit stair footprints, down to the lower floor. */
export async function cutContextStairOpenings(THREE: ThreeNS, root: THREE_NS.Object3D, bundle: StationBundle): Promise<number> {
  const streetFloors = new Set(bundle.floors.filter(f => f.ordinal === 0 && !f.intermediate).map(f => f.id));
  const exits = new Set(bundle.nodes.filter(n => n.kind === "exit" && streetFloors.has(n.floorId)).map(n => n.id));
  const wells = stairwellWells(bundle, e => !e.closed && (exits.has(e.from) || exits.has(e.to)));
  // Exit 18's closure frame (exit18_mouth.ts): u along the closure from the mouth, w across it. Renderer (x, y, z) = ENU (x, z, -y).
  const [ox, oy] = fromLocal(0, 0, 0), [ux, uy] = fromLocal(1, 0, 0), [wx, wy] = fromLocal(0, 1, 0);
  const x18U = (p: THREE_NS.Vector3) => (p.x - ox) * (ux - ox) - (p.z + oy) * (uy - oy);
  const x18W = (p: THREE_NS.Vector3) => (p.x - ox) * (wx - ox) - (p.z + oy) * (wy - oy);
  const openings: Opening[] = wells.flatMap(well => {
    const legacyRoadLid = well.edgeId === "se_j__x42" || well.edgeId === "se_j__x43";
    const x35 = well.edgeId === "e_low__x35";
    // These five graph openings overlap road triangles above their stair tops in both shipped GLBs.
    const x22 = well.edgeId === "n_c__x22";
    const roadLid = legacyRoadLid || x35 || x22 || well.edgeId === "s41_f__x41";
    const margin = legacyRoadLid ? 0.2 : 0;
    // Exit 18 (2026-12-16 JST): the graph flight runs under the surveyed street slab and does not follow the surveyed
    // lower flights, so it keeps #1592's 3 m pad round the whole flight, but only below the slab's underside (TP 32.77,
    // under the roads at 32.78+) and only behind the surveyed end wall under the mouth (u >= -wall): the pad no longer
    // notches the frontage in front of the mouth. The open top is the surveyed closure with its ring, cut below.
    const x18 = well.edgeId === "w_n__x18";
    // Exit 25's graph extends south under the pavement and beyond the east wall. Keep that void below the
    // surveyed soffit only; the street and the hut base follow the inner closure instead.
    const x25 = well.edgeId === X25_MOUTH.edgeId;
    // Exit 32 (2026-12-17 JST): the graph flight lies 0.8–1.0 m west of the surveyed opening, so its rects stop at the
    // slab's underside (TP 31.755). The street above opens only at the surveyed closure and ring, cut below.
    const x32 = well.edgeId === X32_MOUTH.edgeId;
    // The kiosks' graph strips extend below intact streets and miss the sides of
    // the real openings. Only their measured inner rings reach through the slab.
    const kiosk = EXIT_KIOSKS.find(k => k.edgeId === well.edgeId);
    const upperY = roadLid ? Math.max(well.upperY, streetRenderY(bundle.floors)! + 0.05)
      : x18 ? Math.min(well.upperY, X18_MOUTH.lowerCeiling)
      : x25 ? Math.min(well.upperY, X25_MOUTH.lowerCeiling)
      : x32 ? Math.min(well.upperY, X32_MOUTH.lowerCeiling)
      : kiosk ? Math.min(well.upperY, kiosk.lowerCeiling) : well.upperY;
    const rects = [...well.rects];
    if (x35) {
      // Both the road and the city backing can show above the sloping stair roof.
      // Cut to the same inner walls all the way from the entrance to the rear return.
      const { mouth, left, right, along: a, across: b } = EXIT35_FRAME;
      const end = 10.4;
      const along = new THREE.Vector3(a[0], 0, -a[1]);
      const across = new THREE.Vector3(b[0], 0, -b[1]);
      const center = well.arrival.clone()
        .addScaledVector(along, (mouth + end) / 2).addScaledVector(across, (left + right) / 2);
      const halfLength = (end - mouth) * along.length() / 2;
      const halfWidth = (right - left) * across.length() / 2;
      rects.push({ center, along: along.normalize(), across: across.normalize(), halfLength, halfWidth, rise: 0 });
    }
    if (well.edgeId === "s41_f__x41") {
      // The shipped x41 tread mesh is 2.94 m wide, wider than the graph's 2.2 m flight: cut its corners
      // (foot left, foot right, top left).
      const foot = new THREE.Vector3(76.8, 0, 48.181);
      const along = new THREE.Vector3(83.538, 0, 38.594).sub(foot), across = new THREE.Vector3(79.206, 0, 49.873).sub(foot);
      const center = foot.clone().addScaledVector(along, 0.5).addScaledVector(across, 0.5);
      rects.push({ center, along: along.clone().normalize(), across: across.clone().normalize(),
        halfLength: along.length() / 2, halfWidth: across.length() / 2, rise: 0 });
    }
    if (x22) {
      // The surveyed flight is 8.4 m wide and the graph runs near its east edge. The city ground (31 m) and the PARCO
      // block's base would otherwise lid the rest of it: open to both side walls, from the foot to past the landing.
      const along = new THREE.Vector3(0.9062, 0, 0.4229), across = new THREE.Vector3(0.4229, 0, -0.9062);
      const center = new THREE.Vector3(72.5, 0, -118).addScaledVector(along, 3.7).addScaledVector(across, 3.65);
      rects.push({ center, along, across, halfLength: 4.9, halfWidth: 4.6, rise: 0 });
    }
    return rects.map(rect => {
      const halfWidth = x18 ? 2.741 / 2 + 3 : rect.halfWidth + margin;
      const halfLength = rect.halfLength + (x18 ? 3 : margin);
      const along = (p: THREE_NS.Vector3) => (p.x - rect.center.x) * rect.along.x + (p.z - rect.center.z) * rect.along.z;
      const across = (p: THREE_NS.Vector3) => (p.x - rect.center.x) * rect.across.x + (p.z - rect.center.z) * rect.across.z;
      const behindMouth = (p: THREE_NS.Vector3) => x18U(p) + X18_MOUTH.wall;
      return {
        // A long facade (notably beside x15) can cross the underground box in
        // projection. Leave its original triangles intact above the kiosk.
        ...(kiosk ? { only: (mesh: THREE_NS.Mesh, tri: Corners) =>
          !mesh.name.startsWith("ctx_bldg_") || tri.every(v => v.point.y <= kiosk.top) } : {}),
        planes: [
          (p: THREE_NS.Vector3) => along(p) + halfLength,
          (p: THREE_NS.Vector3) => halfLength - along(p),
          (p: THREE_NS.Vector3) => p.y - well.lowerY,
          (p: THREE_NS.Vector3) => upperY - p.y,
          (p: THREE_NS.Vector3) => across(p) + halfWidth,
          (p: THREE_NS.Vector3) => halfWidth - across(p),
          ...(x18 ? [behindMouth] : []),
        ],
        intersectsBounds: (polygon: readonly { point: THREE_NS.Vector3 }[]) => {
          let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity, minY = Infinity, maxY = -Infinity;
          for (const { point } of polygon) {
            const u = along(point), v = across(point);
            minU = Math.min(minU, u); maxU = Math.max(maxU, u);
            minV = Math.min(minV, v); maxV = Math.max(maxV, v);
            minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
          }
          return minU <= halfLength && maxU >= -halfLength && minV <= halfWidth && maxV >= -halfWidth && minY <= upperY && maxY >= well.lowerY
            && (!x18 || polygon.some(({ point }) => behindMouth(point) >= 0));
        },
      };
    });
  });
  if (wells.some(well => well.edgeId === "s39_f__x39")) {
    // The surveyed x39 enclosure includes the lower turn outside the graph's flight rectangles.
    const footprint = new THREE.Box3(new THREE.Vector3(168.1, 29.29, 178.31), new THREE.Vector3(176.35, 35.05, 182.55));
    const { min, max } = footprint, polygonBounds = new THREE.Box3();
    openings.push({
      planes: [p => p.x - min.x, p => max.x - p.x, p => p.y - min.y, p => max.y - p.y, p => p.z - min.z, p => max.z - p.z],
      intersectsBounds: (polygon: readonly { point: THREE_NS.Vector3 }[]) => polygonBounds.setFromPoints(polygon.map(vertex => vertex.point)).intersectsBox(footprint),
    });
  }
  if (wells.some(well => well.edgeId === "w_n__x18")) {
    // The surveyed x18 closure and the sill/coping ring the mouth draws round it (exit18_mouth.ts), from the B1 floor to
    // 5 cm over the closure (a road lid). Everything outside the ring stays: roads, kerbs and facades.
    const { top, wall: t, b1Floor } = X18_MOUTH, { length: L, width: Wd } = X18_FRAME, u = x18U, w = x18W;
    const y0 = b1Floor, y1 = top + 0.05;
    openings.push({
      planes: [p => u(p) + t, p => L + t - u(p), p => w(p) + t, p => Wd + t - w(p), p => p.y - y0, p => y1 - p.y],
      intersectsBounds: (polygon: readonly { point: THREE_NS.Vector3 }[]) => {
        let minU = Infinity, maxU = -Infinity, minW = Infinity, maxW = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const { point } of polygon) {
          const pu = u(point), pw = w(point);
          minU = Math.min(minU, pu); maxU = Math.max(maxU, pu); minW = Math.min(minW, pw); maxW = Math.max(maxW, pw);
          minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
        }
        return minU <= L + t && maxU >= -t && minW <= Wd + t && maxW >= -t && minY <= y1 && maxY >= y0;
      },
    });
  }
  if (wells.some(well => well.edgeId === X25_MOUTH.edgeId)) {
    // Exit 25 (2026-12-17 JST). The pavement and the level underside of the stair hut (TP 32.164 high /
    // 32.200 low) both span the PLATEAU opening. Stop at the inner edge, without clipping the curb, roof
    // or even the few millimetres of west wall overlapping the opening in the building model.
    const { inner, lowerCeiling, top } = X25_MOUTH;
    const sides = ringSides(inner).map(f => (p: THREE_NS.Vector3) => f(p.x, -p.z));
    openings.push({
      planes: [...sides, p => p.y - lowerCeiling, p => top - p.y],
      intersectsBounds: polygon => polygon.some(({ point }) => point.y >= lowerCeiling) && polygon.some(({ point }) => point.y <= top)
        && sides.every(side => polygon.some(({ point }) => side(point) >= 0)),
      only: (mesh, [a, b, c]) => mesh.name.startsWith("ctx_road_")
        || (mesh.name.startsWith("ctx_bldg_") && a!.point.y === b!.point.y && b!.point.y === c!.point.y),
    });
  }
  for (const { edgeId, inner, lowerCeiling, top } of EXIT_KIOSKS) {
    if (!wells.some(w => w.edgeId === edgeId)) continue;
    // Street sheets can have a grade. Only the level base of each building
    // shell is a lid: keep even the x26 side wall next to the upper tread.
    const sides = ringSides(inner).map(f => (p: THREE_NS.Vector3) => f(p.x, -p.z));
    openings.push({
      planes: [...sides, p => p.y - lowerCeiling, p => top - p.y],
      intersectsBounds: polygon => polygon.some(({ point }) => point.y >= lowerCeiling) && polygon.some(({ point }) => point.y <= top)
        && sides.every(side => polygon.some(({ point }) => side(point) >= 0)),
      only: (mesh, [a, b, c]) => mesh.name.startsWith("ctx_road_")
        || (mesh.name.startsWith("ctx_bldg_") && a!.point.y === b!.point.y && b!.point.y === c!.point.y),
    });
  }
  const x32Well = wells.find(well => well.edgeId === X32_MOUTH.edgeId);
  if (x32Well) {
    // The surveyed x32 closure with its ring (exit32_mouth.ts, PLATEAU ubld ClosureSurface_1). Two prisms on the outer ring:
    // - every surface from the flight's foot to 5 cm over the closure (the road lid and the block's 32.376 m base);
    // - from there to the headroom (TP 34.90), only the vertical faces of the context block standing in the ring
    //   (ctx_bldg_t01_01, LOD massing, double-sided). Its roof at 35.10, the fascia under it and every wall outside the
    //   ring stay. The lead set this at 2026-12-17 JST because the block and the ubld closure disagree.
    const sides = ringSides(X32_MOUTH.outer).map(f => (p: THREE_NS.Vector3) => f(p.x, -p.z));
    const n = new THREE.Vector3(), e = new THREE.Vector3();
    const prism = (y0: number, y1: number, only?: Opening["only"]): Opening => ({
      planes: [...sides, p => p.y - y0, p => y1 - p.y],
      intersectsBounds: polygon => polygon.some(({ point }) => point.y >= y0) && polygon.some(({ point }) => point.y <= y1)
        && sides.every(side => polygon.some(({ point }) => side(point) >= 0)),
      ...(only ? { only } : {}),
    });
    const lid = X32_MOUTH.top + X32_MOUTH.lid;
    openings.push(prism(x32Well.lowerY, lid), prism(lid, X32_MOUTH.headroom, (mesh, [a, b, c]) => {
      if (!/^ctx_bldg_/.test(mesh.name)) return false;
      n.subVectors(b!.point, a!.point).cross(e.subVectors(c!.point, a!.point));
      return Math.abs(n.y) < 0.5 * n.length();
    }));
  }
  root.updateMatrixWorld(true);
  type Vertex = { point: THREE_NS.Vector3; attrs: number[][] };
  type Polygon = Vertex[];
  const interpolate = (a: Vertex, b: Vertex, t: number): Vertex => ({
    point: a.point.clone().lerp(b.point, t),
    attrs: a.attrs.map((values, i) => values.map((value, c) => value + (b.attrs[i]![c]! - value) * t)),
  });
  const clipSide = (polygon: Polygon, signed: (p: THREE_NS.Vector3) => number, side: 1 | -1): Polygon => {
    const result: Polygon = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[(i + polygon.length - 1) % polygon.length]!;
      const b = polygon[i]!;
      const da = signed(a.point) * side, db = signed(b.point) * side;
      const aInside = da >= -1e-8, bInside = db >= -1e-8;
      if (aInside !== bInside) result.push(interpolate(a, b, da / (da - db)));
      if (bInside) result.push(b);
    }
    return result;
  };
  const subtractOpening = (polygon: Polygon, planes: ((p: THREE_NS.Vector3) => number)[]): Polygon[] => {
    let inside: Polygon[] = [polygon];
    const outside: Polygon[] = [];
    for (const plane of planes) {
      const next: Polygon[] = [];
      for (const part of inside) {
        const out = clipSide(part, plane, -1);
        if (out.length >= 3) outside.push(out);
        const inn = clipSide(part, plane, 1);
        if (inn.length >= 3) next.push(inn);
      }
      inside = next;
      if (!inside.length) break;
    }
    return outside;
  };
  let cutTriangles = 0;
  let lastYield = performance.now();
  const probe = [0, 1, 2].map(() => ({ point: new THREE.Vector3() }));
  const chunkBox = new THREE.Box3(), chunkCorners = Array.from({ length: 8 }, () => ({ point: new THREE.Vector3() }));
  let candidates = openings;
  const meshes: THREE_NS.Mesh[] = [];
  root.traverse(o => { if ((o as THREE_NS.Mesh).isMesh) meshes.push(o as THREE_NS.Mesh); });
  for (const mesh of meshes) {
    const geometry = mesh.geometry, index = geometry.index;
    const attributes = Object.entries(geometry.attributes);
    const output = new Map(attributes.map(([name]) => [name, [] as number[]]));
    const groups: { start: number; count: number; materialIndex: number }[] = [];
    let vertexCount = 0;
    let meshCutTriangles = 0;
    const readVertex = (vertexIndex: number): Vertex => ({
      point: new THREE.Vector3().fromBufferAttribute(geometry.getAttribute("position"), vertexIndex).applyMatrix4(mesh.matrixWorld),
      attrs: attributes.map(([, attr]) => Array.from({ length: attr.itemSize }, (_, component) => {
        switch (component) {
          case 0: return attr.getX(vertexIndex);
          case 1: return attr.getY(vertexIndex);
          case 2: return attr.getZ(vertexIndex);
          case 3: return attr.getW(vertexIndex);
          default: return 0;
        }
      })),
    });
    const count = index?.count ?? geometry.getAttribute("position").count;
    const position = geometry.getAttribute("position");
    for (let i = 0; i < count; i += 3) {
      // Context arrives after ready. Leave room for walking/rendering while cutting the full mesh: yield by
      // time, not by triangle count, since each browser timeout costs at least 4 ms once nested (#2165).
      if (performance.now() - lastYield > YIELD_MS) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
      if (i % (CHUNK_TRIANGLES * 3) === 0) {
        // Openings whose bounds miss this run of triangles' world box miss each of its triangles too.
        chunkBox.makeEmpty();
        for (let j = i; j < Math.min(count, i + CHUNK_TRIANGLES * 3); j++) {
          chunkBox.expandByPoint(probe[0]!.point.fromBufferAttribute(position, index ? index.getX(j) : j).applyMatrix4(mesh.matrixWorld));
        }
        chunkCorners.forEach(({ point }, k) => point.set(
          k & 1 ? chunkBox.max.x : chunkBox.min.x, k & 2 ? chunkBox.max.y : chunkBox.min.y, k & 4 ? chunkBox.max.z : chunkBox.min.z));
        candidates = openings.filter(opening => opening.intersectsBounds(chunkCorners));
      }
      const sourceIndices = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k);
      // Most triangles touch no opening: test their world corners first and copy them through unchanged.
      if (candidates.length) sourceIndices.forEach((vertexIndex, k) => probe[k]!.point.fromBufferAttribute(position, vertexIndex).applyMatrix4(mesh.matrixWorld));
      if (!candidates.some(opening => opening.intersectsBounds(probe))) {
        const materialIndex = geometry.groups.find(group => i >= group.start && i < group.start + group.count)?.materialIndex ?? 0;
        for (const vertexIndex of sourceIndices) {
          for (const [name, attr] of attributes) {
            const values = output.get(name)!;
            for (let component = 0; component < attr.itemSize; component++) {
              values.push(component === 0 ? attr.getX(vertexIndex) : component === 1 ? attr.getY(vertexIndex)
                : component === 2 ? attr.getZ(vertexIndex) : component === 3 ? attr.getW(vertexIndex) : 0);
            }
          }
        }
        const previous = groups.at(-1);
        if (previous?.materialIndex === materialIndex && previous.start + previous.count === vertexCount) previous.count += 3;
        else groups.push({ start: vertexCount, count: 3, materialIndex });
        vertexCount += 3;
        continue;
      }
      const source = sourceIndices.map(readVertex);
      let parts: Polygon[] = [source];
      for (const opening of openings) {
        if (opening.only && !opening.only(mesh, source)) continue;
        parts = parts.flatMap(part => opening.intersectsBounds(part) ? subtractOpening(part, opening.planes) : [part]);
        if (!parts.length) break;
      }
      const unchanged = parts.length === 1 && parts[0]!.length === 3 && parts[0]!.every((v, k) => v === source[k]);
      if (!unchanged) meshCutTriangles++;
      const materialIndex = geometry.groups.find(group => i >= group.start && i < group.start + group.count)?.materialIndex ?? 0;
      let added = 0;
      for (const part of parts) {
        for (let k = 1; k + 1 < part.length; k++) {
          for (const vertex of [part[0]!, part[k]!, part[k + 1]!]) {
            vertex.attrs.forEach((values, attrIndex) => output.get(attributes[attrIndex]![0])!.push(...values));
            added++;
          }
        }
      }
      if (added) {
        const previous = groups.at(-1);
        if (previous?.materialIndex === materialIndex && previous.start + previous.count === vertexCount) previous.count += added;
        else groups.push({ start: vertexCount, count: added, materialIndex });
        vertexCount += added;
      }
    }
    if (!meshCutTriangles) continue;
    cutTriangles += meshCutTriangles;
    const clipped = geometry.clone();
    clipped.setIndex(null);
    for (const [name, attr] of attributes) {
      const values = output.get(name)!;
      // Attribute getters already decode normalized/interleaved source values.
      const replacement = new THREE.BufferAttribute(new Float32Array(values), attr.itemSize, false);
      replacement.name = attr.name;
      replacement.setUsage(THREE.StaticDrawUsage);
      clipped.setAttribute(name, replacement);
    }
    clipped.clearGroups();
    for (const group of groups) clipped.addGroup(group.start, group.count, group.materialIndex);
    mesh.geometry = clipped;
  }
  return cutTriangles;
}
