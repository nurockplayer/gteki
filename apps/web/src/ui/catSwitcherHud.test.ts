// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { describe, expect, it } from "vitest";
import { HERO_CAT_ROSTER } from "../../../../stations/shared/cat-roster.ts";
import { catProfilesForLang, catSwitcherEnabled, formatCatSwitchToast, withCatQueryParam } from "./catSwitcherHud.ts";

describe("hero cat switcher", () => {
  it.each(["silver", "calico", "ginger"] as const)("sets or replaces cat=%s and keeps the rest of the query", (alias) => {
    expect(withCatQueryParam("?next=1&station=ikebukuro", alias)).toBe(`?next=1&station=ikebukuro&cat=${alias}`);
    expect(withCatQueryParam("?next=1&station=ikebukuro&cat=old", alias)).toBe(`?next=1&station=ikebukuro&cat=${alias}`);
  });

  it("enables the switcher only with next=1", () => {
    expect(catSwitcherEnabled(new URLSearchParams("next=1"))).toBe(true);
    expect(catSwitcherEnabled(undefined)).toBe(false);
    for (const search of ["", "cat=silver", "next=0", "next=true", "next=11"]) {
      expect(catSwitcherEnabled(new URLSearchParams(search))).toBe(false);
    }
  });

  it.each(HERO_CAT_ROSTER)("announces $id in Japanese and English", (profile) => {
    expect(formatCatSwitchToast(profile, "ja")).toBe(`「${profile.displayName.ja}」に切り替えました`);
    expect(formatCatSwitchToast(profile, "en")).toBe(`Switched to ${profile.displayName.en}`);
  });

  it.each(["ja", "en"] as const)("lists all three cats with names and swatches in %s", (lang) => {
    const profiles = catProfilesForLang(lang);
    expect(profiles.map(({ id }) => id)).toEqual(HERO_CAT_ROSTER.map(({ id }) => id));
    for (const [index, profile] of profiles.entries()) {
      expect(profile.name).toBe(HERO_CAT_ROSTER[index]!.displayName[lang]);
      expect(profile.name.trim()).not.toBe("");
      expect(profile.palette.coat).toMatch(/^#[\da-f]{6}$/i);
      expect(profile.palette.collar).toMatch(/^#[\da-f]{6}$/i);
    }
  });
});
