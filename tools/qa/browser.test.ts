// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { browserExecutable, EGO_LITE } from "./browser.ts";

describe("the browser of the QA tools", () => {
  it("is GTEKI_BROWSER, then ego-lite where installed, then Playwright's own", () => {
    const installed = (file: string) => file === EGO_LITE;
    expect(browserExecutable({ GTEKI_BROWSER: "/opt/other" }, installed)).toBe("/opt/other");
    expect(browserExecutable({}, installed)).toBe("/Applications/ego lite.app/Contents/MacOS/ego lite");
    expect(browserExecutable({}, () => false)).toBeUndefined();
  });

  it.each([
    "tools/qa/commit-run.mjs", "tools/qa/run-candidate.sh", "stations/shinjuku/tools/browser.ts",
    "tests/e2e/playwright.config.ts", "tests/e2e/playwright.gpu-fps.config.ts",
  ])("%s takes it from here and names no browser of its own", (file) => {
    const source = fs.readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    expect(source).toMatch(/import \{ browserExecutable \} from "[./]*(tools\/qa\/)?browser\.ts"/);
    expect(source).not.toContain("/Applications/");
  });
});
