import type { HoursText } from "@gteki/schema";

/**
 * How long a printed hours reading is shown (OD-32). The text is the page's own wording, not a timetable, and
 * nothing rechecks it: past this age the app hides it rather than show an old timetable as if it were current.
 */
export const HOURS_MAX_AGE_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The hours text to show, or null. Only a page that really printed hours counts (`status: "OK"` with text), and
 * only while the reading is dated no later than `now` and at most HOURS_MAX_AGE_DAYS old. `retrievedAt` is a
 * YYYY-MM-DD date, so age is measured from the start of that day in UTC.
 */
export function printedHours(hours: Pick<HoursText, "status" | "text" | "retrievedAt"> | null | undefined, now: Date): string | null {
  if (!hours || hours.status !== "OK") return null;
  const text = (hours.text ?? "").trim();
  if (!text) return null;
  const readAt = Date.parse(`${hours.retrievedAt}T00:00:00Z`);
  const nowMs = now.getTime();
  if (!Number.isFinite(readAt) || nowMs < readAt || nowMs - readAt > HOURS_MAX_AGE_DAYS * DAY_MS) return null;
  return text;
}

/**
 * How old a shown reading may get before the card says so (OD-32). Past this the hours stay visible, until
 * HOURS_MAX_AGE_DAYS hides them, but carry a line that they were read long ago.
 */
export const HOURS_STALE_DAYS = 90;

/** True when `retrievedAt` is more than HOURS_STALE_DAYS before `now` (same day arithmetic as printedHours). */
export function hoursStale(hours: Pick<HoursText, "retrievedAt">, now: Date): boolean {
  const readAt = Date.parse(`${hours.retrievedAt}T00:00:00Z`);
  return Number.isFinite(readAt) && now.getTime() - readAt > HOURS_STALE_DAYS * DAY_MS;
}
