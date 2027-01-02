/**
 * Station scene hook — the only renderer-specific seam between a station lane and the shared
 * Web explorer. A station may ship `stations/<id>/gteki/scene.ts` exporting `buildScene`.
 *
 * Rules:
 * - Scene geometry is visual/physical approximation. It never adds routes: the explorer routes
 *   only on the station graph. Walkable meshes constrain free walking; they don't imply legal access.
 * - Use `ctx.THREE` instead of importing "three" so the scene shares the explorer's instance.
 * - Everything a scene returns is in the renderer frame (Y-up; enuToRenderer = (x, z, -y)),
 *   except `walls` and `spawnPoints`, which are station ENU for engine neutrality.
 */
import type * as THREE from "three";
import type { GLTF, GLTFLoaderPlugin, GLTFParser } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { StationBundle } from "@gteki/schema";

export const SCENE_API_VERSION = "gteki.scene/0.1" as const;

/** Opt an opaque emitter into selective post-FX. HDR alpha above 1 carries its coverage alongside the lit RGB. */
export function markPostFxEmitter(material: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial, coverage = "1.0"): void {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}-postfx-emitter-${coverage}`;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>",
      `#include <opaque_fragment>\n gl_FragColor.a = 1.0 + (${coverage});`);
  };
}

export type AstraShellFinish = "paint" | "alloy" | "lit" | "glass";
/** A painted line band the old hook drew in its shader (renderer frame): kept in the line colour by the skin. */
export interface AstraShellBand {
  color: number;
  /** World height range (m). */
  y: [number, number];
  /** World x/z box the band is limited to: [minX, minZ, maxX, maxZ]. */
  box: [number, number, number, number];
}
/** The station's luminaire pools as a 3D field in station metres (x, -z, y), as StationLookV2 builds it. */
export interface AstraLampField {
  texture: THREE.Data3DTexture;
  base: THREE.Vector3;
  scale: THREE.Vector3;
}
export interface AstraShellMark {
  /** Overrides the skin's guess, e.g. "lit" for a diffuser that draws only its emission. */
  finish?: AstraShellFinish;
  /** At most two bands; vertical faces only. */
  bands?: AstraShellBand[];
  /** Where the real fixtures light the shell: the skin puts its lamp pools there instead of on a fixed grid. */
  lamps?: AstraLampField;
  /** Cladding panel grid (width, height in metres) the skin draws on vertical faces, height counted from the floor below. */
  panels?: [number, number];
}
/** Lamp fields hold textures, so they stay out of userData (which clones and serialises as JSON). */
const astraLamps = new WeakMap<THREE.Material, AstraLampField>();

/**
 * Explorer Astra skin (the default look; `?skin=legacy` opts out): declare that the shader hook just installed
 * on `material` only draws the station's previous look, so the skin may replace the material with the Yamanote
 * rally finish. Materials without the mark keep their own shader (rider animation, sign glow, cloth, route art).
 * The mark records the program key, so a later wrapper (camera cut, post-FX emitter, a dresser's clone) opts the
 * material back out. The mark is plain data in userData, so it survives clones but not a changed hook.
 */
export function markAstraShell(material: THREE.Material, { lamps, ...mark }: AstraShellMark = {}): void {
  material.userData.astraShell = { key: material.customProgramCacheKey(), ...mark };
  if (lamps) astraLamps.set(material, lamps);
  else astraLamps.delete(material);
}

/** The mark from markAstraShell while it still matches the material's shader hook, else null. */
export function astraShellMark(material: THREE.Material): AstraShellMark | null {
  const mark = material.userData.astraShell as (AstraShellMark & { key: string }) | undefined;
  if (!mark || mark.key !== material.customProgramCacheKey()) return null;
  const lamps = astraLamps.get(material);
  return lamps ? { ...mark, lamps } : mark;
}

/**
 * The explorer's walker body, part of the 0.1 contract so scenes can author walls/colliders against it.
 * Changing any value is a contract change (station leads are consulted first).
 * - A wall blocks when its band overlaps the body: zMin ≤ feet + bodyTopM and zMax ≥ feet + bodyBottomM.
 * - Ground may rise ≤ stepUpM or drop ≤ stepDownM per step; otherwise the move is refused.
 */
