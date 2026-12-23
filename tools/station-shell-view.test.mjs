// @vitest-environment node
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { JSDOM, VirtualConsole } from "jsdom";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { stationWalk } from "./gis/src/station-walk.ts";

const run = promisify(execFile);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** One mesh per part, [east, T.P. height, -north] in metres. */
function glb(parts, buffer = {}) {
  const chunks = [], bufferViews = [], accessors = [];
  let byteLength = 0;
  const store = (array, componentType, type, count, bounds) => {
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: array.byteLength });
    accessors.push({ bufferView: bufferViews.length - 1, componentType, type, count, ...bounds });
    chunks.push(Buffer.from(array.buffer));
    byteLength += array.byteLength;
    return accessors.length - 1;
  };
  const meshes = parts.map(({ kind: name, positions, indices }) => {
    const axis = (i) => positions.filter((_, n) => n % 3 === i);
    const POSITION = store(positions, 5126, "VEC3", positions.length / 3, {
      min: [0, 1, 2].map((i) => Math.min(...axis(i))), max: [0, 1, 2].map((i) => Math.max(...axis(i))),
    });
    return { name, primitives: [{ attributes: { POSITION }, indices: store(indices, 5125, "SCALAR", indices.length) }] };
  });
  const text = JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }],
    nodes: meshes.map(({ name }, mesh) => ({ name, mesh })), meshes, accessors, bufferViews, buffers: [{ byteLength, ...buffer }],
  });
  const json = Buffer.from(text.padEnd(text.length + (-Buffer.byteLength(text) & 3)));
  const u32 = (...values) => Buffer.from(new Uint32Array(values).buffer);
  return Buffer.concat([
    u32(0x46546c67, 2, 28 + json.length + byteLength),
    u32(json.length, 0x4e4f534a), json, u32(byteLength, 0x004e4942), ...chunks,
  ]);
}

const sheets = (kind, rectangles) => ({
  kind,
  positions: new Float32Array(rectangles.flatMap(([a, b, y]) => [a, y, -1, a, y, 1, b, y, 1, b, y, -1])),
  indices: new Uint32Array(rectangles.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((n) => n + 4 * i))),
});
const block = (kind, [a, b, c], [d, e, f]) => ({
  kind,
  positions: new Float32Array([a, b, c, d, b, c, d, b, f, a, b, f, a, e, c, d, e, c, d, e, f, a, e, f]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0]),
});

// Two floors joined by six steps and a third behind a gap; two buildings far wider and taller than the station.
const PARTS = [
  sheets("floor", [[-9, -4.3, 0], [-4, 0, 0], [1.8, 6, 1.05]]),
  sheets("fitment", Array.from({ length: 6 }, (_, i) => [0.3 * i, 0.3 * (i + 1), 0.15 * (i + 1)])),
];
const TOWERS = [block("bldg_1a", [-90, 4, -70], [-40, 31, -30]), block("bldg_2b", [30, 4, 20], [80, 243, 60])];
const UNSAFE = '</script><img src=x onerror="document.title=1"><!--';
const STATION = glb(PARTS), SHELLS = glb(TOWERS);
const FRAME = { crs: "EPSG:6697", origin: [35.7, 139.7, 0], gltfAxes: ["east", "height", "-north"], units: "m" };
const report = () => ({
  schema: "gteki.station-build/1", id: "testville", title: "試験駅", credit: "地下の出典", source: "https://example.test/under",
  license: "https://example.test/under-licence", navigation_use: "NOT_FOR_ROUTING", geometry_status: "UNVERIFIED_RAW_CONVERSION",
  frame: FRAME, inventory: { rooms: 2 }, stats: { triangles: 18 }, walk: stationWalk(PARTS),
  model: { file: "station.glb", bytes: STATION.length, sha256: sha256(STATION) },
});
const tile = (member, area) => ({
  source: `https://example.test/${area}`, license: `https://example.test/${area}-licence`, credit: `${area} の出典 ${UNSAFE}`,
  sha256: sha256(member), member,
});
const manifest = () => ({
  schema: "gteki.station-shells/1", stationId: "testville", stationSha256: sha256(STATION), frame: structuredClone(FRAME),
  navigation_use: "NOT_FOR_ROUTING", geometry_status: "UNVERIFIED", model: { file: "shells.glb", sha256: sha256(SHELLS) },
  // Two tiles of one dataset share a credit; the third is another dataset.
  sources: [tile("a.gml", "north"), tile("b.gml", "north"), tile("c.gml", "south")],
  buildings: TOWERS.map(({ kind: id }, i) => ({ id, sourceIndex: 2 * i, triangles: 12, lod: 1 })),
});

