import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The first inline script of the app shell picks the rally or the Explorer before any module loads.
const html = fs.readFileSync(path.join(import.meta.dirname, "../../index.html"), "utf8");
const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;

function boot(search: string) {
  const dataset: Record<string, string> = {};
  const props: Record<string, string> = {};
  const style = { setProperty(key: string, value: string) { props[key] = value; } };
  const documentElement = { dataset, style, lang: "" };
  new Function("location", "navigator", "document", script)({ search }, { language: "ja-JP" }, { documentElement });
  return {
    platform: dataset.platform === "1", poster: dataset.coldOpen === "1", lang: documentElement.lang,
    station: dataset.coldStation, desktopPoster: props["--boot-desktop"], phonePoster: props["--boot-phone"],
  };
}

describe("home entry", () => {
  it.each(["", "?lang=en", "?lang=ja", "?utm_source=news&utm_medium=x", "?gclid=1", "?fbclid=2&lang=en"])(
    "%s opens the Explorer on the Shinjuku landing", (search) => {
      expect(boot(search)).toMatchObject({ platform: false, poster: true });
    });

  it.each(["?station=shinjuku", "?next=1", "?station=shinjuku&lang=en"])("%s keeps the Shinjuku poster", (search) => {
    expect(boot(search)).toMatchObject({ platform: false, poster: true });
  });

  it.each(["", "?station=shinjuku", "?next=1"])("%s uses a Shinjuku poster, never the Ikebukuro one", (search) => {
    const entry = boot(search);
    expect(entry.station).toBe("shinjuku");
    expect(entry.desktopPoster).toMatch(/cold-open\/poster-(?!ikebukuro)/);
    expect(entry.phonePoster).toMatch(/cold-open\/poster-(?!ikebukuro)/);
  });

  // Bare Ikebukuro and jump=central are the same Central 2 Gate landing with the Ikebukuro poster.
  it.each(["?station=ikebukuro", "?station=ikebukuro&jump=central", "?station=ikebukuro&lang=en", "?station=ikebukuro&next=1"])(
    "%s opens the Ikebukuro Central landing with its own poster", (search) => {
      const entry = boot(search);
      expect(entry).toMatchObject({ platform: false, poster: true, station: "ikebukuro" });
      expect(entry.desktopPoster).toContain("cold-open/poster-ikebukuro-desktop");
      expect(entry.phonePoster).toContain("cold-open/poster-ikebukuro-phone");
    });

  it("opens bare Ikebukuro exactly like jump=central", () => {
    expect(boot("?station=ikebukuro")).toEqual(boot("?station=ikebukuro&jump=central"));
  });

  it.each([
    "?open=search", "?open=world&station=ikebukuro", "?station=ikebukuro&open=search", "?station=ikebukuro&jump=sunshine",
    "?station=ikebukuro&from=poi:gate:1&to=poi:platform:1", "?station=ikebukuro&to=x",
    "?station=shinjuku&from=poi:gate:1&to=poi:platform:oedo", "?station=shinjuku&from=poi:exit:1&to=poi:platform:oedo",
    "?play=ikebukuro&from=x",
  ])("%s opens the Explorer without a cold-open poster", (search) => {
    expect(boot(search)).toMatchObject({ platform: false, poster: false, station: undefined });
  });

  it.each(["?play=ikebukuro", "?play=shinjuku&lang=en", "?tour=1", "?play=ikebukuro&utm_source=x"])("%s opens the rally", (search) => {
    expect(boot(search)).toMatchObject({ platform: true, poster: false });
  });

  it("keeps the language choice", () => {
    expect(boot("?lang=en").lang).toBe("en");
    expect(boot("").lang).toBe("ja");
  });
});
