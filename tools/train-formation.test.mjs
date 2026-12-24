// @vitest-environment node
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { JSDOM, VirtualConsole } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Box3, Raycaster, Vector3 } from "../apps/web/node_modules/three/build/three.module.js";
import { GLTFLoader } from "../apps/web/node_modules/three/examples/jsm/loaders/GLTFLoader.js";

/** A made-up train. Every number, name and address in this file is invented. */
function define({ pitch, width, gauge, doors, cab, collection, cars, allPublished }) {
  const fact = (value, source, printed, unit = "m") => ({ value, source, unit, printed });
  return {
    schema: "gteki.train-definition/1",
    title: "架空電鉄 試験車",
    sources: [
      { credit: "架空電鉄 車両表", url: "https://example.com/cars?kind=a&page=1", locator: "表1", checked: "2026-12-24 08:00 JST", tier: "P" },
      { credit: "架空車両 カタログ", url: "https://example.org/catalogue.pdf#page=2", locator: "2ページ", checked: "2026-12-24 08:05 JST", tier: "P" },
    ],
    facts: {
      gauge: fact(gauge, 0, `${Math.round(gauge * 1000)} mm`), pitch: fact(pitch, 0, `${pitch} m`),
      width: fact(width, 1, `${width} m`), doors: fact(doors, 1, `片側 ${doors}`, "count"),
      ...(allPublished && { bodyLength: fact(pitch - 0.5, 1, `${pitch - 0.5} m`) }),
    },
    ...(!allPublished && { drawn: { bodyLength: { value: pitch - 0.5, unit: "m", why: "公表値がないので公称長から引いた" } } }),
    look: { body: "#c2c9cc", band: "#d2483f", face: "#efe9d8", cab },
    formations: Object.fromEntries(cars.map((value) =>
      [`${value}両`, { cars: { value, source: 1 }, collection: { value: collection, source: 0 }, pantographCars: null }])),
  };
}
const THIRD_RAIL = { pitch: 16, width: 2.55, gauge: 1.435, doors: 3, cab: "split", collection: "third-rail", cars: [6] };
const PUBLISHED = { pitch: 20, width: 2.95, gauge: 1.372, doors: 4, cab: "panoramic", collection: "overhead", cars: [11], allPublished: true };
const OVERHEAD = { pitch: 20, width: 2.8, gauge: 1.067, doors: 4, cab: "gangway", collection: "overhead", cars: [8, 10] };

let home;
beforeAll(async () => { home = await mkdtemp(join(tmpdir(), "gteki-train-")); });
afterAll(() => rm(home, { recursive: true, force: true }));

let runs = 0;
/** Run the real command on a definition. */
async function build(definition, id, out = join(home, `out-${++runs}`)) {
  const file = join(home, `definition-${++runs}.json`);
  await writeFile(file, JSON.stringify(definition));
  await promisify(execFile)(process.execPath, [resolve("apps/web/tools/train-formation.mjs"), file, id, out]);
  const [glb, json, html] = await Promise.all(["formation.glb", "formation.json", "index.html"].map((name) => readFile(join(out, name))));
  return { out, file, glb, receipt: JSON.parse(json), html: html.toString() };
}

const trains = new Map();
/** A train of a definition as it should be, built once. */
function train(sizes, count) {
  const key = JSON.stringify([sizes, count]);
  if (!trains.has(key)) trains.set(key, build(define(sizes), `${count}両`));
  return trains.get(key);
}

const bounds = (...objects) => objects.reduce((box, object) => box.union(new Box3().setFromObject(object, true)), new Box3());
/** The first thing a line of sight meets within `reach` metres. */
const look = (from, along, objects, reach) => new Raycaster(new Vector3(...from), new Vector3(...along), 0, reach).intersectObjects(objects, true)[0];
/** The car's own part that owns a piece the loader may have split by material. */
const owner = ({ object }) => (object.userData.part ? object : object.parent);
const colour = ({ object }) => `#${object.material.color.getHexString()}`;

