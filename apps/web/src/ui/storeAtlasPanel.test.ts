// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { parseStationFiles } from "@gteki/schema";
import manifest from "../../../../stations/ikebukuro/gteki/station.json";
import graph from "../../../../stations/ikebukuro/gteki/graph.json";
import pois from "../../../../stations/ikebukuro/gteki/pois.json";
import { loadStoreAtlas, type AtlasFloor, type AtlasStore } from "../explorer/storeAtlas.ts";
import { defaultLevel, findTenants, foldQuery, StoreAtlasPanel, type StoreAtlasPanelOptions } from "./storeAtlasPanel.ts";

const square = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
const floor = (level: string, elevation: number, tenants: { ja: string; en: string }[]) =>
  ({ level, label: { ja: level, en: level }, elevation, footprint: square, tenants });

// Fixture names only: the panel lists whatever the atlas data carries, so the test needs no real tenants.
const stores: AtlasStore[] = [
  {
    id: "store-a", poiId: "poi:a", name: { ja: "百貨店A", en: "Store A" }, exitPoiId: "poi:exit:9",
    floors: [
      floor("B1", -5, [{ ja: "テストベーカリー", en: "Test Bakery" }]),
      floor("1F", 0, [{ ja: "ブランドエー", en: "Brand A" }, { ja: "ブランドビー", en: "Brand B" }]),
      floor("2F", 4, []),
      floor("3F", 8, [{ ja: "ブランドビー 紳士", en: "Brand B Men" }]),
    ],
  },
  {
    id: "store-b", poiId: "poi:b", name: { ja: "百貨店B", en: "Store B" }, exitPoiId: null,
    floors: [floor("2F", 4, [{ ja: "ブランドビー", en: "Brand B" }]), floor("3F", 8, [])],
  },
];

let opts: StoreAtlasPanelOptions & {
  onInside: Mock<(storeId: string, level: string) => void>;
  onAccess: Mock<(storeId: string) => void>;
  onDoor: Mock<(index: number) => void>;
  onAccessClose: Mock<() => void>;
  onSelect: Mock<(storeId: string, level: string) => void>;
  onRoute: Mock<(exitPoiId: string) => void>;
  onClose: Mock<() => void>;
};
let panel: StoreAtlasPanel;
beforeEach(() => {
  document.body.innerHTML = "";
  opts = {
    lang: "ja",
    exitName: (id, lang) => (id === "poi:exit:9" ? (lang === "ja" ? "出口9" : "Exit 9") : null),
    onSelect: vi.fn<(storeId: string, level: string) => void>(),
    onRoute: vi.fn<(exitPoiId: string) => void>(),
    onClose: vi.fn<() => void>(),
    onRetry: vi.fn(),
    onInside: vi.fn<(storeId: string, level: string) => void>(),
    onAccess: vi.fn<(storeId: string) => void>(),
    onDoor: vi.fn<(index: number) => void>(),
    onAccessClose: vi.fn<() => void>(),
  };
  panel = new StoreAtlasPanel(opts);
  document.body.append(panel.el);
});

describe("helpers", () => {
  it("defaults to 1F, else the lowest real floor", () => {
    expect(defaultLevel(stores[0]!.floors)).toBe("1F");
    expect(defaultLevel(stores[1]!.floors)).toBe("2F");
    expect(defaultLevel([])).toBeNull();
  });
  it("folds width, case and kana", () => {
    expect(foldQuery("ﾌﾞﾗﾝﾄﾞ")).toBe(foldQuery("ぶらんど"));
    expect(foldQuery("BRAND b")).toBe("brandb");
  });
  it("finds brands across the floors of the chosen store only", () => {
    expect(findTenants(stores[0]!, "brand b").map((h) => [h.level, h.index])).toEqual([["1F", 1], ["3F", 0]]);
    expect(findTenants(stores[0]!, "")).toEqual([]);
  });
});

describe("directory zones, paid badge and coverage", () => {
  const tenants = [
    { ja: "ゾーン店", en: "Zone Shop", zone: "2番地" },
    { ja: "改札内店", en: "Gate Shop", zone: "MAP｜1", paid: true },
    { ja: "番号店", en: "Number Shop", zone: "12" },
  ];
  const zoned: AtlasStore[] = [{
    id: "store-z", poiId: "poi:z", name: { ja: "百貨店Z", en: "Store Z" }, exitPoiId: null,
    floors: [
      { ...floor("1F", 0, tenants), coverage: "partial", source: "https://example.com/1f", read: "2026-12-01" },
      { ...floor("2F", 4, [{ ja: "二階店", en: "Two" }]), coverage: "unknown", source: "http://example.com/insecure" },
      {
        ...floor("3F", 8, [{ ja: "三階店", en: "Three" }]), coverage: "complete",
        refs: [{ label: { ja: "A館", en: "Annex A" }, source: "https://example.com/a" }, { label: { ja: "B館", en: "Annex B" }, source: "https://example.com/b" }],
      } as AtlasFloor,
    ],
  }];

  it("searches zones", () => {
    expect(findTenants(zoned[0]!, "2番地").map((h) => h.tenant.en)).toEqual(["Zone Shop"]);
    expect(findTenants(zoned[0]!, "map 1").map((h) => h.tenant.en)).toEqual(["Gate Shop"]);
  });

  it("shows zone tokens and the paid badge in the list and in hits, in both languages", () => {
    panel.setStores(zoned);
    const zones = [...panel.el.querySelectorAll(".atlas-tenant .atlas-zone")].map((z) => z.textContent);
    expect(zones).toEqual(["2番地", "MAP｜1", "案内番号 12"]);
    expect(panel.el.querySelectorAll(".atlas-tenant .atlas-paid")).toHaveLength(1);
    expect(panel.el.querySelector(".atlas-paid")?.textContent).toBe("改札内");
    panel.setLang("en");
    expect(panel.el.querySelector(".atlas-paid")?.textContent).toBe("Inside gates");
    expect(panel.el.querySelectorAll(".atlas-zone")[2]?.textContent).toBe("Dir. no. 12");
    const find = panel.el.querySelector<HTMLInputElement>(".atlas-find")!;
    find.value = "gate shop";
    find.dispatchEvent(new Event("input"));
    const hit = panel.el.querySelector(".atlas-hit")!;
    expect(hit.querySelector(".atlas-paid")?.textContent).toBe("Inside gates");
    expect(hit.querySelector(".atlas-zone")?.textContent).toBe("MAP｜1");
  });

  it("notes partial and unknown coverage but not complete", () => {
    panel.setStores(zoned);
    expect(panel.el.querySelector(".atlas-coverage")?.textContent).toContain("一部のみ");
    panel.el.querySelector<HTMLButtonElement>('.atlas-chip[data-level="2F"]')!.click();
    expect(panel.el.querySelector(".atlas-coverage")?.textContent).toContain("不明");
    panel.setLang("en");
    expect(panel.el.querySelector(".atlas-coverage")?.textContent).toContain("unknown");
    panel.el.querySelector<HTMLButtonElement>('.atlas-chip[data-level="3F"]')!.click();
    expect(panel.el.querySelector(".atlas-coverage")).toBeNull();
  });

  it("links each level's own https source with its retrieved date, never an insecure one", () => {
    panel.setStores(zoned);
    const row = panel.el.querySelector(".atlas-body .atlas-source")!;
    const a = row.querySelector<HTMLAnchorElement>("a")!;
    expect(a.href).toBe("https://example.com/1f");
    expect(a.target).toBe("_blank");
    expect(a.rel).toBe("noopener noreferrer");
    expect(row.textContent).toContain("取得 2026-12-01");
    panel.el.querySelector<HTMLButtonElement>('.atlas-chip[data-level="2F"]')!.click();
    expect(panel.el.querySelector(".atlas-source")).toBeNull();
    panel.setLang("en");
    panel.el.querySelector<HTMLButtonElement>('.atlas-chip[data-level="3F"]')!.click();
    const links = [...panel.el.querySelectorAll<HTMLAnchorElement>(".atlas-source a")];
    expect(links.map((l) => [l.href, l.textContent])).toEqual([["https://example.com/a", "Source: Annex A"], ["https://example.com/b", "Source: Annex B"]]);
  });
});

