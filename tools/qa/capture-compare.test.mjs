// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { checkRenderer, exitCode, frameFile, manifestRows, parseList } from "./capture-compare.mjs";

const golden = JSON.parse(fs.readFileSync(new URL("../../tests/e2e/golden-cameras.json", import.meta.url), "utf8"));
const list = (view) => ({ commits: ["main", "HEAD"], views: [view] });

describe("capture-compare", () => {
  it("refuses an unknown golden camera and names the view", () => {
    expect(() => parseList(list({ name: "stairwell", golden: "ike-x93" }), golden)).toThrow(/stairwell.*ike-x93/);
    expect(parseList(list({ name: "stairwell", golden: "ike-x39" }), golden).views[0].camera.position.x).toBe(173.6);
  });

  it("refuses an inspector link without a pose and names the view", () => {
    const link = "http://127.0.0.1:5173/?station=ikebukuro&inspect=1";
    expect(() => parseList(list({ name: "ramp foot", link }), golden)).toThrow(/ramp foot.*pose/);
    const posed = `${link}&view=overview,0,90,10,0,30,0,50,0.1,900`;
    expect(parseList(list({ name: "ramp foot", link: posed }), golden).views[0].pose.position).toEqual([0, 90, 10]);
  });

  it("refuses a list with one commit", () => {
    const one = { ...list({ name: "x39", golden: "ike-x39" }), commits: ["main"] };
    expect(() => parseList(one, golden)).toThrow("the list needs two or more commits");
  });

  it.each(["..", ".", ""])("refuses %j as a commit label or view name", (bad) => {
    const view = { name: "x39", golden: "ike-x39" };
    expect(() => parseList({ commits: ["main", { ref: "HEAD", label: bad }], views: [view] }, golden)).toThrow(`commit "${bad}"`);
    expect(() => parseList(list({ ...view, name: bad }), golden)).toThrow(`view "${bad}"`);
  });

  it("refuses commits or views whose names differ only in case", () => {
    const view = { name: "x39", golden: "ike-x39" };
    expect(() => parseList({ commits: ["main", { ref: "HEAD", label: "Main" }], views: [view] }, golden)).toThrow(/two commits.*Main/);
    expect(() => parseList({ commits: ["main", "HEAD"], views: [view, { ...view, name: "X39" }] }, golden)).toThrow(/two views.*X39/);
  });

  it.each(["commits", "devices", "views"])("refuses a list with no %s", (key) => {
    expect(() => parseList({ ...list({ name: "x39", golden: "ike-x39" }), [key]: [] }, golden)).toThrow(key);
  });

  it("gives every frame a file of its own, away from the sheets and the manifest", () => {
    expect(frameFile("x39", "phone", "low-x")).toBe("frames/x39/phone--low-x.jpg");
    expect(frameFile("sheet-x39.jpg", "phone-low", "x")).toBe("frames/sheet-x39.jpg/phone-low--x.jpg");
  });

  it("refuses a software renderer without --trial", () => {
    const software = "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)";
    expect(() => checkRenderer(software, false)).toThrow(/software renderer/);
    expect(checkRenderer(software, true)).toBe("trial: not for judging");
    expect(checkRenderer("ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)", false)).toBe("gpu");
  });

  it("marks a view a commit did not give as missing and exits non-zero", () => {
    const plan = parseList(list({ name: "x39", golden: "ike-x39" }), golden);
    const frame = (commit, device) => ({ commit, device, view: "x39", file: `x39/${device}-${commit}.jpg` });
    const both = plan.devices.flatMap((d) => [frame("main", d.name), frame("HEAD", d.name)]);
    expect(exitCode(manifestRows(plan, both))).toBe(0);
    const rows = manifestRows(plan, both.slice(0, -1));
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.status === "missing")).toMatchObject([{ commit: "HEAD", device: "phone", view: "x39", file: "" }]);
    expect(exitCode(rows)).not.toBe(0);
  });
});
