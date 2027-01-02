// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { createRouter, DEFAULT_PROFILE } from "@gteki/navigation";
import { createSearchIndex } from "@gteki/search";
import { parseStationFiles, type StationBundle } from "@gteki/schema";
import { afterEach, expect, it, vi } from "vitest";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import rollout from "../../../../stations/shinjuku/data/depato-rollout.json" with { type: "json" };
import ikbGraph from "../../../../stations/ikebukuro/gteki/graph.json" with { type: "json" };
import ikbPois from "../../../../stations/ikebukuro/gteki/pois.json" with { type: "json" };
import ikbStation from "../../../../stations/ikebukuro/gteki/station.json" with { type: "json" };
import { previewBundle as ikebukuroPreview } from "../../../../stations/ikebukuro/gteki/scene.ts";
import { previewBundle } from "../../../../stations/shinjuku/gteki/scene.ts";
import { decodeRecipe } from "../explorer/cutRecipe.ts";
import { stairwellWells, wellsSha256 } from "../explorer/stairwellCut.ts";
import { publicBundle } from "../publicBundle.ts";
import { resolveStationLook } from "../explorer/station-look.ts";
import { catGait } from "../explorer/avatarSelection.ts";
import { nextRequested, walkParams } from "../next.ts";
import { strings } from "../i18n.ts";

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
import { App } from "./app.ts";

// Whole-station bundles take over 5 s on a busy machine; a timed-out test also runs on after its mocks are restored.
vi.setConfig({ testTimeout: 30_000 });

const html = fs.readFileSync(path.join(import.meta.dirname, "../../index.html"), "utf8");
const boot = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;

/** What an address opens: the walk the app loads, its Shinjuku look, and the loading card the shell paints first. */
function opens(search: string | URL) {
  const address = typeof search === "string" ? new URL(search, "https://example.com/gteki/") : search;
  const card: Record<string, string> = {};
  const documentElement = { dataset: {}, lang: "", style: { setProperty(key: string, value: string) { card[key] = value; } } };
  const history = { replaceState(_state: unknown, _title: string, url: string) { address.href = new URL(url, address).href; } };
  new Function("location", "document", "history", boot)(address, { documentElement }, history);
  const params = walkParams(address.search);
  return { next: nextRequested(params), gait: catGait(params), look: resolveStationLook(params), card };
}

it.each(["a", "b"])("keeps gait %s when the current walk URL is shared without next=1", gait => {
  const query = `?station=shinjuku&catGait=${gait}`;
  expect(opens(query).gait).toEqual(opens(query + "&next=1").gait);
  expect(opens(query + "&next=0").gait).toEqual(opens(query).gait);
});

it.each(["tokyo", "shibuya"])("%s matches a shared next=1 walk and boot card", station => {
  const query = `?station=${station}`;
  expect(opens(query)).toEqual(opens(query + "&next=1"));
});

it.each(["shinjuku", "ikebukuro"])("%s opens the default walk for old next=0 bookmarks", (station) => {
  const query = `?station=${station}&qaTimeBand=midday`;
  const next = opens(`${query}&next=1`), old = opens(`${query}&next=0`);
  expect(next.next).toBe(true);
  expect(next.card["--boot-desktop"]).toContain("-next");
  expect(opens(query)).toEqual(next);
  expect(old).toEqual(next);
});

it.each([
  "?station=koenji&lang=en#stamps=13",
  "?directory=1&station=ikebukuro&lang=ja",
  "?play=shinjuku&entry=gate&lang=zh#stamps=1,3",
  "?station=shinjuku&from=poi%3Agate%3A1&to=poi%3Aplatform%3Aoedo&lang=en",
  "?station=shibuya&open=search",
  "?station=tokyo&lang=ja",
  "",
])("removes obsolete walk keys before handing %s to the app", query => {
  const address = new URL(query, "https://example.com/gteki/");
  const expected = address.href;
  address.searchParams.append("next", "0");
  address.searchParams.append("next", "1");
  expect(opens(address)).toEqual(opens(query));
  expect(address.href).toBe(expected);
});

