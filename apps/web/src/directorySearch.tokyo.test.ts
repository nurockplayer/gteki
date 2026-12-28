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
  await vi.waitFor(() => expect(root.querySelectorAll(".directory-results li")).toHaveLength(3), 10_000);
  expect(root.querySelectorAll(".directory-results button")).toHaveLength(2);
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
  expect(at(east).textContent).toContain("北地下自由通路");
  expect(guide().textContent).toContain("丸の内地下北口");
  expect(guide().textContent).toContain("stairs H or the escalator");
  expect(guide().textContent).not.toContain("北自由通路");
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

  Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
  const sheet = at<HTMLDialogElement>(".directory-sheet");
  const phrase = at<HTMLDialogElement>(".directory-phrase");
  sheet.showModal = vi.fn();
  phrase.showModal = vi.fn();
  type("Starbucks Coffee 1F");
  change("metro");
  at(east + " button").click();
  expect(sheet.showModal).toHaveBeenCalledOnce();
  expect(sheet.textContent).toContain("北地下自由通路");
  expect(sheet.textContent).toContain("H階段");
  at(".directory-sheet .directory-ask").click();
  expect(phrase.showModal).toHaveBeenCalledOnce();
  expect(phrase.textContent).toContain("東京ギフトパレットのスターバックス");
}, 20_000);

async function openDirectory() {
  history.replaceState(null, "", "?directory=1&station=tokyo&lang=en");
  Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true });
  const { startDirectory } = await import("./directorySearch.ts");
  const root = document.body.appendChild(document.createElement("div"));
  await startDirectory(root);
  const at = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const type = (term: string) => {
    const query = at<HTMLInputElement>("#directory-query");
    query.value = term;
    query.dispatchEvent(new Event("input"));
  };
  const rows = () => Array.from(root.querySelectorAll<HTMLElement>(".directory-results li"), (row) => row.dataset.poi!);
  type("Starbucks");
  await vi.waitFor(() => expect(rows().length).toBeGreaterThan(0), 10_000);
  return { root, at, type, rows };
}

it("keeps the OAZO Starbucks when 1F is typed or chosen", async () => {
  const { root, at, type, rows } = await openDirectory();
  const firstFloor = ["shop-tyo-kitte-marunouchi", "shop-tyo-marunouchi-oazo", "shop-tyo-tokyo-ichibangai"];
  const otherFloors = ["shop-tyo-marunouchi-building", "shop-tyo-shin-marunouchi-building",
    "shop-tyo-marunouchi-brick-square", "shop-tyo-tokyo-midtown-yaesu"];
  const checkFirstFloor = () => {
    expect(rows().sort()).toEqual(firstFloor);
    const oazo = at('[data-poi="shop-tyo-marunouchi-oazo"]');
    expect(oazo.textContent).toContain("in Marunouchi OAZO");
    expect(oazo.textContent).toContain("1F");
    // Only the two malls with checked access advice are guided.
    expect(oazo.querySelector("button")).toBeNull();
    expect(root.querySelectorAll(".directory-results button")).toHaveLength(2);
  };
  expect(rows()).toEqual(expect.arrayContaining([...firstFloor, ...otherFloors]));
  type("Starbucks 1F");
  checkFirstFloor();
  type("Starbucks");
  expect(rows()).toEqual(expect.arrayContaining([...firstFloor, ...otherFloors]));
  Array.from(root.querySelectorAll<HTMLButtonElement>(".directory-suggestions button"))
    .find((chip) => chip.textContent === "Starbucks 1F")!.click();
  checkFirstFloor();
}, 20_000);

it("asks staff about re-entry only when changing from the Tokaido Shinkansen", async () => {
  const { at } = await openDirectory();
  const phrase = at<HTMLDialogElement>(".directory-phrase");
  phrase.showModal = vi.fn();
  const origin = at<HTMLSelectElement>("#directory-origin");
  const transfer = "乗り換えの予定です。このきっぷで一度改札を出て、また入れますか？";
  for (const lang of ["en", "ja"]) {
    expect(document.documentElement.lang).toBe(lang);
    for (const [poi, mall] of [["shop-tyo-kitte-marunouchi", "KITTE 丸の内"], ["shop-tyo-tokyo-ichibangai", "東京ギフトパレット"]]) {
      const directions = `すみません。${mall}のスターバックスへは、どう行けばいいですか？`;
      at(`[data-poi="${poi}"] button`).click();
      for (const value of ["train", "unknown", "jr", "outside", "metro", "train", "unknown"]) {
        origin.value = value;
        origin.dispatchEvent(new Event("change"));
        at(".directory-ask").click();
        expect(phrase.querySelector("p")!.textContent).toBe(value === "train" ? directions + transfer : directions);
      }
    }
    at(".directory-lang").click();
  }
}, 20_000);
