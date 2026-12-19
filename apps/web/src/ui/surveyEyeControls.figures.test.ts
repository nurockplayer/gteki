// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { surveyEyeControls } from "./surveyEyeControls.ts";

let controls: ReturnType<typeof surveyEyeControls>;
afterEach(() => { controls?.dispose(); vi.restoreAllMocks(); document.body.replaceChildren(); });

function open(figures?: (enable: boolean) => Promise<boolean>, lang: "en" | "ja" = "en", plot = false) {
  document.body.innerHTML = '<main class="app"><div class="viewport"></div><div class="survey-tools"><a href="/s">PLATEAU</a></div></main>';
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const host = document.querySelector<HTMLElement>(".viewport")!;
  const leave = vi.fn();
  controls = surveyEyeControls(host, lang, leave, plot ? document.createElement("canvas") : undefined, figures);
  const root = host.querySelector<HTMLElement>(".survey-eye")!;
  return { root, leave, sw: root.querySelector<HTMLButtonElement>(".survey-eye-figures button"), status: root.querySelector(".survey-eye-figures-status"), boundary: root.querySelector(".survey-eye-boundary")! };
}
const settle = () => new Promise(r => setTimeout(r));
const deferred = () => { let done!: (v: boolean) => void, fail!: (e: unknown) => void; const p = new Promise<boolean>((a, b) => { done = a; fail = b; }); return { p, done, fail }; };

it("adds nothing when the figures callback is omitted", () => {
  const { root, sw } = open(undefined, "en", true);
  expect(sw).toBeNull();
  expect(root.querySelector(".survey-eye-figures")).toBeNull();
  expect(root.querySelectorAll("button")).toHaveLength(2);
});

it("is off by default, labelled in both languages, illustrative and outside the plan inset", () => {
  const fn = vi.fn(async () => true);
  const { root, sw } = open(fn, "en", true);
  expect(fn).not.toHaveBeenCalled();
  expect(sw!.getAttribute("aria-pressed")).toBe("false");
  expect(sw!.textContent).toBe("Figures for scale");
  const note = root.querySelector("#" + sw!.getAttribute("aria-describedby"))!;
  expect(note.textContent).toMatch(/Illustration only.*not live crowds or guidance/);
  expect(sw!.closest(".survey-eye-plot")).toBeNull();
  expect(root.querySelectorAll(".survey-eye-plot button")).toHaveLength(1);
  controls.relabel("ja");
  expect(sw!.textContent).toBe("スケール用の人物");
  expect(note.textContent).toContain("実際の混雑や案内ではありません");
});

it("marks busy until ready, reflects the returned value and turns off again", async () => {
  const d = deferred(), fn = vi.fn((on: boolean) => on ? d.p : Promise.resolve(false));
  const { sw, leave } = open(fn);
  sw!.focus();
  sw!.click();
  sw!.click();
  expect(fn).toHaveBeenCalledOnce();
  expect(fn).toHaveBeenLastCalledWith(true);
  expect(sw!.getAttribute("aria-busy")).toBe("true");
  expect(sw!.getAttribute("aria-pressed")).toBe("false");
  d.done(true); await settle();
  expect(sw!.hasAttribute("aria-busy")).toBe(false);
  expect(sw!.getAttribute("aria-pressed")).toBe("true");
  expect(document.activeElement).toBe(sw);
  sw!.click();
  expect(fn).toHaveBeenLastCalledWith(false);
  expect(sw!.getAttribute("aria-pressed")).toBe("false");
  expect(leave).not.toHaveBeenCalled();
});

it.each([["false", () => Promise.resolve(false)], ["rejection", () => Promise.reject(new Error("x"))], ["throw", () => { throw new Error("x"); }]])(
  "reports unavailable without blocking when enabling gives %s", async (_n, impl) => {
    const { sw, status, boundary, root } = open(impl as () => Promise<boolean>);
    const credit = root.querySelector("a")!.textContent;
    sw!.focus(); sw!.click(); await settle();
    expect(sw!.getAttribute("aria-pressed")).toBe("false");
    expect(sw!.hasAttribute("aria-busy")).toBe(false);
    expect(status!.getAttribute("role")).toBe("status");
    expect(status!.textContent).toBe("Figures are unavailable here");
    controls.relabel("ja");
    expect(status!.textContent).toBe("ここでは人物を表示できません");
    controls.status(0, 1, true);
    expect(boundary.textContent).toBe("この方向には視点を移動できません");
    expect(status!.textContent).toBe("ここでは人物を表示できません");
    expect(root.querySelector("a")!.textContent).toBe(credit);
    expect(document.activeElement).toBe(sw);
  });

it("clears the notice on retry and ignores a response arriving after dispose", async () => {
  const d = deferred(), fn = vi.fn().mockResolvedValueOnce(false).mockReturnValueOnce(d.p);
  const { sw, status, root } = open(fn);
  sw!.click(); await settle();
  expect(status!.textContent).not.toBe("");
  sw!.click();
  expect(status!.textContent).toBe("");
  controls.dispose();
  d.done(true); await settle();
  expect(root.isConnected).toBe(false);
  expect(sw!.getAttribute("aria-pressed")).toBe("false");
  expect(fn).toHaveBeenCalledTimes(2);
});

it("does not call figures when disposed and keeps camera input unaffected by the switch", async () => {
  const fn = vi.fn(async () => true);
  const { sw, root, leave } = open(fn);
  const pd = new MouseEvent("pointerdown", { button: 0, bubbles: true, cancelable: true });
  Object.defineProperty(pd, "pointerId", { value: 1 });
  sw!.dispatchEvent(pd);
  expect(root.classList.contains("engaged")).toBe(false);
  sw!.focus();
  for (const code of ["Enter", "Space"]) {
    const e = new KeyboardEvent("keydown", { code, key: code, bubbles: true, cancelable: true });
    sw!.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  }
  expect(controls.step(.1)).toEqual({ forward: 0, right: 0, yaw: 0, pitch: 0 });
  sw!.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", key: "Escape", bubbles: true, cancelable: true }));
  expect(leave).toHaveBeenCalledOnce();
  controls.dispose();
  expect(fn).not.toHaveBeenCalled();
});
