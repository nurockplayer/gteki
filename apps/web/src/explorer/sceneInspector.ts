import * as THREE from "three";
import type { SceneQuery } from "./sceneQuery.ts";
import "./sceneInspector.css";

type Vec3 = THREE.Vector3Tuple;

/** Renderer metres and radians. `walk` is the follow camera, `first` first person. */
export type InspectorView =
  | { mode: "overview"; position: Vec3; target: Vec3; fov: number; near: number; far: number; /** Level section height. */ section: number | null }
  | {
    mode: "walk" | "first"; position: Vec3; quaternion: THREE.QuaternionTuple; fov: number;
    walker: Vec3; bodyYaw: number; yaw: number; pitch: number; distance: number;
  };

/** The ray that found the shape and where it met it: enough to find the same surface again after a reload. */
export interface InspectorSelection { name: string; origin: Vec3; point: Vec3 }

export interface InspectorHost {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  query: SceneQuery;
  view(): InspectorView;
  restoreView(view: InspectorView): void;
}

/** Query parameters that change what is drawn; a reproduction URL drops every other one. */
const DRAWING_PARAMS = [
  "next", "look", "skin", "floor", "kit", "lightpreset", "renderer", "avatar", "avatarUrl", "cat", "catCoat", "catGait", "catCam",
  "qaTimeBand", "qaCrowd", "qaCrowdSeed", "qaEscalatorPhase", "qaReflections",
];

export function reproductionUrl(href: string, station: string, view: InspectorView, selection: InspectorSelection): string {
  const from = new URL(href);
  const url = new URL(from.pathname, from.origin);
  url.searchParams.set("station", station);
  for (const name of DRAWING_PARAMS) {
    const value = from.searchParams.get(name);
    if (value !== null && !(name === "next" && value === "1")) url.searchParams.set(name, value);
  }
  url.searchParams.set("inspect", "1");
  url.searchParams.set("view", [view.mode, ...(view.mode === "overview"
    ? [...view.position, ...view.target, view.fov, view.near, view.far, ...(view.section === null ? [] : [view.section])]
    : [...view.position, ...view.quaternion, view.fov, ...view.walker, view.bodyYaw, view.yaw, view.pitch, view.distance])].join(","));
  url.searchParams.set("pick", [...selection.origin, ...selection.point, selection.name].join(","));
  return url.href;
}

export function parseReproduction(params: URLSearchParams): { view: InspectorView | null; selection: InspectorSelection | null } {
  const [mode, ...viewParts] = (params.get("view") ?? "").split(",");
  const v = viewParts.map(Number);
  const vec = (from: number[], at: number) => from.slice(at, at + 3) as Vec3;
  let view: InspectorView | null = null;
  if (mode === "overview" && (v.length === 9 || v.length === 10) && v.every(Number.isFinite)) {
    view = { mode, position: vec(v, 0), target: vec(v, 3), fov: v[6]!, near: v[7]!, far: v[8]!, section: v[9] ?? null };
  } else if ((mode === "walk" || mode === "first") && v.length === 15 && v.every(Number.isFinite)) {
    view = {
      mode, position: vec(v, 0), quaternion: v.slice(3, 7) as THREE.QuaternionTuple, fov: v[7]!,
      walker: vec(v, 8), bodyYaw: v[11]!, yaw: v[12]!, pitch: v[13]!, distance: v[14]!,
    };
  }
  const pickParts = (params.get("pick") ?? "").split(",");
  const p = pickParts.slice(0, 6).map(Number);
  const selection = pickParts.length > 6 && p.every(Number.isFinite)
    ? { name: pickParts.slice(6).join(","), origin: vec(p, 0), point: vec(p, 3) } : null;
  return { view, selection };
}

const STILL_PX = 4;

/** Calls `select` for a primary press that stayed put; a press that ever moved further is a camera drag. */
export function onStillPress(target: EventTarget, select: (x: number, y: number) => void): void {
  let press: { id: number; x: number; y: number } | null = null;
  const on = (type: string, handle: (event: PointerEvent) => void) => target.addEventListener(type, handle as EventListener);
  const moved = (e: PointerEvent) => Math.hypot(e.clientX - press!.x, e.clientY - press!.y) > STILL_PX;
  on("pointerdown", (e) => { press = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; });
  on("pointermove", (e) => { if (press?.id === e.pointerId && moved(e)) press = null; });
  on("pointercancel", () => { press = null; });
  on("pointerup", (e) => {
    if (press?.id !== e.pointerId) return;
    if (!moved(e)) select(e.clientX, e.clientY);
    press = null;
  });
}

