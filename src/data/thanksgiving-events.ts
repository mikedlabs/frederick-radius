import type { EventWithMeta } from "@/lib/loaders/events";

export const FROSTY_FRIDAY = {
  slug: "frosty-friday-2026-11-27",
  startsAt: "2026-11-27T14:00:00.000Z",
  title: "Frosty Friday",
  url: "https://downtownfrederick.org/frostyfriday/",
  endsAt: "2026-11-28T02:00:00.000Z",
} as const;

// The syndicated Nov 27 listing gave a one-hour end. The venue publishes 8–10 PM Eastern.
export const TENTH_WARD_CONCERT = {
  slug: "live-music-at-tenth-ward-distilling-co-2026-11-27",
  title: "Live Music with the Brahman Noodles",
  url: "https://www.tenthwarddistilling.com/event/live-music-with-the-brahman-noodles/",
  syndicatedUrl: "https://downtownfrederick.org/vm-event/like-music-at-tenth-ward-distilling-co_2026-11-27-20-00/",
  startsAt: "2026-11-28T01:00:00.000Z",
  endsAt: "2026-11-28T03:00:00.000Z",
} as const;

export function isTenthWardConcert(event: Pick<EventWithMeta, "starts_at" | "source_url">): boolean {
  return Date.parse(event.starts_at) === Date.parse(TENTH_WARD_CONCERT.startsAt)
    && (event.source_url === TENTH_WARD_CONCERT.syndicatedUrl || event.source_url === TENTH_WARD_CONCERT.url);
}

// The organizer's 2026 guide and ticket instructions agree, but the two
// publisher calendar entries have swapped hours. Keep their durable IDs and
// match the exact old intervals so a future organizer update wins normally.
const CANDLELIGHT_HOUSE_TOUR_GUIDE =
  "https://www.celebratefrederick.com/events/holidays/candlelight-house-tour/";

const CANDLELIGHT_HOUSE_TOUR_SESSIONS = [
  {
    slug: "candlelight-house-tour-2026-12-05",
    sourceId: "2609-1796472000-1796486400@www.celebratefrederick.com",
    sourceUrl: "https://www.celebratefrederick.com/calendar-event/candlelight-house-tour-sunday/",
    oldStart: "2026-12-05T17:00:00.000Z",
    oldEnd: "2026-12-05T21:00:00.000Z",
    startsAt: "2026-12-05T22:00:00.000Z",
    endsAt: "2026-12-06T02:00:00.000Z",
  },
  {
    slug: "candlelight-house-tour-2026-12-06",
    sourceId: "9358-1796576400-1796590800@www.celebratefrederick.com",
    sourceUrl: "https://www.celebratefrederick.com/calendar-event/candlelight-house-tour-saturday/",
    oldStart: "2026-12-06T22:00:00.000Z",
    oldEnd: "2026-12-07T02:00:00.000Z",
    startsAt: "2026-12-06T17:00:00.000Z",
    endsAt: "2026-12-06T21:00:00.000Z",
  },
] as const;

function correctCandlelightHouseTour(event: EventWithMeta): EventWithMeta {
  if (
    event.source !== "celebrate" ||
    event.title !== "Candlelight House Tour" ||
    event.venue_name !== "City Hall" ||
    event.is_all_day ||
    (event.status != null && event.status !== "scheduled")
  ) return event;

  const session = CANDLELIGHT_HOUSE_TOUR_SESSIONS.find((entry) =>
    event.slug === entry.slug &&
    event.source_id === entry.sourceId &&
    event.source_url === entry.sourceUrl &&
    Date.parse(event.starts_at) === Date.parse(entry.oldStart) &&
    Date.parse(event.ends_at) === Date.parse(entry.oldEnd)
  );
  if (!session) return event;
  return {
    ...event,
    starts_at: session.startsAt,
    ends_at: session.endsAt,
    source_url: CANDLELIGHT_HOUSE_TOUR_GUIDE,
  };
}

export function applyVenueTimeCorrection(event: EventWithMeta): EventWithMeta {
  event = correctCandlelightHouseTour(event);
  if (!isTenthWardConcert(event) || Date.parse(event.ends_at) !== Date.parse("2026-11-28T02:00:00Z")) return event;
  return { ...event, title: TENTH_WARD_CONCERT.title, ends_at: TENTH_WARD_CONCERT.endsAt, source_url: TENTH_WARD_CONCERT.url };
}

export type HolidayPickStatus = "unconfirmed" | "scheduled" | "withdrawn";
export type HolidayGuideStatus = Record<string, HolidayPickStatus>;
