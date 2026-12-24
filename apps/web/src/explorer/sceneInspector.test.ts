import { expect, it } from "vitest";
import { onStillPress, parseReproduction, reproductionUrl, type InspectorSelection, type InspectorView } from "./sceneInspector.ts";

const selection: InspectorSelection = {
  name: "west passage, slab & rail/2",
  origin: [12.345678901234567, 1.6180339887498949, -8.1],
  point: [14.2, 0.1 + 0.2, -11.7320508075688772],
};

it.each<InspectorView>([
  {
    mode: "walk", position: [12.345678901234567, 1.6180339887498949, -8.1], quaternion: [0.01, -0.7071067811865476, 0.02, 0.7071067811865475],
    fov: 55.5, walker: [13.1, -5.2, -9.4], bodyYaw: 1.1, yaw: -2.0943951023931953, pitch: -0.12, distance: 2.4,
  },
  { mode: "overview", position: [120.5, 300.25, 80.125], target: [3.3, -6, 9.9], fov: 45, near: 0.1, far: 1830.7 },
])("round-trips the $mode camera pose and the selection through the reproduction URL", (view) => {
  const url = new URL(reproductionUrl(
    "https://example.test/app/?next=1&look=night&from=exit-1&utm_source=chat&qaSceneQuery=1#stamps=1", "ikebukuro", view, selection,
  ));

  expect(parseReproduction(url.searchParams)).toEqual({ view, selection });
  expect(url.pathname + url.hash).toBe("/app/");
  expect([...url.searchParams.keys()].sort()).toEqual(["inspect", "look", "next", "pick", "station", "view"]);
  expect(url.searchParams.get("station")).toBe("ikebukuro");
});

it("selects on a still press and not when the press moved before release", () => {
  const canvas = new EventTarget();
  const selected: [number, number][] = [];
  onStillPress(canvas, (x, y) => selected.push([x, y]));
  const send = (type: string, clientX: number, clientY: number) =>
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, button: 0, isPrimary: true, clientX, clientY }));

  send("pointerdown", 100, 100);
  send("pointermove", 130, 100);
  send("pointerup", 130, 100);
  // A drag that comes back to where it began is still a drag.
  send("pointerdown", 100, 100);
  send("pointermove", 130, 100);
  send("pointermove", 100, 100);
  send("pointerup", 100, 100);
  expect(selected).toEqual([]);

  send("pointerdown", 100, 100);
  send("pointermove", 101, 101);
  send("pointerup", 101, 101);
  expect(selected).toEqual([[101, 101]]);
});