describe("published floors without a 3D plate", () => {
  const store: AtlasStore = {
    ...stores[0]!,
    floors: [stores[0]!.floors[2]!],
    directoryFloors: [
      { level: "1F", label: { ja: "食品", en: "Food" }, tenants: [{ ja: "駅弁", en: "Bento", paid: true, zone: "A1" }],
        coverage: "partial", source: "https://example.com/guide", read: "2026-12-01" },
      stores[0]!.floors[2]!,
    ],
  };
  const button = (sel: string) => panel.el.querySelector<HTMLButtonElement>(sel)!;
  it("opens the modeled floor, identifies directory tabs and restores 3D after keyboard selection", () => {
    opts.onDirectoryOnly = vi.fn();
    opts.onCloseUp = vi.fn();
    panel.setStores([store]);
    expect(opts.onSelect).toHaveBeenCalledWith("store-a", "2F");
    button(".atlas-zoom").click();
    const active = button(".atlas-chip.active");
    active.focus();
    active.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    const first = button(".atlas-chip");
    expect(document.activeElement).toBe(first);
    expect(first.getAttribute("aria-label")).toContain("フロアガイドのみ");
    first.click();
    expect(panel.directoryOnly).toBe(true);
    expect(panel.closeUp).toBe(false);
    expect(opts.onDirectoryOnly).toHaveBeenCalledWith("store-a");
    expect(panel.el.querySelector(".atlas-actions .atlas-directory-only")?.textContent).toBe("フロアガイドのみ");
    for (const sel of [".atlas-inside", ".atlas-zoom"]) {
      expect(button(sel).disabled).toBe(true);
      button(sel).click();
    }
    expect(opts.onInside).not.toHaveBeenCalled();
    expect(opts.onCloseUp).toHaveBeenCalledTimes(1);
    expect(opts.onSelect).toHaveBeenCalledTimes(1);
    button(".atlas-access").click();
    expect(opts.onAccess).toHaveBeenCalledWith("store-a");
    panel.closeAccess();
    expect(panel.directoryOnly).toBe(true);
    button('.atlas-chip[data-level="2F"]').click();
    expect(panel.directoryOnly).toBe(false);
    expect(button(".atlas-zoom").disabled).toBe(false);
    button(".atlas-inside").click();
    expect(opts.onInside).toHaveBeenCalledWith("store-a", "2F");
    expect(opts.onSelect).toHaveBeenCalledTimes(2);
  });

  it("selects a listing with its own source and restrictions and routes only to the verified exit", () => {
    opts.onDirectoryOnly = vi.fn();
    panel.setStores([store]);
    panel.setLang("en");
    const find = panel.el.querySelector<HTMLInputElement>(".atlas-find")!;
    find.value = "bento";
    find.dispatchEvent(new Event("input"));
    const hit = button(".atlas-hit");
    expect(hit.textContent).toContain("Directory only");
    hit.click();
    expect(panel.selection).toEqual({ storeId: "store-a", level: "1F" });
    expect(document.activeElement).toBe(button(".atlas-chip.active"));
    expect(panel.el.querySelector(".atlas-tenant.is-hit .atlas-paid")?.textContent).toBe("Inside gates");
    expect(panel.el.querySelector(".atlas-zone")?.textContent).toBe("A1");
    expect(panel.el.querySelector(".atlas-coverage")?.textContent).toContain("partial");
    expect(panel.el.querySelector(".atlas-source-link")?.getAttribute("href")).toBe("https://example.com/guide");
    expect(panel.el.querySelector(".atlas-disclosure")?.textContent).toContain("station exit");
    expect(opts.onSelect).toHaveBeenCalledTimes(1);
    expect(opts.onDirectoryOnly).toHaveBeenCalledTimes(1);
    expect(opts.onRoute).not.toHaveBeenCalled();
    button(".atlas-route").click();
    expect(opts.onRoute).toHaveBeenCalledWith("poi:exit:9");
  });
  it("keeps the annex search hit, keyboard focus and 3D controls separate from the main B1", () => {
    const main = {
      ...floor("B1", -5, []), source: "https://example.com/main", coverage: "complete" as const,
      tenants: [{ ja: "本館書店", en: "Main Books", paid: true }],
    };
    const shops: AtlasStore = {
      ...store, floors: [main],
      directoryFloors: [
        { level: main.level, label: main.label, source: main.source, tenants: main.tenants, coverage: main.coverage },
        { level: "B1", label: { ja: "別館 書店", en: "Annex bookstore" }, source: "https://example.com/annex",
          coverage: "partial", tenants: [{ ja: "別館書店", en: "Side Books" }] },
      ],
    };
    opts.onDirectoryOnly = vi.fn();
    opts.onCloseUp = vi.fn();
    panel.setStores([shops]);
    button(".atlas-zoom").click();
    const find = panel.el.querySelector<HTMLInputElement>(".atlas-find")!;
    find.value = "books";
    find.dispatchEvent(new Event("input"));
    const hits = [...panel.el.querySelectorAll<HTMLButtonElement>(".atlas-hit")];
    expect(hits.map((hit) => hit.querySelector(".atlas-hit-level")?.textContent)).toEqual(["B1", "別館 B1"]);
    expect(hits[0]!.querySelector(".atlas-paid")).not.toBeNull();
    expect(hits[0]!.querySelector(".atlas-directory-only")).toBeNull();
    expect(hits[1]!.querySelector(".atlas-directory-only")).not.toBeNull();
    hits[1]!.click();
    expect(panel.selection).toEqual({ storeId: "store-a", level: "B1" });
    expect(panel.directoryOnly).toBe(true);
    expect(panel.closeUp).toBe(false);
    expect(panel.el.querySelectorAll('.atlas-chip[aria-pressed="true"]')).toHaveLength(1);
    expect(document.activeElement).toBe(button('.atlas-chip[data-row="1"]'));
    expect(panel.el.querySelector(".atlas-tenant.is-hit")?.textContent).toContain("別館書店");
    expect(panel.el.querySelector(".atlas-paid")).toBeNull();
    expect(panel.el.querySelector(".atlas-coverage")?.textContent).toContain("一部のみ");
    expect(panel.el.querySelector(".atlas-source-link")?.getAttribute("href")).toBe("https://example.com/annex");
    panel.setLang("en");
    expect(document.activeElement).toBe(button(".atlas-chip.active"));
    expect(button(".atlas-chip.active").textContent).toBe("Annex B1");
    for (const sel of [".atlas-inside", ".atlas-zoom"]) button(sel).click();
    expect(opts.onSelect).toHaveBeenCalledTimes(1);
    expect(opts.onInside).not.toHaveBeenCalled();
    expect(opts.onCloseUp).toHaveBeenCalledTimes(1);
    const move = (key: string) => {
      button(".atlas-chip.active").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      (document.activeElement as HTMLButtonElement).click();
    };
    move("ArrowLeft");
    expect(panel.directoryOnly).toBe(false);
    expect(panel.el.querySelector(".atlas-paid")?.textContent).toBe("Inside gates");
    expect(panel.el.querySelector(".atlas-tenant.is-hit")).toBeNull();
    expect(panel.el.querySelector(".atlas-source-link")?.getAttribute("href")).toBe("https://example.com/main");
    expect(button(".atlas-zoom").disabled).toBe(false);
    move("ArrowRight");
    expect(panel.directoryOnly).toBe(true);
    expect(document.activeElement).toBe(button('.atlas-chip[data-row="1"]'));
    expect(opts.onDirectoryOnly).toHaveBeenCalledTimes(2);
    expect(opts.onSelect).toHaveBeenCalledTimes(2);
  });

});