it("routes and offers nothing unverified on the default Shinjuku bundle", async () => {
  const base = loadShinjukuBundle().bundle;
  const bundle = publicBundle(await previewBundle(base), base);
  const router = createRouter(bundle);
  const poi = (id: string) => bundle.pois.find((p) => p.id === id)!;
  const drawn = (from: string, to: string) => bundle.edges.some((e) => e.from.startsWith(from) && e.to.startsWith(to));
  // The preview geometry is in the bundle, so a refusal below is the router's, not missing data.
  expect(drawn("rail:odakyu:", "rail:odakyu:")).toBe(true);
  expect(drawn("depato-keio-shinjuku-approach-", "depato-keio-shinjuku-approach-")).toBe(true);

  // The short second platform 14 is gone; the real one is reached through the South Gate and still found by name.
  expect(bundle.nodes.filter((n) => n.id.startsWith("rail:jr-yamanote:"))).toEqual([]);
  expect(createSearchIndex(bundle).search("JR山手線 渋谷方面")[0]!.poi.id).toBe("poi:jreast-platform:14");
  const odakyuNodes = (kind: string) => bundle.nodes.filter((n) => n.id.startsWith("rail:odakyu:") && n.kind === kind).map((n) => n.id);
  expect(router.route(odakyuNodes("ticket_gate"), odakyuNodes("platform"))).toMatchObject({ ok: false });
  const keio = bundle.nodes.filter((n) => n.id.startsWith("depato-keio-shinjuku-")).map((n) => n.id);
  expect(router.route(poi("poi:exit:1").connectorNodeIds, keio)).toMatchObject({ ok: false });

  const hits = createSearchIndex(bundle).search("JR西口");
  expect(hits.find((h) => h.poi.id === "poi:jreast-gate:10")).toMatchObject({ routable: false });
  expect(hits.filter((h) => h.poi.connectorNodeIds.some((id) => id.startsWith("rail:")))).toEqual([]);
});

const parsedIkebukuro = parseStationFiles(ikbStation, ikbGraph, ikbPois);
if (!parsedIkebukuro.ok) throw new Error("Ikebukuro bundle failed to parse");
const ikebukuro = parsedIkebukuro.bundle;

const url = location.href;
afterEach(() => {
  history.replaceState(null, "", url);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The app on a station's default address, loaded the way the registry loads it, with the 3D view stubbed. */
async function open(key: "shinjuku" | "ikebukuro", base: StationBundle, guideBundle: StationBundle, from: string | null, to: string | null, lang: "ja" | "en") {
  history.replaceState(null, "", `/?station=${key}&lang=${lang}`);
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 0));
  const root = document.createElement("div");
  document.body.append(root);
  const app = new App(root) as any;
  const loaded = { key, bundle: publicBundle(guideBundle, base), baseBundle: base, guideBundle, scene: null, sceneImportError: null, issues: [], assetUrls: new Map() };
  const entry = { key, label: key, synthetic: false, load: async () => loaded, loadDirectory: async () => base };
  app.s.lang = lang;
  app.s.entries = [entry];
  const explorer: any = app.explorer = {
    previewNext: true, sceneError: null, currentMode: "overview", guideTier: "run", guidePaused: false, avatarEnu: { x: 0, y: 0, z: 0 },
    loadStation: vi.fn(async () => true), walkFrom: vi.fn(() => true), walkFromNode: vi.fn(() => true),
    startGuide: vi.fn(() => { explorer.currentMode = "guide"; }), previewWalkLeg: (_: unknown, path: unknown[]) => path.slice(),
    connectorRoutePaths: () => new Map(), navmeshRoutePaths: () => undefined, coldOpenStreet: false, coldOpenStreetEnding: false,
  };
  for (const name of ["cancelPendingLoad", "setOpeningShot", "frameAll", "setArrivalBeacon", "setRouteQuiet", "startPlayablePresentation",
    "refitOverview", "clearRoute", "focusPoints", "showPois", "showRoute", "stopGuide", "setGuidePaused"]) explorer[name] = vi.fn();
  app.layout(true);
  for (const name of ["renderIdentity", "renderCredit", "renderSpawnChips", "renderBanner", "syncPanelMascot", "mascotSay", "releaseMascot"])
    vi.spyOn(app, name).mockImplementation(() => {});
  vi.spyOn(app.ui.minimap, "setStation").mockImplementation(() => {});
  vi.spyOn(app.ui.minimap, "setRoute").mockImplementation(() => {});
  await app.openStation(entry, from, to);
  const mark = strings(lang).routePreview;
  return { app, root, explorer, mark, loaded };
}

