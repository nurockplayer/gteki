import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The first inline script of the app shell picks the rally or the Explorer before any module loads.
const html = fs.readFileSync(path.join(import.meta.dirname, "../../index.html"), "utf8");
const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;

function boot(search: string) {
  const dataset: Record<string, string> = {};
  const style = { setProperty() {} };
  const documentElement = { dataset, style, lang: "" };
  new Function("location", "navigator", "document", script)({ search }, { language: "ja-JP" }, { documentElement });
  return { platform: dataset.platform === "1", poster: dataset.coldOpen === "1", lang: documentElement.lang };
}

describe("home entry", () => {
  it.each(["", "?lang=en", "?lang=ja", "?utm_source=news&utm_medium=x", "?gclid=1", "?fbclid=2&lang=en"])(
    "%s opens the Explorer on the Shinjuku landing", (search) => {
      expect(boot(search)).toMatchObject({ platform: false, poster: true });
    });

  it.each(["?station=shinjuku", "?next=1", "?station=shinjuku&lang=en"])("%s keeps the Shinjuku poster", (search) => {
    expect(boot(search)).toMatchObject({ platform: false, poster: true });
  });

  it.each([
    "?station=ikebukuro", "?station=ikebukuro&jump=central", "?open=search", "?open=world&station=ikebukuro",
    "?station=shinjuku&from=poi:gate:1&to=poi:platform:oedo", "?play=ikebukuro&from=x",
  ])("%s opens the Explorer without the Shinjuku poster", (search) => {
    expect(boot(search)).toMatchObject({ platform: false, poster: false });
  });

  it.each(["?play=ikebukuro", "?play=shinjuku&lang=en", "?tour=1", "?play=ikebukuro&utm_source=x"])("%s opens the rally", (search) => {
    expect(boot(search)).toMatchObject({ platform: true, poster: false });
  });

  it("keeps the language choice", () => {
    expect(boot("?lang=en").lang).toBe("en");
    expect(boot("").lang).toBe("ja");
  });
});
