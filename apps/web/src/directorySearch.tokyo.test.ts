import { afterAll, expect, it, vi } from "vitest";
import { builtinEnvironments } from "vitest/runtime";

const dom = await builtinEnvironments.jsdom!.setup(globalThis, {
  jsdom: { url: "https://gteki.test/?directory=1&station=tokyo&lang=en" },
});
afterAll(() => dom.teardown(globalThis));

vi.mock("virtual:gteki-stations", () => ({
  privateBuild: false,
  stations: [{
    dir: "tokyo",
    manifest: async () => (await import("../../../stations/tokyo/gteki/station.json")).default,
    graph: async () => (await import("../../../stations/tokyo/gteki/graph.json")).default,
    pois: async () => (await import("../../../stations/tokyo/gteki/pois.json")).default,
    tenants: async () => (await import("../../../stations/tokyo/gteki/tenants.json")).default,
    assets: {},
  }],
}));

it("keeps Tokyo access advice with the right 1F tenant, origin and language", async () => {
  const { startDirectory } = await import("./directorySearch.ts");
  const root = document.body.appendChild(document.createElement("div"));
  await startDirectory(root);
  const at = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const type = (term: string) => {
    const query = at<HTMLInputElement>("#directory-query");
    query.value = term;
    query.dispatchEvent(new Event("input"));
  };
  type("Starbucks Coffee 1F");
  await vi.waitFor(() => expect(root.querySelectorAll(".directory-results li")).toHaveLength(2), 10_000);
  const west = '[data-poi="shop-tyo-kitte-marunouchi"]';
  const east = '[data-poi="shop-tyo-tokyo-ichibangai"]';
  expect(at(west).textContent).toContain("Marunouchi");
  expect(at(east).textContent).toContain("Tokyo Gift Palette");
  expect(at(east).textContent).toContain("Outside JR gates");
  expect(at(west).textContent).toContain("1F");
  expect(at(west).textContent).toContain("unverified");
  const origin = at<HTMLSelectElement>("#directory-origin");
  const change = (value: string) => {
    origin.value = value;
    origin.dispatchEvent(new Event("change"));
  };
  expect(origin.value).toBe("unknown");
  change("jr");
  expect(at(west).textContent).toContain("丸の内南口");
  expect(at(east).textContent).toContain("八重洲北口");
  at(east + " button").click();
  const guide = () => at(".directory-guide");
  expect(guide().textContent).toContain("2F");
  expect(guide().querySelector("a")?.hostname).toBe("www.tokyoeki-1bangai.co.jp");
  change("train");
  expect(guide().textContent).toContain("新幹線八重洲北口");
  change("outside");
  expect(guide().textContent).toContain("北自由通路");
  change("metro");
  at(west + " button").click();
  expect(guide().textContent).toContain("underground");
  at(".directory-lang").click();
  expect(guide().textContent).toContain("地下道");
  expect(at(west).textContent).toContain("改札外");
  type("スターバックス");
  expect(root.querySelectorAll(".directory-results li").length).toBeGreaterThan(2);
  expect(root.querySelectorAll(".directory-results button")).toHaveLength(2);
  for (const term of ["HANDS 8F", "KITTE", ""]) {
    type(term);
    expect(root.querySelector(".directory-results button")).toBeNull();
    expect(guide().textContent).toBe("");
    expect(origin.closest("[hidden]")).not.toBeNull();
  }
}, 20_000);