/** The route's links that the public record does not have, judged on the station's own files. */
const added = (base: StationBundle, route: any): string[] =>
  route.ok ? route.steps.map((s: any) => s.edgeId).filter((id: string) => !base.edges.some((e) => e.id === id)) : [];

it.each(["ja", "en"] as const)("Shinjuku: the planner stops at Exit 1 and the Lumine Est walk is offered as a preview (%s)", async (lang) => {
  const base = loadShinjukuBundle().bundle, guide = await previewBundle(base);
  const { app, root, explorer, mark } = await open("shinjuku", base, guide, "poi:exit:1", "shop-sjk-lumineest", lang);
  expect(added(base, app.s.route)).toEqual([]);
  expect(app.ui.toNote.textContent).toContain(lang === "ja" ? "店舗入口は未確認" : "store entrance unverified");

  // The offered walk is not a walk to the same place (#2460).
  expect(app.ui.sheet.textContent).toContain(strings(lang).previewBeyondData);
  expect(app.ui.sheet.textContent).not.toContain(strings(lang).noRouteWhy.start_equals_goal);
  expect(app.mascotSay).not.toHaveBeenCalledWith(expect.objectContaining({ reason: "start_equals_goal" }), app.ui.sheet);
  const offer = root.querySelector(".preview-walk")!;
  expect(offer.textContent).toContain(mark);
  offer.querySelector("button")!.click();
  const [points, , , , nodes] = explorer.startGuide.mock.calls[0]!;
  const exit = base.pois.find((p) => p.id === "poi:exit:1")!.connectorNodeIds;
  expect(exit).toContain(nodes[0]);
  const door = guide.nodes.find((n) => n.id === "depato-lumine-est-shinjuku-1F-door0")!;
  expect(nodes.at(-1)).toBe(door.id);
  expect(nodes.filter((id: string) => id.startsWith("depato-lumine-est-shinjuku-approach-"))).toHaveLength(
    rollout.stores.find((s) => s.id === "lumine-est-shinjuku")!.streetApproach.waypoints.length - 1);
  expect(points.at(-1)).toMatchObject({ x: door.position.x, y: door.position.y });

  app.renderHud();
  expect(app.ui.hud.textContent).toContain(mark);
  expect(app.ui.sheet.textContent).toContain(mark);
  expect(app.ui.sheet.querySelector(".desk-check")).toBeNull();
  // Picking a place again returns to the planner.
  app.setDestination(app.s.destination);
  expect(added(base, app.s.route)).toEqual([]);
});

it("Shinjuku: every store walk the preview draws from Exit 1 is still offered", async () => {
  const base = loadShinjukuBundle().bundle, guide = await previewBundle(base), router = createRouter(guide);
  const { app, root, loaded } = await open("shinjuku", base, guide, "poi:exit:1", null, "en");
  const exit = base.pois.find((p) => p.id === "poi:exit:1")!.connectorNodeIds;
  for (const { poiId } of rollout.stores) {
    app.setDestination(loaded.bundle.pois.find((p) => p.id === poiId));
    const drawn = router.route(exit, guide.pois.find((p) => p.id === poiId)!.connectorNodeIds).ok;
    expect(root.querySelector(".preview-walk") !== null, poiId).toBe(drawn);
    expect(added(base, app.s.route), poiId).toEqual([]);
  }
});

it.each(["ja", "en"] as const)("Ikebukuro: the planner stops at Exit 35 and the walks beyond it are marked previews (%s)", async (lang) => {
  const guide = await ikebukuroPreview(ikebukuro);
  const { app, root, explorer, mark, loaded } = await open("ikebukuro", ikebukuro, guide, "jr-central-gate-2", "landmark-sunshine-city", lang);
  expect(app.s.route.nodeIds.at(-1)).toBe("x35");
  expect(added(ikebukuro, app.s.route)).toEqual([]);

  // A store the station's own files do not have: to the exit, and says so.
  app.setDestination(loaded.bundle.pois.find((p) => p.id === "sunshine-city-60"));
  expect(app.s.route.nodeIds.at(-1)).toBe("x35");
  expect(app.ui.toNote.textContent).toContain(lang === "ja" ? "店舗入口は未確認" : "store entrance unverified");

  app.setOrigin({ kind: "poi", poi: loaded.bundle.pois.find((p) => p.id === "exit-35") });
  app.setDestination(loaded.bundle.pois.find((p) => p.id === "landmark-sunshine-city"));
  expect(added(ikebukuro, app.s.route)).toEqual([]);
  const offer = root.querySelector(".preview-walk")!;
  expect(offer.textContent).toContain(mark);
  offer.querySelector("button")!.click();
  const nodes = explorer.startGuide.mock.calls[0]![4];
  expect([nodes[0], nodes.at(-1)]).toEqual(["x35", "sunshine-city-west-plaza"]);
  expect(nodes).toHaveLength(13);
  app.renderHud();
  expect(app.ui.hud.textContent).toContain(mark);
});

