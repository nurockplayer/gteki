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
