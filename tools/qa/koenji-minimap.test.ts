// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRouter, floorDisplayName } from "../../packages/navigation/src/index.ts";
import { parseStationFiles, validateBundle } from "../../packages/schema/src/index.ts";
import type { StationBundle } from "../../packages/schema/src/index.ts";
import { rapidDoors } from "../../pilots/koenji/scene/rapid-line.ts";
import { paths } from "../../pilots/koenji/scene/route.ts";
import type { ExplorerPose } from "../../apps/web/src/explorer/explorer.ts";
import { Minimap } from "../../apps/web/src/ui/minimap.ts";
import { currentFloorId } from "../../apps/web/src/ui/minimapGeometry.ts";

const bundle: StationBundle = (() => {
  const read = (file: string): unknown => JSON.parse(fs.readFileSync(`pilots/koenji/gteki/${file}`, "utf8"));
  const parsed = parseStationFiles(read("station.json"), read("graph.json"), read("pois.json"));
  if (!parsed.ok || !parsed.bundle) throw new Error(`Koenji bundle failed to parse: ${JSON.stringify(parsed.issues)}`);
  return parsed.bundle;
})();

const floors = new Map(bundle.floors.map((floor) => [floor.id, floor]));
const nodes = new Map(bundle.nodes.map((node) => [node.id, node]));

const SCALE = 0.5;
const RIM = 93;

type ScenePoint = { x: number; y: number; z: number };
type Door = (typeof rapidDoors)[number];

const scenePose = (point: ScenePoint): ExplorerPose =>
  ({ east: point.x, north: -point.z, up: point.y, headingDeg: 0, mode: "walk" });

const doorPose = (door: Door): ExplorerPose =>
  ({ east: door.stepOff.x, north: -door.stepOff.z, up: door.stepOff.y, headingDeg: 0, mode: "walk" });

/** Length in px of the part of segment a→b inside the HUD rim circle, relative to the player at the centre. */
function segmentInsideCircle(a: { x: number; y: number }, b: { x: number; y: number }, radius: number): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const aq = dx * dx + dy * dy;
  if (aq === 0) return 0;
  const bq = 2 * (a.x * dx + a.y * dy);
  const cq = a.x * a.x + a.y * a.y - radius * radius;
  const disc = bq * bq - 4 * aq * cq;
  if (disc <= 0) return 0;
  const root = Math.sqrt(disc);
  const lo = Math.max(0, (-bq - root) / (2 * aq));
  const hi = Math.min(1, (-bq + root) / (2 * aq));
  return Math.max(0, hi - lo) * Math.sqrt(aq);
}

/** Drawn walk-graph line length inside the minimap circle for the current pose (heading 0, player-up). */
function walkLineInside(map: Minimap, pose: ExplorerPose): number {
  let total = 0;
  for (const line of map.el.querySelectorAll<SVGPolylineElement>(".minimap-graph polyline")) {
    const points = (line.getAttribute("points") ?? "").trim().split(/\s+/).filter(Boolean).map((pair) => {
      const [x, y] = pair.split(",").map(Number);
      return { x: x! - pose.east / SCALE, y: y! + pose.north / SCALE };
    });
    for (let i = 1; i < points.length; i++) total += segmentInsideCircle(points[i - 1]!, points[i]!, RIM);
  }
  return total;
}


/** Nearest drawn graph segment to the player, in metres, from a map root (rotation does not change distances). */
function nearestDrawnMetres(root: ParentNode, pose: ExplorerPose): number {
  let best = Infinity;
  for (const line of root.querySelectorAll<SVGPolylineElement>(".minimap-graph polyline")) {
    const points = (line.getAttribute("points") ?? "").trim().split(/\s+/).filter(Boolean).map((pair) => {
      const [x, y] = pair.split(",").map(Number);
      return { x: x! - pose.east / SCALE, y: y! + pose.north / SCALE };
    });
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const length = dx * dx + dy * dy;
      const t = length ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / length)) : 0;
      const d = Math.hypot(a.x + t * dx, a.y + t * dy) * SCALE;
      if (d < best) best = d;
    }
  }
  return best;
}

