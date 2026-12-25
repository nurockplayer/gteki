// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { expect, it } from "vitest";
import { trackNo } from "./plan.ts";
import { grandReturn } from "../ui/grandReturn.ts";
import { arrival, rideOf } from "./links.ts";

it.each([
  [7, "chuo-tokyo", "tokyo"], [8, "chuo-tokyo", "tokyo"],
  [15, "yamanote-ikebukuro", "ikebukuro"], [3, "saikyo-ikebukuro", "ikebukuro"], [4, "saikyo-ikebukuro", "ikebukuro"],
] as const)("routes track %i to Explorer", (track, ride, station) => {
  const id = rideOf(trackNo(track));
  expect(id).toBe(ride);
  expect(arrival(id)).toBe(`./index.html?station=${station}&via=grand`);
});

it.each([
  ["tokyo", "chuo-shinjuku", 12, "中央線"],
  ["ikebukuro", "yamanote-shinjuku", 14, "山手線"],
] as const)("returns from %s on the matching train", (station, ride, track, line) => {
  const link = grandReturn(new URLSearchParams({ station, via: "grand" }), station);
  expect(link?.href).toBe(`./grand.html?ride=${ride}`);
  expect(link?.label).toContain(line);
  expect(arrival(ride)).toBe(track);
});

it.each([
  ["", "ikebukuro"], ["via=grand", "ikebukuro"], ["station=tokyo", "tokyo"],
  ["station=shibuya&via=grand", "shibuya"], ["station=tokyo&via=grand", "ikebukuro"],
  ["station=ikebukuro&via=grand", "tokyo"],
])("omits return for %s at %s", (query, active) => {
  expect(grandReturn(new URLSearchParams(query), active)).toBeNull();
});
