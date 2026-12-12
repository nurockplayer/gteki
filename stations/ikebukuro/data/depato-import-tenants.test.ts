import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

test("imports the real tenant directories without changing the generated floors", () => {
  const fixture = mkdtempSync(join(tmpdir(), "depato-import-"));
  try {
    const root = new URL("../../../", import.meta.url);
    const script = join(fixture, "tools/depato/import-tenants.mjs");
    mkdirSync(join(fixture, "tools/depato"), { recursive: true });
    copyFileSync(new URL("tools/depato/import-tenants.mjs", root), script);

    const stations = ["ikebukuro", "shinjuku"];
    for (const station of stations) {
      const data = `stations/${station}/data`;
      cpSync(fileURLToPath(new URL(`${data}/depato-tenants`, root)), join(fixture, data, "depato-tenants"), { recursive: true });
      copyFileSync(new URL(`${data}/depato-floors.json`, root), join(fixture, data, "depato-floors.json"));
    }

    execFileSync(process.execPath, [script]);

    for (const station of stations) {
      const floors = `stations/${station}/data/depato-floors.json`;
      expect(readFileSync(join(fixture, floors), "utf8")).toBe(readFileSync(new URL(floors, root), "utf8"));
    }
  } finally {
    rmSync(fixture, { recursive: true });
  }
});
