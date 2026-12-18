import type { ReactNode } from "react";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import HappyHourWallet from "@/components/today/HappyHourWallet";
import TodaysDealsStack from "@/components/today/TodaysDealsStack";
import MarketsTodayBeat from "@/components/today/MarketsTodayBeat";
import TonightParkingPlan from "@/components/today/TonightParkingPlan";
import { isSoldOut } from "@/lib/events/ticket-status";
import { parkingPlanForToday } from "@/lib/parking-forecast";
import { PARKING_GARAGES } from "@/data/parking-garages";
import { marketsOpenToday } from "@/lib/markets-today";
import { EASTERN_WEEKDAY } from "@/lib/loaders/todaysDeals";
import { getMergedHappyHours, getMergedTodaysDeals, type MergedFieldHappyHour } from "@/lib/loaders/fieldNotesDb";
import { parseHappyHour } from "@/lib/happyHour";
import { isCurrentOffer, offerTransitionAt, venueOpenForOffer } from "@/lib/offer-confidence";
// eslint-disable-next-line no-restricted-imports -- SERVER component (no "use client"): loader imports render server-side and never enter the client bundle
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { clusterOrder, daypart } from "@/lib/daypart";
import { scheduledDeal } from "@/lib/today/dealAvailability";
import { isEventToday } from "@/lib/eventWhenLabel";
import { marketTimingAt } from "@/lib/today/on-now";
import type { assembleUnifiedEvents } from "@/lib/loaders/unifiedEvents";
import { loadOutdoorSafetyHold } from "@/lib/outdoor-safety-live";
import TodaySectionHeading from "@/components/today/TodaySectionHeading";

type EventsPromise = ReturnType<typeof assembleUnifiedEvents>;
type BandBlockKey = ReturnType<typeof clusterOrder>[number];

// The name each block prints as its own heading or lead phrase.
const BLOCK_NAMES: Record<BandBlockKey, string> = {
  happy: "Happy hour",
  deals: "Specials",
  markets: "Farmers markets",
  parking: "Event parking",
};

/** Name what the closed disclosure holds. A count of "sections" tells the
 *  reader nothing about whether happy hours or parking sit behind it. The
 *  "Also today" prefix keeps the disclosure's region and heading distinct
 *  from the block inside it: with one hidden block, a bare "Happy hour"
 *  region would hold HappyHourWallet's own "Happy hour" region and heading. */
export function onNowMoreTitle(keys: readonly BandBlockKey[]): string {
  const names = keys.map((key) => BLOCK_NAMES[key].toLowerCase());
  if (names.length === 0) return "";
  const list = names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Also today: ${list}`;
}

/** The live verdict belongs to each expiring card, never the entire band. */
function hasHappyHourToday(now: Date, entries: MergedFieldHappyHour[]): boolean {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const wd: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const day = wd[get("weekday")] ?? 0;
  const min = (Number(get("hour")) % 24) * 60 + Number(get("minute"));
  for (const v of entries) {
    if (!isCurrentOffer(v.happy_hour, now)) continue;
    const place = clientPlaceBySlug(v.slug, now);
    if (!place) continue;
    const windows = parseHappyHour(v.happy_hour.schedule).filter((window) => window.days.includes(day));
    const live = windows.some((window) => min >= window.start && min < window.end);
    if (live && venueOpenForOffer(place, now)) return true;
    if (windows.some(window => window.start > min &&
      isCurrentOffer(v.happy_hour, new Date(offerTransitionAt(now, window.start))))) return true;
  }
  return false;
}

/**
 * The current-utility band keeps live offers separate from scheduled items.
 * Its blocks follow the daypart priority and self-hide when they have no useful
 * information left today.
 */
export default async function OnNowBand({
  now,
  eventsPromise,
  marketTeaserAbove = false,
}: {
  now: Date;
  eventsPromise: EventsPromise;
  /** True when the page already teases today's market above the band (the
   *  /today OnNowStrip chip). The band then skips its MarketsTodayBeat line —
   *  and drops markets from its live tally — so one open market is one fact
   *  on the page, not three. */
  marketTeaserAbove?: boolean;
}) {
  const marketsPromise = marketTeaserAbove ? Promise.resolve([]) : marketsOpenToday(now);
  const [{ publicEvents }, scheduledMarkets, deals, happyHours, hold] = await Promise.all([
    eventsPromise,
    marketsPromise,
    getMergedTodaysDeals(now, Number.MAX_SAFE_INTEGER),
    getMergedHappyHours(now),
    loadOutdoorSafetyHold(undefined, { now }),
  ]);
  // Markets in this band are outdoor. A published schedule is not permission
  // to promote one during dangerous weather or unhealthy measured air. Other
  // indoor offers remain useful and continue to render.
  const markets = hold ? [] : scheduledMarkets;
  const weekday = EASTERN_WEEKDAY(now);
  const hasDeals = deals.some(deal => scheduledDeal(deal, weekday, now));
  const hasMarkets = markets.some(market => marketTimingAt(market.hours, now) !== "earlier");
  const hasHappyHour = hasHappyHourToday(now, happyHours);
  const parkingCandidate = parkingPlanForToday(
    publicEvents,
    PARKING_GARAGES,
    now,
  );
  const parking = parkingCandidate && isEventToday(parkingCandidate.event.starts_at, now)
    ? parkingCandidate
    : null;

  const blocks: Record<BandBlockKey, ReactNode> = {
    happy: hasHappyHour ? <HappyHourWallet now={now} entries={happyHours} /> : null,
    deals: hasDeals ? <TodaysDealsStack now={now} deals={deals} weekday={weekday} embedded /> : null,
    markets: !marketTeaserAbove && hasMarkets ? <MarketsTodayBeat now={now} /> : null,
    parking: parking ? (
      <TonightParkingPlan
        eventTitle={parking.event.title}
        eventSlug={parking.event.slug}
        eventStartsAt={parking.event.starts_at}
        soldOut={publicEvents.some(event => event === parking.event && isSoldOut(event))}
        primaryGarageName={parking.primaryGarage.name}
        alternatives={parking.alternatives}
      />
    ) : null,
  };

  const ordered = clusterOrder(daypart(now))
    .map((key) => ({ key, node: blocks[key] }))
    .filter(({ node }) => node != null);
  if (ordered.length === 0) return null;
  const [lead, ...additional] = ordered;

  return (
    <section data-today-plan-rest-content className="mt-5" aria-label="For today">
      <TodaySectionHeading title="For today" />
      <div className="space-y-4">
        <div key={lead.key}>{lead.node}</div>
        {/* Keep secondary utilities available without making the briefing look
            like an endless list of equal-weight cards. */}
        {additional.length > 0 ? (
          <CollapsibleSection
            title={onNowMoreTitle(additional.map(({ key }) => key))}
            storageKey="fr.today.on-now-more"
            defaultOpen={false}
            headingLevel={3}
            className="border-t pt-1 [&>h3>button]:min-h-11"
          >
            <div className="space-y-4 pt-1">
              {additional.map(({ key, node }) => (
                <div key={key}>{node}</div>
              ))}
            </div>
          </CollapsibleSection>
        ) : null}
      </div>
    </section>
  );
}