export const WALKER_BODY = { radiusM: 0.3, bodyBottomM: 0.2, bodyTopM: 1.7, eyeM: 1.62, stepUpM: 0.45, stepDownM: 0.9 } as const;

/**
 * Walker ground speeds in m/s (walking and running), as the explorer moves the avatar. Tools that replay or
 * time a walk (e.g. a station's pipeline) import these instead of copying the numbers. Changing them is a
 * contract change.
 */
export const WALKER_SPEED = { walkMps: 1.45, runMps: 3.4 } as const;

/** Speed along the escalator incline, shared by the step band and guided riders (m/s). */
export const ESCALATOR_MPS = 0.5;

/** Vertical wall in station ENU metres; blocks the walker between zMin and zMax (see WALKER_BODY). */
export interface WallSegment {
  source?: string;
  role?: string;
  a: { x: number; y: number };
  b: { x: number; y: number };
  zMin: number;
  zMax: number;
}

/** Suggested places to start free walking (ENU). Never a claim about the user's real position. */
export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  /** Compass heading, degrees clockwise from north. */
  headingDeg: number;
  nodeId?: string;
  label?: string;
}

/** Opt-in `Object3D.userData.gteki_identity`; coordinates are local to the tagged mesh/group. */
export interface IdentityBoardTag {
  /** Outward normal of the readable face; defaults to +Z. Must be finite and nonzero. */
  front?: [number, number, number];
  /** Omitted: the whole object's local bounds are the name region. */
  regions?: { kind: "name" | "arrow"; min: [number, number, number]; max: [number, number, number] }[];
  /** Reserve its screen area from floating labels only: never frame an initial view or count as a station identity board. */
  protectOnly?: boolean;
}

export type AcousticZone = "outdoor" | "platform" | "concourse" | "passage";

/** A session-only interaction in the fictional presentation layer. */
export interface InteractableSpec {
  id: string;
  layer: "fictional";
  simulated: true;
  kind: string;
  anchor: { x: number; y: number; z: number };
  radiusM: number;
  steps: { id: string; seconds: number }[];
  reward?: string;
  once?: boolean;
  lift?: { level: string; arrival: { x: number; y: number; z: number };
    /** Authored express ride. Intermediate floors are readouts, never stops. */
    express?: { level: string; y: number }[] };
}

/** Gate-local camera metadata; never walker ground or collision targets. Bounds are asset-local. */
export interface CameraGateAisle {
  node: string;
  worldToLocal: THREE.Matrix4;
  cabinets: readonly THREE.Box3[];
  envelope: THREE.Box3;
}

export interface CatStair {
  height(x: number, z: number, anticipate?: boolean): number;
  grade(x: number, z: number, yaw: number): number;
}

/** The fully open door a walker can board through: its track, the door on that track and this one stop of a train. */
export interface StationBoarding {
  /** Track number, e.g. 4 at Koenji or 1 and 2 at Yoyogi. */
  track: number;
  /** Door identifier on that track, as the scene numbers its doors. */
  door: number;
  /** Car on that track that holds the door, where the scene numbers its cars. */
  car?: number;
  /** Changes for every train stop; the next train has another. */
  service: string | symbol;
}

