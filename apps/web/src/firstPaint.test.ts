import fs from "node:fs";
import path from "node:path";
import { gtekiStations } from "../stations-plugin.ts";
import { describe, expect, it } from "vitest";

// The shell's two classic scripts: the head picks the landing and its poster, the body names it on first paint.
const html = fs.readFileSync(path.join(import.meta.dirname, "../index.html"), "utf8");
const [head, body] = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]!);

function paint(search: string, { language = "ja-JP", at = "2026-12-16T12:00:00+09:00" } = {}) {
  const dataset: Record<string, string> = {};
  const vars: Record<string, string> = {};
  const documentElement = { dataset, lang: "", style: { setProperty: (key: string, value: string) => { vars[key] = value; } } };
  const node = () => ({ textContent: "", attributes: {} as Record<string, string>, setAttribute(key: string, value: string) { this.attributes[key] = value; } });
  const parts: Record<string, ReturnType<typeof node>> = { ".boot-title": node(), ".boot-sub": node(), ".boot-track": node(), ".boot-status": node() };
  const poster = { querySelector: (selector: string) => parts[selector] };
  const document = { documentElement, getElementById: (id: string) => (id === "cold-open-poster" ? poster : null) };
  const location = new URL(search, "https://example.com/");
  const Clock = class extends Date { constructor() { super(at); } };
  for (const script of [head!, body!]) {
    new Function("location", "navigator", "document", "Date", "history", script)(location, { language }, document, Clock, { replaceState() {} });
  }
  return {
    station: dataset.coldOpen === "1" ? dataset.coldStation : null,
    desktop: vars["--boot-desktop"] ?? null, phone: vars["--boot-phone"] ?? null,
    title: parts[".boot-title"]!.textContent, sub: parts[".boot-sub"]!.textContent,
  };
}

const file = (name: string) => `url("./cold-open/${name}.webp")`;

describe("first-paint landing poster", () => {
  const stations = [["shinjuku", "station=shinjuku&", "poster-"], ["ikebukuro", "station=ikebukuro&jump=central&", "poster-ikebukuro-"]] as const;
  for (const [station, query, prefix] of stations) {
    for (const next of [false, true]) {
      for (const [band, light] of [["midday", ""], ["evening", "-night"]] as const) {
        const search = `?${query}${next ? "" : "next=0&"}qaTimeBand=${band}`;
        it(`${search} picks its own desktop and phone poster`, () => {
          expect(paint(search)).toMatchObject({
            station, desktop: file(`${prefix}desktop-next${light}`), phone: file(`${prefix}phone-next${light}`),
          });
        });
      }
    }
  }

  it.each([
    ["?station=ikebukuro&next=0", "2026-12-16T20:59:00+09:00", "poster-ikebukuro-desktop-next"],
    ["?station=ikebukuro&next=0", "2026-12-16T21:00:00+09:00", "poster-ikebukuro-desktop-next-night"],
    ["?station=ikebukuro&next=1", "2026-12-16T06:59:00+09:00", "poster-ikebukuro-desktop-next-night"],
    ["?station=ikebukuro&next=0&jump=central", "2026-12-16T07:00:00+09:00", "poster-ikebukuro-desktop-next"],
    ["?station=shinjuku&next=0", "2026-12-16T17:59:00+09:00", "poster-desktop-next"],
    ["?station=shinjuku&next=0", "2026-12-16T18:00:00+09:00", "poster-desktop-next"],
    ["?station=shinjuku&next=1", "2026-12-16T20:59:00+09:00", "poster-desktop-next"],
    ["?look=night&next=0", "2026-12-16T12:00:00+09:00", "poster-desktop-next"],
  ])("%s at %s follows the station's time of day", (search, at, name) => {
    expect(paint(search, { at }).desktop).toBe(file(name));
  });

  it.each([
    "?station=ikebukuro", "?station=ikebukuro&jump=central", "?station=ikebukuro&jump=central&open=world", "?station=ikebukuro&lang=en",
  ])("%s lands at Ikebukuro Central 2", (search) => {
    expect(paint(search).station).toBe("ikebukuro");
  });

  it.each([
    "?station=ikebukuro&open=world", "?station=ikebukuro&jump=sunshine", "?station=ikebukuro&next=1&jump=sunshine",
    "?station=ikebukuro&jump=central&open=search", "?station=ikebukuro&open=search", "?station=ikebukuro&from=jr-central-gate-2",
    "?station=ikebukuro&jump=central&to=shop-ikb-lumine", "?open=search", "?station=shinjuku&from=poi:gate:1",
    "?play=ikebukuro", "?play=ikebukuro&station=ikebukuro", "?tour=1", "?station=demo",
    "?directory=1", "?directory=1&station=shinjuku&lang=en",
  ])("%s keeps its own start without a poster", (search) => {
    expect(paint(search)).toMatchObject({ station: null, desktop: null, phone: null });
  });

  it("uses the normal day and night posters for old look bookmarks", () => {
    expect(paint("?look=legacy&next=0")).toMatchObject({ station: "shinjuku", desktop: file("poster-desktop-next"), phone: file("poster-phone-next") });
    expect(paint("?look=legacy&next=0&qaTimeBand=evening")).toMatchObject({
      desktop: file("poster-desktop-next-night"), phone: file("poster-phone-next-night"),
    });
    expect(paint("?look=legacy").desktop).toBe(file("poster-desktop-next"));
    expect(paint("?station=ikebukuro&look=legacy&next=0").desktop).toBe(file("poster-ikebukuro-desktop-next"));
  });

  it.each([
    ["", "en-US", "池袋", "中央2改札"],
    ["?station=shinjuku", "ja-JP", "新宿", "都営大江戸線"],
    ["?lang=en", "ja-JP", "Ikebukuro", "Central 2 Gate"],
    ["?station=ikebukuro&jump=central", "ja-JP", "池袋", "中央2改札"],
    ["?station=ikebukuro", "en-US", "池袋", "中央2改札"],
    ["?station=ikebukuro&lang=ja", "en-US", "池袋", "中央2改札"],
  ])("%s (%s) names the landing on first paint", (search, language, title, sub) => {
    expect(paint(search, { language })).toMatchObject({ title, sub });
  });
});

