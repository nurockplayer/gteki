import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { ARTIFACTS, hooks, imageStats, openStation, stationData, type StationKey } from "../lib/gteki.ts";
import { evaluateCheck, type Metric } from "../lib/golden.ts";
import { screenshotFlatRatio, screenshotGolden } from "../lib/screenshot-flat.ts";

test.use({ trace: "off", video: "off", screenshot: "off" });
const goldenQuery = "&qaCrowd=off&qaTimeBand=morning&qaEscalatorPhase=0";

type Feature = { name: string; match: { namePrefix?: string; contains?: string; role?: string; withinM?: number }; minPixels: number };
type StairFeature = { name: string; points: [east: number, north: number, height: number][]; surface: "floor" | "central-tactile" | "stairs_ramps" | "handrail" | "ikebukuro-exit-stair-enclosures" | "sunshine-city-walkable-street" | "sign-faces" };
type Camera = { features?: Feature[]; sign?: string; stairFeatures?: StairFeature[]; position?: { x: number; y: number; z: number }; id: string; station: StationKey; kind: string; knownIssue?: number; node?: string; headingDeg?: number; pitch?: number; firstPerson?: boolean; expect: string; thresholds?: Partial<Record<Metric, number>>; known?: Partial<Record<Metric, string>> };
const config = JSON.parse(fs.readFileSync(new URL("../golden-cameras.json", import.meta.url), "utf8")) as {
  thresholds: Record<"voidRatio" | "flatRatio" | "nearBlack", number>;
  cameras: Camera[];
};


async function probeStairView(page: Page, features: StairFeature[]) {
  return page.evaluate((features) => {
    const { explorer, castAll } = (window as any).__gteki.scanProbe();
    const { camera, world, avatar } = explorer;
    const meshes: any[] = [];
    world.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    world.traverseVisible((object: any) => {
      if (object.isMesh && !avatar.getObjectById(object.id)) meshes.push(object);
    });
    const ray = new explorer.ray.constructor();
    const pick = (x: number, y: number, far: number, belowTactile = false) => {
      ray.setFromCamera({ x, y }, camera);
      ray.near = camera.near;
      ray.far = far;
      return castAll(ray, meshes).find(({ object, face }: any) => {
        if (belowTactile && object.name === "central-tactile") return false;
        const material = Array.isArray(object.material) ? object.material[face.materialIndex] : object.material;
        return material.visible && (!material.transparent || material.depthWrite);
      });
    };
    return {
      position: camera.position.toArray(),
      features: features.map(({ name, surface, points }) => ({
        name,
        samples: points.map(([east, north, height]) => {
          const point = camera.position.clone().set(east, height, -north);
          const { x, y, z } = point.clone().project(camera);
          const inFrame = Math.abs(x) < 1 && Math.abs(y) < 1 && Math.abs(z) < 1;
          const hit = inFrame ? pick(x, y, camera.position.distanceTo(point) + 0.07) : null;
          let visible = (surface === "sign-faces" ? /^sign-faces-\d+$/.test(hit?.object.name) : hit?.object.name === surface) && hit.point.distanceTo(point) < 0.07;
          // Require the original floor on this same ray, even under raised paving.
          if (surface === "central-tactile" && visible) {
            const support = pick(x, y, camera.position.distanceTo(point) + 0.07, true);
            visible = support?.object.name === "floor" && support.point.distanceTo(point) < 0.07;
          }
          if (surface === "handrail" && hit?.object.geometry.type === "CylinderGeometry" && hit.object.parent?.name === "ikebukuro-exit-stair-enclosures") {
            // A grazing ray can hit the same rail well before the sample along its axis.
            const local = hit.object.worldToLocal(point.clone());
            visible = Math.abs(local.y) <= 0.5 && Math.hypot(local.x, local.z) < 0.026;
          }
          return { x, y, inFrame, hit: hit?.object.name, point: hit?.point.toArray(), visible };
        }),
      })),
      // The sky and street backdrop are outside the station world. At the foot
      // of an interior shot the first surface should belong to the station.
      bottom: [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9].map(x => {
        const hit = pick(x, -0.95, camera.far);
        return hit ? { name: hit.object.name, point: hit.point.toArray() } : null;
      }),
    };
  }, features);
}

