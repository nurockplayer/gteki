import { afterAll, expect, it, vi } from "vitest";
import { builtinEnvironments } from "vitest/runtime";

const { scene, asset, shinjuku } = vi.hoisted(() => {
  let reject!: (reason: Error) => void;
  const promise = new Promise<unknown>((_resolve, fail) => { reject = fail; });
  return { scene: vi.fn(), asset: vi.fn(), shinjuku: { promise, reject } };
});

// The DOM is set up here so this file stays in the Node environment, where the registry's virtual module can be mocked.
const dom = await builtinEnvironments.jsdom!.setup(globalThis, {
  jsdom: { url: "https://gteki.test/?directory=1&station=shinjuku&lang=en" },
});
afterAll(() => dom.teardown(globalThis));

// Real Ikebukuro data. Shinjuku's manifest is held back so its load can finish late, with a failure.
vi.mock("virtual:gteki-stations", () => ({
  privateBuild: false,
  stations: [
    {
      dir: "shin-koenji", trial: true, label: { station: { names: [{ lang: "ja", text: "新高円寺" }] } },
      manifest: () => new Promise(() => {}), graph: async () => ({}), pois: async () => ({}), scene, assets: {},
    },
    {
      dir: "ikebukuro", label: { station: { names: [{ lang: "ja", text: "池袋" }, { lang: "en", text: "Ikebukuro" }] } },
      manifest: async () => (await import("../../../stations/ikebukuro/gteki/station.json")).default,
      graph: async () => (await import("../../../stations/ikebukuro/gteki/graph.json")).default,
      pois: async () => (await import("../../../stations/ikebukuro/gteki/pois.json")).default,
      tenants: async () => (await import("../../../stations/ikebukuro/gteki/tenants.json")).default,
      scene, assets: { "asset.glb": asset },
    },
    {
      dir: "shinjuku", label: { station: { names: [{ lang: "ja", text: "新宿" }, { lang: "en", text: "Shinjuku" }] } },
      manifest: () => shinjuku.promise, graph: async () => ({}), pois: async () => ({}), scene, assets: { "asset.glb": asset },
    },
  ],
}));

const { startDirectory } = await import("./directorySearch.ts");

it("finds a shop, a gate and an exit without the scene, and survives a slow station that fails", async () => {
  const root = document.body.appendChild(document.createElement("div"));
  await startDirectory(root);
  const at = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const input = at<HTMLInputElement>("#directory-query");
  const type = (query: string) => { input.value = query; input.dispatchEvent(new Event("input")); };
  const results = () => at(".directory-results").textContent;
  const choose = (key: string) => {
    at<HTMLSelectElement>("#directory-station").value = key;
    at("#directory-station").dispatchEvent(new Event("change"));
  };

  // Typed while Shinjuku is still loading: the query is answered by the station chosen next.
  type("AND THE FRIET");
  choose("ikebukuro");
  await vi.waitFor(() => expect(results()).toContain("AND THE FRIET"), 10_000);
  const row = at(".directory-results li").textContent;
  expect(row).toContain("Tobu Department Store, Ikebukuro");
  expect(row).toContain("B1F");
  const credits = () => at(".directory-credits");
  const source = (await import("../../../stations/ikebukuro/gteki/station.json")).default.sources[0]!;
  expect([...credits().querySelectorAll("a")].map((a) => a.href)).toContain(source.url);
  expect(credits().querySelector("summary")!.textContent).toBe("Credits");
  at(".directory-lang").click();
  expect(credits().querySelector("summary")!.textContent).toBe("出典");
  at(".directory-lang").click();
  type("中央2改札");
  expect(results()).toContain("JR Central Gate 2");
  type("35番出口");
  expect(results()).toContain("Exit 35");
  expect(new URLSearchParams(at<HTMLAnchorElement>(".directory-3d").search).get("station")).toBe("ikebukuro");

  // The abandoned station fails late: nothing on screen changes.
  shinjuku.reject(new Error("offline"));
  await new Promise((resolve) => setTimeout(resolve));
  expect(results()).toContain("Exit 35");
  expect(root.querySelector("[role=alert]")).toBeNull();

  choose("shinjuku");
  await vi.waitFor(() => expect(root.querySelector("[role=alert]")).not.toBeNull());
  expect(results()).toBe("");
  expect(credits().textContent).toBe("");
  expect(at<HTMLAnchorElement>(".directory-3d").search).toContain("station=shinjuku");
  expect(scene).not.toHaveBeenCalled();
  expect(asset).not.toHaveBeenCalled();
});

it("lists the trial only while visiting its direct link and labels it as illustrative", async () => {
  const root = document.createElement("div");
  const trial = () => root.querySelector('option[value="shin-koenji"]');
  history.replaceState(null, "", "?directory=1&lang=en");
  await startDirectory(root);
  await vi.waitFor(() => expect(root.querySelector(".directory-credits summary")).not.toBeNull());
  expect(trial()).toBeNull();
  history.replaceState(null, "", "?directory=1&station=shin-koenji&lang=en");
  await startDirectory(root);
  const picker = root.querySelector("select")!;
  expect(picker.value).toBe("shin-koenji");
  expect(root.textContent).toContain("Illustrative model");
  picker.value = "ikebukuro";
  picker.dispatchEvent(new Event("change"));
  expect(trial()).toBeNull();
  expect(root.textContent).not.toContain("Illustrative model");
  await vi.waitFor(() => expect(root.querySelector(".directory-credits summary")).not.toBeNull());
});