let home;
beforeAll(async () => { home = await mkdtemp(join(tmpdir(), "gteki-shell-view-")); });
afterAll(() => rm(home, { recursive: true, force: true }));

/** Write a synthetic station and its surroundings, then run the real build on them. */
async function assemble({ station = report(), model = STATION, shells = manifest(), shellModel = SHELLS, single = false } = {}) {
  const root = await mkdtemp(join(home, "case-"));
  const dirs = [join(root, "station"), join(root, "shells")];
  for (const dir of dirs) await mkdir(dir);
  await writeFile(join(dirs[0], "report.json"), JSON.stringify(station));
  await writeFile(join(dirs[0], "station.glb"), model);
  if (shells) await writeFile(join(dirs[1], "shells.json"), JSON.stringify(shells));
  if (shellModel) await writeFile(join(dirs[1], "shells.glb"), shellModel);
  const error = await run(process.execPath, [resolve("apps/web/tools/station-view-build.mjs"), ...dirs.slice(0, single ? 1 : 2)])
    .then(() => null, (failure) => failure);
  const [inStation, inShells] = await Promise.all(dirs.map((dir) => readdir(dir)));
  return { error, dirs, pages: [inStation, inShells].map((files) => files.includes("index.html")) };
}

let combined;
/** The page with surroundings, built once. */
const buildCombined = () => (combined ??= assemble());

const payload = (html) => JSON.parse(/window\.STATION=(.*?);document\.title=/s.exec(html)[1]);

it.each([
  ["no surroundings at all", { shells: null, shellModel: null }],
  ["no surroundings model", { shellModel: null }],
  ["another station", { shells: { ...manifest(), stationId: "elsewhere" } }],
  ["another build of the station", { shells: { ...manifest(), stationSha256: sha256("older") } }],
  ["a station model that is not the reported one", { model: glb(PARTS.slice(0, 1)) }],
  ["a surroundings model that is not the listed one", { shellModel: glb(TOWERS.slice(0, 1)) }],
  ["another frame", { shells: { ...manifest(), frame: { ...FRAME, origin: [35.6, 139.7, 0] } } }],
  ["surroundings offered for routing", { shells: { ...manifest(), navigation_use: "ROUTING" } }],
  ["a station offered for routing", { station: { ...report(), navigation_use: "ROUTING" } }],
  ["another schema", { shells: { ...manifest(), schema: "gteki.station-shells/2" } }],
  ["a model outside the directory", { shells: { ...manifest(), model: { ...manifest().model, file: "../shells/shells.glb" } } }],
  ["no credits", { shells: { ...manifest(), sources: [] } }],
  ["a link that runs script", { shells: { ...manifest(), sources: manifest().sources.map((s) => ({ ...s, license: "javascript:alert(1)" })) } }],
  ["a building with no source", { shells: { ...manifest(), buildings: manifest().buildings.map((b) => ({ ...b, sourceIndex: 3 })) } }],
  ["buildings the model does not hold", { shells: { ...manifest(), buildings: manifest().buildings.map((b) => ({ ...b, id: b.id + "x" })) } }],
  ["a model that loads another file", (() => {
    const shellModel = glb(TOWERS, { uri: "https://example.test/shells.bin" });
    return { shellModel, shells: { ...manifest(), model: { file: "shells.glb", sha256: sha256(shellModel) } } };
  })()],
])("refuses %s and writes no page", async (_, input) => {
  const { error, pages } = await assemble(input);
  expect(error?.code).toBe(1);
  expect(pages).toEqual([false, false]);
}, 20_000);

