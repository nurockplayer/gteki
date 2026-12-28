// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "@babel/parser";

export const repoRoot = path.resolve(import.meta.dirname, "../..");

const SOURCE_ROOTS = ["packages", "apps/web/src", "tools", "stations"];
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".mjs", ".js", ".cjs"]);
const EXCLUDED_SEGMENTS = new Set(["node_modules", "dist", "build", "vendor"]);

// No line numbers: they moved on almost every PR, and a merge of main left them stale or in conflict.
const HEADER = "symbol\tkind\tpath";

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function walkFiles(root, pathspecs) {
  // Fallback for checkouts without .git (tachi-run copies the worktree without it).
  const files = [];
  const visit = (relDir) => {
    for (const entry of fs.readdirSync(path.join(root, relDir), { withFileTypes: true })) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || EXCLUDED_SEGMENTS.has(entry.name)) continue;
        visit(rel);
      } else if (entry.isFile()) {
        files.push(rel);
      }
    }
  };
  for (const spec of pathspecs.length ? pathspecs : [""]) visit(spec);
  return files;
}

function worktreeFiles(root, pathspecs) {
  if (!fs.existsSync(path.join(root, ".git"))) return walkFiles(root, pathspecs);
  // Match the files the author sees before staging. -z also keeps Japanese names unquoted.
  const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...pathspecs],
    { cwd: root, encoding: "utf8" });
  return out.split("\0").filter(Boolean);
}

function hasExcludedSegment(relPath) {
  return relPath.split("/").some((segment) => EXCLUDED_SEGMENTS.has(segment));
}

function isSourceFile(relPath) {
  const basename = path.posix.basename(relPath);
  if (basename.endsWith(".d.ts")) return false;
  if (basename.includes(".test.") || basename.includes(".spec.")) return false;
  if (!SOURCE_EXTENSIONS.has(path.posix.extname(relPath))) return false;
  return !hasExcludedSegment(relPath);
}

function kindForDeclaration(type) {
  switch (type) {
    case "FunctionDeclaration":
      return "function";
    case "ClassDeclaration":
      return "class";
    case "TSTypeAliasDeclaration":
      return "type";
    case "TSInterfaceDeclaration":
      return "interface";
    case "TSEnumDeclaration":
      return "enum";
    default:
      return null;
  }
}

function rowsForDeclaration(declaration, relPath) {
  if (!declaration) return [];
  const kind = kindForDeclaration(declaration.type);
  if (kind) {
    if (!declaration.id) return [];
    return [[declaration.id.name, kind, relPath]];
  }
  if (declaration.type === "VariableDeclaration") {
    const rows = [];
    for (const declarator of declaration.declarations) {
      if (declarator.id.type !== "Identifier") continue;
      rows.push([declarator.id.name, declaration.kind, relPath]);
    }
    return rows;
  }
  return [];
}

function sourceRows(root, relPath) {
  const source = fs.readFileSync(path.join(root, relPath), "utf8");
  const plugins = relPath.endsWith(".tsx") ? ["typescript", "jsx"] : ["typescript"];
  let ast;
  try {
    ast = parse(source, { sourceType: "module", plugins, createImportExpressions: true });
  } catch (error) {
    throw new Error(`failed to parse ${relPath}: ${error.message}`);
  }
  const rows = [];
  const grandTrains = specifier => specifier?.startsWith(".") && relPath !== "apps/web/src/grand/ride.ts" &&
    path.posix.join(path.posix.dirname(relPath), specifier).replace(/\.(ts|js)$/, "") === "apps/web/src/grand/trains";
  function rejectFallback() {
    throw new Error(relPath + ": buildTrain may use a simplified body. For JY use stations/shared/yamanote/train.ts (parkedTrain or train). Check docs/assets/reuse.md for other fleets.");
  }
  // A template literal without substitutions is a plain string; interpolated paths are not evaluated.
  const literalPath = node => node.type === "TemplateLiteral" && !node.expressions.length ? node.quasis[0].value.cooked : node.value;
  // Dynamic import exposes the namespace, including inside lazy callbacks.
  function checkDynamic(node) {
    if (node.type === "ImportExpression" && grandTrains(literalPath(node.source))) rejectFallback();
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) checkDynamic(child);
      } else if (value?.type) checkDynamic(value);
    }
  }
  // Skip files that cannot name the module. An escaped spelling always has a backslash.
  if (source.includes("import") && (source.includes("trains") || source.includes("\\"))) checkDynamic(ast.program);
  for (const node of ast.program.body) {
    // Grand's legacy traffic and ride can draw a box when no fleet shell is loaded.
    // Check the original import name so renaming it does not hide new placements.
    if (grandTrains(node.source?.value) &&
        (node.type === "ExportAllDeclaration" || node.specifiers?.some(s =>
          s.type === "ImportNamespaceSpecifier" || s.type === "ExportNamespaceSpecifier" ||
          (s.imported ?? s.local)?.name === "buildTrain"))) {
      rejectFallback();
    }
    if (node.type === "ExportNamedDeclaration") {
      rows.push(...rowsForDeclaration(node.declaration, relPath));
    } else if (node.type === "ExportDefaultDeclaration") {
      const declaration = node.declaration;
      if (declaration.type === "FunctionDeclaration" || declaration.type === "ClassDeclaration") {
        rows.push(...rowsForDeclaration(declaration, relPath));
      }
    }
  }
  return rows;
}

function scriptRows(root, relPath) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, relPath), "utf8"));
  if (!pkg.scripts || typeof pkg.scripts !== "object") return [];
  const dir = path.posix.dirname(relPath);
  const owner = typeof pkg.name === "string" && pkg.name ? pkg.name : dir;
  return Object.keys(pkg.scripts).map((key) => [`${owner}:${key}`, "script", relPath]);
}

/** Keep the family table as the only catalog. Index source links, never example placements. */
function assetRows(root) {
  const table = path.join(root, "docs/assets/reuse.md");
  if (!fs.existsSync(table)) return [];
  const rows = [];
  for (const line of fs.readFileSync(table, "utf8").split("\n")) {
    if (!line.startsWith("| ")) continue;
    const [, family, sources] = line.split("|");
    for (const [, link] of sources.matchAll(/\]\((\.\.\/[^)#]+)(?:#[^)]*)?\)/g)) {
      const file = path.posix.normalize("docs/assets/" + link);
      if (!fs.existsSync(path.join(root, file))) throw new Error("Missing asset source in docs/assets/reuse.md: " + file);
      for (const alias of family.trim().split(" / ")) rows.push([alias, "asset", file]);
    }
  }
  return rows;
}

/** TSV text for docs/map/symbols.tsv: exported symbols, scripts and asset family aliases. */
export function generateSymbols(root = repoRoot) {
  const rows = assetRows(root);

  for (const relPath of worktreeFiles(root, SOURCE_ROOTS).filter(isSourceFile)) {
    if (fs.existsSync(path.join(root, relPath))) rows.push(...sourceRows(root, relPath));
  }

  const packageFiles = worktreeFiles(root, [])
    .filter((relPath) => path.posix.basename(relPath) === "package.json")
    .filter((relPath) => !hasExcludedSegment(relPath));
  for (const relPath of packageFiles) {
    if (fs.existsSync(path.join(root, relPath))) rows.push(...scriptRows(root, relPath));
  }

  rows.sort(
    (a, b) => compare(a[2], b[2]) || compare(a[0], b[0]) || compare(a[1], b[1]),
  );
  return [HEADER, ...rows.map((row) => row.join("\t"))].join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const target = path.join(repoRoot, "docs/map/symbols.tsv");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, generateSymbols(repoRoot));
}
