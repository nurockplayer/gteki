// @vitest-environment node
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { JSDOM, VirtualConsole } from "jsdom";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { Box3, Matrix4, Raycaster, Vector3 } from "../apps/web/node_modules/three/build/three.module.js";
import { GLTFLoader } from "../apps/web/node_modules/three/examples/jsm/loaders/GLTFLoader.js";

const build = (dir) => promisify(execFile)(process.execPath, [resolve("apps/web/tools/yamanote-formation.mjs"), ...(dir ? [dir] : [])]);
const CARS = Array.from({ length: 11 }, (_, i) => i + 1);
const SOURCES = ["https://openjicareport.jica.go.jp/pdf/12305538_02.pdf#page=16", "https://www.j-trec.co.jp/company/070/07/jtr07.pdf#page=26"];

let home, out, glb, gltf, receipt, html, scene;
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "gteki-formation-"));
  out = join(home, "out");
  await build(out);
  glb = await readFile(join(out, "formation.glb"));
  gltf = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  receipt = JSON.parse(await readFile(join(out, "formation.json"), "utf8"));
  html = await readFile(join(out, "index.html"), "utf8");
  ({ scene } = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), ""));
  scene.updateMatrixWorld(true);
}, 60_000);
afterAll(() => rm(home, { recursive: true, force: true }));

const slot = (n) => 20 * (n - 6);
const parts = (n, part) => scene.getObjectByName(`car-${String(n).padStart(2, "0")}`).children.filter(({ userData }) => userData.part === part);
const bounds = (...objects) => objects.reduce((box, object) => box.union(new Box3().setFromObject(object, true)), new Box3());
/** The first thing a line of sight meets within `reach` metres. */
const look = (from, along, objects, reach) => new Raycaster(new Vector3(...from), new Vector3(...along), 0, reach).intersectObjects(objects, true)[0];
/** The car's own part that owns a piece the loader may have split by material. */
const owner = ({ object }) => (object.userData.part ? object : object.parent);

/** Stretches along one side of a car where nothing of its body fills the wall, as [middle, width] from the car's middle. */
function openings(n, side, height) {
  const body = parts(n, "body"), found = [];
  let from = null;
  for (let i = -96; i <= 97; i++) {
    const x = i / 10 + 0.003;
    const wall = i === 97 || look([slot(n) + x, height, side * 3], [0, 0, -side], body, 1.7);
    if (!wall) from ??= x;
    else if (from !== null) {
      found.push([(from + x - 0.1) / 2, x - from]);
      from = null;
    }
  }
  return found;
}

it("lines up eleven separate bodies of the published size on a 20 m pitch", () => {
  expect(scene.getObjectByName("formation").children).toHaveLength(11);
  const bodies = CARS.map((n) => bounds(...parts(n, "body")));
  bodies.forEach(({ min, max }, i) => {
    expect(max.x - min.x).toBeCloseTo(i % 10 ? 19.5 : 19.57, 3);
    expect(max.z - min.z).toBeCloseTo(2.95, 3);
    expect((max.x + min.x) / 2).toBeCloseTo(slot(i + 1), 3);
  });
  for (let i = 1; i < 11; i++) expect(bodies[i].min.x - bodies[i - 1].max.x).toBeGreaterThan(0.4);
  // Nothing of a car, coupler and gangway included, reaches into the next one's 20 m.
  for (const n of CARS) {
    const { min, max } = bounds(scene.getObjectByName(`car-${String(n).padStart(2, "0")}`));
    expect(min.x).toBeGreaterThan(slot(n) - 10.0005);
    expect(max.x).toBeLessThan(slot(n) + 10.0005);
    expect(parts(n, "coupler")).toHaveLength(2);
  }
  expect(bodies[10].max.x - bodies[0].min.x).toBeCloseTo(219.57, 3);
});

it.each([["left", -1], ["right", 1]])("cuts four doorways with two leaves each, and windows, through the %s side of every car", (_, side) => {
  for (const n of CARS) {
    // Below the windows only doorways are open. Each is shut by two leaves of its own, inside the wall.
    const doorways = openings(n, side, 1.5).filter(([, width]) => width > 1);
    expect(doorways).toHaveLength(4);
    const leaves = doorways.flatMap(([middle]) => [-0.3, 0.3].map((aside) => {
      const hit = look([slot(n) + middle + aside, 1.5, side * 3], [0, 0, -side], scene.children, 1.8);
      expect(owner(hit).userData.part).toBe("door-leaf");
      expect(Math.abs(hit.point.z)).toBeLessThan(1.475);
      return owner(hit);
    }));
    expect(new Set(leaves).size).toBe(8);

    // Higher up there are windows too, and every opening is glazed.
    const lights = openings(n, side, 2.4);
    expect(lights.length).toBeGreaterThanOrEqual(8);
    for (const [middle, width] of lights) {
      const aside = width > 1 ? 0.3 : 0;
      expect(look([slot(n) + middle + aside, 2.4, side * 3], [0, 0, -side], scene.children, 1.8).object.material.name).toBe("glass");
    }
  }
}, 40_000);