describe("annex rows keep the main building's access to itself", () => {
  // Fixture shaped like Seibu: a modeled main 1F, a main directory-only B1 and an annex 1F row. Names are not shipped data.
  const main1F = floor("1F", 0, [{ ja: "ブランドエー", en: "Brand A" }]);
  const shop = (exitPoiId: string | null): AtlasStore => ({
    id: "store-s", poiId: "poi:s", name: { ja: "百貨店S", en: "Store S" }, exitPoiId, floors: [main1F],
    directoryFloors: [
      { level: "B1", label: { ja: "食品", en: "Food" }, tenants: [{ ja: "駅弁", en: "Bento" }] }, main1F,
      { level: "1F", label: { ja: "別館 雑貨", en: "Annex goods" }, tenants: [{ ja: "別館雑貨", en: "Annex Goods" }] },
    ],
  });
  const q = <T extends HTMLElement>(sel: string) => panel.el.querySelector<T>(sel)!;
  const move = (key: string) => {
    const chip = q<HTMLButtonElement>(".atlas-chip.active");
    chip.focus();
    chip.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    (document.activeElement as HTMLButtonElement).click();
  };
  const offered = () => [q(".atlas-access").hidden, q<HTMLButtonElement>(".atlas-access").disabled, q(".atlas-route").hidden, q(".atlas-exit-note").hidden];

  it("hides the entrance and exit actions on an annex row, says why in JA/EN, and restores them on the main rows", () => {
    opts.onDirectoryOnly = vi.fn();
    panel.setStores([shop("poi:exit:9")]);
    expect(offered()).toEqual([false, false, false, true]);
    move("ArrowRight");
    expect(panel.directoryOnly).toBe(true);
    expect(offered()).toEqual([true, true, true, false]);
    expect(q(".atlas-exit-note").textContent).toBe("別館の入口位置は未確認のため、入口・ルートは表示していません。");
    expect(q(".atlas-live").textContent).toContain("別館の入口位置は未確認");
    expect(panel.el.querySelector(".atlas-actions .atlas-directory-only")).not.toBeNull();
    q<HTMLButtonElement>(".atlas-access").click();
    q<HTMLButtonElement>(".atlas-route").click();
    expect(opts.onAccess).not.toHaveBeenCalled();
    expect(opts.onRoute).not.toHaveBeenCalled();
    expect(panel.accessOpen).toBe(false);
    expect(opts.onDirectoryOnly).toHaveBeenCalledWith("store-s");
    panel.setLang("en");
    expect(q(".atlas-exit-note").textContent).toBe("Annex entrance locations are unverified, so no entrances or route are shown.");
    expect(document.activeElement).toBe(q(".atlas-chip.active"));
    move("ArrowLeft");
    expect(offered()).toEqual([false, false, false, true]);
    move("ArrowLeft");
    // The main building's own directory-only row keeps its entrances and exit route.
    expect(panel.directoryOnly).toBe(true);
    expect(offered()).toEqual([false, false, false, true]);
    q<HTMLButtonElement>(".atlas-route").click();
    expect(opts.onRoute).toHaveBeenCalledWith("poi:exit:9");
    q<HTMLButtonElement>(".atlas-access").click();
    expect(opts.onAccess).toHaveBeenCalledWith("store-s");
  });

  it("drops a late entrance answer and the gate on an annex row, and offers the gate again after a reload", () => {
    const gate = { name: { ja: "JR 南改札", en: "JR South Gate" }, source: "https://example.com/official", advice: { ja: "南改札から。", en: "From the South Gate." } };
    opts.gate = vi.fn(() => gate);
    opts.onGate = vi.fn<(storeId: string) => void>();
    panel.setStores([shop(null)]);
    expect(q(".atlas-exit-note").textContent).toContain("JR 南改札");
    q<HTMLButtonElement>(".atlas-access").click();
    expect(opts.onAccess).toHaveBeenCalledTimes(1);
    q(".atlas-access-card").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    move("ArrowRight");
    panel.setAccess({ doors: [{ level: "1F", name: { ja: "本館入口", en: "Main door" } }] });
    expect(panel.accessOpen).toBe(false);
    expect(q(".atlas-access-card").hidden).toBe(true);
    expect(panel.el.querySelector(".atlas-door, .atlas-gate-route")).toBeNull();
    expect(q(".atlas-exit-note").textContent).toContain("別館の入口位置は未確認");
    expect(q(".atlas-exit-note").textContent).not.toContain("南改札");
    expect(opts.onGate).not.toHaveBeenCalled();
    panel.setStores([shop(null)]);
    expect(offered()).toEqual([false, false, true, false]);
    expect(q(".atlas-exit-note").textContent).toContain("JR 南改札");
  });
});