describe.each([
  ["a 16 m car on a third rail", THIRD_RAIL, 6],
  ["the shorter train of a definition", OVERHEAD, 8],
  ["the longer train of the same definition", OVERHEAD, 10],
  ["the narrowest body on the widest gauge", { pitch: 16.5, width: 2.48, gauge: 1.435, doors: 3, cab: "panoramic", collection: "overhead", cars: [8] }, 8],
  ["an 18 m car", { pitch: 18, width: 2.83, gauge: 1.435, doors: 3, cab: "gangway", collection: "third-rail", cars: [6] }, 6],
  ["the widest body in the longest train, with nothing drawn among the main sizes", PUBLISHED, 11],
])("%s", (_, sizes, count) => {
  const { pitch, width, gauge, doors, cab, collection, allPublished = false } = sizes, length = pitch - 0.5;
  const CARS = Array.from({ length: count }, (_, i) => i + 1);
  let made, scene;
  beforeAll(async () => {
    made = await train(sizes, count);
    const { glb } = made;
    ({ scene } = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), ""));
    scene.updateMatrixWorld(true);
  }, 60_000);

  const slot = (n) => pitch * (n - (count + 1) / 2);
  const parts = (n, part) => scene.getObjectByName(`car-${String(n).padStart(2, "0")}`).children.filter(({ userData }) => userData.part === part);

  /** What someone beside car `n` sees of its wall, `x` metres from its middle. */
  const beside = (n, x, height, side, objects = scene.children) =>
    look([slot(n) + x, height, side * (width / 2 + 0.3)], [0, 0, -side], objects, 0.5);

  /** Stretches along one side of a car where nothing of its body fills the wall, as [middle, width] from the car's middle. */
  function openings(n, side, height) {
    // The side of a cab car ends where its nose starts to round off.
    const first = Math.ceil((n === 1 ? 0.65 : 0.15) * 10 - length * 5), last = Math.floor(length * 5 - (n === count ? 0.65 : 0.15) * 10);
    const body = parts(n, "body"), found = [];
    let from = null;
    for (let i = first; i <= last + 1; i++) {
      const x = i / 10 + 0.003;
      const wall = i > last || beside(n, x, height, side, body);
      if (!wall) from ??= x;
      else if (from !== null) {
        found.push([(from + x - 0.1) / 2, x - from]);
        from = null;
      }
    }
    return found;
  }

  it("has every body at its own size and place, with nothing reaching into the next car", () => {
    expect(scene.getObjectByName("formation").children).toHaveLength(count);
    for (const n of CARS) {
      const body = bounds(...parts(n, "body")), car = bounds(scene.getObjectByName(`car-${String(n).padStart(2, "0")}`));
      expect(body.max.x - body.min.x).toBeCloseTo(length, 3);
      expect(body.max.z - body.min.z).toBeCloseTo(width, 3);
      expect((body.max.x + body.min.x) / 2).toBeCloseTo(slot(n), 3);
      expect(car.min.x).toBeGreaterThan(slot(n) - pitch / 2 - 0.0005);
      expect(car.max.x).toBeLessThan(slot(n) + pitch / 2 + 0.0005);
      // Bogies, bands and lamps stay within the width of the body too.
      expect(car.max.z - car.min.z).toBeCloseTo(width, 3);
      expect(parts(n, "coupler")).toHaveLength(2);
      expect(parts(n, "gangway")).toHaveLength(n === 1 || n === count ? 1 : 2);
      expect(parts(n, "pantograph")).toHaveLength(0);
    }
  });

  it("cuts the given number of doorways, each with two leaves, a sill and the band across it", () => {
    // A cab car and an ordinary one: the others repeat their shells.
    for (const n of [1, 2]) for (const side of [-1, 1]) {
      const low = openings(n, side, 1.5), doorways = low.filter(([, wide]) => wide > 1), cabCar = n !== 2;
      expect(doorways).toHaveLength(doors);
      // Only a cab car has one more way in, for the crew, and it is clear of the doorways.
      expect(low).toHaveLength(doors + (cabCar ? 1 : 0));
      const sills = parts(n, "door-sill").map((node) => bounds(node)).filter(({ min }) => Math.sign(min.z) === side);
      expect(sills).toHaveLength(doors);
      const leaves = doorways.flatMap(([middle]) => {
        const sill = sills.find(({ min, max }) => Math.abs((min.x + max.x) / 2 - slot(n) - middle) < 0.06);
        expect(sill.max.x - sill.min.x).toBeGreaterThan(1.1);
        expect(sill.max.y).toBeLessThan(1.2);
        return [-0.3, 0.3].map((aside) => {
          const hit = beside(n, middle + aside, 1.5, side);
          expect(owner(hit).userData.part).toBe("door-leaf");
          expect(colour(beside(n, middle + aside, 1.7, side))).toBe("#d2483f");
          return owner(hit);
        });
      });
      expect(new Set(leaves).size).toBe(2 * doors);
      expect(colour(beside(n, doorways[0][0] + 1, 1.7, side))).toBe("#d2483f");
      expect(colour(beside(n, doorways[0][0] + 1, 1.4, side))).toBe("#c2c9cc");

      const lights = openings(n, side, 2.4);
      expect(lights.length).toBeGreaterThanOrEqual(2 * doors);
      for (const [middle, wide] of lights) {
        expect(beside(n, middle + (wide > 1 ? 0.3 : 0), 2.4, side).object.material.name).toBe("glass");
      }
    }
  }, 40_000);

  it("stands on wheels that fit rails of the given gauge", () => {
    const track = scene.getObjectByName("track");
    for (const n of CARS) {
      expect(parts(n, "bogie")).toHaveLength(2);
      for (const bogie of parts(n, "bogie")) {
        const x = bogie.getWorldPosition(new Vector3()).x;
        const inner = [-1, 1].map((side) => look([x, -0.02, 0], [0, 0, side], [track], 1).point.z);
        expect(inner[1] - inner[0]).toBeCloseTo(gauge, 4);
        // The tread rests on the rail head while the flange hangs down inside the rail.
        for (const wheel of [-1.05, 1.05]) for (const side of [-1, 1]) {
          expect(look([x + wheel + 0.004, -0.5, side * (gauge / 2 + 0.0365)], [0, 1, 0], [bogie], 1).point.y).toBeCloseTo(0, 2);
          expect(look([x + wheel + 0.004, -0.5, side * (gauge / 2 - 0.0185)], [0, 1, 0], [bogie], 1).point.y).toBeLessThan(-0.015);
        }
      }
    }
  });

  it("gives both ends the chosen shape of cab", () => {
    for (const end of [-1, 1]) {
      const ahead = (y, z) => look([end * (count * pitch / 2 + 3), y, z], [-end, 0, 0], scene.children, 6);
      const line = Array.from({ length: 61 }, (_, i) => ahead(2.4, ((i - 30) / 30) * (width / 2 - 0.02))?.object.material.name);
      const panes = line.filter((name, i) => name === "glass" && line[i - 1] !== "glass").length;
      expect(panes).toBe({ split: 2, panoramic: 1, gangway: 3 }[cab]);
      // Only the panoramic front leans back.
      const lean = Math.abs(ahead(2.1, 0.7).point.x) - Math.abs(ahead(2.7, 0.7).point.x);
      if (cab === "panoramic") expect(lean).toBeGreaterThan(0.04);
      else expect(Math.abs(lean)).toBeLessThan(0.001);
      expect(line.length - line.lastIndexOf("glass")).toBe(line.indexOf("glass") + 1);
      const paints = [1.2, 1.4, 1.55, 1.7, 1.85, 3.2].flatMap((y) => [0, 0.55, 0.95].map((z) => colour(ahead(y, z * (width / 2.95)))));
      expect(paints).toEqual(expect.arrayContaining(["#d2483f", "#efe9d8"]));
      // The rounded edge between the face and the sides is there for someone looking from outside, band included.
      for (const side of [-1, 1]) for (const [height, paint] of [[1.3, "#efe9d8"], [1.7, "#d2483f"]]) {
        const edge = look([end * (count * pitch / 2 - 0.25 - (cab === "panoramic" ? 0.2 : 0.08)), height, side * (width / 2 + 0.3)], [0, 0, -side], scene.children, 0.6);
        expect([owner(edge).userData.part, colour(edge)]).toEqual(["body", paint]);
      }
      // What stands on the roof is not painted like the body.
      expect(colour(look([end * (count - 1) * pitch / 2, 6, 0], [0, -1, 0], scene.children, 4))).not.toBe("#c2c9cc");
    }
  });

  it("writes down what is published, what is drawn and what is left out", () => {
    const { receipt, glb, file } = made;
    expect(receipt).toMatchObject({
      schema: "gteki.train-formation/1", navigation_use: "NOT_FOR_ROUTING", distribution: "PRIVATE",
      formation: { id: `${count}両`, cars: { value: count, source: 1 }, collection: { value: collection, source: 0 }, pantographCars: null },
      sources: define(sizes).sources,
    });
    const { facts, drawn = {} } = define(sizes);
    expect(Object.fromEntries(receipt.published.map(({ id, meaning, ...rest }) => [id, rest]))).toEqual(facts);
    expect(Object.fromEntries(receipt.drawn.map(({ id, meaning, ...rest }) => [id, rest]))).toEqual(drawn);
    expect(receipt.lengths.nominal).toBeCloseTo(pitch * count, 6);
    expect(receipt.lengths.bodyEnvelope).toBeCloseTo(pitch * count - 0.5, 3);
    expect(receipt.lengths.basis.nominal).toMatch(/published/i);
    expect(receipt.lengths.basis.bodyEnvelope).toMatch(allPublished ? /^From published/ : /^Approximate/);
    expect(receipt.frame.placement).toMatch(/^None/);
    const assumed = receipt.assumptions.join(" ").toLowerCase();
    for (const topic of ["railhead", "axle", "door", "window", "roof", "cab", "colour"]) expect(assumed).toContain(topic);
    expect(receipt.omitted.join(" ")).toMatch(collection === "overhead" ? /pantograph/i : /collector shoe/i);
    expect(receipt.omitted.join(" ")).toMatch(/stopping position/);

    const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
    expect(receipt.model).toMatchObject({ file: "formation.glb", bytes: glb.length, sha256: sha256(glb) });
    return readFile(file).then((bytes) => expect(receipt.definition.sha256).toBe(sha256(bytes))).then(() => {
      // The model carries the same statement when it travels without the receipt.
      const gltf = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
      const { published, drawn, assumptions, omitted, sources, formation, navigation_use, distribution } = receipt;
      expect(gltf.scenes[0].extras).toMatchObject({ published, drawn, assumptions, omitted, sources, formation, navigation_use, distribution });
      expect(gltf.asset.copyright).toContain("NOT_FOR_ROUTING");
    });
  });
});

