import { expect, it, vi } from "vitest";
import { Explorer } from "./explorer.ts";

it("rejects a non-WebGPU landing before drawing any pixels", async () => {
  const frame = vi.fn();
  await expect(Explorer.prototype.drawRailLanding.call(Object.assign(Object.create(Explorer.prototype),
    { renderer: { backend: { isWebGPUBackend: false } }, frame }))).rejects.toThrow("WebGPU");
  expect(frame).not.toHaveBeenCalled();
});

it("submits the walk frame before waiting for the active GPU queue", async () => {
  const order: string[] = [];
  const queue = { onSubmittedWorkDone: async () => { order.push("queue"); } };
  const landing = Object.assign(Object.create(Explorer.prototype), {
    renderer: { backend: { isWebGPUBackend: true, device: { queue } } },
    frame: () => order.push("walk"),
  });
  await landing.drawRailLanding();
  expect(order).toEqual(["walk", "queue"]);
});