describe("StoreAtlasPanel", () => {
  it("loads, then selects the first store at 1F with an active chip", () => {
    expect(panel.el.dataset.state).toBe("loading");
    panel.setStores(stores);
    expect(panel.el.dataset.state).toBe("ready");
    expect(opts.onSelect).toHaveBeenLastCalledWith("store-a", "1F");
    const chips = [...panel.el.querySelectorAll<HTMLButtonElement>(".atlas-chip[data-level]")];
    expect(chips.map((c) => c.dataset.level)).toEqual(["B1", "1F", "2F", "3F"]);
    expect(chips.find((c) => c.classList.contains("active"))?.dataset.level).toBe("1F");
    expect(panel.el.querySelectorAll(".atlas-tenant")).toHaveLength(2);
  });

  it("says a floor has no listings instead of inventing any", () => {
    panel.setStores(stores);
    panel.el.querySelector<HTMLButtonElement>('.atlas-chip[data-level="2F"]')!.click();
    expect(opts.onSelect).toHaveBeenLastCalledWith("store-a", "2F");
    expect(panel.el.querySelectorAll(".atlas-tenant")).toHaveLength(0);
    expect(panel.el.querySelector(".atlas-none")?.textContent).toContain("掲載テナント情報はありません");
  });

  it("opens a cross-store match once, without showing another floor or routing", () => {
    const hit = findTenants(stores[0]!, "brand b men")[0]!;
    panel.setStores(stores, "store-a", hit);
    expect(opts.onSelect).toHaveBeenCalledExactlyOnceWith("store-a", "3F");
    expect(panel.el.querySelector(".atlas-tenant.is-hit")?.textContent).toContain("ブランドビー 紳士");
    expect(opts.onRoute).not.toHaveBeenCalled();
    for (const stale of [{ source: "different" }, { index: 1 }, { tenant: { ...hit.tenant, paid: true } },
      { storeId: "store-b" }, { level: "1F" }]) {
      panel.setStores(stores, "store-a", { ...hit, ...stale });
      expect(panel.selection).toEqual({ storeId: "store-a", level: "1F" });
      expect(panel.el.querySelector(".atlas-tenant.is-hit")).toBeNull();
    }
  });

  it("a search result selects its floor and marks the tenant, never routing", () => {
    panel.setStores(stores);
    const find = panel.el.querySelector<HTMLInputElement>(".atlas-find")!;
    find.value = "brand b men";
    find.dispatchEvent(new Event("input"));
    const hits = panel.el.querySelectorAll<HTMLButtonElement>(".atlas-hit");
    expect(hits).toHaveLength(1);
    hits[0]!.click();
    expect(opts.onSelect).toHaveBeenLastCalledWith("store-a", "3F");
    expect(panel.el.querySelector(".atlas-tenant.is-hit")?.textContent).toContain("ブランドビー 紳士");
    expect(opts.onRoute).not.toHaveBeenCalled();
  });

  it("offers the route only to the store's real exit and names it", () => {
    panel.setStores(stores);
    const route = panel.el.querySelector<HTMLButtonElement>(".atlas-route")!;
    expect(route.hidden).toBe(false);
    expect(route.textContent).toContain("出口9");
    const note = panel.el.querySelector<HTMLElement>(".atlas-disclosure")!;
    expect(note.textContent).not.toContain("出口9");
    expect(note.textContent).toContain("おおよそ");
    expect(note.textContent).toContain("駅出口まで");
    expect(panel.el.querySelector<HTMLElement>(".atlas-exit-note")!.hidden).toBe(true);
    route.click();
    expect(opts.onRoute).toHaveBeenCalledWith("poi:exit:9");
    const select = panel.el.querySelector<HTMLSelectElement>("select.atlas-store")!;
    select.value = "store-b";
    select.dispatchEvent(new Event("change"));
    expect(opts.onSelect).toHaveBeenLastCalledWith("store-b", "2F");
    expect(route.hidden).toBe(true);
    expect(panel.el.querySelector(".atlas-exit-note")?.textContent).toContain("ルートは出していません");
  });

  it("switches language and closes on Escape", () => {
    panel.setStores(stores);
    panel.setLang("en");
    expect(panel.el.querySelector(".atlas-route")?.textContent).toBe("Route to Exit 9");
    expect(panel.el.querySelector(".atlas-disclosure")?.textContent).toContain("approximate");
    expect(panel.el.querySelector(".atlas-disclosure")?.textContent).not.toContain("Exit 9");
    expect(panel.el.querySelector(".atlas-disclosure")?.textContent).toContain("station exit, not the store");
    panel.el.querySelector<HTMLElement>(".atlas-close")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(opts.onClose).toHaveBeenCalledTimes(1);
  });

  it("shows a retry after a failure and an empty note without stores", () => {
    panel.setError();
    panel.el.querySelector<HTMLButtonElement>(".atlas-retry")!.click();
    expect(opts.onRetry).toHaveBeenCalled();
    panel.setStores([]);
    expect(panel.el.dataset.state).toBe("empty");
    expect(panel.el.querySelector<HTMLElement>(".atlas-route")!.hidden).toBe(true);
  });
});

