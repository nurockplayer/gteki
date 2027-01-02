import { expect, it, vi } from "vitest";
import { prepareRailStage } from "./railStage.ts";

it("keeps the actual landing hidden until its walk draw has finished on the GPU", async () => {
  const submitted = deferred();
  const order: string[] = [];
  const stage = prepareRailStage({
    load: async () => { order.push("load"); },
    walk: async () => { order.push("walk"); },
    draw: async () => { order.push("draw"); await submitted.promise; },
    dispose: () => order.push("dispose"),
  });
  const take = stage.take().then(ok => { if (ok) order.push("take"); });
  await vi.waitFor(() => expect(order).toEqual(["load", "walk", "draw"]));
  submitted.resolve();
  await take;
  stage.cancel();
  expect(order).toEqual(["load", "walk", "draw", "take"]);
});

it("disposes cancelled construction once without entering the platform or publishing it", async () => {
  const loading = deferred();
  const walk = vi.fn(), draw = vi.fn(), dispose = vi.fn();
  const stage = prepareRailStage({ load: () => loading.promise, walk, draw, dispose });
  stage.cancel();
  loading.resolve();
  expect(await stage.take()).toBe(false);
  expect(walk).not.toHaveBeenCalled();
  expect(draw).not.toHaveBeenCalled();
  expect(dispose).toHaveBeenCalledTimes(1);
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
