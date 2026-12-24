// route.ts on the committed Ikebukuro and Shinjuku bundles (what the Godot client shells out to / reads).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Poi } from "@gteki/schema";
import { describe, expect, it } from "vitest";

const routeScript = fileURLToPath(new URL("./route.ts", import.meta.url));
const stationDir = (id: string) => fileURLToPath(new URL(`../../../stations/${id}`, import.meta.url));

interface RouteOutput {
  contract: string;
  stationId: string;
  result: { ok: boolean; nodeIds?: string[]; reason?: string; message?: string; sourceIds?: string[]; endpointSourceIds?: string[] };
  path: { nodeId: string; renderer: number[]; heightSymbolic: boolean }[];
  polyline: { renderer: number[]; zKnown: boolean; stepIndex: number }[];
  instructions: { ja: { kind: string; text: string }[]; en: { kind: string; text: string }[] };
}

function route(id: string, args: string[]) {
  const run = spawnSync(process.execPath, ["--import", "tsx", routeScript, stationDir(id), ...args], { encoding: "utf8" });
  return { status: run.status, stderr: run.stderr, out: JSON.parse(run.stdout) as RouteOutput };
}

describe("@gteki/cli route on the real stations", { timeout: 30_000 }, () => {
  it("Ikebukuro: JR Central Gate 2 -> Exit 35 by node ids (the stations/ikebukuro routing golden)", () => {
    const { status, stderr, out } = route("ikebukuro", ["g_jr_c2", "x35"]);
    expect(status, stderr).toBe(0);
    expect(out.stationId).toBe("ikebukuro");
    expect(out.result.nodeIds).toEqual(["g_jr_c2", "c_g2", "c_c", "c_e1", "c_n", "c_e2", "e_27j", "e_hall", "e_hall_stair_top", "e_hall_stair_foot", "e_low", "x35"]);
    expect(out.path).toHaveLength(12);
    expect(out.polyline.length).toBeGreaterThan(out.path.length);
    expect(out.polyline.every((p) => p.renderer.length === 3 && typeof p.zKnown === "boolean")).toBe(true);
    expect(out.polyline[0]!.stepIndex).toBe(-1);
    expect(out.instructions.en[0]!.kind).toBe("start");
    expect(out.instructions.en.at(-1)!.kind).toBe("arrive");
    expect(out.instructions.ja).toHaveLength(out.instructions.en.length);
    expect(out.instructions.en.some((i) => /stairs/i.test(i.text))).toBe(true);
  });

  it("Ikebukuro: walks both ways between the public sides of JR Central 2 and North", () => {
    for (const reverse of [false, true]) {
      const pois = ["jr-central-gate-2", "jr-north-gate"];
      const ends = ["g_jr_c2", "g_jr_n"];
      const { status, stderr, out } = route("ikebukuro", [...(reverse ? pois.reverse() : pois), "--from-poi", "--goal-poi", "--unpaid-only"]);
      expect(status, stderr).toBe(0);
      const path = out.result.nodeIds!;
      expect([path[0], path.at(-1)]).toEqual(reverse ? ends.reverse() : ends);
      expect(path).toContain("n_jr");
    }
  });

  it("Ikebukuro: Exit 26 to 25 ends on the measured top tread with the access warning", () => {
    const { status, stderr, out } = route("ikebukuro", ["exit-26", "exit-25", "--from-poi", "--goal-poi", "--unpaid-only"]);
    expect(status, stderr).toBe(0);
    expect(out.result.nodeIds).toEqual(["x26", "ne_j", "x25"]);
    expect(out.path.at(-1)).toMatchObject({ nodeId: "x25", renderer: [113.5, 32.323, -122.5], heightSymbolic: false });
    expect(out.polyline.at(-1)).toMatchObject({ renderer: [113.5, 32.323, -122.5], zKnown: true });
    for (const lang of ["ja", "en"] as const) expect(out.instructions[lang].at(-1)).toMatchObject({ kind: "arrive", modeledEnd: true });
    expect(out.instructions.ja.at(-1)?.text).toContain("現在の通行可否と利用時間は未確認");
    expect(out.instructions.en.at(-1)?.text).toContain("Directions end at the top step.");
  });

  it("Ikebukuro: the same route by POI ids resolves connectors like the web explorer", () => {
    const byPoi = route("ikebukuro", ["jr-central-gate-2", "exit-35", "--from-poi", "--goal-poi"]);
    expect(byPoi.status, byPoi.stderr).toBe(0);
    expect(byPoi.out.result.nodeIds![0]).toBe("g_jr_c2");
    expect(byPoi.out.result.nodeIds!.at(-1)).toBe("x35");
    expect(byPoi.out.instructions.ja.length).toBeGreaterThan(2);

    const { pois } = JSON.parse(readFileSync(new URL("../../../stations/ikebukuro/gteki/pois.json", import.meta.url), "utf8")) as { pois: Poi[] };
    const destination = pois.find((poi) => poi.id === "tobu-central-gate-2")!;
    const tobu = route("ikebukuro", ["jr-central-gate-2", destination.id, "--from-poi", "--goal-poi"]);
    expect(tobu.status, tobu.stderr).toBe(0);
    for (const lang of ["en", "ja"] as const) {
      const note = destination.notes!.find((note) => note.lang === lang && !note.at)!.text;
      expect(note).not.toBe("");
      expect(tobu.out.instructions[lang].at(-1)!.text).toContain(note);
    }

    // From the same gate, the origin-only note opens the route instead of ending it (#799).
    const fromTobu = route("ikebukuro", [destination.id, "jr-central-gate-2", "--from-poi", "--goal-poi"]);
    expect(fromTobu.status, fromTobu.stderr).toBe(0);
    for (const lang of ["en", "ja"] as const) {
      const note = destination.notes!.find((note) => note.lang === lang && note.at === "origin")!.text;
      expect(note).not.toBe("");
      expect(fromTobu.out.instructions[lang][0]).toMatchObject({ kind: "start" });
      expect(fromTobu.out.instructions[lang][0]!.text).toContain(note);
      expect(fromTobu.out.instructions[lang].at(-1)!.text).not.toContain(note);
    }
  });

  it("Ikebukuro: the draft sign guideline that names Exit 22 is not route evidence (#491)", () => {
    const { status, stderr, out } = route("ikebukuro", ["west-exit-b1", "exit-22", "--from-poi", "--goal-poi"]);
    expect(status, stderr).toBe(0);
    // Exit 22's Japanese name (東口（北）= 22) rests on the draft guideline, which may never be presented as
    // route evidence (OD-22, #222): it belongs to the endpoint's name sources, not the path's.
    expect(out.result.endpointSourceIds).toContain("toshima-terminal-sign-guideline-draft-v1.3");
    expect(out.result.sourceIds).not.toContain("toshima-terminal-sign-guideline-draft-v1.3");
    expect(out.result.sourceIds!.length).toBeGreaterThan(0);
    expect(out.result.nodeIds!.at(-1)).toBe("x22");
  });

  it("Shinjuku: Oedo platform -> street exit by POI ids; heights stay symbolic (zKnown false)", () => {
    const { status, stderr, out } = route("shinjuku", ["poi:platform:oedo", "poi:exit:1", "--from-poi", "--goal-poi"]);
    expect(status, stderr).toBe(0);
    expect(out.stationId).toBe("shinjuku");
    expect(out.path.length).toBeGreaterThan(2);
    expect(out.path.every((p) => p.heightSymbolic)).toBe(true);
    expect(out.polyline.length).toBeGreaterThan(0);
    expect(out.polyline.every((p) => !p.zKnown)).toBe(true);
    expect(out.instructions.en[0]!.kind).toBe("start");
    expect(out.instructions.en.at(-1)!.kind).toBe("arrive");
    expect(out.instructions.ja).toHaveLength(out.instructions.en.length);
  });

  it("Shinjuku: node-id goals still work (backwards compatible)", () => {
    const { status, out } = route("shinjuku", ["n:d9cd1bb0f76a440d83010e5b9f63ad65", "n:a06f3d191885497bac197b666c4daef9"]);
    expect(status).toBe(0);
    expect(out.result.ok).toBe(true);
    expect(out.path.length).toBeGreaterThan(1);
  });

  it.each([
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-mr-001", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#212)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-mr-002", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#212)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-mr-003", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#212)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-mr-004", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#212)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-mr-005", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#212)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-hope-001", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#407)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-echika-1129", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#407)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-metro-001", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#407)
    ["ikebukuro", ["jr-central-gate-2", "tobu-central-gate-1", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only POI: no verified entrance
    ["ikebukuro", ["exit-25", "exit-24", "--from-poi", "--goal-poi"], "unknown_goal"],
    ["ikebukuro", ["jr-central-gate-2", "exit-c1", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only line POI (#414)
    ["ikebukuro", ["jr-central-gate-2", "metro-f-west-east-gate", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only line POI (#414)
    ["ikebukuro", ["jr-central-gate-2", "seibu-1f-gate", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only line POI (#414)
    ["ikebukuro", ["jr-central-gate-2", "tobu-north-gate", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only North gate (#420)
    ["ikebukuro", ["jr-central-gate-2", "tobu-south-gate", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only (OD-35)
    ["ikebukuro", ["tobu-north-gate", "jr-central-gate-2", "--from-poi", "--goal-poi"], "unknown_start"], // search-only North gate as origin (#420)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-lumine-000415", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#432)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-esola-1147", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#432)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-seibu-000597", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#443)
    ["ikebukuro", ["jr-central-gate-2", "shop-ikb-seibu-000901", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only shop (#443)
    ["ikebukuro", ["jr-central-gate-2", "toilet-ikb-metro-001", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only facility (#431)
    ["ikebukuro", ["jr-central-gate-2", "atm-ikb-metro-001", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only facility (#431)
    ["ikebukuro", ["jr-central-gate-2", "locker-ikb-metro-001", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only facility (#431)
    ["ikebukuro", ["jr-central-gate-2", "toilet-ikb-metro-002", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only facility (#431)
    ["ikebukuro", ["jr-central-gate-2", "toilet-ikb-metro-003", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only facility (#431)
    ["ikebukuro", ["toilet-ikb-metro-001", "jr-central-gate-2", "--from-poi", "--goal-poi"], "unknown_start"], // search-only facility as origin (#431)
    ["ikebukuro", ["atm-ikb-metro-001", "jr-central-gate-2", "--from-poi", "--goal-poi"], "unknown_start"], // search-only facility as origin (#431)
    ["ikebukuro", ["locker-ikb-metro-001", "jr-central-gate-2", "--from-poi", "--goal-poi"], "unknown_start"], // search-only facility as origin (#431)
    ["ikebukuro", ["jr-central-gate-2", "toilet-ikb-esola-001", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only facility (#453)
    ["ikebukuro", ["jr-central-gate-2", "locker-ikb-tobudept-001", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only facility (#453)
    ["ikebukuro", ["jr-central-gate-2", "service-ikb-seibu-003", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only facility (#455)
    ["ikebukuro", ["toilet-ikb-lumine-001", "jr-central-gate-2", "--from-poi", "--goal-poi"], "unknown_start"], // search-only facility as origin (#453)
    ["ikebukuro", ["g_jr_c2", "no-such-node"], "unknown_goal"],
    ["shinjuku", ["poi:platform:oedo", "poi:nope", "--from-poi", "--goal-poi"], "unknown_goal"],
    ["shinjuku", ["poi:nope", "poi:exit:1", "--from-poi", "--goal-poi"], "unknown_start"],
    ["shinjuku", ["poi:gate:2", "poi:jreast-gate:7", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only JR gate (#411)
    ["shinjuku", ["poi:gate:2", "poi:keio-gate:1", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only Keio New Line gate (#411)
    ["shinjuku", ["poi:gate:2", "poi:odakyu-platform:2", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only Odakyu platform (#411)
    ["shinjuku", ["poi:gate:2", "poi:jreast-keio-transfer:1", "--from-poi", "--goal-poi"], "unknown_goal"], // search-only JR/Keio transfer (#411)
    ["shinjuku", ["poi:tokyometro-gate:1", "poi:gate:2", "--from-poi", "--goal-poi"], "unknown_start"], // search-only Metro gate as origin (#411)
    ["shinjuku", ["poi:keio-gate:1", "poi:gate:2", "--from-poi", "--goal-poi"], "unknown_start"], // search-only Keio gate as origin (#411)
  ] as const)("%s %j fails safely: exit 1, empty path and polyline, no instructions", (id, args, reason) => {
    const { status, out } = route(id, [...args]);
    expect(status).toBe(1);
    expect(out.result).toMatchObject({ ok: false, reason });
    expect(out.path).toEqual([]);
    expect(out.polyline).toEqual([]);
    expect(out.instructions).toEqual({ ja: [], en: [] });
  });

  // Endpoint fare policy must match routeBetween for every POI/node mix. poi:elevator:1 has paid: null (unknown).
  // The endpoints below are connected over edges that --unpaid-only itself allows (paid=false, crossesFareBoundary=false,
  // accessEvidence present, verified, no hours): poi:elevator:1's six connectors, poi:exit:4 (n:e4cf..., paid false),
  // poi:exit:6 and poi:gate:3 all lie in the same 47-node unpaid component, so the router alone WOULD route them.
  // The asserted message proves the fare check fired, not a missing edge. (poi:exit:1 is in a different unpaid
  // component and is deliberately not used here.)
  const E4_NODE = "n:e4cfe61e944e4f5e8ad8caeb6d521750"; // connector of poi:exit:4
  const E6_NODE = "n:5cbcddf0b6e34fb89c2b7ee1220b35b2"; // connector of poi:exit:6
  const GATE3_NODE = "n:4b5ce9646e484f8485cee4bd66f187c7"; // connector of poi:gate:3
  const NOT_OUTSIDE = "not known to be outside the paid area";

  it.each([
    ["POI origin, node goal", ["poi:elevator:1", E4_NODE, "--from-poi"], "origin poi:elevator:1"],
    ["node origin, POI goal", [E4_NODE, "poi:elevator:1", "--goal-poi"], "destination poi:elevator:1"],
    ["POI origin, POI goal", ["poi:elevator:1", "poi:exit:4", "--from-poi", "--goal-poi"], "origin poi:elevator:1"],
    ["POI origin, POI goal (unknown goal)", ["poi:exit:4", "poi:elevator:1", "--from-poi", "--goal-poi"], "destination poi:elevator:1"],
  ] as const)("Shinjuku --unpaid-only with a paid-unknown POI fails closed by the fare check (%s)", (_label, args, who) => {
    const open = route("shinjuku", [...args]);
    expect(open.status, open.stderr).toBe(0); // routable under the default profile
    expect(open.out.result.ok).toBe(true);
    expect(open.out.path.length).toBeGreaterThan(1);

    const { status, out } = route("shinjuku", [...args, "--unpaid-only"]);
    expect(status).toBe(1);
    expect(out.result).toMatchObject({ ok: false, reason: "no_path" });
    expect(out.result.message).toContain(NOT_OUTSIDE);
    expect(out.result.message).toContain(who);
    expect(out.path).toEqual([]);
    expect(out.polyline).toEqual([]);
    expect(out.instructions).toEqual({ ja: [], en: [] });
  });

  it.each([
    ["POI origin, node goal", ["poi:exit:4", GATE3_NODE, "--from-poi"]],
    ["node origin, POI goal", [GATE3_NODE, "poi:exit:4", "--goal-poi"]],
    ["POI origin, POI goal", ["poi:exit:4", "poi:exit:6", "--from-poi", "--goal-poi"]],
    ["POI origin, node goal (exit 6)", ["poi:exit:4", E6_NODE, "--from-poi"]],
  ] as const)("Shinjuku --unpaid-only routes between paid:false POIs over unpaid edges (positive control: %s)", (_label, args) => {
    const { status, stderr, out } = route("shinjuku", [...args, "--unpaid-only"]);
    expect(status, stderr).toBe(0);
    expect(out.result.ok).toBe(true);
    expect(out.path.length).toBeGreaterThan(1);
    expect(out.instructions.en.at(-1)!.kind).toBe("arrive");
  });
});