/** Run a built page over a WebGL 2 context that draws nothing. */
async function open(html) {
  const uniforms = ["projectionMatrix", "modelViewMatrix"], errors = [], virtualConsole = new VirtualConsole();
  for (const kind of ["error", "jsdomError"]) virtualConsole.on(kind, (error) => errors.push(error));
  const calls = {
    getContextAttributes: () => ({}), getExtension: () => null, getShaderPrecisionFormat: () => ({ precision: 23 }),
    getParameter: (name) => ({ VERSION: "WebGL 2.0", SCISSOR_BOX: [0, 0, 1, 1], VIEWPORT: [0, 0, 1, 1] })[name] ?? 16,
    getProgramParameter: (_, name) => (name === "ACTIVE_UNIFORMS" ? uniforms.length : name === "ACTIVE_ATTRIBUTES" ? 0 : true),
    getActiveUniform: (_, i) => ({ name: uniforms[i], size: 1, type: 0x8b5c }), getUniformLocation: (_, name) => name,
    getShaderParameter: () => true, getProgramInfoLog: () => "", getShaderInfoLog: () => "",
    checkFramebufferStatus: () => "FRAMEBUFFER_COMPLETE",
  };
  const gl = new Proxy({}, { get: (_, name) => calls[name] ?? (/^[A-Z]/.test(name) ? name : () => ({})) });
  const { window } = new JSDOM(html, {
    runScripts: "dangerously", virtualConsole,
    beforeParse(page) {
      page.HTMLCanvasElement.prototype.getContext = () => gl;
      page.requestAnimationFrame = () => 0;
      page.ResizeObserver = class { observe() {} };
      page.TextDecoder = TextDecoder;
      Object.defineProperties(page.HTMLElement.prototype, { clientWidth: { get: () => 390 }, clientHeight: { get: () => 520 } });
    },
  });
  await vi.waitFor(() => expect(window.document.body.dataset.ready ?? errors[0]).toBe("1"), 10_000);
  return { window, document: window.document, errors };
}

