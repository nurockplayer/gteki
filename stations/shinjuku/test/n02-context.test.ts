import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { StationManifestFile } from "@gteki/schema";

const read = (path: string) => readFileSync(new URL(path, import.meta.url));
const json = (path: string) => JSON.parse(read(path).toString("utf8"));
const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const station = json("../gteki/station.json") as StationManifestFile;
const receiptPath = "docs/gis/context/overlay-shinjuku-r700-origin-only-station-railway-3634f797c63e8c721bcf.json";
const receipt = json("../../../" + receiptPath);
const acquisition = json("../../../docs/gis/acquisitions/ksj-n02-2025.json");
const id = "ksj-n02-2025";
const uri = "context/ksj_n02_2025_r700.glb";

it("registers the exact Shinjuku railway overlay and the acquisition it derives from", () => {
  const source = station.sources.find(s => s.id === id)!;
  const asset = station.assets!.find(a => a.id === "ksj-n02-context")!;
  const bytes = read("../gteki/" + uri);
  expect(receipt).toMatchObject({
    station_id: "shinjuku", gteki_role: "context", visual_only: true, navigation_use: "NOT_FOR_ROUTING",
    verification: "UNVERIFIED", clip: { kind: "origin_disc", radius_m: 700 },
    source: { source_id: id, source_sha256: acquisition.sha256, bytes: acquisition.bytes, license_name: "CC BY 4.0" },
    outputs: { glb: { bytes: bytes.length, sha256: sha(bytes), readback: { status: "PASS" } } },
  });
  expect(acquisition.source_id).toBe(id);
  expect(source).toMatchObject({
    license: { name: receipt.source.license_name, url: receipt.source.license_url },
    rights: "REUSABLE_WITH_CONDITIONS", usage: "data", modified: true, attribution: receipt.credit,
    retrievedAt: acquisition.completed_at, downloadUrls: [acquisition.resolved_url],
    sha256: { "N02-25_GML.zip": acquisition.sha256, [uri]: sha(bytes) },
  });
  expect(asset).toMatchObject({ uri, format: "glb", role: "visual", floorIds: [], sourceIds: [id] });
  expect(asset.derivation).toContain(receiptPath);
  expect(asset.derivationSummary?.map(t => t.lang).sort()).toEqual(["en", "ja"]);
  expect(json("../sources/ksj-n02-context.json")).toEqual({ source, asset });
});

it("binds only the horizontal station origin and leaves routes, E27 and every baked input independent", () => {
  const { lat, lon, hM, crs } = station.station.origin;
  expect(hM).toBeNull();
  expect(receipt.frame).toMatchObject({
    mode: "origin-only", origin_crs: crs, station_origin_sha256: sha(JSON.stringify({ lat, lon, hM, crs })),
  });
  expect(receipt.z_basis).toMatchObject({ mode: "constant", z_m: 0, datum_asserted: false, drape: "none" });
  expect(station.assets!.filter(a => a.sourceIds.includes(id)).map(a => a.uri)).toEqual([uri]);
  expect(station.dataFiles!.filter(d => d.sourceIds.includes(id))).toEqual([]);
  expect(json("../data/plan.json").attribution).not.toContain(receipt.credit);
  for (const field of [station.coverage, station.floors, json("../gteki/graph.json"), json("../gteki/pois.json")]) {
    expect(JSON.stringify(field).includes(id)).toBe(false);
  }
});
