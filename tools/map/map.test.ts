// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { brokenReferences } from "./check-refs.mjs";
import { generateSymbols, repoRoot } from "./gen-symbols.mjs";

const mapDir = path.join(repoRoot, "docs/map");

describe("docs/map references", () => {
  it("every referenced path and wiki link exists", () => {
    expect(brokenReferences(repoRoot)).toEqual([]);
  });
});

describe("docs/map/symbols.tsv", () => {
  // Parsing every source file can pass the 5 s default on one CPU (tachi-run).
  it("matches the generator output", () => {
    const actual = fs.readFileSync(path.join(mapDir, "symbols.tsv"), "utf8");
    expect(generateSymbols(repoRoot), "docs/map/symbols.tsv is stale; run pnpm map:gen").toBe(actual);
  }, 60_000);
});
