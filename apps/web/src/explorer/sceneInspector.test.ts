// @vitest-environment jsdom
import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { Explorer } from "./explorer.ts";
import { NO_SLOPE } from "./followCamera.ts";
import { LevelSection } from "./stationSection.ts";
import { SceneQuery } from "./sceneQuery.ts";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { buildScene } from "../../../../stations/shinjuku/gteki/scene.ts";
import { mountSceneInspector, onStillPress, parseReproduction, reproductionUrl, type InspectorSelection, type InspectorView } from "./sceneInspector.ts";

const selection: InspectorSelection = {
  name: "west passage, slab & rail/2",
  origin: [12.345678901234567, 1.6180339887498949, -8.1],
  point: [14.2, 0.1 + 0.2, -11.7320508075688772],
};

it.each<InspectorView>([
  {
    mode: "walk", position: [12.345678901234567, 1.6180339887498949, -8.1], quaternion: [0.01, -0.7071067811865476, 0.02, 0.7071067811865475],
    fov: 55.5, walker: [13.1, -5.2, -9.4], bodyYaw: 1.1, yaw: -2.0943951023931953, pitch: -0.12, distance: 2.4,
  },
  { mode: "overview", position: [120.5, 300.25, 80.125], target: [3.3, -6, 9.9], fov: 45, near: 0.1, far: 1830.7, section: null },
  { mode: "overview", position: [120.5, 300.25, 80.125], target: [3.3, -6, 9.9], fov: 45, near: 0.1, far: 1830.7, section: -12.34 },
])("round-trips the $mode camera pose and the selection through the reproduction URL", (view) => {
  const url = new URL(reproductionUrl(
    "https://example.test/app/?next=1&look=night&from=exit-1&utm_source=chat&qaSceneQuery=1#stamps=1", "ikebukuro", view, selection,
  ));

  expect(parseReproduction(url.searchParams)).toEqual({ view, selection });
  expect(url.pathname + url.hash).toBe("/app/");
  expect([...url.searchParams.keys()].sort()).toEqual(["inspect", "look", "next", "pick", "station", "view"]);
  expect(url.searchParams.get("station")).toBe("ikebukuro");
});

it("selects on a still press and not when the press moved before release", () => {
  const canvas = new EventTarget();
  const selected: [number, number][] = [];
  onStillPress(canvas, (x, y) => selected.push([x, y]));
  const send = (type: string, clientX: number, clientY: number) =>
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 0, isPrimary: true, clientX, clientY }));

  send("pointerdown", 100, 100);
  send("pointermove", 130, 100);
  send("pointerup", 130, 100);
  // A drag that comes back to where it began is still a drag.
  send("pointerdown", 100, 100);
  send("pointermove", 130, 100);
  send("pointermove", 100, 100);
  send("pointerup", 100, 100);
  expect(selected).toEqual([]);

  send("pointerdown", 100, 100);
  send("pointermove", 101, 101);
  send("pointerup", 101, 101);
  expect(selected).toEqual([[101, 101]]);
});

it("has the camera in the restored walk view before the next frame, so the panel measures from there", () => {
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 1200);
  camera.position.set(-48, 353, 324);
  const explorer = Object.create(Explorer.prototype) as Explorer;
  Object.assign(explorer, {
    camera, scene: new THREE.Scene(), renderer: { domElement: {} }, avatar: new THREE.Group(), ray: new THREE.Raycaster(),
    mode: "walk", firstPerson: false, previewNext: false, catAvatar: false, moving: false, liftRide: { plan: null, cancel: () => null },
    pos: new THREE.Vector3(), lastAvatarPos: new THREE.Vector3(), guide: null, input: { enabled: true },
    openingState: "ended", arrivalState: "waiting", station: { key: "ikebukuro" }, qaCamera: {},
    stairsFraming: { progress: 0, weight: 0 }, slope: NO_SLOPE, slopeY: 0, descentDrop: 0,
    escalatorProgress: 0, escalatorAxis: new THREE.Vector3(), cameraTargets: [], cameraSides: new Set(), cameraFade: 1,
  });
  const view: InspectorView = {
    mode: "walk", position: [-13.9, 29.03, -69.8], quaternion: [0, 0, 0, 1], fov: 55,
    walker: [-13.5, 27.9, -71.5], bodyYaw: 0, yaw: -0.4, pitch: -0.17, distance: 1.9,
  };

  explorer.inspectorHost().restoreView(view);

  expect(camera.position.toArray()).toEqual(view.position);
  expect(camera.fov).toBe(55);
});

