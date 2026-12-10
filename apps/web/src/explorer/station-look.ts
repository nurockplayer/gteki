import type { StationLook } from "@gteki/scene-api";
import { tokyoHour } from "../../../../stations/ikebukuro/scene/time-band.ts";

export function usesNextLook(params: URLSearchParams, station: string | null = params.get("station") ?? "shinjuku"): boolean {
  const next = params.get("next");
  return next === "1" || (station === "shinjuku" && next !== "0");
}

export function resolveStationLook(params: URLSearchParams, now = new Date(), station?: string | null): StationLook | undefined {
  if (usesNextLook(params, station)) return;
  const look = params.get("look");
  if (look === "day" || look === "anime") return "day";
  if (look === "night" || look === "dusk") return "night";
  if (look === "legacy") return;
  const band = params.get("qaTimeBand");
  if (band === "morning" || band === "midday" || band === "day" || band === "afternoon") return "day";
  if (band === "evening" || band === "night" || band === "dusk") return "night";
  const hour = tokyoHour(now);
  return hour >= 6 && hour < 18 ? "day" : "night";
}