/** A WebGL 2 context that draws nothing and notes, for each draw call, its size and the matrices it used. */
function fakeWebGL(draws) {
  const uniforms = ["projectionMatrix", "modelViewMatrix"];
  let program = null;
  const calls = {
    getContextAttributes: () => ({}), getExtension: () => null, getShaderPrecisionFormat: () => ({ precision: 23 }),
    getParameter: (name) => ({ VERSION: "WebGL 2.0", SCISSOR_BOX: [0, 0, 1, 1], VIEWPORT: [0, 0, 1, 1] })[name] ?? 16,
    getProgramParameter: (_, name) => (name === "ACTIVE_UNIFORMS" ? uniforms.length : name === "ACTIVE_ATTRIBUTES" ? 0 : true),
    getActiveUniform: (_, i) => ({ name: uniforms[i], size: 1, type: 0x8b5c }), getUniformLocation: (_, name) => name,
    getShaderParameter: () => true, getProgramInfoLog: () => "", getShaderInfoLog: () => "",
    checkFramebufferStatus: () => "FRAMEBUFFER_COMPLETE", createProgram: () => ({}),
    useProgram: (next) => { program = next; }, uniformMatrix4fv: (name, _, value) => { program[name] = Array.from(value); },
    drawElements: (_, count) => draws.push({ count, ...program }), drawArrays: (_, first, count) => draws.push({ count, ...program }),
  };
  return new Proxy({}, { get: (_, name) => calls[name] ?? (/^[A-Z]/.test(name) ? name : () => ({})) });
}

/** Run a built page. `frame()` runs animation frames until the page asks for no more and returns the last one's draws. */
async function open(html, [width, height]) {
  const draws = [], frames = [], errors = [];
  const virtualConsole = new VirtualConsole();
  for (const kind of ["error", "jsdomError"]) virtualConsole.on(kind, (error) => errors.push(error));
  const { window } = new JSDOM(html, {
    runScripts: "dangerously", virtualConsole,
    beforeParse(page) {
      const gl = fakeWebGL(draws);
      page.HTMLCanvasElement.prototype.getContext = (kind) => (kind === "2d" ? { fillRect() {} } : gl);
      page.requestAnimationFrame = (step) => frames.push(step);
      page.cancelAnimationFrame = () => { frames.length = 0; };
      page.ResizeObserver = class { observe() {} };
      page.TextDecoder = TextDecoder;
      Object.defineProperties(page.HTMLElement.prototype, { clientWidth: { get: () => width }, clientHeight: { get: () => height } });
    },
  });
  const { document } = window;
  await vi.waitFor(() => expect(document.body.dataset.ready ?? errors[0]).toBe("1"), 10_000);
  let time = 0;
  const frame = () => {
    for (let n = 0; frames.length; n++) {
      if (n > 400) throw new Error("The page keeps drawing");
      draws.length = 0;
      for (const step of frames.splice(0)) step(time += 16);
    }
    // Hand the record over: the page also draws at once when it resizes.
    return draws.splice(0);
  };
  const find = (label) => [...document.querySelectorAll("button")].find((node) => node.textContent === label);
  return { window, document, errors, frames, frame, find };
}

/** Every corner of the buildings as the drawing's own matrices put it on screen; inside is -1 to 1 on each axis. */
function onScreen({ projectionMatrix: p, modelViewMatrix: m }) {
  const by = (a, [x, y, z, w]) => [0, 1, 2, 3].map((i) => a[i] * x + a[4 + i] * y + a[8 + i] * z + a[12 + i] * w);
  return TOWERS.flatMap(({ positions }) => Array.from({ length: 8 }, (_, i) => {
    const [x, y, z, w] = by(p, by(m, [...positions.slice(3 * i, 3 * i + 3), 1]));
    return Math.max(...[x, y, z].map((v) => Math.abs(v / w)));
  }));
}

const vertices = (draws) => draws.reduce((sum, { count }) => sum + count, 0);
const shellDraw = (before, after) => after.find(({ count }) => count === 72 && !before.some((draw) => draw.count === count));

it("puts the surroundings and the untouched station model into one offline page", async () => {
  const { error, dirs, pages } = await buildCombined();
  expect(error).toBeNull();
  expect(pages).toEqual([false, true]);
  const html = await readFile(join(dirs[1], "index.html"), "utf8");
  const { shells, ...station } = payload(html);
  expect(sha256(Buffer.from(station.data, "base64"))).toBe(sha256(STATION));
  expect(sha256(Buffer.from(shells.data, "base64"))).toBe(sha256(SHELLS));
  expect(station.triangles).toBe(18);
  expect(html).not.toContain(UNSAFE);
  const { document } = new JSDOM(html).window;
  expect(document.querySelectorAll("[src],[href],link,img,iframe,object")).toHaveLength(0);
  expect(document.scripts).toHaveLength(2);
}, 30_000);