describe("floor actions and the entrance card", () => {
  const q = <T extends HTMLElement>(sel: string) => panel.el.querySelector<T>(sel)!;
  const doors = {
    doors: [
      { level: "1F", name: { ja: "正面入口", en: "Main door" }, source: "https://example.com/access", checked: "2026-12-10" },
      { level: "B1", name: { ja: "地下入口", en: "Basement door" } },
    ],
    advice: { ja: "地下道から入れます。", en: "Enter from the underpass." },
    source: "https://example.com/store",
  };

  it("looks inside the selected floor, then the next one chosen", () => {
    panel.setStores(stores);
    q<HTMLButtonElement>(".atlas-inside").click();
    expect(opts.onInside).toHaveBeenLastCalledWith("store-a", "1F");
    q<HTMLButtonElement>('.atlas-chip[data-level="3F"]').click();
    expect(q(".atlas-inside").getAttribute("aria-label")).toContain("3F");
    q<HTMLButtonElement>(".atlas-inside").click();
    expect(opts.onInside).toHaveBeenLastCalledWith("store-a", "3F");
    expect(opts.onRoute).not.toHaveBeenCalled();
  });

  it("opens in the list's place, shows sourced doors, switches door and returns to the same floor", () => {
    panel.setStores(stores);
    q<HTMLButtonElement>('.atlas-chip[data-level="3F"]').click();
    q<HTMLButtonElement>(".atlas-access").click();
    expect(opts.onAccess).toHaveBeenCalledWith("store-a");
    expect(q(".atlas-body").hidden).toBe(true);
    expect(q(".atlas-access-card").hidden).toBe(false);
    expect(document.activeElement).toBe(q(".atlas-access-close"));
    expect(q(".atlas-access-status").textContent).toContain("読み込み中");
    panel.setAccess(doors);
    const buttons = [...panel.el.querySelectorAll<HTMLButtonElement>(".atlas-door")];
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    expect(q(".atlas-access-advice").textContent).toBe("地下道から入れます。");
    expect(q<HTMLAnchorElement>(".atlas-access-source").href).toBe("https://example.com/access");
    expect(q(".atlas-access-card").textContent).toContain("確認 2026-12-10");
    expect(q(".atlas-access-legend").textContent).toContain("出口9");
    expect(q(".atlas-access-legend").textContent).toContain("参考の図示");
    buttons[1]!.focus();
    buttons[1]!.click();
    expect(opts.onDoor).toHaveBeenCalledWith(1);
    expect(q('.atlas-door[aria-pressed="true"]').dataset.index).toBe("1");
    expect(document.activeElement).toBe(q('.atlas-door[data-index="1"]'));
    // A door without its own source falls back to the store's, and shows no checked date.
    expect(q<HTMLAnchorElement>(".atlas-access-source").href).toBe("https://example.com/store");
    q(".atlas-access-card").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(opts.onAccessClose).toHaveBeenCalledTimes(1);
    expect(opts.onClose).not.toHaveBeenCalled();
    expect(panel.accessOpen).toBe(false);
    expect(q(".atlas-access-card").hidden).toBe(true);
    expect(panel.selection).toEqual({ storeId: "store-a", level: "3F" });
    expect(document.activeElement).toBe(q(".atlas-access"));
  });

  it("offers the approach fit only for door 0 with a real approach, and resets on another door", () => {
    const onApproach = vi.fn<(full: boolean) => void>();
    (opts as unknown as { onApproach: typeof onApproach }).onApproach = onApproach;
    panel.setStores(stores);
    q<HTMLButtonElement>(".atlas-access").click();
    panel.setAccess(doors);
    expect(panel.el.querySelector(".atlas-show-approach")).toBeNull();
    panel.setAccess({ ...doors, approach: [[0, 0, 0], [5, 0, 5]] });
    q<HTMLButtonElement>(".atlas-show-approach").click();
    expect(onApproach).toHaveBeenLastCalledWith(true);
    expect(q(".atlas-show-approach").textContent).toBe("入口に戻る");
    expect(q(".atlas-access-card").textContent).toContain("目安");
    q<HTMLButtonElement>('.atlas-door[data-index="1"]').click();
    expect(panel.el.querySelector(".atlas-show-approach")).toBeNull();
    q<HTMLButtonElement>('.atlas-door[data-index="0"]').click();
    expect(q(".atlas-show-approach").textContent).toBe("出口からの全景");
  });

  it("says when there are no details, retries after a failure and can reopen", () => {
    panel.setStores(stores);
    q<HTMLButtonElement>(".atlas-access").click();
    panel.setAccess("error");
    expect(q(".atlas-access-status").textContent).toContain("読み込めませんでした");
    q<HTMLButtonElement>(".atlas-access-card .atlas-retry").click();
    expect(opts.onAccess).toHaveBeenCalledTimes(2);
    panel.setAccess(null);
    expect(q(".atlas-access-status").textContent).toContain("入口情報はまだありません");
    expect(panel.el.querySelector(".atlas-door")).toBeNull();
    q<HTMLButtonElement>(".atlas-access-close").click();
    expect(opts.onAccessClose).toHaveBeenCalledTimes(1);
    q<HTMLButtonElement>(".atlas-access").click();
    panel.setAccess({ doors: [doors.doors[1]!] });
    expect(panel.el.querySelector("button.atlas-door")).toBeNull();
    // The only door is shown as a non-interactive .atlas-door, not a choice.
    expect(q(".atlas-door.atlas-door-one").tagName).toBe("P");
    expect(q(".atlas-door-one").textContent).toContain("地下入口");
    expect(panel.el.querySelector(".atlas-access-source")).toBeNull();
    // An answer after the card closed is dropped.
    q<HTMLButtonElement>(".atlas-access-close").click();
    panel.setAccess(doors);
    expect(q(".atlas-access-card").hidden).toBe(true);
  });

  it("names the exit-only route and the illustrative parts for a store without a mapped exit, in English", () => {
    panel.setStores(stores);
    const select = q<HTMLSelectElement>("select.atlas-store");
    select.value = "store-b";
    select.dispatchEvent(new Event("change"));
    panel.setLang("en");
    q<HTMLButtonElement>(".atlas-access").click();
    panel.setAccess(doors);
    expect(q(".atlas-access-title").textContent).toBe("Store B entrances");
    expect(q(".atlas-access-legend").textContent).toContain("no station route");
    expect(q(".atlas-access-legend").textContent).toContain("illustrative");
    expect(q(".atlas-access-advice").textContent).toBe("Enter from the underpass.");
  });
});

