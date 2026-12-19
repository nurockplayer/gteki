import type { NoPathCause, RouteFailure } from "@gteki/navigation";
import type { Lang, Strings } from "../i18n.ts";
import { noPathView, type NoPathView } from "../noPath.ts";

const TEXT: Record<Lang, string> = {
  ja: "改札内を通り抜けずに行ける経路は、この地図では確認できません。駅の案内表示をご確認ください。",
  en: "This map has no confirmed route that avoids cutting through a paid area. Check the signs at the station.",
};

/**
 * Card text for a `no_path` whose only routes pass through the paid area. It says only that this map confirms no
 * public route, never that none exists. Null for every other failure (use the usual text). The relax buttons are the
 * ones `noPathView` offers when turning an option off really finds a route that does not cut through the paid area.
 */
export function farePassThroughView(t: Strings, lang: Lang, failure: RouteFailure, cause: NoPathCause | null): NoPathView | null {
  if (failure.reason !== "no_path" || failure.detail !== "fare_pass_through") return null;
  const base = cause && (cause.kind === "option" || cause.kind === "combination") ? noPathView(t, cause) : null;
  return base ?? { text: TEXT[lang], relax: [], all: false };
}