export interface StationScene {
  /** Construct station sound when the host first enables audio; idempotent. */
  startAudio?(audio: NonNullable<SceneContext["audio"]>): void;
  root: THREE.Object3D;
  /** Optional unpickable PLATEAU buildings in survey coordinates. Caller owns and disposes the copy. */
  surveyCity?(): Promise<THREE.BufferGeometry | null>;
  /** Shop bays from floor to fascia in renderer space. Local +Z faces the passage. */
  shopBays?: readonly { box: THREE.Box3; matrixWorld: THREE.Matrix4 }[];
  interactables?: InteractableSpec[];
  /** Whether a renderer-space position is inside a mounted illustrative interior. */
  insideIllustrativeInterior?(position: THREE.Vector3): boolean;
  /** Disambiguate overlapping floors for POI labels at the walker's feet in renderer space. Null keeps the height test. */
  labelFloorsAt?(position: THREE.Vector3): ReadonlySet<string> | null;
  /** Local clutter limit in metres for incidental labels. Selected endpoints and overview always remain available. */
  labelRangeAt?(position: THREE.Vector3): number | null;
  /** Surfaces the walker can stand on (raycast from above). Empty = no free walking. */
  walkable: THREE.Object3D[];
  /** Meshes blocking horizontal movement. */
  colliders?: THREE.Object3D[];
  /**
   * Meshes that stop only the follow camera (ceilings, slab undersides, soffits), so it never rises
   * through a ceiling. They add to walkable and colliders for the camera, never replace them, and never
   * block walking or count as ground.
   */
  cameraBlockers?: THREE.Object3D[];
  cameraGateAisles?: readonly CameraGateAisle[];
  /** Visible tread profile under a walker on a smooth stair ramp. Rendering only. */
  catStairAt?(position: THREE.Vector3): CatStair | null;
  /** Camera pivot datum on a stair support; never changes the walker's visible height. */
  cameraPivotGroundAt?(position: { x: number; y: number; z: number }): number | null;
  walls?: WallSegment[];
  /** Openings from the built station into preview extensions, in renderer coordinates. */
  openings?: { center: THREE.Vector3; along: THREE.Vector3; across: THREE.Vector3; width: number; depth: number; height: number }[];
  /** Sky visible from a deep stair, without outdoor acoustics or ground under the walker. */
  daylightAt?(position: THREE.Vector3): boolean;
  /** Called with the walker position in renderer coordinates to load nearby extensions. */
  approach?(position: THREE.Vector3): void;
  /** A rail floor already streaming at the passenger's arrival point. */
  railLoadingAt?(position: THREE.Vector3): Promise<void> | undefined;
  /** Start optional presentation downloads after the host renders its first controllable walk frame. */
  startPlayablePresentation?(): void;
  /** The reachable prop's world position; null outside its interaction window. */
  swatTarget?(position: THREE.Vector3): THREE.Vector3 | null;
  /** Returns the avatar's per-frame motion and the weight of the paw reach. */
  startSwat?(position: THREE.Vector3, audio?: SceneContext["audio"]):
    (avatar: THREE.Object3D, position: THREE.Vector3, seconds: number) => number;
  /** Move a free walker with a station-owned moving platform. True while the ride takes over walking input. */
  carryWalker?(position: THREE.Vector3, dtSeconds: number, guided?: boolean): boolean;
  /** The fully open door a walker at this station-ENU position can board through, or null. */
  boardingAt?(position: { x: number; y: number; z: number }): StationBoarding | null;
  /** The door of a standing train whose doors are closed around a walker inside it, at this station-ENU position. */
  aboardAt?(position: { x: number; y: number; z: number }): StationBoarding | null;
  /** The platform deck beside the door a rider boarded, in station ENU with a heading away from the train, or null. */
  stepOffAt?(boarding: StationBoarding): { x: number; y: number; z: number; headingDeg: number } | null;
  spawnPoints?: SpawnPoint[];
  /** Fog/background/lighting preferences; the explorer applies sane defaults otherwise. */
  environment?: {
    background?: number;
    fog?: { color: number; near: number; far: number };
    exposure?: number;
    /**
     * "default" (or omitted): the explorer adds its hemisphere + sun. "scene": the explorer adds no scene
     * lights (use for baked lightmaps / underground stations); the scene owns lighting and the explorer
     * lights only its own avatar with a per-material environment map (unless `envIntensity` is set).
     */
    lighting?: "default" | "scene";
    /**
     * Strength of the explorer's environment light (`scene.environment`, a neutral studio map). In "default"
     * lighting it applies whether or not it is set (the explorer's default when omitted). In "scene" lighting
     * there is no environment light unless this is set above 0, so baked lightmaps are not double-lit.
     */
    envIntensity?: number;
  };
  /**
   * Per-material environment map for the explorer's generated meshes (connector shells, stairwell rails), for a
   * station that lights through baked maps and env maps only: such a station has no light the generated meshes can
   * take, so they would render near-black. Absent: they are lit by the scene's own lights (#1008).
   */
  generatedMeshEnvMap?: THREE.Texture;
  /** Optional finish for visual fallback shell meshes assembled by the explorer. */
  styleGeneratedShell?(root: THREE.Object3D): void;
  /** Host calls this when the walker's zone changes. */
  setAcousticZone?(zone: AcousticZone): void;
  /** Current station audio controls; renderer-space positions, phase in cycle seconds. */
  audioInfo?(): {
    zone: AcousticZone;
    ambience: { bedGain: number; murmurGain: number; wetGain: number; wetLowpassHz: number; streetGain: number } | null;
    escalator: { gain: number; nearestDistance: number | null; runs: number } | null;
    train: { phase: number | null; gain: number; cutoffHz: number; sourcePosition: { x: number; y: number; z: number }; listenerDistance: number | null } | null;
  };
  /** Per-frame hook, before the camera is stepped; `camera` (optional) holds the previous frame's pose, e.g. for distance culling. */
  update?(dtSeconds: number, elapsedSeconds: number, camera?: THREE.Camera): void;
  /**
   * Render hook the host calls from its scene's onBeforeRender, before Three.js uploads instance matrices.
   * Present only for stations that pack a dynamic batch per view (Shinjuku's low-tier escalator steps).
   */
  beforeRender?(renderer: THREE.WebGLRenderer | null, camera: THREE.Camera): void;
  /** Render hook the host calls from its scene's onAfterRender: undoes that frame's `beforeRender` changes. */
  afterRender?(): void;
  /** Fades scene-owned people out near the camera: fully gone inside startM, untouched beyond endM. 0, 0 turns it off. */
  setCameraNearFade?(startM: number, endM: number): void;
  /** Visits each drawn commuter's posed head and torso in parts, with a shared instance id. */
  forEachCommuterUpperBody?(visit: (vertices: readonly THREE.Vector3[], world: THREE.Matrix4, instance: number) => void): void;
  /** Let a nearby visible passer-by answer a cat verb; returns their feet in renderer space. */
  reactToCat?(verb: "meow" | "rub", cat: THREE.Vector3): THREE.Vector3 | null;
  /** Hides crowd bodies between the rendered camera and this renderer-space focus; null disables it. Avatar centre only gates cold-open crowd returns. */
  setCameraFocus?(p: { x: number; y: number; z: number } | null, sign?: { x: number; y: number; z: number; halfWidthX: number; halfWidthZ: number; halfHeight: number } | null, opening?: { camera: THREE.Camera; floorY: number } | null, avatar?: { x: number; y: number; z: number } | null): void;
  holdOpeningWalk?(): void;
  /**
   * Resolves once presentation content the scene loads in the background (after the first frame) is in place.
   * Renderers need not wait for it; hosts that export a snapshot instead of rendering await it first. Never rejects.
   */
  settled?(): Promise<void>;
  dispose(): void;
}