describe("Koenji minimap along the south walk", () => {
  let pose: ExplorerPose;
  const maps: Minimap[] = [];
  const tick = () => vi.advanceTimersByTime(90);

  function create(lang: "ja" | "en", initial: ExplorerPose) {
    pose = initial;
    const map = new Minimap(() => pose);
    maps.push(map);
    document.body.append(map.el);
    map.setStation(bundle, lang);
    tick();
    const label = () => map.el.querySelector(".minimap-label strong")?.textContent?.trim() ?? "";
    return { map, label };
  }
  const go = (next: ExplorerPose) => { pose = next; tick(); };
  const arrowShown = (map: Minimap) => map.el.querySelector<SVGElement>(".minimap-arrow")!.style.display === "";

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    pose = { east: 0, north: 0, up: 0, headingDeg: 0, mode: "walk" };
  });
  afterEach(() => {
    for (const map of maps.splice(0)) map.dispose();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("keeps every platform-3 door step-off on 2F ホーム with an arrow and a line inside the circle", () => {
    const doors = rapidDoors.filter((door) => door.track === 3);
    expect(doors).toHaveLength(40);
    const { map, label } = create("ja", doorPose(doors[0]!));
    for (const door of doors) {
      const at = doorPose(door);
      go(at);
      const where = `door x=${door.x}`;
      expect(currentFloorId(bundle, at.up, at.east, at.north), where).toBe("platforms");
      expect(label(), where).toBe("2F ホーム");
      expect(arrowShown(map), where).toBe(true);
      expect(walkLineInside(map, at), where).toBeGreaterThan(0.2);
    }
  });

  it("draws the south exit, LOOK street and every enterable ground-floor shop on one street-level floor", () => {
    const streetLine: ScenePoint[] = [];
    for (let z = 56; z <= 111.7; z += 2.5) streetLine.push({ x: -26, y: 0, z });
    streetLine.push({ x: -26, y: 0, z: 111.7 });
    const groups: [string, ScenePoint[]][] = [
      ["south exit", [paths.passage.find((point) => point.id === "south")!]],
      ["old clothes shop", paths.palVintage],
      ["corner cafe", paths.lookCafe],
      ["izakaya", paths.lookPub],
      ["record shop ground floor", paths.palRecords.filter((point) => point.y === 0)],
      ["LOOK street", [...paths.lookStreet, ...streetLine]],
    ];
    const first = scenePose(groups[0]![1][0]!);
    const ja = create("ja", first);
    const en = create("en", first);
    const floorIds = new Set<string>();
    for (const [where, points] of groups) {
      for (const point of points) {
        const at = scenePose(point);
        go(at);
        const id = currentFloorId(bundle, at.up, at.east, at.north);
        expect(id, `${where} at ${point.x},${point.z}`).not.toBeNull();
        const floor = floors.get(id!)!;
        expect(floor, `${where} floor`).toBeDefined();
        expect(floor.renderElevationM, `${where} street level`).toBe(0);
        floorIds.add(id!);
        const jaLabel = ja.label();
        const enLabel = en.label();
        expect(jaLabel, `${where} ja label`).not.toMatch(/改札|切符|券売|階不明/);
        expect(enLabel, `${where} en label`).not.toMatch(/gate|ticket|floor unknown/i);
        expect(jaLabel, `${where} ja label`).toBe(floorDisplayName(floor, "ja"));
        expect(enLabel, `${where} en label`).toBe(floorDisplayName(floor, "en"));
        expect(arrowShown(ja.map), `${where} arrow`).toBe(true);
        expect(arrowShown(en.map), `${where} arrow`).toBe(true);
        expect(walkLineInside(ja.map, at), `${where} line`).toBeGreaterThan(0.2);
      }
    }
    expect(floorIds.size).toBe(1);
    const streetFloorId = [...floorIds][0]!;
    expect(streetFloorId).not.toBe("platforms");
    // The ticket hall keeps its own 1F 改札 floor and label.
    const gateId = currentFloorId(bundle, 0, -5, -1.85)!;
    expect(gateId).not.toBe(streetFloorId);
    expect(floorDisplayName(floors.get(gateId), "ja")).toBe("1F 改札");
    expect(floorDisplayName(floors.get(gateId), "en")).toBe("1F Gates");
    expect(floorDisplayName(floors.get(currentFloorId(bundle, 0, -8.5, 0)!), "ja")).toBe("1F 改札");
    // No walk line on the street floor runs past the LOOK street end rail (scene z 111.7).
    const streetNodeIds = new Set(bundle.nodes.filter((node) => node.floorId === streetFloorId).map((node) => node.id));
    expect(bundle.nodes.filter((node) => streetNodeIds.has(node.id) && node.position.y < -111.7 - 1e-6)).toEqual([]);
    for (const edge of bundle.edges) {
      if (!streetNodeIds.has(edge.from) || !streetNodeIds.has(edge.to)) continue;
      for (const point of edge.geometry ?? []) expect(point.y, edge.id).toBeGreaterThanOrEqual(-111.7 - 1e-6);
    }
  });

  it("gives the record shop upstairs its own labelled floor and returns to the street when walking down", () => {
    const door = paths.palRecords.find((point) => point.id === "recordDoor")!;
    const foot = paths.palRecords.find((point) => point.id === "recordFoot")!;
    const upstairs = paths.palRecords.filter((point) => point.id.startsWith("record") && point.y === 4);
    expect(upstairs.length).toBeGreaterThanOrEqual(5);
    const groundAt = scenePose(door);
    const { map, label } = create("ja", groundAt);
    const groundId = currentFloorId(bundle, groundAt.up, groundAt.east, groundAt.north);
    expect(groundId).not.toBeNull();
    const groundFloor = floors.get(groundId!)!;
    expect(groundFloor.renderElevationM).toBe(0);
    const groundLabel = label();
    expect(groundLabel).not.toMatch(/改札|Gates?|ホーム/i);
    const stationFloors = new Set(["street", "m2", "platforms", "lower", "upper"]);
    let upstairsId: string | null = null;
    let jaName = "";
    let enName = "";
    for (const point of upstairs) {
      const at = scenePose(point);
      go(at);
      const id = currentFloorId(bundle, at.up, at.east, at.north);
      expect(id, `upstairs at ${point.x},${point.z}`).not.toBeNull();
      expect(stationFloors.has(id!), `upstairs floor ${id}`).toBe(false);
      expect(id).not.toBe(groundId);
      upstairsId ??= id!;
      expect(id).toBe(upstairsId);
      const floor = floors.get(id!)!;
      expect(floor.renderElevationM).toBe(4);
      jaName = floorDisplayName(floor, "ja");
      enName = floorDisplayName(floor, "en");
      expect(jaName).toMatch(/2F/);
      expect(jaName).toMatch(/レコード/);
      expect(jaName).not.toMatch(/ホーム|改札|中2階|踊り場/);
      expect(enName).toMatch(/2F/i);
      expect(enName).toMatch(/record/i);
      expect(enName).not.toMatch(/platform|gate|landing|mezzanine/i);
      expect(label()).toBe(jaName);
      expect(arrowShown(map)).toBe(true);
      expect(walkLineInside(map, at)).toBeGreaterThan(0.2);
    }
    map.setLang("en");
    tick();
    expect(label()).toBe(enName);
    map.setLang("ja");
    tick();
    expect(label()).toBe(jaName);
    // Walking back down returns to the street floor and label.
    for (const down of [foot, door]) {
      const at = scenePose(down);
      go(at);
      expect(currentFloorId(bundle, at.up, at.east, at.north)).toBe(groundId);
      expect(label()).toBe(groundLabel);
      expect(arrowShown(map)).toBe(true);
      expect(walkLineInside(map, at)).toBeGreaterThan(0.2);
    }
  });

  it("keeps reporting no floor in empty space more than 30 m from anything walkable", () => {
    const far: ExplorerPose = { east: 200, north: -200, up: 0, headingDeg: 0, mode: "walk" };
    const nearest = Math.min(...bundle.nodes.map((node) => Math.hypot(node.position.x - far.east, node.position.y - far.north)));
    expect(nearest).toBeGreaterThan(30);
    expect(currentFloorId(bundle, far.up, far.east, far.north)).toBeNull();
    const { map, label } = create("en", far);
    expect(label()).toBe("Floor unknown");
    expect(arrowShown(map)).toBe(false);
    expect(map.el.querySelectorAll(".minimap-graph polyline")).toHaveLength(0);
  });


  it("draws the two level lanes from the passage to the gates and back on both maps", () => {
    const lanes: [string, { x: number; y: number; z: number }][] = [
      ["wide gate lane", { x: 0, y: 0, z: 1.85 }],
      ["ordinary gate lane", { x: 0, y: 0, z: -0.835 }],
    ];
    const { map, label } = create("en", scenePose(lanes[0]![1]));
    const overlay = document.querySelector<HTMLElement>(".minimap-overlay")!;
    if (overlay.hidden) map.el.querySelector<SVGElement>(".minimap-map")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    tick();
    for (const [where, start] of lanes) {
      for (const headingDeg of [90, 270]) {
        for (let x = 0; x <= 8.5001; x += 0.1) {
          const east = -Math.round(x * 10) / 10;
          const at: ExplorerPose = { east, north: -start.z, up: 0, headingDeg, mode: "walk" };
          go(at);
          const id = currentFloorId(bundle, at.up, at.east, at.north);
          expect(id, `${where} x=${east} floor`).not.toBeNull();
          expect(arrowShown(map), `${where} x=${east} arrow`).toBe(true);
          expect(nearestDrawnMetres(map.el, at), `${where} x=${east} small line`).toBeLessThanOrEqual(0.02);
          expect(overlay.hidden, `${where} enlarged map hidden`).toBe(false);
          expect(nearestDrawnMetres(overlay, at), `${where} x=${east} enlarged line`).toBeLessThanOrEqual(0.02);
          const floorLabel = label();
          expect(floorLabel, `${where} x=${east} floor label`).toBe(floorDisplayName(floors.get(id!)!, "en"));
          expect(overlay.querySelector(".minimap-overlay-title")!.textContent, `${where} x=${east} enlarged floor`).toContain(floorLabel);
          expect(overlay.querySelector<SVGElement>(".minimap-arrow")!.style.display, `${where} x=${east} enlarged arrow`).toBe("");
        }
      }
    }
  }, 20000);

  it("keeps the paid hall at the stair foot on the ticket-gate floor on both maps", () => {
    const at: ExplorerPose = { east: -8.5, north: 0, up: 0, headingDeg: 90, mode: "walk" };
    const { map, label } = create("ja", at);
    const overlay = document.querySelector<HTMLElement>(".minimap-overlay")!;
    if (overlay.hidden) map.el.querySelector<SVGElement>(".minimap-map")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    tick();
    for (const [lang, expected] of [["ja", "1F 改札"], ["en", "1F Gates"]] as const) {
      if (lang === "en") {
        map.setStation(bundle, lang);
        tick();
        if (overlay.hidden) map.el.querySelector<SVGElement>(".minimap-map")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        tick();
      }
      for (let i = 0; i <= 33; i++) {
        const east = Math.round((-8.5 - i * 0.1) * 10) / 10;
        go({ ...at, east });
        expect(label(), `${lang} x=${east} small label`).toBe(expected);
        expect(arrowShown(map), `${lang} x=${east} small arrow`).toBe(true);
        expect(nearestDrawnMetres(map.el, { ...at, east }), `${lang} x=${east} small line`).toBeLessThanOrEqual(0.02);
        expect(overlay.hidden, `${lang} x=${east} enlarged map hidden`).toBe(false);
        expect(overlay.querySelector(".minimap-overlay-title")!.textContent, `${lang} x=${east} enlarged label`).toContain(expected);
        expect(overlay.querySelector<SVGElement>(".minimap-arrow")!.style.display, `${lang} x=${east} enlarged arrow`).toBe("");
        expect(nearestDrawnMetres(overlay, { ...at, east }), `${lang} x=${east} enlarged line`).toBeLessThanOrEqual(0.02);
      }
    }
  });

  it("shows the ticket-gate dot at the turn on both lanes and keeps the bundle free of a lane floor warning", () => {
    const { map, label } = create("ja", scenePose({ x: 0, y: 0, z: 1.85 }));
    for (const z of [1.85, -0.835]) {
      go(scenePose({ x: 0, y: 0, z }));
      expect(label(), `z=${z}`).toBe("1F 改札");
      expect(map.el.querySelectorAll('.minimap-poi[data-category="ticket_gate"]').length, `small dot z=${z}`).toBeGreaterThan(0);
    }
    const warnings = validateBundle(bundle).filter((issue) => issue.code === "floor.change.walk");
    for (const edgeId of ["wideTurn__gate", "ordinaryTurn__ordinary"])
      expect(warnings.filter((issue) => issue.ref === edgeId), edgeId).toEqual([]);
  });

  it("keeps the public side around the exits off the ticket-gate label", () => {
    const streetId = currentFloorId(bundle, 0, 0, -29);
    expect(streetId).not.toBeNull();
    const { label } = create("ja", scenePose({ x: 0, y: 0, z: 17 }));
    for (const [x, z] of [[0, 17], [0, -17]] as const) {
      go(scenePose({ x, y: 0, z }));
      expect(currentFloorId(bundle, 0, x, -z), `public side x=${x} z=${z}`).toBe(streetId);
      expect(label(), `public side x=${x} z=${z}`).not.toMatch(/改札|切符|券売|階不明/);
    }
  });

  it("draws the whole public passage from exit to exit on both maps and keeps the gate label near the lanes", () => {
    const { map, label } = create("en", scenePose({ x: 0, y: 0, z: -30 }));
    const overlay = document.querySelector<HTMLElement>(".minimap-overlay")!;
    if (overlay.hidden) map.el.querySelector<SVGElement>(".minimap-map")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    tick();
    for (const headingDeg of [180, 0]) {
      for (let i = -290; i <= 300; i += 5) {
        const at: ExplorerPose = { east: 0, north: i / 10, up: 0, headingDeg, mode: "walk" };
        go(at);
        const where = `north=${at.north} heading=${headingDeg}`;
        expect(label(), `${where} label`).toBe(at.north >= -4 && at.north <= 3 ? "1F Gates" : "1F Ground");
        expect(nearestDrawnMetres(map.el, at), `${where} small line`).toBeLessThanOrEqual(0.02);
        expect(nearestDrawnMetres(overlay, at), `${where} enlarged line`).toBeLessThanOrEqual(0.02);
      }
    }
  }, 20000);

  it("shows the same floor, arrow and walk line on the enlarged map", () => {
    const at: ExplorerPose = { east: -26, north: -90, up: 0, headingDeg: 0, mode: "walk" };
    const { map, label } = create("en", at);
    const floorLabel = label();
    expect(floorLabel).not.toMatch(/unknown/i);
    expect(arrowShown(map)).toBe(true);
    map.el.querySelector<SVGElement>(".minimap-map")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const overlay = document.querySelector<HTMLElement>(".minimap-overlay")!;
    expect(overlay.hidden).toBe(false);
    expect(overlay.querySelector(".minimap-overlay-title")!.textContent).toContain(floorLabel);
    const smallArrow = map.el.querySelector<SVGElement>(".minimap-arrow")!;
    const bigArrow = overlay.querySelector<SVGElement>(".minimap-arrow")!;
    expect(bigArrow.style.display).toBe(smallArrow.style.display);
    expect(bigArrow.getAttribute("transform")).toBe(smallArrow.getAttribute("transform"));
    const points = (root: ParentNode) =>
      [...root.querySelectorAll(".minimap-graph polyline")].map((line) => line.getAttribute("points"));
    expect(points(overlay)).toEqual(points(map.el));
    expect(points(overlay).length).toBeGreaterThan(0);
  });
});

