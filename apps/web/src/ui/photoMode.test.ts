import { describe, expect, it } from "vitest";
import {
  computePolaroidLayout,
  formatPostcardCaption,
  photoModeEnabled,
  postcardFilename,
  shouldHandlePhotoShortcut,
} from "./photoMode.ts";

const date = new Date("2026-12-10T15:30:00Z");

describe("computePolaroidLayout", () => {
  it.each([[1280, 800], [390, 844]])("frames the full %i×%i image at native resolution", (width, height) => {
    const layout = computePolaroidLayout(width, height);
    expect(layout.photoWidth).toBe(width);
    expect(layout.photoHeight).toBe(height);
    expect(layout.border).toBeGreaterThan(0);
    expect(layout.width).toBe(width + layout.border * 2);
    expect(layout.height - height - layout.border).toBeGreaterThan(layout.border);
  });
});

describe("postcard metadata", () => {
  it.each([
    ["shinjuku", "新宿駅", "Shinjuku Station", "shinjuku"],
    ["ikebukuro", "池袋駅", "Ikebukuro Station", "ikebukuro"],
    ["../unknown?", "東京の駅", "Tokyo Rail Postcard", "tokyo"],
  ])("formats a bilingual postcard for %s", (key, ja, en, slug) => {
    expect(formatPostcardCaption(key, "ja", date)).toEqual({ title: `${ja} · ${en}`, dateStamp: "2026.12.11" });
    expect(formatPostcardCaption(key, "en", date)).toEqual({ title: `${en} · ${ja}`, dateStamp: "2026.12.11" });
    expect(postcardFilename(key, date)).toBe(`gteki-${slug}-20261211.png`);
  });
});

describe("shouldHandlePhotoShortcut", () => {
  const plain = { key: "p", ctrlKey: false, metaKey: false, altKey: false, target: null };

  it.each(["p", "P", "Escape"])("accepts %s", (key) => {
    expect(shouldHandlePhotoShortcut({ ...plain, key })).toBe(true);
  });

  it.each(["ctrlKey", "metaKey", "altKey"])("rejects %s", (modifier) => {
    expect(shouldHandlePhotoShortcut({ ...plain, [modifier]: true })).toBe(false);
  });

  it.each(["input", "textarea", "select", "[contenteditable]"])("rejects focus inside %s", (ancestor) => {
    const target = { closest: (selector: string) => selector.split(", ").includes(ancestor) ? {} : null };
    expect(shouldHandlePhotoShortcut({ ...plain, target })).toBe(false);
  });

  it("ignores other keys", () => {
    expect(shouldHandlePhotoShortcut({ ...plain, key: "x" })).toBe(false);
  });
});

describe("photoModeEnabled", () => {
  it("requires next=1", () => {
    expect(photoModeEnabled(new URLSearchParams("station=ikebukuro&next=1"))).toBe(true);
    for (const query of ["", "next", "next=0", "next=true", "next=01", "Next=1"]) {
      expect(photoModeEnabled(new URLSearchParams(query)), query).toBe(false);
    }
  });
});