export type StationLook = "day" | "night";

export interface SceneContext {
  /** Confirmed train destination. Allows a lane module to load before the walker approaches. */
  railArrivalNode?: string;
  THREE: typeof THREE;
  bundle: StationBundle;
  /** Bundle before preview routes were composed, for scenes with a separately baked base layout. */
  baseBundle?: StationBundle;
  /** Host's ?next=1 preview; absent keeps the shipping scene. */
  previewNext?: boolean;
  look?: StationLook;
  /** Register the collision targets of a chunk attached after the station has loaded. */
  mountChunk?(chunk: Pick<StationScene, "walkable" | "colliders" | "cameraBlockers"> & Partial<Pick<StationScene, "root">>): void;
  /** `?next=1`: a piece near the walker is on its way. A loading card still up waits until it settles, within its own limit. */
  holdLift?(piece: Promise<unknown>): void;
  /** Extra curated shopfronts supplied only by a private overlay (OD-35). */
  privateShops?: { shops: unknown[]; openings: unknown[] };
  enuToRenderer(p: { x: number; y: number; z: number }): [number, number, number];
  /** Resolve a path relative to stations/<id>/gteki/ to a loadable URL (bundled by the explorer). */
  assetUrl(uri: string): string | null;
  /**
   * Load a GLB from the station folder via the explorer's GLTFLoader (Meshopt supported; Draco/KTX2
   * not configured yet). External buffers/images must resolve inside the station folder. A scene module that
   * loads its own GLBs should pick the tier by `ctx.quality` (e.g. the manifest's `uriMobile` on "low"), as
   * the explorer does for manifest assets.
   */
  loadGlb(uri: string): Promise<GLTF>;
  /**
   * Load a texture from the station folder (e.g. a baked lightmap). Color textures get sRGB;
   * pass { colorSpace: "linear" } for data maps. GLB loading keeps every UV set (uv, uv1 …)
   * and never merges geometries, so lightmaps on TEXCOORD_1 work via material.lightMap.
   */
  loadTexture(uri: string, opts?: { colorSpace?: "srgb" | "linear"; flipY?: boolean }): Promise<THREE.Texture>;
  quality: "low" | "high";
  renderer: THREE.WebGLRenderer;
  /**
   * Optional host-owned audio. The explorer creates the context (resumed on the first user gesture)
   * and a master gain with a mute toggle; connect station sound to `destination`, never to
   * `context.destination`. Absent (e.g. no WebAudio) = stay silent. `isMuted` reports the host mute
   * live: graph sound is already silenced by the master gain, but speech (Web Speech) is not, so a
   * scene that speaks must cancel it. Absent = not muted.
   */
  audio?: { context: AudioContext; destination: AudioNode; isMuted?: () => boolean };
}

