// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { createSyntheticBundle, syntheticEdge } from "../../packages/navigation/src/fixtures.ts";
import { destinations } from "./destinations.ts";
import { loadPublicBundles } from "./report.ts";

it("distinguishes a name hit, a missing connector, a one-way trip and a return to the same gate", () => {
  const bundle = createSyntheticBundle([
    syntheticEdge("in", "start", "a", { direction: "forward" }),
    syntheticEdge("both", "a", "goal"),
  ]);
  const [toilet, exit] = bundle.pois;
  const gate = { ...exit!, category: "ticket_gate" as const, id: "gate", names: [{ lang: "ja", text: "中央改札" }], connectorNodeIds: ["a"] };
  const rows = destinations({ ...bundle, pois: [exit!, gate, { ...toilet!, connectorNodeIds: ["goal"] },
    { ...toilet!, id: "unlinked", connectorNodeIds: [] }] }).rows;
  expect(rows).toContainEqual(expect.objectContaining({ id: "exit-a1", route: "outbound_only", to: "gate", from: null }));
  expect(rows).toContainEqual(expect.objectContaining({ id: "gate", route: "inbound_only", from: "exit-a1", to: null }));
  expect(rows).toContainEqual(expect.objectContaining({ id: "toilet", route: "round_trip", from: "gate", to: "gate" }));
  expect(rows.find(row => row.id === "unlinked")).toMatchObject({ query: "トイレ", rank: 2, route: "missing_connector" });
});

it("keeps the illustrative station graphs separate from routed public journeys", () => {
  const stations = loadPublicBundles(["tokyo", "shibuya"]).map(destinations);
  expect(stations.map(s => s.station)).toEqual(["tokyo", "shibuya"]);
  for (const station of stations) {
    expect(station.geometryOnly).toBe(true);
    expect(station.rows.some(r => r.rank !== null)).toBe(true);
    expect(station.rows.some(r => r.route === "round_trip")).toBe(false);
  }
});