/** Above this many triangles finding the edges stalls the page, so the mesh's bounds are drawn instead. */
const EDGE_TRIANGLES = 60_000;

/** Draws the hit mesh's edges over the scene without touching the mesh. Returns how to remove them. */
function outline(host: InspectorHost, { object, instanceId }: THREE.Intersection, lost: () => void): () => void {
  const mesh = object as THREE.Mesh;
  const { geometry } = mesh;
  let lines: THREE.BufferGeometry;
  const bounded = (mesh as THREE.SkinnedMesh).isSkinnedMesh
    || (geometry.index ?? geometry.attributes.position!).count / 3 > EDGE_TRIANGLES;
  const box = new THREE.Matrix4();
  if (bounded) {
    const { min, max } = host.query.describe({ object, instanceId, point: new THREE.Vector3() }).bounds;
    const bounds = new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
    const size = bounds.getSize(new THREE.Vector3());
    const solid = new THREE.BoxGeometry(size.x, size.y, size.z);
    lines = new THREE.EdgesGeometry(solid);
    solid.dispose();
    box.setPosition(bounds.getCenter(new THREE.Vector3()));
  } else {
    lines = new THREE.EdgesGeometry(geometry, 20);
    // A smooth closed shape has no hard edge to draw.
    if (!lines.attributes.position?.count) { lines.dispose(); lines = new THREE.WireframeGeometry(geometry); }
  }
  const material = new THREE.LineBasicMaterial({ color: 0xff3df2, depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false });
  const line = new THREE.LineSegments(lines, material);
  line.name = "scene-inspector-outline";
  line.renderOrder = 1e6;
  line.frustumCulled = false;
  line.matrixAutoUpdate = false;
  line.matrixWorldAutoUpdate = false;
  const place = () => line.matrixWorld.copy(bounded ? box : host.query.worldMatrix(mesh, instanceId));
  place();
  line.onBeforeRender = () => {
    let top: THREE.Object3D = mesh;
    while (top.parent) top = top.parent;
    if (top === host.scene) place();
    else queueMicrotask(lost); // Its station was closed.
  };
  host.scene.add(line);
  return () => {
    line.removeFromParent();
    lines.dispose();
    material.dispose();
  };
}

const metres = (v: readonly number[]) => v.map((n) => n.toFixed(3)).join(", ");

function poseText(view: InspectorView): string {
  const camera = `position ${metres(view.position)}; fov ${view.fov.toFixed(1)}`;
  return view.mode === "overview"
    ? `overview; ${camera}; target ${metres(view.target)}${view.section === null ? "" : `; level section at ${view.section.toFixed(2)} m`}`
    : `${view.mode === "first" ? "first person" : "walk"}; ${camera}; quaternion ${view.quaternion.map((n) => n.toFixed(4)).join(", ")}; walker ${metres(view.walker)}`;
}