export type BuildScene = (ctx: SceneContext) => StationScene | Promise<StationScene>;

interface OpeningCameraFrame {
  /** Compass heading in degrees clockwise from north. */
  heading: number;
  pitch: number;
  distance: number;
  height: number;
  fov: number;
  shoulder: number;
}

export interface OpeningPose {
  /** Walker spawn in station ENU metres. */
  position: Pick<SpawnPoint, "x" | "y" | "z">;
  desktop: OpeningCameraFrame;
  phone: OpeningCameraFrame;
}

export interface StationSceneModule {
  /** Optional isolated, non-routable model. Its elevations are metres above Tokyo Peil, independent of graph levels. */
  surveySection?: () => Promise<{
    root: THREE.Group;
    bounds: THREE.Box3;
    slice(lowTP: number, highTP: number): void;
    bandBounds(lowTP: number, highTP: number): THREE.Box3 | null;
    /** Measured overhead and survey limits for inspection. No route or adjacency data. */
    loadEnvelope?(): Promise<THREE.BufferGeometry>;
    /** Conservative world-space outline for fitting a diagonal height slice on screen. */
    bandOutline?(lowTP: number, highTP: number): THREE.Vector3[];
    /** JGD2011 latitude, longitude and orthometric reference height (m). */
    origin?: readonly [number, number, number];
    dispose(): void;
  }>;
  buildScene: BuildScene;
  /** Optional framing for a fresh opening with `?next=1`. */
  openingPose?: OpeningPose;
  /**
   * Called once when the explorer leaves this station for a different one (or the explorer is disposed);
   * never between reopens of the same station. Drop caches kept across opens (parsed geometry, baked
   * textures, merged buffers) here so a big station does not hold memory while another one is shown.
   */
  releaseCaches?: () => void;
  /**
   * URL of the baked stairwell cut recipe for a quality tier and look (#650), or null when the station has none. The
   * explorer falls back to the live cut for a missing or failed fetch.
   */
  stairwellRecipeUrl?: (tier: "high" | "low", look?: StationLook) => Promise<string | null>;
  /**
   * Navmesh walk paths baked offline for this station's walk edges (`stations/<id>/navmesh-paths.json`), or null.
   * The guide walks these instead of the graph polylines; an edge without one is drawn as a fallback (dashed).
   */
  navmeshPaths?: () => Promise<NavmeshPaths | null>;
}