it("shows each car, the power supply and which lengths are only approximate", async () => {
  for (const [sizes, count, supply, missing] of [
    [THIRD_RAIL, 6, "第三軌条", "集電靴"], [OVERHEAD, 10, "架空電車線", "パンタグラフ"], [PUBLISHED, 11, "架空電車線", "パンタグラフ"],
  ]) {
    const { allPublished = false } = sizes;
    const { html, out } = await train(sizes, count);
    expect((await readdir(out)).sort()).toEqual(["formation.glb", "formation.json", "index.html"]);
    const { document, errors } = await open(html);
    const buttons = [...document.querySelectorAll("button")], caption = document.querySelector("[aria-live]");
    expect(buttons.map((node) => node.textContent)).toEqual(["全体", ...Array.from({ length: count }, (_, i) => String(i + 1))]);
    expect(caption.textContent).toContain(`公称長 ${sizes.pitch * count} m`);
    expect(caption.textContent.includes("概算")).toBe(!allPublished);
    for (const [n, kind] of [[1, "先頭車"], [2, "中間車"], [count, "先頭車"]]) {
      buttons[n].click();
      expect(buttons[n].getAttribute("aria-pressed")).toBe("true");
      for (const phrase of [`${n}号車`, kind, `車体長 ${sizes.pitch - 0.5} m（${allPublished ? "公表値" : "図示用"}）`, `片側${sizes.doors}ドア`]) expect(caption.textContent).toContain(phrase);
    }
    const text = document.querySelector("main").textContent;
    for (const phrase of ["架空電鉄 試験車", supply, missing, "省略", "私的利用", "停車位置", "経路案内には使えません", `片側 ${sizes.doors}`,
      allPublished ? "19.5 m・公表値" : "公表値がないので公称長から引いた", "2026-12-24 08:05 JST"]) expect(text).toContain(phrase);
    for (const phrase of ["山手線", "E235"]) expect(document.title + text).not.toContain(phrase);
    expect(document.querySelector("canvas").getAttribute("aria-label")).toContain("架空電鉄 試験車");
    expect([...document.querySelectorAll("a")].map(({ href }) => href)).toEqual(define(sizes).sources.map(({ url }) => url));
    expect(document.querySelectorAll("[src],[href]:not(a),link,img,iframe,object")).toHaveLength(0);
    expect(errors).toEqual([]);
  }
}, 40_000);