it("preloads Shinjuku's baked layout only on its own landing", () => {
  const transform = gtekiStations([]).transformIndexHtml as { handler(html: string, ctx: unknown): string };
  const script = transform.handler(head!, {
    filename: "index.html",
    bundle: {
      ...Object.fromEntries(["high", "v2-high"].map((tier) => [tier, {
        type: "chunk", fileName: `assets/stairwell-recipe-${tier}-test.js`, imports: [],
        modules: { [`/stations/shinjuku/scene/stairwell-recipe-${tier}.ts`]: {} },
      }])),
      layout: { type: "asset", fileName: "layout.bin", originalFileNames: ["stations/shinjuku/data/layout-baked.bin"] },
      current: { type: "asset", fileName: "current.woff2", originalFileNames: ["src/fonts/GTEkiSignJP-preview.woff2"] },
      old: { type: "asset", fileName: "old.woff2", originalFileNames: ["src/fonts/GTEkiSignJP-subset.woff2"] },
    },
  });
  function preloads(station: string) {
    const links: string[] = [];
    const document = {
      documentElement: { dataset: {}, style: { setProperty() {} } },
      createElement: () => ({}),
      head: { append: (link: HTMLLinkElement) => links.push(link.href) },
    };
    new Function("location", "document", "matchMedia", "screen", "history", script)(
      new URL(`https://example.com/?station=${station}`), document, () => ({ matches: false }), { width: 1440, height: 900 }, { replaceState() {} },
    );
    return links;
  }
  expect(preloads("shinjuku")).toContain("./layout.bin");
  expect(preloads("shinjuku")).toContain("./current.woff2");
  expect(preloads("shinjuku&next=0")).toEqual(preloads("shinjuku"));
  expect(preloads("shinjuku&look=legacy")).toContain("./assets/stairwell-recipe-high-test.js");
  const oldWalk = preloads("shinjuku&next=0&look=legacy");
  expect(oldWalk).not.toContain("./assets/stairwell-recipe-v2-high-test.js");
  expect(oldWalk).toContain("./assets/stairwell-recipe-high-test.js");
  for (const station of ["tokyo", "shibuya"]) {
    expect(preloads(station)).toEqual([]);
    expect(preloads(station + "&next=1")).toEqual([]);
  }
  expect(preloads("ikebukuro")).not.toContain("./layout.bin");
});