/** Baked guide paths in station ENU ([x, y, z] metres); suspectPolyline marks unvalidated graph geometry. */
export interface NavmeshPaths {
  version: 1;
  station: string;
  frame: "ENU";
  edges: Record<string, { forward?: [number, number, number][]; reverse?: [number, number, number][]; suspectPolyline?:true }>;
  /** Navmesh junction paths keyed by directed edge pair. */
  joins?: Record<string, [number, number, number][]>;
}

const WALKABLE_ROLES = new Set(["floor", "stairs_ramps", "walkable", "ramp", "stairs"]);
const COLLIDER_ROLES = new Set(["wall", "walls", "barriers", "barrier", "transport", "collider"]);
/** Camera-only: hidden like "collider" unless showColliders. Opt-in by role or name, never inferred from "ceiling". */
const CAMERA_ROLES = new Set(["camera_blocker"]);
/**
 * Visual-only meshes the follow camera may see through (hanging signs). They never block the walker or the
 * camera; the explorer fades them where they come between the camera and the avatar or within its near
 * distance. A mesh that is also walkable or a collider is never faded.
 */
const SEE_THROUGH_ROLES = new Set(["sign", "signs", "signage"]);

/** userData flags set by glbPrimitivePlugin: the object was loaded from a GLB / it is a glTF node itself. */
const GLB_OBJECT = "gteki_glb";
const GLB_NODE = "gteki_glb_node";

/**
 * A GLTFLoader plugin (`loader.register(glbPrimitivePlugin)`) that keeps GLB roles on what each glTF node
 * authored, as in Godot: its own `extras.gteki_role` and its authored name (never the loader's sanitised
 * runtime name). Objects GLTFLoader builds for a node's resources (the meshes of a multi-primitive mesh, a
 * mesh, camera or light wrapped in the node's Group) and resource-level extras (mesh, camera, light) never
 * give a role; such objects inherit their node's. An unnamed node takes a role from its extras only. The flags
 * are in userData, so they hold in every scene of a file and survive `clone()`. The explorer's `loadGlb`
 * registers it.
 */
export function glbPrimitivePlugin(parser: GLTFParser): GLTFLoaderPlugin {
  const nodes = (parser.json as { nodes?: { extras?: { gteki_role?: unknown } }[] }).nodes ?? [];
  return {
    name: "gteki_glb_primitives",
    loadNode: async (nodeIndex: number) => {
      const node = await parser.loadNode(nodeIndex);
      node.userData[GLB_NODE] = true;
      // Extras merged in from the node's mesh / camera / light resource never count; the node's own do.
      const own = nodes[nodeIndex]?.extras?.gteki_role;
      if (own === undefined) delete node.userData.gteki_role;
      else node.userData.gteki_role = own;
      return node;
    },
    afterRoot: async (gltf: GLTF) => {
      for (const scene of gltf.scenes) scene.traverse((object) => { object.userData[GLB_OBJECT] = true; });
    },
  };
}

/**
 * glTF extras arrive as userData; also accept "<role>" or "<role>_<n>" object names. A role is trimmed and
 * lowercased, and an empty one counts as absent (same normalisation as the Godot loader).
 */
export function roleOf(object: THREE.Object3D): string | null {
  const glb = object.userData?.[GLB_OBJECT] === true;
  // A GLB object that is not a glTF node (see glbPrimitivePlugin) has no role of its own.
  if (glb && object.userData?.[GLB_NODE] !== true) return null;
  const extra = object.userData?.gteki_role;
  if (typeof extra === "string" && extra.trim() !== "") return extra.trim().toLowerCase();
  // GLTFLoader sanitises node names ("floor.001" → "floor001") and keeps the authored one in userData.name;
  // a GLB node matches its authored name only (an unnamed one has none).
  const authored = typeof object.userData?.name === "string" ? (object.userData.name as string) : null;
  for (const raw of glb ? (authored === null ? [] : [authored]) : authored === null ? [object.name] : [authored, object.name]) {
    const name = raw.toLowerCase();
    for (const role of [...WALKABLE_ROLES, ...COLLIDER_ROLES, ...CAMERA_ROLES, ...SEE_THROUGH_ROLES]) if (name === role || name.startsWith(`${role}_`) || name.startsWith(`${role}.`)) return role;
  }
  return null;
}

