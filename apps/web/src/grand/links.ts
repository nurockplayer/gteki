// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import type { Track } from "./plan.ts";
import type { RideId } from "./ride.ts";

export const tokyoHref = "./index.html?station=tokyo&via=grand";

export function rideOf(t: Track): RideId {
  return t.dest === "tokyo" ? "chuo-tokyo" : t.line === "yamanote" ? "yamanote-ikebukuro" : "saikyo-ikebukuro";
}

export function arrival(id: RideId) {
  switch (id) {
    case "chuo-tokyo": return tokyoHref;
    case "yamanote-ikebukuro":
    case "saikyo-ikebukuro": return "./index.html?station=ikebukuro&via=grand";
    case "chuo-shinjuku": return 12;
    case "yamanote-shinjuku": return 14;
  }
}

export function grandReturn(params: URLSearchParams, active: string) {
  if (params.get("via") !== "grand" || params.get("station") !== active) return null;
  if (active === "tokyo") return { href: "./grand.html?ride=chuo-shinjuku", label: "搭中央線快速回新宿" };
  if (active === "ikebukuro") return { href: "./grand.html?ride=yamanote-shinjuku", label: "搭山手線回新宿" };
  return null;
}
