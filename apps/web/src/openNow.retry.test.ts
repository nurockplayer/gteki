import { expect, it, vi } from "vitest";
import { loadHolidays, openNow } from "./openNow.ts";

// #2224: one failed holiday-chunk load must not leave open-now 'unknown' for the rest of the session.
let fail = true;
vi.mock("@holiday-jp/holiday_jp", async (importOriginal) => {
  if (fail) { fail = false; throw new Error("chunk load failed"); }
  return importOriginal();
});

it("logs a failed holiday-table load and retries it on the next use", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const h = { text: "10:00~21:00", sourceUrl: "https://example.org/hours", retrievedAt: "2026-10-24", basis: "undated-official", status: "OK" } as const;
  const noon = new Date("2026-11-04T12:00:00+09:00");
  await expect(loadHolidays()).resolves.toBeUndefined();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(openNow(h, noon)).toBe("unknown");
  await loadHolidays();
  expect(openNow(h, noon)).toBe("open");
});