it("points both cabs outward and joins the other ends by gangways", () => {
  for (const n of CARS) {
    const outward = { 1: -1, 11: 1 }[n];
    expect(parts(n, "cab")).toHaveLength(outward ? 1 : 0);
    expect(parts(n, "gangway").map((node) => Math.sign(bounds(node).getCenter(new Vector3()).x - slot(n))).sort())
      .toEqual(outward ? [-outward] : [-1, 1]);
    if (!outward) continue;
    const face = bounds(...parts(n, "body"))[outward > 0 ? "max" : "min"].x;
    const windscreen = look([outward * 130, 2.4, 0.4], [-outward, 0, 0], scene.children, 40);
    expect(windscreen.object.material.name).toBe("glass");
    expect(Math.abs(windscreen.point.x - face)).toBeLessThan(0.1);
    // A plain wall would show green nowhere: the nose carries the line colour below its windscreen.
    expect(look([outward * 130, 1.4, 0.4], [-outward, 0, 0], scene.children, 40).object.material.name).toBe("line-green");
  }
});

it("stands on wheels between rails 1.067 m apart inside", () => {
  const track = scene.getObjectByName("track");
  for (const n of CARS) {
    expect(parts(n, "bogie")).toHaveLength(2);
    for (const bogie of parts(n, "bogie")) {
      const x = bogie.getWorldPosition(new Vector3()).x;
      const inner = [-1, 1].map((side) => look([x, -0.02, 0], [0, 0, side], [track], 1).point.z);
      expect(inner[1] - inner[0]).toBeCloseTo(1.067, 4);
      // The tread rests on the rail head while the flange hangs down inside the rail.
      for (const wheel of [-1.05, 1.05]) for (const side of [-1, 1]) {
        expect(look([x + wheel + 0.004, -0.5, side * 0.57], [0, 1, 0], [bogie], 1).point.y).toBeCloseTo(0, 2);
        expect(look([x + wheel + 0.004, -0.5, side * 0.515], [0, 1, 0], [bogie], 1).point.y).toBeLessThan(-0.015);
      }
    }
  }
});

it("records what is published, what is assumed and what the model measures", () => {
  expect(receipt.navigation_use).toBe("NOT_FOR_ROUTING");
  expect(receipt.sources.map(({ url }) => url)).toEqual(SOURCES);
  expect(Object.fromEntries(receipt.published.map(({ id, value }) => [id, value]))).toEqual({
    gauge: 1.067, bodyLengthIntermediate: 19.5, bodyLengthCab: 19.57, bodyWidth: 2.95, nominalCarLength: 20, cars: 11, doorsPerSide: 4,
  });
  for (const { source, unit } of receipt.published) expect([Boolean(receipt.sources[source]), typeof unit]).toEqual([true, "string"]);
  const assumed = JSON.stringify(receipt.assumptions).toLowerCase();
  for (const topic of ["railhead", "axle", "door", "window", "roof", "cab", "car 10"]) expect(assumed).toContain(topic);

  const { model } = receipt;
  expect(model).toMatchObject({ file: "formation.glb", bytes: glb.length, sha256: createHash("sha256").update(glb).digest("hex") });
  let triangles = 0;
  scene.traverse(({ isMesh, geometry }) => { if (isMesh) triangles += geometry.index.count / 3; });
  expect(model.triangles).toBe(triangles);
  expect(triangles).toBeLessThan(250_000);
  expect(glb.length).toBeLessThan(3_000_000);
  expect(gltf.meshes.length).toBeLessThan(20);
  const { min, max } = bounds(scene.getObjectByName("formation"));
  model.bounds.min.forEach((value, i) => expect(value).toBeCloseTo(min.toArray()[i], 3));
  model.bounds.max.forEach((value, i) => expect(value).toBeCloseTo(max.toArray()[i], 3));
  expect(receipt.lengths).toEqual({ nominal: 220, bodyEnvelope: 219.57 });

  // The model carries the same statement when it travels without the receipt.
  const { published, assumptions, omitted, sources, navigation_use } = receipt;
  expect(gltf.scenes[0].extras).toMatchObject({ published, assumptions, omitted, sources, navigation_use });
  expect(gltf.asset.copyright).toContain("NOT_FOR_ROUTING");
});

it("packs the model, its sources and the library notice into one offline page", async () => {
  expect((await readdir(out)).sort()).toEqual(["formation.glb", "formation.json", "index.html"]);
  expect(html).toContain(glb.toString("base64"));
  expect(html).toContain("three.js authors");
  const { document } = new JSDOM(html).window;
  expect(document.querySelectorAll("[src],[href],link,img,iframe,object")).toHaveLength(0);
  expect(gltf.buffers.concat(gltf.images ?? []).every(({ uri }) => uri === undefined)).toBe(true);
});