/** The sign's front face: every corner and the centre must be drawn, in the frame and below the top bar. */
async function probeSign(page: Page, id: string) {
  // Both records come from the running app, which may be another checkout than this harness.
  const sign = await page.evaluate((id) => {
    let layout: any, face: any;
    (window as any).__gteki.scanProbe().explorer.world.traverse(({ userData }: any) => {
      if (userData.gteki_role !== "sign") return;
      layout ??= userData.layouts?.find((l: any) => l.id === id);
      face ??= userData.faces?.find((f: any) => f.id === id && f.side === "front");
    });
    return layout && face ? { position: layout.position, facing: layout.facing, face } : null;
  }, id) as { position: { x: number; y: number; z: number }; facing: { x: number; y: number }; face: { widthM: number; heightM: number; scale: number } } | null;
  if (!sign) return { found: false, clear: 0, samples: [] };
  const { position: p, facing, face } = sign;
  const points = (inset: number) => [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1]].map(([u, v]): [number, number, number] => {
    const halfW = face.widthM * face.scale / 2 - inset, halfH = face.heightM * face.scale / 2 - inset;
    return [p.x - facing.y * u! * halfW, p.y + facing.x * u! * halfW, p.z + v! * halfH];
  });
  // The frame's rim can hide the very corners: look for the face 4 cm inside them, but frame the corners themselves.
  const [edges, drawn] = (await probeStairView(page, [0, 0.04].map(inset => ({ name: id, surface: "sign-faces" as const, points: points(inset) })))).features;
  const view = await page.evaluate(() => {
    const canvas = document.querySelector("canvas.gteki-canvas")!.getBoundingClientRect();
    return { top: canvas.top, height: canvas.height, bar: document.querySelector(".topbar")!.getBoundingClientRect().bottom };
  });
  const placed = edges!.samples.map((s, i) => ({ x: s.x, y: s.y, inFrame: s.inFrame, drawn: drawn!.samples[i]!.visible, hit: drawn!.samples[i]!.hit, cssY: view.top + (1 - s.y) / 2 * view.height }));
  return { found: true, clear: placed.filter(s => s.drawn && s.inFrame && s.cssY > view.bar).length, bar: view.bar, samples: placed };
}