/** Mounts the overlay for the open station and restores the view and selection a reproduction URL carries. */
export function mountSceneInspector(host: InspectorHost, root: HTMLElement, station: () => string): void {
  let hits: THREE.Intersection[] = [];
  let index = 0;
  let origin: Vec3 = [0, 0, 0];
  let removeOutline: (() => void) | null = null;
  let searching = 0;

  const panel = document.createElement("section");
  panel.className = "scene-inspector";
  panel.setAttribute("aria-label", "Scene inspector");
  const title = document.createElement("h2");
  title.textContent = "Scene inspector";
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  const list = document.createElement("dl");
  const actions = document.createElement("div");
  actions.className = "scene-inspector-actions";
  const button = (label: string, act: () => void) => {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.addEventListener("click", act);
    actions.append(el);
    return el;
  };
  // Shown only when the browser refuses clipboard access, so the text can still be copied by hand.
  const manual = document.createElement("textarea");
  manual.readOnly = true;
  manual.hidden = true;

  const fields = (): [label: string, value: string | null][] => {
    const hit = hits[index]!;
    const shape = host.query.describe(hit);
    return [
      ["Name", shape.name],
      ["Path", [...shape.path].reverse().join(" › ") || null],
      ["Data ID", shape.ownDataId],
      ["Zone", shape.zoneId],
      ["Building", shape.buildingId],
      ["Floor", shape.floorId],
      ["Position", `${metres(hit.point.toArray())} m`],
      ["Distance", `${host.camera.position.distanceTo(hit.point).toFixed(2)} m`],
    ];
  };

  const render = () => {
    list.replaceChildren();
    manual.hidden = true;
    const hit = hits[index];
    next.disabled = index + 1 >= hits.length;
    copy.disabled = clear.disabled = !hit;
    if (!hit) return;
    status.textContent = `Surface ${index + 1} of ${hits.length}`;
    for (const [label, value] of fields()) {
      const term = document.createElement("dt");
      term.textContent = label;
      const detail = document.createElement("dd");
      detail.textContent = value ?? "missing";
      detail.classList.toggle("missing", value === null);
      list.append(term, detail);
    }
  };

  const select = (surfaces: THREE.Intersection[], at: number, message: string) => {
    window.clearTimeout(searching);
    removeOutline?.();
    removeOutline = null;
    hits = surfaces;
    index = at;
    status.textContent = message;
    const hit = hits[index];
    if (hit) removeOutline = outline(host, hit, () => select([], 0, "Click a shape."));
    render();
  };

  const next = button("Next behind", () => select(hits, index + 1, ""));
  const copy = button("Copy", () => {
    render(); // The camera may have moved since the click.
    const view = host.view();
    const selection = { name: fields()[0]![1]!, origin, point: hits[index]!.point.toArray() };
    const text = [
      ...fields().map(([label, value]) => `${label}: ${value ?? "missing"}`),
      `Camera: ${poseText(view)}`,
      `Station: ${station()}`,
      `URL: ${reproductionUrl(location.href, station(), view, selection)}`,
    ].join("\n");
    Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => { status.textContent = "Copied."; }, () => {
      status.textContent = "Clipboard unavailable. Copy the text below.";
      manual.value = text;
      manual.hidden = false;
      manual.select();
    });
  });
  const clear = button("Clear", () => select([], 0, "Click a shape."));
  panel.append(title, status, list, actions, manual);
  root.append(panel);
  select([], 0, "Click a shape.");
  // On a phone the panel ends above the Levels bar, whose height varies with the level (sceneInspector.css).
  if (typeof ResizeObserver !== "undefined") {
    const size = new ResizeObserver(([bar]) => panel.style.setProperty("--levels-height", `${(bar!.target as HTMLElement).offsetHeight}px`));
    new MutationObserver(() => {
      size.disconnect();
      const bar = root.querySelector(":scope > .station-levels");
      if (bar) size.observe(bar);
    }).observe(root, { childList: true });
  }

  onStillPress(host.canvas, (x, y) => {
    const surfaces = host.query.surfaces({ x, y });
    origin = host.camera.position.toArray();
    select(surfaces, 0, "Nothing there. Click a shape.");
  });

  const { view, selection } = parseReproduction(new URLSearchParams(location.search));
  if (view) host.restoreView(view);
  if (!selection) return;
  // Parts of a station load as the walker approaches, so the shape may arrive after the view does.
  const from = new THREE.Vector3(...selection.origin), point = new THREE.Vector3(...selection.point);
  const direction = point.clone().sub(from).toArray();
  const giveUp = performance.now() + 30_000;
  const find = () => {
    const surfaces = host.query.surfaces({ origin: selection.origin, direction });
    let best = -1;
    surfaces.forEach((hit, i) => {
      if (hit.point.distanceTo(point) > 0.05 || host.query.describe(hit).name !== selection.name) return;
      if (best < 0 || hit.point.distanceTo(point) < surfaces[best]!.point.distanceTo(point)) best = i;
    });
    if (best >= 0) {
      origin = selection.origin;
      select(surfaces, best, "");
    } else if (performance.now() < giveUp) searching = window.setTimeout(find, 500);
    else status.textContent = `Not found in this view: ${selection.name}`;
  };
  status.textContent = `Looking for ${selection.name}…`;
  find();
}