it("Ikebukuro: the Exit 35 card's street leg keeps its path and shows the preview mark", async () => {
  const guide = await ikebukuroPreview(ikebukuro);
  const { app, root, explorer, mark } = await open("ikebukuro", ikebukuro, guide, null, null, "en");
  app.coldOpen = true;
  explorer.currentMode = "walk";
  expect(app.beginExitWalk(false)).toBe(true);
  const note = () => root.querySelector(".exit35-note")!.textContent;
  expect(note()).not.toContain(mark); // B1 to Exit 35 is on the public record
  const at = (id: string) => { const p = guide.nodes.find((n) => n.id === id)!.position; return { x: p.x, y: p.y, z: p.z! }; };
  explorer.avatarEnu = at("x35");
  app.exitWalk.update();
  root.querySelector<HTMLButtonElement>(".exit35-onward")!.click();
  expect(explorer.startGuide.mock.calls.at(-1)[4]).toEqual(["x35", "sunshine-exit-apron", "sunshine-green-street", "sunshine-green-street-turn", "sunshine-60-street", "sunshine-60-street-mid"]);
  expect(note()).toContain(mark);
});

it("Ikebukuro: jump=sunshine still starts in the preview, marked, on the guide's own surface", async () => {
  const guide = await ikebukuroPreview(ikebukuro);
  const { app, explorer, mark, loaded } = await open("ikebukuro", ikebukuro, guide, null, null, "en");
  explorer.currentMode = "walk";
  await app.openStation(app.s.entries[0], null, null, false, "sunshine");
  expect(explorer.walkFromNode.mock.calls.at(-1)[1]).toBe("sunshine-city-west-plaza");
  expect(explorer.loadStation.mock.calls.at(-1)[0].bundle).toBe(guide);
  expect(app.s.loaded).toBe(loaded);
  app.renderHud();
  expect(app.ui.hud.textContent).toContain(mark);
});

it("keeps a preview link routable only with a public source, by its evidence", async () => {
  const guide = await ikebukuroPreview(ikebukuro), bundle = publicBundle(guide, ikebukuro);
  const own = new Set(ikebukuro.edges.map((e) => e.id));
  const kept = bundle.edges.filter((e) => !own.has(e.id) && e.verification === "verified");
  const count = (mode: string) => kept.filter((e) => e.mode === mode).length;
  expect(kept.every((e) => e.accessEvidence!.sourceIds.every((id) => bundle.sources.some((s) => s.id === id && !s.url?.includes("nurockplayer/gteki"))))).toBe(true);
  expect(count("elevator")).toBeGreaterThan(0);
  // Authored walks, on the street, in the stores and in the JR paid area, name no source.
  expect(count("walk")).toBe(0);
});

it("Ikebukuro has both baked tiers for the default walk's wells", async () => {
  const guide = await ikebukuroPreview(ikebukuro), router = createRouter(guide);
  const wells = stairwellWells(guide, e => e.attributes?.deferredScene !== true && router.isTraversable(e, DEFAULT_PROFILE));
  for (const tier of ["high", "low"]) {
    const file = path.join(import.meta.dirname, `../../../../stations/ikebukuro/scene/stairwell-cut.${tier}.b64.txt`);
    const recipe = decodeRecipe(new Uint8Array(Buffer.from(fs.readFileSync(file, "utf8"), "base64")));
    expect(recipe.tier).toBe(tier);
    expect(wellsSha256(wells)).toBe(recipe.wellsSha256);
  }
});