it("leaves the page of a station on its own as it was", async () => {
  const { error, dirs, pages } = await assemble({ single: true });
  expect(error).toBeNull();
  expect(pages).toEqual([true, false]);
  const html = await readFile(join(dirs[0], "index.html"), "utf8");
  expect(Object.keys(payload(html))).toEqual(["walk", "analysis", "id", "title", "credit", "source", "license", "rooms", "triangles", "data"]);
  const { document, errors, find } = await open(html, [1280, 800]);
  expect(errors).toEqual([]);
  expect(find("周辺の建物")).toBeUndefined();
  expect(document.querySelectorAll(".sv-credit")).toHaveLength(1);
}, 30_000);

it.each([["desktop", [1280, 800]], ["phone", [390, 844]]])("shows the buildings over the station only on request (%s)", async (_, size) => {
  const { dirs } = await buildCombined();
  const { window, document, errors, frames, frame, find } = await open(await readFile(join(dirs[1], "index.html"), "utf8"), size);
  const facts = document.querySelector(".sv-facts").textContent;
  const toggle = find("周辺の建物"), whole = find("全体表示");
  const pressed = () => toggle.getAttribute("aria-pressed");
  const press = (key) => document.querySelector(".sv-grip.up").dispatchEvent(new window.KeyboardEvent("keydown", { key }));

  // Credits are readable from the start, once per dataset, and markup in them stays text.
  const credits = document.querySelector(".sv-dock").textContent;
  for (const area of ["north", "south"]) {
    expect(credits.split(`${area} の出典 ${UNSAFE}`)).toHaveLength(2);
    for (const url of [`https://example.test/${area}`, `https://example.test/${area}-licence`]) {
      expect(document.querySelectorAll(`.sv-dock a[href="${url}"]`)).toHaveLength(1);
    }
  }
  expect(document.querySelectorAll("img")).toHaveLength(0);

  // Leave the opening view, so that coming back has to restore this one and not a fresh fit.
  expect(pressed()).toBe("false");
  document.querySelector(".sv-compass").click();
  press("PageDown");
  const before = frame();
  toggle.click();
  const shown = frame();
  expect(pressed()).toBe("true");
  expect(frames).toHaveLength(0);
  const shell = shellDraw(before, shown);
  expect(Math.max(...onScreen(shell))).toBeLessThanOrEqual(1);
  // The station itself is drawn as before, under the buildings.
  expect(shown.slice(0, before.length).map(({ count }) => count)).toEqual(before.map(({ count }) => count));

  // The section sliders cut the station, never the buildings or the view that holds them.
  press("Home");
  whole.click();
  expect(Math.max(...onScreen(shellDraw(before, frame())))).toBeLessThanOrEqual(1);
  for (const mode of ["平面", "透視"]) {
    find(mode).click();
    expect(Math.max(...onScreen(shellDraw(before, frame())))).toBeLessThanOrEqual(1);
  }

  // Leave in the middle of a pan: its momentum must not reach the view that comes back.
  document.querySelector(".sv-view").dispatchEvent(new window.KeyboardEvent("keydown", { code: "ArrowLeft" }));
  toggle.click();
  const after = frame();
  expect(find("立体").getAttribute("aria-pressed")).toBe("true");
  expect(after).toHaveLength(before.length);
  after.forEach((draw, i) => ["projectionMatrix", "modelViewMatrix"].forEach((name) => draw[name].forEach((value, n) => {
    expect(value).toBeCloseTo(before[i][name][n], 4);
  })));

  // Inspecting connections puts the buildings away and keeps them away.
  toggle.click();
  frame();
  const analysis = document.querySelector(".sv-analysis");
  analysis.open = true;
  await vi.waitFor(() => expect(toggle.disabled).toBe(true));
  expect(pressed()).toBe("false");
  expect(vertices(frame())).toBe(vertices(before));
  analysis.open = false;
  await vi.waitFor(() => expect(toggle.disabled).toBe(false));
  expect(vertices(frame())).toBe(vertices(before));

  // Walking never draws them, and the overview comes back as it was left.
  toggle.click();
  frame();
  find("一人称で歩く").click();
  await vi.waitFor(() => expect(document.body.dataset.walk).toBe("1"));
  const walking = frame();
  expect(vertices(walking)).toBeGreaterThan(0);
  expect(shellDraw(before, walking)).toBeUndefined();
  document.querySelector(".sv-exit").click();
  expect(shellDraw(before, frame())).toBeDefined();
  expect(document.querySelector(".sv-facts").textContent).toBe(facts);
  expect(errors).toEqual([]);
}, 40_000);