it("picks only what a level section leaves visible", () => {
  const scene = new THREE.Scene();
  const flat = (name: string, y: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
    mesh.name = name;
    mesh.position.y = y;
    scene.add(mesh);
  };
  flat("slab", 0);
  flat("astra-b1-luminaires", -7);
  flat("floor", -10);
  flat("floor below", -20);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1200);
  camera.position.set(0, 100, 0.01);
  camera.lookAt(0, 0, 0);
  const explorer = Object.create(Explorer.prototype) as Explorer;
  Object.assign(explorer, {
    camera, scene, avatar: new THREE.Group(), mode: "overview", loadGeneration: 1, section: new LevelSection(), routeGroup: new THREE.Group(),
    renderer: { domElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }) } },
  });
  const { query } = explorer.inspectorHost();
  const names = () => query.surfaces({ x: 90, y: 90 }).map((hit) => hit.object.name);
  const projection = camera.projectionMatrix.toArray();

  explorer.setLevelSection(-5);
  expect(names()).toEqual(["floor", "floor below"]);
  expect(camera.projectionMatrix.toArray()).toEqual(projection);

  explorer.setLevelSection(null);
  expect(names()).toEqual(["slab", "astra-b1-luminaires", "floor", "floor below"]);
});

it("shows a data ID that equals the building ID, and missing when the shape has none", () => {
  const scene = new THREE.Scene();
  const facade = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial());
  facade.userData.dataId = facade.userData.buildingId = "13104-bldg-2";
  facade.position.z = -2;
  const plain = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial());
  plain.userData.buildingId = "13104-bldg-3";
  plain.position.z = -3;
  scene.add(facade, plain);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 50);
  const canvas = document.createElement("canvas"), root = document.createElement("div");
  mountSceneInspector({
    scene, camera, canvas, view: () => { throw new Error("not copied"); }, restoreView: () => {},
    query: new SceneQuery(scene, camera, new THREE.Group(), () => ({ left: 0, top: 0, width: 200, height: 200 })),
  }, root, () => "shinjuku");
  const shown = (label: string) => [...root.querySelectorAll("dt")].find((dt) => dt.textContent === label)!.nextElementSibling!.textContent;

  for (const type of ["pointerdown", "pointerup"]) {
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 0, isPrimary: true, clientX: 90, clientY: 90 }));
  }
  expect([shown("Data ID"), shown("Building")]).toEqual(["13104-bldg-2", "13104-bldg-2"]);

  [...root.querySelectorAll("button")].find((b) => b.textContent === "Next behind")!.click();
  expect([shown("Data ID"), shown("Building")]).toEqual(["missing", "13104-bldg-3"]);
});

it("gives Shinjuku's tactile paving its source link and its level a floor only for a query", async () => {
  const context = new Proxy({}, {
    get: (_target, key) => key === "createLinearGradient" || key === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => undefined,
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as CanvasRenderingContext2D);
  const { bundle } = loadShinjukuBundle();
  const build = async (search: string) => {
    vi.stubGlobal("location", { search });
    const station = await buildScene({ THREE, bundle, quality: "low" } as never);
    const tagged: { paving: THREE.Mesh | null; floors: Set<string> } = { paving: null, floors: new Set() };
    station.root.traverse((o) => {
      if (o.userData.sourceAt) tagged.paving = o as THREE.Mesh;
      if (o.userData.floorId) tagged.floors.add(o.userData.floorId as string);
    });
    return { station, ...tagged };
  };
  try {
    const inspected = await build("?station=shinjuku&inspect=1");
    const floorIds = bundle.floors.map((floor) => floor.id);
    expect(inspected.floors.size).toBeGreaterThan(0);
    expect(floorIds).toEqual(expect.arrayContaining([...inspected.floors]));
    // The last strip lies in a passage; platform trim comes first.
    const { position } = inspected.paving!.geometry.attributes, last = position!.count;
    const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(position!, i);
    inspected.station.root.updateMatrixWorld(true);
    const point = corner(last - 4).lerp(corner(last - 2), 0.4).applyMatrix4(inspected.paving!.matrixWorld);
    const shape = new SceneQuery(new THREE.Scene(), new THREE.PerspectiveCamera(), new THREE.Group(), () => ({ left: 0, top: 0, width: 1, height: 1 }))
      .describe({ object: inspected.paving!, point });
    // The station's own tactile link under the point, which lies 0.4 along the link's last segment.
    const links = bundle.edges.filter(({ attributes, geometry }) => {
      const a = geometry?.at(-2), b = geometry?.at(-1);
      return attributes?.brail_tile === 2 && a && b && Math.hypot(a.x + (b.x - a.x) * 0.4 - point.x, a.y + (b.y - a.y) * 0.4 + point.z) < 0.1;
    });
    expect(links.map((link) => [link.id, bundle.nodes.find((node) => node.id === link.from)!.floorId])).toEqual([[shape.dataId, shape.floorId]]);
    inspected.station.dispose();

    const plain = await build("?station=shinjuku");
    expect(plain.paving).toBeNull();
    expect(plain.floors.size).toBe(0);
    plain.station.dispose();
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
}, 120_000);
