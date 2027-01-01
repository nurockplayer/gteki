// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { brokenReferences } from "./check-refs.mjs";
import { generateSymbols, repoRoot } from "./gen-symbols.mjs";

const mapDir = path.join(repoRoot, "docs/map");
// Parsing the sources and starting git can pass the 5 s default on one CPU (tachi-run) or a busy host.
vi.setConfig({ testTimeout: 60_000 });

// Parsing every source file takes 2 s, but almost 2 min at background priority on a busy host (tachi-run --host --cpu).
vi.setConfig({ testTimeout: 300_000 });

describe("docs/map references", () => {
  it("every referenced path and wiki link exists", () => {
    expect(brokenReferences(repoRoot)).toEqual([]);
  });
});

describe("docs/map/symbols.tsv", () => {
  it("matches the generator output", () => {
    const actual = fs.readFileSync(path.join(mapDir, "symbols.tsv"), "utf8");
    expect(generateSymbols(repoRoot), "docs/map/symbols.tsv is stale; run pnpm map:gen").toBe(actual);
  });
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

it("indexes the family aliases at the selected asset source", () => {
  const index = fs.readFileSync(path.join(mapDir, "symbols.tsv"), "utf8");
  for (const term of ["山手線", "Yamanote", "JY", "電車"])
    expect(index.split("\n").filter(row => row.startsWith(term+"\tasset\t"))).toContain(term+"\tasset\tstations/shared/yamanote/train.ts");
});

it("rejects new consumers of the Grand fallback, even under a local alias", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gteki-placement-"));
  try {
    for (const dir of ["stations", "packages", "tools"]) fs.mkdirSync(path.join(root, dir));
    fs.mkdirSync(path.join(root, "apps/web/src/grand"), { recursive: true });
    fs.writeFileSync(path.join(root, "apps/web/src/grand/other.ts"), 'import { buildTrain as train } from "./trains.ts";');
    expect(() => generateSymbols(root)).toThrow(/stations\/shared\/yamanote\/train.ts/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

it("rejects a nested dynamic import of the Grand fallback under an alias", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gteki-dynamic-"));
  try {
    for (const dir of ["stations", "packages", "tools", "apps/web/src/grand"]) fs.mkdirSync(path.join(root, dir), { recursive: true });
    fs.writeFileSync(path.join(root, "apps/web/src/grand/other.ts"), 'async function load() { const { buildTrain: train } = await import("./trains.ts"); }');
    expect(() => generateSymbols(root)).toThrow(/stations\/shared\/yamanote\/train.ts/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

it("treats a plain template literal import of the Grand fallback like a quoted one", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gteki-template-"));
  try {
    for (const dir of ["stations", "packages", "tools", "apps/web/src/grand"]) fs.mkdirSync(path.join(root, dir), { recursive: true });
    const write = (file: string, specifier: string) => fs.writeFileSync(path.join(root, "apps/web/src/grand", file),
      "async function load(name: string) { const { buildTrain: train } = await import(`" + specifier + "`); }");
    write("ride.ts", "./trains.ts");
    write("other.ts", "../../../../stations/shared/yamanote/train.ts");
    expect(() => generateSymbols(root)).not.toThrow();
    write("other.ts", "./${name}trains.ts");
    expect(() => generateSymbols(root)).not.toThrow();
    write("other.ts", "./trains.ts");
    expect(() => generateSymbols(root)).toThrow(/stations\/shared\/yamanote\/train.ts/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

it("decodes escapes in a nested, aliased template literal import of the Grand fallback", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gteki-escape-"));
  try {
    for (const dir of ["stations", "packages", "tools", "apps/web/src/grand"]) fs.mkdirSync(path.join(root, dir), { recursive: true });
    const source = String.raw`async function load() { const { buildTrain: train } = await import(` + "`" + String.raw`./tr\u0061ins.ts` + "`); }";
    expect(source).toContain(String.raw`tr\u0061ins`);
    expect(source).not.toContain("trains");
    fs.writeFileSync(path.join(root, "apps/web/src/grand/other.ts"), source);
    expect(() => generateSymbols(root)).toThrow(/stations\/shared\/yamanote\/train.ts/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
