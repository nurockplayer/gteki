// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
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

it("maps worktree additions and removals before staging, without ignored scratch files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gteki-map-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env: { PATH: process.env.PATH } });
  try {
    git("init", "-q");
    fs.mkdirSync(path.join(root, "tools"));
    fs.writeFileSync(path.join(root, ".gitignore"), "tools/private.ts\n");
    fs.writeFileSync(path.join(root, "tools/old.ts"), "export const old = 1;");
    git("add", "tools/old.ts");
    fs.renameSync(path.join(root, "tools/old.ts"), path.join(root, "tools/駅.ts"));
    fs.writeFileSync(path.join(root, "tools/private.ts"), "export const scratch = 1;");
    fs.writeFileSync(path.join(root, "tools/package.json"), '{"name":"fixture","scripts":{"verify":"node check"}}');
    const before = generateSymbols(root);
    expect(before).toContain("old\tconst\ttools/駅.ts");
    expect(before).toContain("fixture:verify\tscript\ttools/package.json");
    expect(before).not.toContain("scratch");
    git("add", "-A");
    expect(generateSymbols(root)).toBe(before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