test("golden cameras: void, coverage and flat frames", { tag: "@phone" }, async ({ page: initialPage, context }, testInfo) => {
  test.setTimeout(700_000);
  let page = initialPage;
  const filter = process.env.GTEKI_GOLDEN_STATION;
  if (filter && !["ikebukuro", "shinjuku"].includes(filter)) throw new Error(`Unknown golden station: ${filter}`);
  const cameraId = process.env.GTEKI_GOLDEN_CAMERA;
  const phone = testInfo.project.name !== "desktop-chromium";
  const cameras = config.cameras.filter(c => (!filter || c.station === filter) &&
    (cameraId ? c.id === cameraId : !phone || c.stairFeatures || c.sign || c.id === "ike-sw_h"));
  if (!cameras.length) throw new Error(`No golden cameras match ${[filter, cameraId].filter(Boolean).join(" / ")}`);
  const out = path.join(ARTIFACTS, "golden", testInfo.project.name);
  fs.mkdirSync(out, { recursive: true });
  let sha: string;
  try {
    sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: process.env.GTEKI_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    sha = process.env.GITHUB_SHA || process.env.GTEKI_SHA || "unknown";
  }
  const rows: object[] = [], failures: string[] = [];
  let station: StationKey | undefined, tier = "", renderer: unknown = null;
  let nodeFloors = new Map<string, string>();
  for (const camera of cameras) {
    const started = Date.now();
    const phases = { setup: 0, hold: 0, place: 0, frame: 0, screenshotBefore: 0, screenshot: 0, screenshotAfter: 0, probe: 0, flat: 0, image: 0, release: 0 };
    const diagnostics: Record<string, unknown> = {};
    let held = false;
    let phaseStart = started;
    try {
      if (page.isClosed()) { page = await context.newPage(); station = undefined; }
      if (station !== camera.station) {
        await openStation(page, camera.station, goldenQuery); station = camera.station;
        await page.addStyleTag({ content: ".minimap { visibility: hidden !important; }" });
        nodeFloors = new Map(stationData(camera.station).graph.nodes.map((node) => [node.id, node.floorId]));
        tier = await hooks.quality(page);
        renderer = await page.evaluate(() => (window as any).__qa?.gl ?? null);
      }
      phases.setup = Date.now() - phaseStart;
      phaseStart = Date.now();
      await page.evaluate(() => (window as any).__gteki.holdFrames(true));
      held = true;
      phases.hold = Date.now() - phaseStart;
      phaseStart = Date.now();
      if (camera.kind === "node") {
        const result = await page.evaluate(({ node, position, headingDeg, pitch, firstPerson }) => {
          const qa = (window as any).__gteki;
          // The follow camera limits its pitch to keep the cat in frame; steep looks use the first-person view.
          const { explorer } = qa.scanProbe();
          if (explorer.firstPerson !== Boolean(firstPerson)) explorer.toggleFirstPerson();
          // Pitch is in radians; unconfigured shots use the default cat's resting pitch.
          qa.setCamera({ pitch: pitch ?? 0 });
          if (!position) return qa.setView({ node, headingDeg });
          const started = performance.now();
          const placed = qa.scanProbe().explorer.walkFrom(position, headingDeg);
          return { placed, placeMs: performance.now() - started, turnMs: 0 };
        }, { node: camera.node!, position: camera.position, headingDeg: camera.headingDeg!, pitch: camera.pitch, firstPerson: camera.firstPerson }) as { placed: boolean; placeMs: number; turnMs: number };
        diagnostics.placement = result;
        if (!result.placed) throw new Error(`setView ${camera.node} failed: node or walkable ground unavailable`);
      } else {
        if (await hooks.mode(page) !== "overview") {
          await page.locator(".hud").getByRole("button", { name: "Overview", exact: true }).click();
        }
      }
      phases.place = Date.now() - phaseStart;
      phaseStart = Date.now();
      diagnostics.frame = await page.evaluate(() => (window as any).__gteki.goldenFrame());
      phases.frame = Date.now() - phaseStart;
      phaseStart = Date.now();
      diagnostics.screenshotBefore = await page.evaluate(() => (window as any).__gteki.goldenRenderState());
      phases.screenshotBefore = Date.now() - phaseStart;
      phaseStart = Date.now();
      const png = await screenshotGolden(page, path.join(out, `${camera.id}.png`), camera.kind === "node" ? nodeFloors.get(camera.node!)! : null,
        camera.stairFeatures || camera.sign ? ".panel { visibility: hidden !important; }" : undefined);
      phases.screenshot = Date.now() - phaseStart;
      phaseStart = Date.now();
      diagnostics.screenshotAfter = await page.evaluate(() => (window as any).__gteki.goldenRenderState());
      phases.screenshotAfter = Date.now() - phaseStart;
      phaseStart = Date.now();
      const probe = await page.evaluate(({ overview, features }) => (window as any).__gteki.goldenProbe(overview, features), { overview: camera.kind === "overview", features: camera.features }) as { voidRatio: number; stationShare: number | null; features: { name: string; pixels: number; meshes: number }[]; renders: unknown[] };
      diagnostics.probe = probe.renders;
      phases.probe = Date.now() - phaseStart;
      phaseStart = Date.now();
      const flat = await screenshotFlatRatio(page, png);
      phases.flat = Date.now() - phaseStart;
      diagnostics.flatInPageMs = flat.ms;
      phaseStart = Date.now();
      const image = await imageStats(page, png);
      phases.image = Date.now() - phaseStart;
      diagnostics.imageInPageMs = image.ms;
      const metrics: Record<string, number | null> = { voidRatio: probe.voidRatio, stationShare: probe.stationShare, flatRatio: flat.value, nearBlack: image.nearBlack };
      const thresholds = camera.kind === "overview" ? camera.thresholds! : config.thresholds;
      const checks = (Object.entries(thresholds) as [Metric, number][]).map(([metric, threshold]) => evaluateCheck(metric, metrics[metric]!, threshold, camera.known));
      for (const feature of camera.features ?? []) {
        const result = probe.features.find(f => f.name === feature.name)!;
        const check = evaluateCheck(`feature:${feature.name}`, result.pixels, feature.minPixels, camera.known);
        if (!result.meshes && check.status !== "known") { check.status = "fail"; if (!camera.knownIssue) failures.push(`${camera.id}: feature not found: ${feature.name}`); }
        checks.push(check);
      }
      diagnostics.features = probe.features;
      if (camera.stairFeatures) {
        const stair = await probeStairView(page, camera.stairFeatures);
        diagnostics.stair = stair;
        for (const feature of stair.features) {
          checks.push(evaluateCheck(`feature:${feature.name}`, feature.samples.filter(p => p.visible).length, 1));
        }
        checks.push(evaluateCheck("feature:closed bottom", stair.bottom.filter(Boolean).length, stair.bottom.length));
      }
      if (camera.sign) {
        const sign = await probeSign(page, camera.sign);
        diagnostics.sign = sign;
        checks.push(evaluateCheck(`feature:${camera.sign}`, sign.clear, 5));
      }
      const failedChecks = checks.filter(c => c.status === "fail");
      if (camera.knownIssue) {
        console.log(`[golden] ${camera.id}: KNOWN #${camera.knownIssue}${failedChecks.length ? "" : " now passes, remove the entry"}`);
      } else {
        for (const c of failedChecks) failures.push(`${camera.id}: ${c.metric}=${c.value} threshold=${c.threshold}`);
      }
      rows.push({ ...camera, phases, diagnostics, metrics, checks, status: camera.knownIssue ? "known" : failedChecks.length ? "fail" : checks.some(c => c.status === "known") ? "known" : "pass" });
    } catch (error) {
      failures.push(`${camera.id}: ${String(error)}`); rows.push({ ...camera, phases, diagnostics, status: "fail", error: String(error) });
      console.error(`[golden] ${camera.id}: ${String(error)}`);
    } finally {
      if (held && !page.isClosed()) {
        phaseStart = Date.now();
        await page.evaluate(() => {
          const qa = (window as any).__gteki;
          qa.setCamera(null);
          qa.holdFrames(false);
        });
        phases.release = Date.now() - phaseStart;
      }
    }
    fs.writeFileSync(path.join(out, "golden.json"), JSON.stringify({ sha, project: testInfo.project.name, tier, renderer, cameras: rows }, null, 2));
    console.log(`[golden] ${camera.id}: diagnostics=${JSON.stringify(diagnostics)}`);
    console.log(`[golden] ${camera.id}: total=${((Date.now() - started) / 1000).toFixed(1)}s ${Object.entries(phases).map(([name, ms]) => `${name}=${(ms / 1000).toFixed(2)}s`).join(" ")}`);
  }
  expect(failures, failures.join("\n")).toEqual([]);
});