describe("Koenji guidance and geometry", () => {
  const EXISTING_EDGES = new Set([
    "south__apronSouth", "apronSouth__gateSouth", "gateSouth__wideTurn", "wideTurn__ordinaryTurn",
    "ordinaryTurn__gateNorth", "gateNorth__apronNorth", "apronNorth__north", "wideTurn__gate",
    "gate__insideWide", "insideWide__paid", "paid__hallFoot", "hallFoot__hallLowerLanding",
    "hallLowerLanding__hallUpperLanding", "hallUpperLanding__hallHead", "hallHead__mezzanine",
    "mezzanine__localTurn", "localTurn__localFoot", "localFoot__localLowerLanding",
    "localLowerLanding__localUpperLanding", "localUpperLanding__localHead", "localHead__local",
    "ordinaryTurn__ordinary", "ordinary__insideOrdinary", "insideOrdinary__paid",
    "mezzanine__rapidTurn", "rapidTurn__rapidFoot", "rapidFoot__rapidLowerLanding",
    "rapidLowerLanding__rapidUpperLanding", "rapidUpperLanding__rapidHead", "rapidHead__rapid",
  ]);

  it("validates and keeps every edge geometry-only and untraversable", () => {
    expect(parseStationFiles(
      JSON.parse(fs.readFileSync("pilots/koenji/gteki/station.json", "utf8")),
      JSON.parse(fs.readFileSync("pilots/koenji/gteki/graph.json", "utf8")),
      JSON.parse(fs.readFileSync("pilots/koenji/gteki/pois.json", "utf8")),
    ).ok).toBe(true);
    expect(validateBundle(bundle).filter((issue) => issue.level === "error")).toEqual([]);
    const router = createRouter(bundle);
    for (const edge of bundle.edges) {
      expect(edge.verification).toBe("geometry_only");
      expect(edge.accessEvidence).toBeNull();
      expect(edge.wheelchair).toBeNull();
      expect(router.isTraversable(edge, { fare: "ticketed", stepFree: false })).toBe(false);
    }
  });

  it("leaves the exits, gates and platforms on the old guidance without any shop edge", () => {
    const router = createRouter(bundle, { allowUnverified: true });
    const pairs: [string, string][] = [
      ["south", "north"], ["south", "gate"], ["south", "mezzanine"], ["south", "local"], ["south", "rapid"],
      ["north", "local"], ["north", "rapid"], ["local", "rapid"],
    ];
    for (const [from, to] of pairs) {
      const route = router.route(from, to);
      expect(route.ok, `${from} -> ${to}`).toBe(true);
      if (!route.ok) continue;
      const ids = route.steps.map((step) => step.edgeId);
      expect(ids.length, `${from} -> ${to}`).toBeGreaterThan(0);
      for (const id of ids) expect(EXISTING_EDGES.has(id), `${from} -> ${to} uses ${id}`).toBe(true);
    }
  });

  it("places every node on a route point from the scene code and keeps platform nodes on their decks", () => {
    const routePoints = Object.values(paths).flat();
    for (const node of bundle.nodes) {
      const scene = { x: node.position.x, y: node.position.z, z: -node.position.y };
      const onRoute = routePoints.some((point) =>
        Math.abs(point.x - scene.x) < 0.02 && Math.abs(point.y - scene.y) < 0.02 && Math.abs(point.z - scene.z) < 0.02);
      expect(onRoute, node.id).toBe(true);
      if (node.floorId === "platforms") {
        if (node.position.y > 0) {
          expect(node.position.y, node.id).toBeGreaterThanOrEqual(3);
          expect(node.position.y, node.id).toBeLessThanOrEqual(12);
        } else {
          expect(node.position.y, node.id).toBeGreaterThanOrEqual(-12);
          expect(node.position.y, node.id).toBeLessThanOrEqual(-3);
        }
      }
    }
    for (const edge of bundle.edges) {
      for (const end of [edge.from, edge.to]) expect(nodes.has(end), `${edge.id} -> ${end}`).toBe(true);
    }
  });
});