describe("official gate action in the entrance card", () => {
  const q = <T extends HTMLElement>(sel: string) => panel.el.querySelector<T>(sel)!;
  const all = (sel: string) => [...panel.el.querySelectorAll<HTMLElement>(sel)];
  // Fixture gate as the shell's resolver would answer for store-b only (an unmapped store); not shipped data.
  const gate = { name: { ja: "JR 南改札", en: "JR South Gate" }, source: "https://example.com/official", advice: { ja: "南改札を出て右へ。", en: "Turn right after the South Gate." } };
  let live: boolean;
  const withGate = () => {
    live = true;
    opts.gate = vi.fn((id: string) => (live && id === "store-b" ? gate : null));
    opts.onGate = vi.fn<(storeId: string) => void>();
    panel.el.remove();
    panel = new StoreAtlasPanel(opts);
    document.body.append(panel.el);
    panel.setStores(stores);
    const select = q<HTMLSelectElement>("select.atlas-store");
    select.value = "store-b";
    select.dispatchEvent(new Event("change"));
  };

  it("shows Esola's Exit 5 line in the footer and the entrance card, beside the gate (#2361)", async () => {
    const esola = (await loadStoreAtlas("ikebukuro", parseStationFiles(manifest, graph, pois).bundle!)).find((s) => s.id === "esola-ikebukuro")!;
    withGate();
    opts.gate = () => gate;
    opts.exitName = (id, lang) => (id === "exit-5" ? (lang === "ja" ? "5番出口" : "Exit 5") : null);
    panel.setStores([esola]);
    const line = "出口は5番出口です。この出口は経路データにつながっていないため、出口までの経路はありません。";
    expect(q(".atlas-route").hidden).toBe(true);
    expect(q(".atlas-exit-note").textContent).toBe(`${line}「入口を確認」からJR 南改札までのルート（改札まで）を選べます。`);
    q<HTMLButtonElement>(".atlas-access").click();
    panel.setAccess({ doors: [] });
    expect(all(".atlas-access-legend li").map((li) => li.textContent)).toContain(line);
  });

  it("offers a gate-only action for an unmapped store, says so in JA/EN, and hands over only the store id", () => {
    withGate();
    // The exit-only action stays hidden; the footer points to the gate option instead of saying there is no route.
    expect(q(".atlas-route").hidden).toBe(true);
    expect(q(".atlas-exit-note").textContent).toContain("JR 南改札までのルート（改札まで）");
    expect(q(".atlas-exit-note").textContent).not.toContain("ルートは出していません");
    q<HTMLButtonElement>(".atlas-access").click();
    panel.setAccess(null);
    const go = q<HTMLButtonElement>(".atlas-gate-route");
    expect(go.textContent).toBe("JR 南改札まで");
    expect(go.getAttribute("aria-label")).toContain("改札まで");
    expect(q(".atlas-gate-note").textContent).toContain("店舗・店内へは案内しません");
    // The gate action sits right under the title; the footer's repeated notes are hidden in the entrance view.
    expect(q(".atlas-access-title").nextElementSibling?.classList.contains("atlas-gate")).toBe(true);
    expect(q(".atlas-disclosure").hidden).toBe(true);
    expect(q(".atlas-exit-note").hidden).toBe(true);
    // No official advice in the card: the helper's advice and its source are shown.
    expect(q(".atlas-gate-advice").textContent).toBe("南改札を出て右へ。");
    expect(all(".atlas-access-source").map((a) => a.getAttribute("href"))).toEqual(["https://example.com/official"]);
    const legend = q(".atlas-access-legend").textContent!;
    expect(legend).toContain("改札までのルート");
    expect(legend).not.toContain("駅構内のルートはありません");
    go.click();
    expect(opts.onGate).toHaveBeenCalledWith("store-b");
    expect(opts.onRoute).not.toHaveBeenCalled();

    panel.setLang("en");
    expect(q(".atlas-gate-route").textContent).toBe("To JR South Gate (gate only)");
    expect(q(".atlas-access-legend").textContent).toContain("gate only");
    expect(q(".atlas-access-legend").textContent).not.toContain("no station route");
  });

  it("does not repeat the official advice, links both differing sources, and drops a gate that stops validating", () => {
    withGate();
    q<HTMLButtonElement>(".atlas-access").click();
    panel.setAccess({
      doors: [{ level: "1F", name: { ja: "1F 入口", en: "1F entrance" }, source: "https://example.com/floor.pdf", checked: "2026-11-25 JST" }],
      advice: { ja: "公式案内：南改札から。", en: "Official access: from the South Gate." }, source: "https://example.com/official",
    });
    expect(all(".atlas-access-advice").map((p) => p.textContent)).toEqual(["公式案内：南改札から。"]);
    expect(all(".atlas-access-source").map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
      ["https://example.com/floor.pdf", "出典：入口・フロア案内"], ["https://example.com/official", "出典：公式アクセス"]]);
    expect(q(".atlas-access-card").textContent).toContain("確認 2026-11-25 JST");
    // A door named with its level shows the level once.
    expect(q(".atlas-door-one").textContent).toBe("1F 入口");
    expect(q(".atlas-gate-route")).not.toBeNull();
    // The shell no longer validates the gate (stale data): a click hands nothing over and a re-render removes it.
    live = false;
    q<HTMLButtonElement>(".atlas-gate-route").click();
    expect(opts.onGate).not.toHaveBeenCalled();
    panel.setLang("en");
    expect(panel.el.querySelector(".atlas-gate-route")).toBeNull();
    expect(q(".atlas-access-legend").textContent).toContain("no station route");
  });

  it("shows no gate action for a store the resolver does not name", () => {
    withGate();
    const select = q<HTMLSelectElement>("select.atlas-store");
    select.value = "store-a";
    select.dispatchEvent(new Event("change"));
    q<HTMLButtonElement>(".atlas-access").click();
    panel.setAccess(null);
    expect(panel.el.querySelector(".atlas-gate-route")).toBeNull();
    expect(q(".atlas-access-legend").textContent).toContain("出口9");
  });
});

