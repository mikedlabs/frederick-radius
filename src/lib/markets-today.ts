import { getFrederickMdMarkets, type MdMarket } from "@/lib/integrations/mdFarmersMarkets";
import MD_MARKETS_RAW from "@/data/farmers-markets.json";

/**
 * "Farmers markets open today" — the AUTHORITATIVE Maryland list, filtered to
 * today's weekday. We use the MD list directly rather than the place-name join
 * (which only confidently matches a couple of our place records) so the count is
 * complete and honest: only markets MD publishes with a real recurring day +
 * hours appear, never a guess. Self-hides when none today.
 *
 * STAYS FRESH WITHOUT A CRON: a Vercel cron can't rewrite the committed JSON
 * (read-only FS), so instead we read the LIVE MD feed (getFrederickMdMarkets is
 * already weekly-cached by Next's data cache, so it auto-refreshes and costs ~0
 * per render), and fall back to the committed snapshot only if the live fetch is
 * empty (network/feed hiccup). Result: always current, never empty.
 */
const SNAPSHOT = MD_MARKETS_RAW as MdMarket[];

/**
 * Verified outdoor operating months (1-indexed, Jan=1..Dec=12) for Frederick
 * County farmers markets listed in Maryland's Socrata feed. The upstream state
 * feed still carries 2017-2018 start/end dates, so without an explicit seasonal
 * gate outdoor summer markets would falsely advertise active winter schedules.
 */
const MARKET_ACTIVE_MONTHS: Record<string, readonly number[]> = {
  FREDERICKCITYMARKET: [5, 6, 7, 8, 9, 10, 11],
  THURMONTMAINSTREETFARMERSMARKET: [5, 6, 7, 8, 9],
  EMMITSBURGFARMERSMARKET: [6, 7, 8, 9],
  URBANAFARMERSMARKET: [5, 6, 7, 8, 9, 10],
  YMCAOFFREDERICKCOUNTYFARMERSMARKET: [5, 6, 7, 8, 9, 10],
  NCIATFREDERICKFARMERSMARKET: [5, 6, 7, 8, 9, 10],
  EVEREDYSQUARESHABROWFARMERSMARKET: [6, 7, 8, 9, 10],
};

/** Conservative warm-season default for unlisted outdoor MD farmers markets. */
const DEFAULT_OUTDOOR_MARKET_MONTHS: readonly number[] = [5, 6, 7, 8, 9, 10];

export function isMarketInSeason(market: Pick<MdMarket, "norm">, now: Date): boolean {
  const month = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      month: "numeric",
    }).format(now),
  );
  const months = MARKET_ACTIVE_MONTHS[market.norm] ?? DEFAULT_OUTDOOR_MARKET_MONTHS;
  return months.includes(month);
}

/** Markets whose recurring day matches `now`'s Eastern weekday AND are in season.
 *  Pure (markets passed in) so it's unit-tested without the data file or network. */
export function marketsOpenOn(markets: MdMarket[], now: Date): MdMarket[] {
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "long",
  }).format(now);
  return markets.filter(
    (m) =>
      m.day &&
      m.hours &&
      m.day.toLowerCase() === weekday.toLowerCase() &&
      isMarketInSeason(m, now),
  );
}

/** The live MD market set (weekly-cached), falling back to the committed
 *  snapshot when the feed returns nothing — so it self-refreshes yet never
 *  goes empty. */
export async function loadMarkets(): Promise<MdMarket[]> {
  const live = await getFrederickMdMarkets();
  return live.length > 0 ? live : SNAPSHOT;
}

/** Today's open markets, from the auto-refreshing live feed (snapshot fallback). */
export async function marketsOpenToday(now: Date = new Date()): Promise<MdMarket[]> {
  return marketsOpenOn(await loadMarkets(), now);
}
