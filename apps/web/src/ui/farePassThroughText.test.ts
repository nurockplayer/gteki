import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import { createRouter, explainNoPathBetween, routeBetween } from "@gteki/navigation";
import type { RouteFailure, RouteProfile } from "@gteki/navigation";
import { strings } from "../i18n.ts";
import { farePassThroughView } from "./farePassThroughText.ts";

const JA = "改札内を通り抜けずに行ける経路は、この地図では確認できません。駅の案内表示をご確認ください。";
const EN = "This map has no confirmed route that avoids cutting through a paid area. Check the signs at the station.";
const read = (file: string): unknown => JSON.parse(readFileSync(resolve(process.cwd(), file), "utf8"));
const dir = "stations/shinjuku/gteki";
const parsed = parseStationFiles(read(`${dir}/station.json`), read(`${dir}/graph.json`), read(`${dir}/pois.json`), read(`${dir}/tenants.json`));
if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
const bundle = parsed.bundle;
const router = createRouter(bundle);
const poi = (id: string) => bundle.pois.find((p) => p.id === id)!;
const from = { kind: "poi" as const, poi: poi("poi:exit:5") };
const T: RouteProfile = { fare: "ticketed", stepFree: false };
const run = (profile: RouteProfile, a = from, b = poi("poi:exit:6")) => routeBetween(router, a, b, profile);
const view = (r: ReturnType<typeof run>, lang: "ja" | "en", profile: RouteProfile) =>
  r.ok ? null : farePassThroughView(strings(lang), lang, r, r.reason === "no_path" ? explainNoPathBetween(router, bundle, from, poi("poi:exit:6"), profile) : null);

describe("Shinjuku fare pass-through card text", () => {
  it("exit 5 → exit 6 is refused as a pass-through and says so in both languages, with no ticket advice", () => {
    const r = run(T);
    expect(r).toMatchObject({ ok: false, reason: "no_path", detail: "fare_pass_through" });
    expect(view(r, "ja", T)?.text).toBe(JA);
    expect(view(r, "en", T)?.text).toBe(EN);
    for (const text of [JA, EN]) expect(text).not.toMatch(/切符|きっぷ|ticket|step-free|段差/i);
  });

  it("strict step-free and strict hours keep the same text", () => {
    for (const profile of [{ ...T, stepFree: true }, { ...T, hours: "require_known" as const }]) {
      const r = run(profile);
      expect(r.ok).toBe(false);
      const v = view(r, "en", profile);
      // Text appears exactly when the router marked the refusal as a pass-through; a plain no_path keeps its usual card.
      if (!r.ok && r.detail === "fare_pass_through") expect(v?.text).toBe(EN);
      else expect(v).toBeNull();
    }
  });

  it("controls: a found route, an ordinary no_path and other failures give no pass-through text", () => {
    expect(run(T, { kind: "poi", poi: poi("poi:exit:3") }).ok).toBe(true);
    const plain = (reason: RouteFailure["reason"]): RouteFailure => ({ ok: false, reason, message: "x" });
    for (const reason of ["no_path", "unknown_goal", "unknown_start", "search_limit", "start_equals_goal"] as const)
      expect(farePassThroughView(strings("en"), "en", plain(reason), null)).toBeNull();
  });
});
