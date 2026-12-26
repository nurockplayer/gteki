// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { Explorer } from "../explorer/explorer.ts";

it("disables backdrop filters across the app only while rendering at low quality", () => {
  const style = document.createElement("style");
  style.textContent = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
  document.head.append(style);
  const app = document.createElement("div");
  app.className = "app";
  const host = document.createElement("div");
  const overlay = document.createElement("aside");
  const ride = document.createElement("button");
  ride.className = "ghost rail-launch";
  app.append(host, overlay, ride);
  document.body.append(app);
  // Use the survey draw to exercise the real frame boundary without WebGL.
  const explorer = Object.assign(Object.create(Explorer.prototype), {
    host, mode: "overview", surveyScene: {}, renderer: { render: vi.fn() },
  });
  const rule = Array.from(style.sheet!.cssRules).find((rule): rule is CSSStyleRule =>
    rule instanceof CSSStyleRule && rule.selectorText.includes(".app.low-quality *"));
  expect(rule?.style.getPropertyValue("backdrop-filter")).toBe("none");
  expect(rule?.style.getPropertyPriority("backdrop-filter")).toBe("important");
  const disabled = (quality: string) => {
    explorer.quality = quality;
    explorer.render(0);
    return overlay.matches(rule!.selectorText);
  };
  expect(disabled("low")).toBe(true);
  expect(getComputedStyle(ride).backgroundColor).toBe("rgb(8, 18, 28)");
  expect(disabled("high")).toBe(false);
  app.remove();
  style.remove();
});
