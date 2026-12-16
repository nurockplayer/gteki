// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import type { Edge, Poi } from "../../packages/schema/src/index.ts";
import { createSyntheticBundle, syntheticEdge } from "../../packages/navigation/src/fixtures.ts";
import { formatJourneys, journeys } from "./journeys.ts";
import { loadPublicBundles } from "./report.ts";

const template = createSyntheticBundle().pois[1]!;
const poi = (id: string, category: string, connectors: string[], paid: boolean): Poi =>
  ({ ...template, id, category: category as Poi["category"], connectorNodeIds: connectors, paid });
const build = (edges: Edge[], pois: Poi[]) => ({ ...createSyntheticBundle(edges), pois });
const zero = { exits: 0, platforms: 0, gates: 0 };

it("counts a true one-way connection separately from the reverse and round trips only with the same peer", () => {
  const result = journeys(build([
    syntheticEdge("exit-gate", "start", "a", { direction: "forward" }),
    syntheticEdge("gate-platform", "a", "goal", { mode: "stairs" }),
  ], [poi("E", "exit", ["start"], false), poi("G", "ticket_gate", ["a"], false), poi("P", "platform", ["goal"], true)]));
  expect(result.routes.toward).toEqual({ exits: 1, platforms: 1, gates: 1 });
  expect(result.routes.away).toEqual({ exits: 0, platforms: 1, gates: 1 });
  expect(result.routes.roundTrip).toEqual({ exits: 0, platforms: 1, gates: 1 });
  expect(result.unpaid.toward).toEqual({ exits: 1, platforms: 0, gates: 1 });
  expect(result.unpaid.away).toEqual(zero);
  // Stairs are routable but never strict step-free.
  expect(result.stepFree.toward).toEqual({ exits: 1, platforms: 0, gates: 1 });
  expect(result.stepFree.away).toEqual(zero);
  expect(result.oneWay).toEqual(["E (toward only)"]);
  expect(result.example).toMatchObject({ roundTrip: true });
});

it("does not pair a round trip across different gates", () => {
  const result = journeys(build([
    syntheticEdge("e-g1", "start", "a", { direction: "forward" }),
    syntheticEdge("g2-e", "b", "start", { direction: "forward" }),
  ], [poi("E", "exit", ["start"], false), poi("G1", "ticket_gate", ["a"], false), poi("G2", "ticket_gate", ["b"], false)]));
  expect(result.routes.toward.exits).toBe(1);
  expect(result.routes.away.exits).toBe(1);
  expect(result.routes.roundTrip).toEqual(zero);
});

it("reports missing connectors apart from POIs with no route, and ignores preview-only edges", () => {
  const result = journeys(build([
    syntheticEdge("preview", "start", "a", { verification: "geometry_only" }),
  ], [poi("E", "exit", ["start"], false), poi("E-none", "exit", [], false), poi("E-ghost", "exit", ["nowhere"], false),
    poi("G", "ticket_gate", ["a"], false), poi("P", "platform", ["isolated"], true)]));
  expect(result.missingConnector).toEqual(["E-none", "E-ghost"]);
  expect(result.noRoute).toEqual(["E", "G", "P"]);
  expect(result.routes.toward).toEqual(zero);
  expect(result.example).toBeNull();
});

it("never counts coincident endpoints and tolerates an empty station", () => {
  const same = journeys(build([syntheticEdge("loop", "start", "a")],
    [poi("E", "exit", ["a"], false), poi("G", "ticket_gate", ["a"], false)]));
  expect(same.routes.toward).toEqual(zero);
  expect(same.noRoute).toEqual(["E", "G"]);
  const empty = journeys(build([], []));
  expect(empty).toMatchObject({ totals: zero, routes: { roundTrip: zero }, missingConnector: [], noRoute: [], example: null });
  expect(formatJourneys(empty)).toContain("example: none");
});

it("summarises both public Explorers consistently without changing the bundles", () => {
  for (const bundle of loadPublicBundles()) {
    const before = JSON.stringify([bundle.pois, bundle.edges]);
    const result = journeys(bundle);
    expect(JSON.stringify([bundle.pois, bundle.edges])).toBe(before);
    expect(result.station).toBe(bundle.station.id);
    for (const key of ["exits", "platforms", "gates"] as const) {
      for (const metric of [result.routes, result.unpaid, result.stepFree]) {
        for (const way of ["toward", "away"] as const) {
          expect(metric.roundTrip[key]).toBeLessThanOrEqual(metric[way][key]);
          expect(metric[way][key]).toBeLessThanOrEqual(result.totals[key]);
        }
      }
      expect(result.stepFree.toward[key]).toBeLessThanOrEqual(result.routes.toward[key]);
      expect(result.stepFree.away[key]).toBeLessThanOrEqual(result.routes.away[key]);
    }
    expect(result.unpaid.toward.platforms + result.unpaid.away.platforms).toBe(0);
    const text = formatJourneys(result);
    expect(text).toContain(result.station);
    expect(text).toContain("missing connectors");
  }
});
