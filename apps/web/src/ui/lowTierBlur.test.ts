// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { Explorer } from "../explorer/explorer.ts";
import css from "../styles.css?raw";

it("disables backdrop filters across the app only while rendering at low quality", () => {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  const app = document.createElement("div");
  app.className = "app";
  const host = document.createElement("div");
  const overlay = document.createElement("aside");
  app.append(host, overlay);
  // Use the survey draw to exercise the real frame boundary without WebGL.
  const explorer = Object.assign(Object.create(Explorer.prototype), {
    host, mode: "overview", surveyScene: {}, renderer: { render: vi.fn() },
  });
  const disabled = (quality: string) => {
    explorer.quality = quality;
    explorer.render(0);
    return Array.from(style.sheet!.cssRules).some(rule => rule instanceof CSSStyleRule &&
      rule.style.getPropertyValue("backdrop-filter") === "none" && overlay.matches(rule.selectorText));
  };
  expect(disabled("low")).toBe(true);
  expect(disabled("high")).toBe(false);
  style.remove();
});
