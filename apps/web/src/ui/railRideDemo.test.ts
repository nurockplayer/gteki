// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { RailRideDemo } from "./railRideDemo.ts";

it("returns focus to the launcher on cancellation or error, but leaves walking keys free on arrival", () => {
  const launcher = document.createElement("button");
  document.body.append(launcher);
  for (const stage of ["boarding", "moving", "error", "arrived"]) {
    const root = document.createElement("section"), exit = document.createElement("button");
    root.append(exit);
    document.body.append(root);
    exit.focus();
    // Exercise the real modal teardown without constructing the train's WebGL renderer.
    const demo: RailRideDemo = Object.assign(Object.create(RailRideDemo.prototype), {
      stage, root, focusBefore: launcher, previousInert: new Map([[launcher, false]]),
      ride: { dispose: vi.fn() }, renderer: { dispose: vi.fn(), forceContextLoss: vi.fn() },
    });
    demo.dispose();
    expect(document.activeElement, stage).toBe(stage === "arrived" ? document.body : launcher);
  }
  launcher.remove();
});