describe("choosing among several official gates", () => {
  const q = <T extends HTMLElement>(sel: string) => panel.el.querySelector<T>(sel)!;
  // Fixture gates for store-b only (an unmapped store); ids and names are not shipped data.
  const opt = (poiId: string, ja: string, en: string) => ({ poiId, name: { ja, en }, source: `https://example.com/${poiId}`, advice: { ja: `${ja}から。`, en: `From the ${en}.` } });
  const north = opt("poi:gate:n", "北改札", "North Gate"), south = opt("poi:gate:s", "南改札", "South Gate");
  let list: ReturnType<typeof opt>[];
  let onGate: Mock<(storeId: string, poiId?: string) => void>;
  const open = (pick = true) => {
    list = [north, south];
    onGate = vi.fn();
    opts.gate = vi.fn((id: string) => (id === "store-b" ? north : null));
    opts.gateOptions = vi.fn((id: string) => (id === "store-b" ? list : []));
    opts.onGate = onGate;
    panel.el.remove();
    panel = new StoreAtlasPanel(opts);
    document.body.append(panel.el);
    panel.setStores(stores);
    const select = q<HTMLSelectElement>("select.atlas-store");
    select.value = "store-b";
    select.dispatchEvent(new Event("change"));
    if (pick) q<HTMLButtonElement>(".atlas-access").click();
  };
  const choose = (poiId: string) => {
    const pick = q<HTMLSelectElement>(".atlas-gate-pick");
    pick.value = poiId;
    pick.dispatchEvent(new Event("change"));
  };

  it("offers a labelled select above the one button, plans only on click and passes the chosen gate id", () => {
    open(false);
    expect(q(".atlas-exit-note").textContent).toContain("改札（2か所）");
    q<HTMLButtonElement>(".atlas-access").click();
    const box = q(".atlas-gate");
    expect(box.firstElementChild?.classList.contains("atlas-gate-pick-row")).toBe(true);
    expect(box.querySelector(".atlas-gate-pick-row + .atlas-gate-route")).not.toBeNull();
    expect(q<HTMLLabelElement>(".atlas-gate-pick-label").htmlFor).toBe(q(".atlas-gate-pick").id);
    expect([...q<HTMLSelectElement>(".atlas-gate-pick").options].map((o) => o.textContent)).toEqual(["北改札", "南改札"]);
    expect(q(".atlas-gate-route").textContent).toBe("北改札まで");
    q<HTMLSelectElement>(".atlas-gate-pick").focus();
    choose("poi:gate:s");
    expect(onGate).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(q(".atlas-gate-pick"));
    expect(q<HTMLSelectElement>(".atlas-gate-pick").value).toBe("poi:gate:s");
    expect(q(".atlas-gate-route").textContent).toBe("南改札まで");
    expect(q(".atlas-gate-note").textContent).toContain("南改札までの駅構内ルート");
    panel.setAccess(null);
    expect(q(".atlas-gate-advice").textContent).toBe("南改札から。");
    expect(q(".atlas-access-legend").textContent).toContain("「南改札まで」");
    panel.setLang("en");
    expect(q(".atlas-gate-pick-label").textContent).toBe("Choose a gate");
    expect(q(".atlas-gate-route").textContent).toBe("To South Gate (gate only)");
    q<HTMLButtonElement>(".atlas-gate-route").click();
    expect(onGate).toHaveBeenCalledExactlyOnceWith("store-b", "poi:gate:s");
    expect(opts.onRoute).not.toHaveBeenCalled();
  });

  it("keeps the pick from loading to ready only, and clears it when the card closes or the store changes", () => {
    open();
    choose("poi:gate:s");
    panel.setAccess(null);
    expect(q<HTMLSelectElement>(".atlas-gate-pick").value).toBe("poi:gate:s");
    panel.setAccess(null);
    expect(q<HTMLSelectElement>(".atlas-gate-pick").value).toBe("poi:gate:n");
    choose("poi:gate:s");
    q<HTMLButtonElement>(".atlas-access-close").click();
    q<HTMLButtonElement>(".atlas-access").click();
    expect(q<HTMLSelectElement>(".atlas-gate-pick").value).toBe("poi:gate:n");
    choose("poi:gate:s");
    panel.setStores(stores);
    const select = q<HTMLSelectElement>("select.atlas-store");
    select.value = "store-b";
    select.dispatchEvent(new Event("change"));
    q<HTMLButtonElement>(".atlas-access").click();
    expect(q<HTMLSelectElement>(".atlas-gate-pick").value).toBe("poi:gate:n");
  });

  it("never routes a detached button or a gate the options no longer resolve to", () => {
    open();
    const first = q<HTMLButtonElement>(".atlas-gate-route");
    // Reordered options without a re-render: the button still names North, the default is now South.
    list = [south, north];
    first.click();
    expect(onGate).not.toHaveBeenCalled();
    choose("poi:gate:s");
    first.click();
    expect(first.isConnected).toBe(false);
    expect(onGate).not.toHaveBeenCalled();
    // The picked gate disappears: the card asks for a new choice instead of falling back to another gate.
    list = [north];
    panel.setLang("en");
    const go = q<HTMLButtonElement>(".atlas-gate-route");
    expect(go.disabled).toBe(true);
    expect(go.textContent).toBe("Choose the gate again");
    expect(q<HTMLSelectElement>(".atlas-gate-pick").value).toBe("");
    go.disabled = false;
    go.click();
    expect(onGate).not.toHaveBeenCalled();
    choose("poi:gate:n");
    q<HTMLButtonElement>(".atlas-gate-route").click();
    expect(onGate).toHaveBeenCalledExactlyOnceWith("store-b", "poi:gate:n");
  });

  it("shows no select for one option but passes its id, and falls back to the single-gate contract on a bad list", () => {
    open(false);
    list = [south];
    q<HTMLButtonElement>(".atlas-access").click();
    expect(panel.el.querySelector(".atlas-gate-pick")).toBeNull();
    q<HTMLButtonElement>(".atlas-gate-route").click();
    expect(onGate).toHaveBeenLastCalledWith("store-b", "poi:gate:s");
    list = [south, { ...north, poiId: "poi:gate:s" }];
    panel.setLang("en");
    expect(panel.el.querySelector(".atlas-gate-pick")).toBeNull();
    expect(q(".atlas-gate-route").textContent).toBe("To North Gate (gate only)");
    q<HTMLButtonElement>(".atlas-gate-route").click();
    expect(onGate).toHaveBeenLastCalledWith("store-b");
    expect(onGate.mock.lastCall).toHaveLength(1);
  });
});