/**
 * Hide a mesh's own geometry. A leaf is simply made invisible; a mesh with anything below it (a mesh with its
 * own visible role, e.g. a sign under a ceiling slab, or a light) keeps its subtree and gets invisible copies
 * of its materials instead. Ray tests ignore visibility either way.
 */
function hideOwnGeometry(mesh: THREE.Mesh): void {
  if (mesh.children.length === 0) {
    mesh.visible = false;
    return;
  }
  const hidden = (material: THREE.Material) => {
    const copy = material.clone();
    copy.visible = false;
    return copy;
  };
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(hidden) : hidden(mesh.material);
}

/**
 * Classify a GLB scene by `gteki_role`: floor/stairs_ramps → walkable, wall/barriers → colliders,
 * camera_blocker → cameraBlockers (hidden, camera only).
 * Collider-only meshes are hidden unless `showColliders`. Children inherit their parent's role.
 * `assetRole` is the manifest's asset-wide role: in a "collision"/"visual+collision" asset every mesh
 * without its own walkable/collider role still collides, and a "collision" asset is never drawn
 * (the same rule as the Godot loader).
 */
export function sceneFromGlbRoles(root: THREE.Object3D, opts: { showColliders?: boolean; assetRole?: "visual" | "collision" | "visual+collision" } = {}): { walkable: THREE.Object3D[]; colliders: THREE.Object3D[]; cameraBlockers: THREE.Object3D[] } {
  const walkable: THREE.Object3D[] = [];
  const colliders: THREE.Object3D[] = [];
  const cameraBlockers: THREE.Object3D[] = [];
  const visit = (object: THREE.Object3D, inherited: string | null) => {
    const role = roleOf(object) ?? inherited;
    const isMesh = (object as THREE.Mesh).isMesh === true;
    if (isMesh && role !== null) {
      if (WALKABLE_ROLES.has(role)) walkable.push(object);
      else if (COLLIDER_ROLES.has(role)) {
        colliders.push(object);
        if (role === "collider" && !opts.showColliders) hideOwnGeometry(object as THREE.Mesh);
      } else if (CAMERA_ROLES.has(role)) {
        cameraBlockers.push(object);
        if (!opts.showColliders) hideOwnGeometry(object as THREE.Mesh);
      }
    }
    for (const child of object.children) visit(child, role);
  };
  visit(root, null);
  if (opts.assetRole && opts.assetRole !== "visual") {
    const tagged = new Set<THREE.Object3D>([...walkable, ...colliders, ...cameraBlockers]);
    root.traverse((object) => {
      if ((object as THREE.Mesh).isMesh !== true) return;
      if (!tagged.has(object)) colliders.push(object);
      if (opts.assetRole === "collision" && !opts.showColliders) object.visible = false;
    });
  }
  return { walkable, colliders, cameraBlockers };
}

/**
 * Meshes under `root` whose own or inherited role is a see-through role (see SEE_THROUGH_ROLES). Works on any
 * scene root, including scene modules that tag a whole group (e.g. merged signage) with `gteki_role: "sign"`.
 */
export function seeThroughMeshes(root: THREE.Object3D): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  const visit = (object: THREE.Object3D, inherited: string | null) => {
    const role = roleOf(object) ?? inherited;
    if ((object as THREE.Mesh).isMesh === true && role !== null && SEE_THROUGH_ROLES.has(role)) found.push(object);
    for (const child of object.children) visit(child, role);
  };
  visit(root, null);
  return found;
}
export * from "./liftShaft.ts";
export * from "./wallProps.ts";
