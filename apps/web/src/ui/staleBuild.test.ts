// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../explorer/explorer.ts", () => ({ Explorer: class {} }));
vi.mock("../registry.ts", () => ({ listStations: vi.fn(), PRIVATE_BUILD: false, StationLoadError: class extends Error {} }));
// What Vite's import helper does in a build when a chunk cannot be loaded: announce it on window, then reject.
vi.mock("./centralPicker.ts", () => {
  const error = new TypeError("Failed to fetch dynamically imported module");
  window.dispatchEvent(Object.assign(new Event("vite:preloadError", { cancelable: true }), { payload: error }));
  throw error;
});
import { App } from "./app.ts";
import { watchStaleBuild } from "./staleBuild.ts";

type Harness = {
  s: { lang: "ja" | "en"; loaded: unknown };
  ui: { toast: HTMLElement };
  stationReady: boolean;
  coldOpen: boolean;
  layout(): void;
  openCentralPicker(button: HTMLButtonElement): Promise<void>;
};

const page = (entry: string) => `<!doctype html><script type="module" crossorigin src="./assets/${entry}.js"></script>`;
const reload = vi.fn();
let served: string;
let answer: () => void;
let stop: () => void;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { answer = () => resolve(new Response(served)); })));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  document.head.innerHTML = '<script type="module" src="./assets/main-A.js"></script>';
  HTMLElement.prototype.showPopover = () => {}; // jsdom has no popovers
  reload.mockClear();
  stop = watchStaleBuild(reload);
});
afterEach(() => { stop(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.head.replaceChildren(); document.body.replaceChildren(); });

async function openMenu(lang: "ja" | "en") {
  const root = document.createElement("div");
  document.body.append(root);
  const app = new App(root) as unknown as Harness;
  app.s.lang = document.documentElement.lang = lang;
  app.layout();
  app.s.loaded = { key: "ikebukuro", bundle: {} };
  app.stationReady = app.coldOpen = true;
  await app.openCentralPicker(document.createElement("button"));
  expect(fetch).toHaveBeenCalledOnce();
  answer(); // A network answer arrives after the failed import has reached its caller.
  await new Promise(resolve => setTimeout(resolve));
  return app.ui.toast;
}

it.each([
  ["en", "A new version is available", "Reload"],
  ["ja", "新しいバージョンがあります", "再読み込み"],
] as const)("offers a reload when the menu's code belongs to a replaced build (%s)", async (lang, message, label) => {
  served = page("main-B");
  const toast = await openMenu(lang);
  const notice = document.querySelector(".stale-build")!;
  expect(notice.textContent).toContain(message);
  expect(toast.classList.contains("show")).toBe(false);
  expect(reload).not.toHaveBeenCalled();
  const button = [...notice.querySelectorAll("button")].find(b => b.textContent === label)!;
  button.click();
  expect(reload).toHaveBeenCalledOnce();
});

it("keeps today's message when the build is unchanged", async () => {
  served = page("main-A");
  const toast = await openMenu("en");
  expect(document.querySelector(".stale-build")).toBeNull();
  expect(toast.classList.contains("show")).toBe(true);
  expect(toast.textContent).toBe("Couldn't open the store floors");
});