it("shows markup in a definition as plain text", async () => {
  const hostile = `</title></script><img src=x onerror="window.hacked=1"><script>window.hacked=1</script><!--<script>&lt;\u2028`;
  const definition = define(THIRD_RAIL);
  definition.title += hostile;
  for (const source of definition.sources) for (const key of ["credit", "locator"]) source[key] += hostile;
  definition.facts.gauge.printed += hostile;
  definition.drawn.bodyLength.why += hostile;
  definition.formations = { [hostile]: definition.formations["6両"] };
  const { html, receipt } = await build(definition, hostile);
  const { window, document, errors } = await open(html);
  expect(window.hacked).toBeUndefined();
  expect(document.querySelectorAll("img")).toHaveLength(0);
  expect(document.scripts).toHaveLength(2);
  expect(document.querySelector("h1").textContent).toBe(definition.title);
  expect(document.title).toContain("架空電鉄 試験車</title></script><img");
  expect(receipt.formation.id).toBe(hostile);
  expect(errors).toEqual([]);
}, 40_000);

it.each([
  ["a formation the definition does not have", () => {}, "12両", `no formation "12両"`],
  ["a formation name every object answers to", () => {}, "constructor", `no formation "constructor"`],
  ["a dimension given nowhere", ({ facts }) => { delete facts.gauge; }, "6両", "gauge must be in facts or in drawn"],
  ["a dimension both published and drawn", ({ facts, drawn }) => { drawn.width = { value: facts.width.value, unit: "m", why: "x" }; }, "6両", "width must be in facts or in drawn"],
  ["a dimension it does not know", ({ facts }) => { facts.height = facts.width; }, "6両", "facts.height is not a dimension"],
  ["a dimension without its source", ({ facts }) => { facts.width.source = 2; }, "6両", "facts.width.source"],
  ["a number of cars without its source", ({ formations }) => { formations["6両"].cars.source = -1; }, "6両", "cars.source"],
  ["a power supply without its source", ({ formations }) => { formations["6両"].collection.source = 0.5; }, "6両", "collection.source"],
  ["a power supply it does not know", ({ formations }) => { formations["6両"].collection.value = "battery"; }, "6両", "collection.value"],
  ["numbered pantographs", ({ formations }) => { formations["6両"].pantographCars = [2]; }, "6両", "pantographCars must be null"],
  ["millimetres", ({ facts }) => { facts.gauge.value = 1435; }, "6両", "facts.gauge.value"],
  ["a published value without its printed form", ({ facts }) => { delete facts.pitch.printed; }, "6両", "facts.pitch.printed"],
  ["a drawn value without a reason", ({ drawn }) => { drawn.bodyLength.why = " "; }, "6両", "drawn.bodyLength.why"],
  ["a source that is not an https link", ({ sources }) => { sources[1].url = "javascript:alert(1)"; }, "6両", "sources[1].url"],
  ["a colour that is not one", ({ look }) => { look.band = "red"; }, "6両", "look.band"],
  ["a cab it cannot draw", ({ look }) => { look.cab = "toString"; }, "6両", "look.cab"],
  ["more doors than the body has room for", ({ facts }) => { facts.doors.value = 5; }, "6両", "do not fit"],
  ["a drawn dimension in the wrong unit", ({ facts, drawn }) => { drawn.doors = { value: 3, unit: "m", why: "x" }; delete facts.doors; }, "6両", "drawn.doors.unit"],
  ["doors that only just miss the end of the body", ({ drawn }) => { drawn.bodyLength.value = 14.9; }, "6両", "do not fit"],
  ["bodies that touch", ({ drawn }) => { drawn.bodyLength.value = 16; }, "6両", "no room for couplers"],
])("refuses %s before it writes anything", async (_, spoil, id, reason) => {
  const definition = define(THIRD_RAIL), out = join(home, `refused-${++runs}`);
  spoil(definition);
  await expect(build(definition, id, out)).rejects.toThrow(reason);
  expect(existsSync(out)).toBe(false);
}, 20_000);

it("refuses a dimension written twice in one group, where JSON would keep only the last", async () => {
  const file = join(home, "twice.json"), out = join(home, "twice");
  await writeFile(file, JSON.stringify(define(THIRD_RAIL)).replace('"facts":{', '"facts":{"gauge": {"value":1.067,"source":0,"unit":"m","printed":"x"},'));
  await expect(promisify(execFile)(process.execPath, [resolve("apps/web/tools/train-formation.mjs"), file, "6両", out]))
    .rejects.toThrow("gauge must be in facts or in drawn");
  expect(existsSync(out)).toBe(false);
}, 20_000);

it("keeps its output out of repositories and never replaces a directory", async () => {
  const definition = define(THIRD_RAIL);
  await mkdir(join(home, "repo/.git"), { recursive: true });
  await expect(build(definition, "6両", join(home, "repo/out"))).rejects.toThrow("outside any git repository");
  expect(await readdir(join(home, "repo"))).toEqual([".git"]);
  await mkdir(join(home, "taken"));
  await expect(build(definition, "6両", join(home, "taken"))).rejects.toThrow("EEXIST");
  expect(await readdir(join(home, "taken"))).toEqual([]);
}, 20_000);