it("refuses to write into a repository or over an existing directory", async () => {
  await mkdir(join(home, "repo/.git"), { recursive: true });
  await expect(build(join(home, "repo/out"))).rejects.toThrow("outside any git repository");
  expect(await readdir(join(home, "repo"))).toEqual([".git"]);
  await expect(build(out)).rejects.toThrow("EEXIST");
  await expect(build()).rejects.toThrow("Usage");
}, 60_000);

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
    drawElements: (_, count) => draws.push({ count, ...program }),
  };
  return new Proxy({}, { get: (_, name) => calls[name] ?? (/^[A-Z]/.test(name) ? name : () => ({})) });
}

/** Run the built page. `frame()` runs animation frames until the page asks for no more and returns the last one's draws. */
async function open([width, height]) {
  const draws = [], frames = [], errors = [];
  const virtualConsole = new VirtualConsole();
  for (const kind of ["error", "jsdomError"]) virtualConsole.on(kind, (error) => errors.push(error));
  const { window } = new JSDOM(html, {
    runScripts: "dangerously", virtualConsole,
    beforeParse(page) {
      const gl = fakeWebGL(draws);
      page.HTMLCanvasElement.prototype.getContext = () => gl;
      page.requestAnimationFrame = (step) => frames.push(step);
      page.ResizeObserver = class { observe() {} };
      page.TextDecoder = TextDecoder;
      Object.defineProperties(page.HTMLElement.prototype, { clientWidth: { get: () => width }, clientHeight: { get: () => height } });
    },
  });
  const { document } = window;
  await vi.waitFor(() => expect(document.body.dataset.ready ?? errors[0]).toBe("1"), 10_000);
  const frame = () => {
    for (let n = 0, time = 0; frames.length; n++) {
      if (n > 400) throw new Error("The page keeps drawing");
      draws.length = 0;
      for (const step of frames.splice(0)) step(time += 16);
    }
    return draws.splice(0);
  };
  return { document, errors, frame };
}

/** Where the drawn car bodies land on screen, from -1 to 1 on each axis, and how many were drawn. */
function bodiesOnScreen(draws) {
  const shells = new Map();
  for (const n of CARS) for (const body of parts(n, "body")) body.traverse(({ isMesh, geometry, material }) => {
    if (isMesh && material.name === "steel") shells.set(geometry.index.count, geometry);
  });
  const box = new Box3(), seen = draws.filter(({ count }) => shells.has(count));
  for (const { count, projectionMatrix, modelViewMatrix } of seen) {
    const { min, max } = shells.get(count).boundingBox;
    const toScreen = new Matrix4().fromArray(projectionMatrix).multiply(new Matrix4().fromArray(modelViewMatrix));
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      box.expandByPoint(new Vector3(x, y, z).applyMatrix4(toScreen));
    }
  }
  return { count: seen.length, box, size: box.getSize(new Vector3()) };
}

it.each([["desktop", [1280, 560]], ["phone", [390, 520]]])("fills a %s screen with the whole train and with each chosen car", async (_, size) => {
  const { document, errors, frame } = await open(size);
  const buttons = [...document.querySelectorAll("button")];
  const pressed = () => buttons.filter((node) => node.getAttribute("aria-pressed") === "true").map((node) => node.textContent);
  const caption = document.querySelector("[aria-live]");
  const fits = (cars) => {
    const { count, box, size: { x, y } } = bodiesOnScreen(frame());
    expect(count).toBe(cars);
    for (const edge of [box.min.x, box.min.y, box.max.x, box.max.y]) expect(Math.abs(edge)).toBeLessThanOrEqual(1);
    expect(Math.max(x, y)).toBeGreaterThan(1.5);
    expect(Math.min(x, y)).toBeGreaterThan(0.3);
  };
  fits(11);
  expect(pressed()).toEqual(["全体"]);
  expect(buttons.map((node) => node.textContent)).toEqual(["全体", ...CARS.map(String)]);
  for (const n of CARS) {
    buttons[n].click();
    fits(1);
    expect(pressed()).toEqual([String(n)]);
    expect(caption.textContent).toContain(`${n}号車`);
    expect(caption.textContent).toContain(n % 10 === 1 ? "先頭車・車体長 19.570 m" : "中間車・車体長 19.500 m");
  }
  buttons[0].click();
  fits(11);
  expect(caption.textContent).toContain("220 m");

  // The limits of the model and both sources are on the page without opening anything.
  const text = document.querySelector("main").textContent;
  for (const phrase of ["縮尺の参考", "図示用", "停車位置", "経路案内には使えません"]) expect(text).toContain(phrase);
  expect([...document.querySelectorAll("a")].map(({ href }) => href)).toEqual(SOURCES);
  expect(errors).toEqual([]);
}, 40_000);
