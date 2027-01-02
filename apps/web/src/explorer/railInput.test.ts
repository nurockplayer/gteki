// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { Input } from "./input.ts";

it("does not carry ride keys or gestures into the staged walk", () => {
  const host = document.createElement("div");
  host.inert = true;
  const activity = vi.fn();
  const input = new Input(document.createElement("canvas"), host, activity);
  input.enabled = true;
  try {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
    host.inert = false;
    expect(input.move().y).toBe(0);
    expect(activity).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
    expect(input.move().y).toBe(1);
    expect(activity).toHaveBeenCalledOnce();
  } finally { input.dispose(); }
});