it.each(["ja", "en"] as const)("Ikebukuro offers the marked platform 6 trip from the rally and avatar (%s)", async lang => {
  const guide = await ikebukuroPreview(ikebukuro);
  const { app, mark, explorer } = await open("ikebukuro", ikebukuro, guide, "jr-central-gate-1", "jr-platform-6", lang);
  const check = () => {
    expect(app.s.route?.ok).toBe(true);
    expect(app.s.route.nodeIds.at(-1)).toBe("jr-platform-6");
    expect(app.ui.sheet.querySelector(".card.route").textContent).toContain(mark);
  };
  check();
  const hit = app.s.search.search(lang === "ja" ? "JY13" : "Platform 6", { lang, limit: 8 })
    .find((h: { poi: { id: string } }) => h.poi.id === "jr-platform-6");
  app.setDestination(hit.poi);
  explorer.avatarEnu = guide.nodes.find(n => n.id === "g_jr_c1")!.position;
  app.originFromAvatar();
  expect(app.s.origin.kind).toBe("node");
  check();
});

it.each(["ja", "en"] as const)("Ikebukuro: current position at Sunshine offers a marked return walk without adding a public link (%s)", async lang => {
  const guide = await ikebukuroPreview(ikebukuro);
  const { app, explorer, root, mark } = await open("ikebukuro", ikebukuro, guide, null, "exit-35", lang);
  const stand = (id: string) => {
    explorer.currentMode = "walk";
    explorer.avatarEnu = guide.nodes.find(n => n.id === id)!.position;
    App.prototype["renderSpawnChips"].call(app, app.s.loaded.bundle);
    app.ui.spawnChips.querySelector("button.accent").click();
  };
  stand("sunshine-city-west-plaza");
  expect(app.s.origin).toMatchObject({ kind: "poi", poi: { id: "landmark-sunshine-city" } });
  // Both public ties are Exit 35. The only walk from the plaza is the visitor's explicit preview.
  expect(app.s.origin.poi.connectorNodeIds).toEqual(["x35"]);
  expect(app.s.destination.connectorNodeIds).toEqual(["x35"]);
  expect(app.s.route).toMatchObject({ ok: false, reason: "start_equals_goal" });
  expect(explorer.startGuide).not.toHaveBeenCalled();
  expect(app.mascotSay).not.toHaveBeenCalledWith(expect.objectContaining({ reason: "start_equals_goal" }), app.ui.sheet);
  const offer = root.querySelector(".preview-walk")!;
  expect(offer.textContent).toContain(mark);
  expect(offer.querySelector("button")!.textContent).toBe(strings(lang).previewWalk(app.poiName(app.s.destination)));
  offer.querySelector("button")!.click();
  const nodes = explorer.startGuide.mock.calls.at(-1)![4];
  expect([nodes[0], nodes.at(-1)]).toEqual(["sunshine-city-west-plaza", "x35"]);
  app.renderHud();
  expect(app.ui.hud.textContent).toContain(mark);

  stand("x35");
  expect(app.s.origin).toMatchObject({ kind: "node", nodeId: "x35" });
  expect(added(ikebukuro, app.s.route)).toEqual([]);
});

it.each(["ja", "en"] as const)("Ikebukuro: the return from the avatar at Sunshine must not start at a distant station exit (%s)", async lang => {
  const guide = await ikebukuroPreview(ikebukuro);
  const { app, explorer, root, mark, loaded } = await open("ikebukuro", ikebukuro, guide, null, "jr-central-gate-2", lang);
  explorer.currentMode = "walk";
  explorer.avatarEnu = guide.nodes.find(n => n.id === "sunshine-city-west-plaza")!.position;
  App.prototype["renderSpawnChips"].call(app, loaded.bundle);
  app.ui.spawnChips.querySelector("button.accent").click();
  expect(app.s.origin.poi.id).toBe("landmark-sunshine-city");
  expect(new URL(location.href).searchParams.has("from")).toBe(false);
  expect.soft(app.s.route.ok, "a route from the exit would skip the plaza").toBe(false);
  expect.soft(app.ui.sheet.querySelector("button.primary"), "no shortcut to the exit").toBeNull();
  expect.soft(app.ui.sheet.textContent).toContain(lang === "ja" ? "35番出口" : "Exit 35");
  expect(explorer.startGuide).not.toHaveBeenCalled();
  const offer = root.querySelector(".preview-walk")!;
  expect(offer.textContent).toContain(mark);
  offer.querySelector("button")!.click();
  const nodes = explorer.startGuide.mock.calls.at(-1)![4];
  expect(nodes[0]).toBe("sunshine-city-west-plaza");
  expect(nodes).toContain("x35");
  expect(app.s.destination.connectorNodeIds).toContain(nodes.at(-1));
  app.renderHud();
  expect(app.ui.hud.textContent).toContain(mark);
});
