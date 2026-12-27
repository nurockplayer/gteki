import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";
import { gtekiStations } from "./stations-plugin.ts";
import { trials } from "./trials.ts";
import { threeAliases } from "./three-alias.ts";
import { fieldPrivate } from "./field-private.ts";
import { fieldOffline } from "./field-offline.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const extraRoots = (process.env.GTEKI_STATION_ROOTS ?? "").split(path.delimiter).filter(Boolean).map((p) => path.resolve(p));
const roots = [path.join(repo, "stations"), ...extraRoots];
const overlay = process.env.GTEKI_PRIVATE_OVERLAY ? path.resolve(process.env.GTEKI_PRIVATE_OVERLAY) : null;
// Package tests can run from a source snapshot without Git metadata.
const buildSha = process.env.CF_PAGES_COMMIT_SHA ?? process.env.GITHUB_SHA ?? (process.env.VITEST === "true"
  ? "test"
  : execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim());

export default defineConfig({
  define: {
    __BUILD_SHA__: JSON.stringify(buildSha),
    __TURNSTILE_SITEKEY__: JSON.stringify(process.env.VITE_TURNSTILE_SITEKEY ?? ""),
  },
  base: "./",
  plugins: [
    gtekiStations(roots, { overlay, trials }), fieldOffline(), fieldPrivate(overlay),
    {
      name: "gteki-ui-retry",
      enforce: "pre",
      // WebKit can cache a failed dependency too. Keep the retry independent of the original drawing code and picker styles.
      resolveId(source, importer) {
        if (!importer?.endsWith("?retry")) return;
        if (source === "./ridePicker.css?inline") return path.resolve(path.dirname(importer), source) + "&retry";
        if (!["./surveyRailPlan.ts", "./surveyRoofPlan.ts", "./roofLabels.ts"].includes(source)) return;
        return path.resolve(path.dirname(importer), source) + "?retry";
      },
    },
  ],
  resolve: {
    // Station scene modules live outside this package; give them the explorer's single three.
    alias: threeAliases(fs.realpathSync(path.join(here, "node_modules/three"))),
    dedupe: ["three"],
  },
  server: { fs: { allow: [repo, ...extraRoots, ...(overlay ? [overlay] : [])] } },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1500,
    // Separate entries keep the forms and sheets independent of the explorer.
    rollupOptions: { input: { play: path.join(here, "play.html"), main: path.join(here, "index.html"), grand: path.join(here, "grand.html"), merchant: path.join(here, "merchant.html"), field: path.join(here, "field.html"), commuterSheet: path.join(here, "commuter-sheet.html"), kitSheet: path.join(here, "kit-sheet.html") } },
  },
});
