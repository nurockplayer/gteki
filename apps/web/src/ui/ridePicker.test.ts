// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { openRidePicker } from "./ridePicker.ts";
import { railRides } from "./railRoutes.ts";

// jsdom has no modal dialogs; the picker needs only these two.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event("close")); };
});
afterEach(() => { document.body.innerHTML = ""; });

it("offers the other three stations from each station and hands over the chosen ride once", () => {
  for (const from of ["tokyo", "ikebukuro", "shinjuku", "shibuya"]) {
    const rides = railRides(from), choose = vi.fn();
    const dialog = openRidePicker(document.body, rides, "ja", choose);
    const cards = [...dialog.querySelectorAll<HTMLButtonElement>(".ride-card")];
    expect(cards.map(c => c.dataset.to).sort(), from).toEqual(["ikebukuro", "shibuya", "shinjuku", "tokyo"].filter(k => k !== from));
    cards[1]!.click();
    expect(choose).toHaveBeenCalledExactlyOnceWith(rides[1]);
    expect(document.querySelector(".ride-picker"), from).toBeNull();
  }
});

it("keeps typing in the dialog away from the walk keys", () => {
  const walk = vi.fn();
  window.addEventListener("keydown", walk);
  const dialog = openRidePicker(document.body, railRides("tokyo"), "en", () => {});
  dialog.querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "w", bubbles: true }));
  window.removeEventListener("keydown", walk);
  expect(walk).not.toHaveBeenCalled();
});
