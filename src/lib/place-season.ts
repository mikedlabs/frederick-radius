import type { Place } from "@/data/places";
import SEASONAL_RAW from "@/data/seasonal-places.json" with { type: "json" };
import { easternDayKey } from "@/lib/tz";

// Shape of seasonal-places.json: `{ slug: { months: [1..12], label } }`. The
// _doc key is metadata; skip it. A place listed here is hidden from public
// listings whenever the current month isn't in its months array.
// /places/<slug> still resolves so shared links and sitemap entries don't 404.
type SeasonalEntry = { label?: string; months: number[] };
const SEASONAL = Object.fromEntries(
  Object.entries(SEASONAL_RAW as Record<string, unknown>).filter(
    ([k]) => !k.startsWith("_"),
  ),
) as Record<string, SeasonalEntry>;

/**
 * Whether a place is currently in season. Non-seasonal places (the
 * vast majority) are always in season. Only entries in
 * seasonal-places.json are gated. The month is the Eastern one, so the
 * server and every browser change on the same local midnight.
 */
export function isInSeason(p: Pick<Place, "slug">, now: Date = new Date()): boolean {
  const s = SEASONAL[p.slug];
  if (!s) return true;
  const month = Number(easternDayKey(now).slice(5, 7)); // 1-indexed
  return s.months.includes(month);
}
