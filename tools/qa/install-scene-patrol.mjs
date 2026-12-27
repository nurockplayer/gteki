// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
// Install a standalone copy. No dependency on an editor, agent or temporary worktree.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { ROOT } from "./commit-run.mjs";

if (process.platform !== "darwin") throw new Error("requires macOS launchd");
const label = "com.gteki.scene-patrol", domain = "gui/" + process.getuid(), home = os.homedir();
const app = path.join(home, ".local/share/gteki-scene-patrol");
const state = path.join(home, ".local/state/gteki-scene-patrol");
const plist = path.join(home, "Library/LaunchAgents", label + ".plist");
const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" }).trim();
if (fs.existsSync(plist)) throw new Error("already installed: " + plist);
const project = path.dirname(run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"]));
const runner = run("/usr/bin/which", ["tachi-run"]);
for (const dir of [state, path.dirname(plist), app + "/tests/e2e", app + "/tools/qa"]) fs.mkdirSync(dir, { recursive: true });
for (const name of ["commit-run", "scene-probes", "scene-journey", "scene-quality", "scene-quality-report", "scene-patrol"]) {
  const file = "tools/qa/" + name + ".mjs";
  fs.copyFileSync(path.join(ROOT, file), path.join(app, file));
}
for (const name of ["package.json", "pnpm-lock.yaml"]) fs.copyFileSync(ROOT + "/tests/e2e/" + name, app + "/tests/e2e/" + name);
run("pnpm", ["-C", app + "/tests/e2e", "install", "--ignore-workspace", "--frozen-lockfile"]);
const browser = run(process.execPath, ["-p", "require(" + JSON.stringify(app + "/tests/e2e/node_modules/@playwright/test") + ").chromium.executablePath()"]);
fs.accessSync(browser, fs.constants.X_OK);
const job = {
  Label: label, ProgramArguments: [process.execPath, app + "/tools/qa/scene-patrol.mjs", state],
  StartCalendarInterval: { Hour: 10, Minute: 15 }, WorkingDirectory: project,
  ProcessType: "Background", EnvironmentVariables: {
    PATH: [path.dirname(process.execPath), path.dirname(runner), "/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":"),
    GTEKI_BROWSER: browser,
  },
  StandardOutPath: state + "/run.log", StandardErrorPath: state + "/run.log",
};
const xml = execFileSync("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], { input: JSON.stringify(job) });
fs.writeFileSync(plist, xml, { flag: "wx" });
run("launchctl", ["bootstrap", domain, plist]);
console.log(label, "scheduled daily at 10:15 local time", state);