describe("returning from a floor interior", () => {
  const q = <T extends HTMLElement>(sel: string) => panel.el.querySelector<T>(sel)!;
  const search = (text: string) => {
    const find = q<HTMLInputElement>(".atlas-find");
    find.value = text;
    find.dispatchEvent(new Event("input"));
  };

  it("selects the modeled floor through onSelect, clears the search and mark, and keeps close-up, store and focus", () => {
    opts.onCloseUp = vi.fn();
    panel.setStores(stores);
    q<HTMLButtonElement>(".atlas-zoom").click();
    search("brand b");
    q<HTMLButtonElement>('.atlas-hit[data-level="3F"]').click();
    expect(q(".atlas-tenant.is-hit")).not.toBeNull();
    search("brand");
    const close = q<HTMLButtonElement>(".atlas-close");
    close.focus();
    opts.onSelect.mockClear();
    panel.returnFromInterior("store-a", "B1");
    expect(opts.onSelect).toHaveBeenCalledExactlyOnceWith("store-a", "B1");
    expect(panel.selection).toEqual({ storeId: "store-a", level: "B1" });
    expect(panel.closeUp).toBe(true);
    expect(q<HTMLInputElement>(".atlas-find").value).toBe("");
    expect(panel.el.querySelector(".atlas-hits, .atlas-tenant.is-hit")).toBeNull();
    expect(q(".atlas-chip.active").dataset.level).toBe("B1");
    expect(document.activeElement).toBe(close);
    // The same floor again re-frames nothing.
    panel.returnFromInterior("store-a", "B1");
    expect(opts.onSelect).toHaveBeenCalledTimes(1);
  });

  it("ignores another store, an unknown or unmodeled level, an open card and a panel not ready", () => {
    const [b1, f1, f2, f3] = stores[0]!.floors as [AtlasFloor, AtlasFloor, AtlasFloor, AtlasFloor];
    const only: AtlasStore = { ...stores[0]!, floors: [f1, f2, f3], directoryFloors: [b1, f1, { ...f2, label: { ja: "雑貨", en: "Goods" } }, f3] };
    panel.setStores([only, stores[1]!]);
    opts.onSelect.mockClear();
    panel.returnFromInterior("store-b", "2F");
    panel.returnFromInterior("store-a", "9F");
    // B1 has no model; the 2F plate is labelled differently from its directory row (a mismatched model).
    panel.returnFromInterior("store-a", "B1");
    panel.returnFromInterior("store-a", "2F");
    q<HTMLButtonElement>(".atlas-access").click();
    panel.returnFromInterior("store-a", "3F");
    q<HTMLButtonElement>(".atlas-access-close").click();
    panel.setLoading();
    panel.returnFromInterior("store-a", "3F");
    expect(opts.onSelect).not.toHaveBeenCalled();
    expect(panel.selection).toEqual({ storeId: "store-a", level: "1F" });
  });

  it("ignores a return while an annex or directory-only row is selected, and never lands on the annex", () => {
    opts.onDirectoryOnly = vi.fn();
    const main1F = floor("1F", 0, []), main2F = floor("2F", 4, []);
    const shop: AtlasStore = { id: "store-s", poiId: "poi:s", name: { ja: "百貨店S", en: "Store S" }, exitPoiId: null, floors: [main1F, main2F],
      directoryFloors: [{ level: "B1", label: { ja: "食品", en: "Food" }, tenants: [] }, main1F, main2F,
        { level: "2F", label: { ja: "別館 雑貨", en: "Annex goods" }, tenants: [] }] };
    panel.setStores([shop]);
    opts.onSelect.mockClear();
    for (const row of ["3", "0"]) {
      q<HTMLButtonElement>(`.atlas-chip[data-row="${row}"]`).click();
      expect(panel.directoryOnly).toBe(true);
      panel.returnFromInterior("store-s", "1F");
      expect(opts.onSelect).not.toHaveBeenCalled();
    }
    q<HTMLButtonElement>('.atlas-chip[data-row="1"]').click();
    opts.onSelect.mockClear();
    panel.returnFromInterior("store-s", "2F");
    expect(opts.onSelect).toHaveBeenCalledExactlyOnceWith("store-s", "2F");
    expect(q(".atlas-chip.active").dataset.row).toBe("2");
  });
});

describe("floor chip row resize", () => {
  it("re-centres the active chip when the row resizes and disconnects once the panel is gone", () => {
    const observers: { cb: () => void; disconnect: ReturnType<typeof vi.fn> }[] = [];
    vi.stubGlobal("ResizeObserver", class {
      disconnect = vi.fn();
      constructor(public cb: () => void) { observers.push(this); }
      observe() {}
    });
    const raf = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => 0);
    panel.setStores(stores);
    expect(observers).toHaveLength(1);
    const row = panel.el.querySelector<HTMLElement>(".atlas-floors")!;
    row.scrollTo = vi.fn() as unknown as typeof row.scrollTo;
    Object.defineProperty(row, "clientWidth", { value: 200, configurable: true });
    observers[0]!.cb();
    expect(row.scrollTo).toHaveBeenCalledTimes(1);
    observers[0]!.cb();
    expect(row.scrollTo).toHaveBeenCalledTimes(1);
    panel.el.remove();
    observers[0]!.cb();
    expect(observers[0]!.disconnect).toHaveBeenCalled();
    raf.mockRestore();
    vi.unstubAllGlobals();
  });
});