test("hidden sign fails its feature check", async ({ page }) => {
  test.setTimeout(180_000);
  test.skip(process.env.GTEKI_GOLDEN_STATION === "ikebukuro", "Shinjuku fault test");
  const camera = config.cameras.find(c => c.id === "sj-sign-1ecbdf77")!;
  await openStation(page, "shinjuku", goldenQuery);
  await page.evaluate(() => (window as any).__gteki.holdFrames(true));
  try {
    const placement = await page.evaluate(({ node, headingDeg, pitch }) => {
      const qa = (window as any).__gteki;
      qa.setCamera({ pitch: pitch ?? 0 });
      return qa.setView({ node, headingDeg });
    }, camera) as { placed: boolean };
    expect(placement.placed).toBe(true);
    await page.evaluate(() => (window as any).__gteki.goldenFrame());
    const result = await page.evaluate((features) => (window as any).__gteki.goldenProbe(false, features, { hideBeforeShown: ["sign 1ecbdf77"] }), camera.features) as { features: { pixels: number; meshes: number }[] };
    expect(result.features[0]!.meshes).toBeGreaterThan(0);
    expect(evaluateCheck("feature:sign 1ecbdf77", result.features[0]!.pixels, camera.features![0]!.minPixels).status).toBe("fail");
  } finally {
    await page.evaluate(() => {
      (window as any).__gteki.setCamera(null);
      (window as any).__gteki.holdFrames(false);
    });
  }
});
