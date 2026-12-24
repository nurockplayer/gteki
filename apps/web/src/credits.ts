import type { DataFile, LocalizedText, Source } from "@gteki/schema";
import type { Strings } from "./i18n.ts";
import { coverageText, type Lang } from "./i18n.ts";

/** A source's credit as shown to users: link, licence (with its link) and the modification notice. */
export interface SourceCredit {
  title: string;
  /** Landing page, only when it is an http(s) URL (station data never becomes a script link). */
  href: string | null;
  license: { name: string; href: string | null } | null;
  attribution: string;
  modified: boolean;
}

export function safeHref(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** A shipped 3D model's credit (#854): the upstream line verbatim plus its source, author and licence links. */
export interface ModelCredit {
  id: string;
  attribution: string;
  source: { label: string; href: string | null };
  author: { label: string; href: string | null };
  license: { label: string; href: string | null };
  modification: { ja: string; en: string };
}

const CAT_SOURCE_URL = "https://sketchfab.com/3d-models/3d-modelling-my-cat-fripouille-0ab14bf98e754f8d90fe1bf1c84ca66c";

/** The Fripouille base-mesh cat (#854), credit line copied verbatim from the source licence.txt. */
export const CAT_MODEL_CREDIT: ModelCredit = {
  id: "cat.glb",
  attribution: `This work is based on "3d modelling my cat: Fripouille" (${CAT_SOURCE_URL}) by guillaume bolis (https://sketchfab.com/guillaume.bolis.neko) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)`,
  source: { label: "3d modelling my cat: Fripouille", href: safeHref(CAT_SOURCE_URL) },
  author: { label: "guillaume bolis", href: safeHref("https://sketchfab.com/guillaume.bolis.neko") },
  license: { label: "CC BY 4.0", href: safeHref("https://creativecommons.org/licenses/by/4.0/") },
  modification: {
    ja: "GTEki の協力者による改変：ひげを削除、メッシュを軽量化、頂点カラーで青灰色の単色に変更（テクスチャは削除）、骨格を作り直してボーン名を変更、耳のボーンを追加してウェイトを付け直し、アニメーションを作成。",
    en: "Modified by GTEki contributors: whiskers removed, mesh decimated, recoloured solid blue-grey with vertex colours (textures removed), skeleton re-derived and bones renamed, ear bones added and reweighted, animation clips authored.",
  },
};

/** 3D model credits shown in the Coverage dialog's "3D models" section. */
export const MODEL_CREDITS: readonly ModelCredit[] = [CAT_MODEL_CREDIT];

/** CC BY and PDL 1.0 attribution must name the licence and say when the data was modified. */
export function sourceCredit(s: Source, lang: Lang = "ja"): SourceCredit {
  return {
    title: s.title,
    href: safeHref(s.url),
    license: s.license ? { name: coverageText(s.license.name, lang), href: safeHref(s.license.url) } : null,
    attribution: s.attribution,
    modified: s.modified,
  };
}

/** Render model for an asset provenance row; without a summary it preserves the legacy full text. */
export function assetDerivationPresentation(
  derivation: string,
  summary: LocalizedText[] | undefined,
  lang: Lang,
  detailsLabel: string,
): { text: string; details: string | null; detailsLabel: string | null } {
  if (!summary?.length) return { text: derivation, details: null, detailsLabel: null };
  return { text: coverageText(summary, lang), details: derivation, detailsLabel };
}

/** A declared data file credit row (#121): derivation and the titles of the sources it was made from. */
export interface DataFileCredit {
  id: string;
  path: string;
  /** null when the file is unmodified and the manifest gives no derivation; no text is invented for it. */
  derivation: string | null;
  sourceTitles: string[];
}

/** Rows for every non-authored declared data file, in manifest order; authored config is never credited. */
export function dataFileCredits(dataFiles: readonly DataFile[] | undefined, sources: readonly Source[]): DataFileCredit[] {
  if (!dataFiles?.length) return [];
  return dataFiles
    .filter((f) => !f.authored)
    .map((f) => ({
      id: f.id,
      path: f.path,
      derivation: f.derivation || null,
      sourceTitles: f.sourceIds.map((id) => sources.find((s) => s.id === id)?.title ?? id),
    }));
}

/** One line per data file: `id (path)`, then the derivation and the source titles when present. */
export function dataFileRowText(row: DataFileCredit): string {
  return `${row.id} (${row.path})`
    + (row.derivation ? `: ${row.derivation}` : "")
    + (row.sourceTitles.length ? ` — ${row.sourceTitles.join(", ")}` : "");
}

/** The extra line a facts-only source carries instead of a licence: the #26 wording and, when safe, the decision link. */
export interface FactsOnlyCredit {
  text: string;
  decision: { label: string; href: string } | null;
}

/** null unless `usage === "facts-only"`; the decision link needs `decision.url` to be an http(s) URL. */
export function factsOnlyCredit(s: Source, t: Pick<Strings, "factsOnly" | "rightsDecision">): FactsOnlyCredit | null {
  if (s.usage !== "facts-only") return null;
  const href = safeHref(s.decision?.url);
  return {
    text: t.factsOnly,
    decision: s.decision && href ? { label: `${t.rightsDecision} ${s.decision.date}`, href } : null,
  };
}

export interface OverrideCredit {
  text: string;
  decisions: { label: string; href: string | null }[];
}

/** null unless a source has owner-override rights; only http(s) decisions can be linked. */
export function overrideCredits(sources: readonly Source[], t: Pick<Strings, "rightsReusable" | "rightsOwnerOverride" | "rightsReference" | "rightsRestricted" | "rightsUnverified" | "rightsDecision">): OverrideCredit | null {
  const overrides = sources.filter((s) => s.rights === "PUBLISHED_UNDER_OWNER_OVERRIDE");
  if (!overrides.length) return null;
  const seen = new Set<string>();
  const decisions: OverrideCredit["decisions"] = [];
  for (const s of overrides) {
    if (!s.override) continue;
    const key = JSON.stringify([s.override.decision, s.override.date]);
    if (seen.has(key)) continue;
    seen.add(key);
    const href = safeHref(s.override.decision);
    const reference = href || !/^#\d+$/.test(s.override.decision) ? "" : ` ${s.override.decision}`;
    decisions.push({ label: `${t.rightsDecision}${reference} ${s.override.date}`, href });
  }
  return {
    text: rightsLabel("PUBLISHED_UNDER_OWNER_OVERRIDE", t),
    decisions,
  };
}

/** Human wording for a source's rights status (#130); an unknown value reads as unverified rather than leaking the enum. */
export function rightsLabel(rights: Source["rights"], t: Pick<Strings, "rightsReusable" | "rightsOwnerOverride" | "rightsReference" | "rightsRestricted" | "rightsUnverified">): string {
  switch (rights) {
    case "REUSABLE_WITH_CONDITIONS": return t.rightsReusable;
    case "PUBLISHED_UNDER_OWNER_OVERRIDE": return t.rightsOwnerOverride;
    case "REFERENCE_ONLY": return t.rightsReference;
    case "RESTRICTED": return t.rightsRestricted;
    default: return t.rightsUnverified;
  }
}
