import * as THREE from "three";
import { STREET_SURFACE_FLAG } from "./streetBackdrop.ts";

/** Slate field, sRGB: the pool under the station and the edge it falls off to (both clear of near-black). */
const FIELD_SRGB = [42, 67, 86] as const; // #2a4356
const EDGE_SRGB = [26, 48, 67] as const; // #1a3043
/** The metric reference plane sits this far below the lowest station geometry. */
const PLANE_DROP_M = 0.5;
/** Smallest field radius, so a tiny or still-loading station still gets a readable pool. */
const MIN_FIELD_RADIUS_M = 40;

const rgb = (c: readonly number[]): string => c.map((v) => (v / 255).toFixed(4)).join(", ");

/**
 * One full-screen triangle; the vertex shader places it from gl_VertexID, so the geometry carries no real
 * positions: any override-material pass (GTAO normals, ID masks) draws a zero-area triangle and leaves nothing.
 * The world ray of each corner comes straight from three's built-in camera uniforms, so the grid follows the
 * live overview camera (perspective or orthographic, view offsets included) with no per-frame JS.
 */
const VERTEX = /* glsl */ `
varying vec3 vOrigin;
varying vec3 vDir;
void main() {
  vec2 ndc = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  mat3 toWorld = transpose(mat3(viewMatrix));
  if (isOrthographic) {
    vec3 local = vec3((ndc.x - projectionMatrix[3][0]) / projectionMatrix[0][0], (ndc.y - projectionMatrix[3][1]) / projectionMatrix[1][1], 0.0);
    vOrigin = cameraPosition + toWorld * local;
    vDir = toWorld * vec3(0.0, 0.0, -1.0);
  } else {
    vOrigin = cameraPosition;
    vDir = toWorld * vec3((ndc.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (ndc.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.0);
  }
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

/**
 * Ray-plane hit at y = uBaseY, then an analytic anti-aliased grid in world metres: 10 m minor, 50 m major,
 * short brighter crosses on the major intersections. Lines fade before their cells shrink to a few pixels
 * (no moiré), away from the station and towards the horizon. Colours are mixed in sRGB and decoded to linear,
 * so the renderer's own output conversion (canvas or OutputPass) lands them on the authored values.
 */
const FRAGMENT = /* glsl */ `
uniform float uBaseY;
uniform vec2 uCentre;
uniform float uRadius;
varying vec3 vOrigin;
varying vec3 vDir;
const vec3 FIELD = vec3(${rgb(FIELD_SRGB)});
const vec3 EDGE = vec3(${rgb(EDGE_SRGB)});
const vec3 LINE = vec3(0.6000, 0.6824, 0.7451);
vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
// Coverage of the lines every 'cell' metres, 'width' pixels wide; fades out as cells approach pixel size.
float grid(vec2 p, float cell, float width) {
  vec2 c = p / cell;
  vec2 w = max(fwidth(c), vec2(1e-6));
  vec2 g = abs(fract(c - 0.5) - 0.5) / w;
  float line = 1.0 - min(min(g.x, g.y) / width, 1.0);
  return line * (1.0 - smoothstep(0.12, 0.45, max(w.x, w.y)));
}
void main() {
  vec3 d = normalize(vDir);
  float dy = abs(d.y) < 1e-4 ? (d.y < 0.0 ? -1e-4 : 1e-4) : d.y;
  float t = (uBaseY - vOrigin.y) / dy;
  float hit = step(0.0, t);
  vec2 p = vOrigin.xz + d.xz * clamp(t, 0.0, uRadius * 60.0);
  float r = length(p - uCentre) / uRadius;
  float horizon = smoothstep(0.03, 0.25, abs(d.y));
  float pool = hit * horizon * exp(-0.9 * r * r);
  float reach = hit * horizon * (1.0 - smoothstep(1.3, 3.0, r));
  float minor = grid(p, 10.0, 1.0);
  float major = grid(p, 50.0, 1.4);
  vec2 q = abs(fract(p / 50.0 + 0.5) - 0.5) * 50.0;
  float knot = 1.0 - smoothstep(2.0, 3.2, max(q.x, q.y));
  float ink = reach * max(minor * 0.09, major * (0.2 + 0.18 * knot));
  vec3 colour = mix(mix(EDGE, FIELD, pool), LINE, ink);
  // Half-step dither keeps the wide gradient from banding on 8-bit output.
  colour += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(srgbToLinear(colour), 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Presentation of the overview (orbit) camera, which sits hundreds of metres from the station:
 * - No fog: a station's fog is tuned for walking (tens of metres) and would black the whole model out.
 * - A slate backdrop with a quiet metric grid (10 m / 50 m, world axes) on a plane just below the lowest station
 *   geometry, lit in a soft pool under the station. It is one full-screen draw in the scene (never in the station
 *   root): no depth test or write, no fog or clipping, no raycast hits and no bounds, so it cannot hide geometry
 *   or change framing, picking, traversal or routes. The fallback background colour matches its edge.
 * - Cutaway: double-sided surfaces draw front faces only, so ceilings and slabs seen from above (their
 *   back faces) drop away and the lit floors, columns and people inside read like a dollhouse.
 * Everything is restored exactly when the camera returns to walking, or before the station is cleared.
 */
export class OverviewLook {
  private activeRoot: THREE.Object3D | null = null;
  private scene: THREE.Scene | null = null;
  private fog: THREE.Scene["fog"] = null;
  private background: THREE.Scene["background"] = null;
  private readonly sides = new Map<THREE.Material, THREE.Side>();
  private readonly hidden = new Map<THREE.Object3D, boolean>();
  private readonly backdrop = new THREE.Color().setRGB(EDGE_SRGB[0] / 255, EDGE_SRGB[1] / 255, EDGE_SRGB[2] / 255, THREE.SRGBColorSpace);
  private readonly bounds = new THREE.Box3();
  private readonly part = new THREE.Box3();
  private readonly uniforms = {
    uBaseY: { value: -PLANE_DROP_M },
    uCentre: { value: new THREE.Vector2() },
    uRadius: { value: MIN_FIELD_RADIUS_M },
  };
  /** The metric grid backdrop (scene child named "overview-metric-grid" while active); created once, reused. */
  private readonly grid: THREE.Mesh;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    geometry.boundingBox = new THREE.Box3(); // empty: adds nothing to any scene bounds
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), -1);
    const material = new THREE.ShaderMaterial({
      name: "overview-metric-grid",
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      fog: false,
      clipping: false,
      lights: false,
      toneMapped: false,
      transparent: false,
    });
    this.grid = new THREE.Mesh(geometry, material);
    this.grid.name = "overview-metric-grid";
    this.grid.frustumCulled = false;
    this.grid.renderOrder = -1e9;
    this.grid.matrixAutoUpdate = false;
    this.grid.raycast = () => {};
  }

  get isActive(): boolean {
    return this.activeRoot !== null;
  }

  /** Link both station variants before the first walk. The overview drops fog
   * and changes sidedness, so the walking programs alone cannot cover it. */
  prepareStation(renderer: { compile(object: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): unknown }, scene: THREE.Scene, station: THREE.Object3D, camera: THREE.Camera): void {
    // An overview can cover the entire world, including siblings of the station.
    const previous = this.activeRoot;
    try {
      this.set(scene, station, true);
      renderer.compile(station, camera, scene);
      renderer.compile(this.grid, camera, scene);
      this.set(scene, station, false);
      renderer.compile(station, camera, scene);
    } finally {
      this.set(scene, previous ?? station, previous !== null);
    }
  }

  set(scene: THREE.Scene, root: THREE.Object3D, on: boolean): void {
    if (on === this.isActive) return;
    this.activeRoot = on ? root : null;
    if (on) {
      this.fog = scene.fog;
      this.background = scene.background;
      scene.fog = null;
      scene.background = this.backdrop;
      this.placeGrid(root);
      this.scene = scene;
      scene.add(this.grid);
      root.traverse((o) => {
        if (o.userData.greybox && (o.name === "greybox-lights" || o.name === "greybox-kerb")) {
          this.hidden.set(o, o.visible); o.visible = false;
        }
        const m = (o as THREE.Mesh).material;
        if (!(o as THREE.Mesh).isMesh || !m) return;
        for (const mat of Array.isArray(m) ? m : [m]) {
          if (mat.side !== THREE.DoubleSide || this.sides.has(mat)) continue;
          this.sides.set(mat, mat.side);
          mat.side = THREE.FrontSide;
        }
      });
    } else {
      this.scene?.remove(this.grid);
      this.scene = null;
      scene.fog = this.fog;
      scene.background = this.background;
      this.fog = null;
      this.background = null;
      for (const [mat, side] of this.sides) mat.side = side;
      this.sides.clear();
      for (const [object, visible] of this.hidden) object.visible = visible;
      this.hidden.clear();
    }
  }

  /**
   * Plane just below the lowest visible station geometry, pool centred on its footprint. Street surfaces are
   * skipped (they span the roads around the station), as in the explorer's context box. Once per entry.
   */
  private placeGrid(root: THREE.Object3D): void {
    const box = this.bounds.makeEmpty(), part = this.part;
    root.updateMatrixWorld(true);
    const visit = (o: THREE.Object3D): void => {
      if (!o.visible || o.userData[STREET_SURFACE_FLAG] === true) return;
      const instanced = o as THREE.InstancedMesh;
      const geometry = (o as Partial<THREE.Mesh>).geometry;
      if (instanced.isInstancedMesh) {
        if (!instanced.boundingBox) instanced.computeBoundingBox();
        if (instanced.boundingBox) box.union(part.copy(instanced.boundingBox).applyMatrix4(o.matrixWorld));
      } else if (geometry) {
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        if (geometry.boundingBox) box.union(part.copy(geometry.boundingBox).applyMatrix4(o.matrixWorld));
      }
      for (const c of o.children) visit(c);
    };
    visit(root);
    const u = this.uniforms;
    if (box.isEmpty() || !Number.isFinite(box.min.y)) {
      u.uBaseY.value = -PLANE_DROP_M;
      u.uCentre.value.set(0, 0);
      u.uRadius.value = MIN_FIELD_RADIUS_M;
      return;
    }
    u.uBaseY.value = box.min.y - PLANE_DROP_M;
    u.uCentre.value.set((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2);
    u.uRadius.value = Math.max(MIN_FIELD_RADIUS_M, Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2);
  }
}
