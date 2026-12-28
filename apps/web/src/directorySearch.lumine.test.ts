import { afterAll, expect, it, vi } from "vitest";
import { builtinEnvironments } from "vitest/runtime";
import { pois } from "../../../stations/shinjuku/gteki/pois.json";

const dom = await builtinEnvironments.jsdom!.setup(globalThis, {
  jsdom: { url: "https://gteki.test/?directory=1&station=shinjuku&lang=en" },
});
afterAll(() => dom.teardown(globalThis));

vi.mock("virtual:gteki-stations", () => ({
  privateBuild: false,
  stations: [{
    dir: "shinjuku",
    manifest: async () => (await import("../../../stations/shinjuku/gteki/station.json")).default,
    graph: async () => (await import("../../../stations/shinjuku/gteki/graph.json")).default,
    pois: async () => (await import("../../../stations/shinjuku/gteki/pois.json")).default,
    tenants: async () => (await import("../../../stations/shinjuku/gteki/tenants.json")).default,
    assets: {},
  }],
}));

it("shows the printed LUMINE EST floor and unverified entrance for every shop in both languages", async () => {
  const { startDirectory } = await import("./directorySearch.ts");
  const root = document.createElement("div");
  await startDirectory(root);
  await vi.waitFor(() => expect(root.querySelector(".directory-credits summary")).not.toBeNull(), 10_000);
  const input = root.querySelector("input")!;
  const shops = pois.filter((poi) => poi.id.startsWith("shop-sjk-lumineest-"));
  expect(shops).toHaveLength(245);
  for (const lang of ["en", "ja"]) {
    if (lang === "ja") root.querySelector<HTMLButtonElement>(".directory-lang")!.click();
    for (const shop of shops) {
      input.value = shop.names[0]!.text;
      input.dispatchEvent(new Event("input"));
      const facts = root.querySelector(`[data-poi="${shop.id}"] .directory-facts`)?.textContent;
      const floor = /^ルミネエスト新宿 (B?\d+F)。/.exec(shop.notes!.find((n) => n.lang === "ja")!.text)![1];
      expect(facts, shop.id).toContain(lang === "ja"
        ? `ルミネエスト新宿 ${floor}。位置・入口は未確認`
        : `LUMINE EST Shinjuku, ${floor}. Location and entrance not verified`);
    }
  }
}, 30_000);
