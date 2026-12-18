import { isCurrentOffer, offerExpiresAt, type OfferEvidence } from "@/lib/offer-confidence";
import { sourceTimeMs } from "@/lib/source-time";
import { happyHourStatus, parseHappyHour } from "@/lib/happyHour";
import { HOURS_MAX_AGE_DAYS } from "@/lib/hours-freshness";
import { easternParts, easternWallToUtcISO } from "@/lib/tz";

type CheckedDeal = OfferEvidence & { verifiedCurrent?: boolean; venueOpenAt?: string; venueOpenUntil?: number };

/** The map can retire a result without shipping the original note or
 * asking another service. A day filter never promises an open venue. */
export type MapSpecial = { slug: string; admittedAt: number; expiresAt: number };

export function mapSpecialsToday(
  deals: (CheckedDeal & { slug: string; hours?: string })[], weekday: string, now: Date,
): MapSpecial[] {
  const { year, month, day, weekday: localDay } = easternParts(now);
  const midnight = Date.parse(easternWallToUtcISO(year, month, day + 1, 0, 0));
  const admittedAt = now.getTime();
  return deals.flatMap(deal => {
    if (!deal.last_verified || !deal.verifiedCurrent || !isCurrentOffer(deal, now)) return [];
    const windows = deal.hours ? parseHappyHour(`${weekday} ${deal.hours}`) : [];
    const ends = windows.filter(w => w.days.includes(localDay)).map(w =>
      Date.parse(easternWallToUtcISO(year, month, day, Math.floor(w.end / 60), w.end % 60)));
    const sourceExpiry = Date.parse(deal.last_verified) + HOURS_MAX_AGE_DAYS * 86_400_000;
    const expiresAt = Math.min(midnight, sourceExpiry, ends.length ? Math.max(...ends) : midnight);
    return admittedAt < expiresAt ? [{ slug: deal.slug, admittedAt, expiresAt }] : [];
  });
}

export type DealAvailability = {
  state: "now" | "later" | "today" | "earlier" | "unconfirmed";
  label: string;
  when: string;
  rank: number;
};

/**
 * Turn the already-distilled display hours from today's deals into an honest
 * availability label. The shared schedule parser only makes a live claim when
 * it can understand a real time range. "All day" describes the special, not
 * the venue's opening hours, so it keeps the deliberately softer "Today"
 * label until authoritative place hours can be intersected.
 */
export function todayDealAvailability(
  hours: string | undefined,
  weekday: string,
  now: Date,
  evidence?: CheckedDeal,
): DealAvailability {
  if (!evidence?.verifiedCurrent || !isCurrentOffer(evidence, now)) {
    return { state: "unconfirmed", label: "Check with the venue", when: "", rank: 4 };
  }
  if (!hours) {
    // No stated time → say nothing. "Time not listed" repeated down the
    // stack read as the page apologizing four times; the soft "Today"
    // label already carries the honest claim, absence carries the rest.
    return { state: "today", label: "Today", when: "", rank: 2 };
  }

  if (/^\s*all day\s*$/i.test(hours)) {
    return { state: "today", label: "Today", when: hours, rank: 2 };
  }

  const status = happyHourStatus(`${weekday} ${hours}`, now);
  if (status.state === "now") {
    // A current venue verdict covers only its serialized half-open interval.
    // Never extend a missing deadline or admit a clock before the snapshot.
    const from = sourceTimeMs(evidence.venueOpenAt);
    const until = evidence.venueOpenUntil;
    if (!(from <= now.getTime() && typeof until === "number" && Number.isFinite(until) && now.getTime() < until)) {
      return { state: "today", label: "Check venue hours", when: hours, rank: 2 };
    }
    return { state: "now", label: "Available now", when: hours, rank: 0 };
  }
  if (status.state === "today") {
    return { state: "later", label: "Later today", when: hours, rank: 1 };
  }
  if (status.state === "other") {
    return { state: "earlier", label: "Earlier today", when: hours, rank: 3 };
  }
  return { state: "today", label: "Today", when: hours, rank: 2 };
}

/** Keep a server-rendered claim only until its next transition. Older
 * snapshots without a venue deadline can still show a hedged schedule. */
export function scheduledDeal(deal: CheckedDeal & { hours?: string }, weekday: string, now: Date) {
  const hours = deal.hours;
  const status = todayDealAvailability(hours, weekday, now, deal);
  if (status.state === "unconfirmed" || status.state === "earlier") return null;
  const { year, month, day, weekday: localDay } = easternParts(now);
  const windows = hours ? parseHappyHour(`${weekday} ${hours}`).filter(w => w.days.includes(localDay)) : [];
  const boundaries = windows.flatMap(w => [w.start, w.end])
    .map(minute => Date.parse(easternWallToUtcISO(year, month, day, Math.floor(minute / 60), minute % 60)))
    .filter(deadline => deadline > now.getTime());
  const sourceExpiry = offerExpiresAt(deal, now);
  const next = Math.min(...boundaries);
  if (status.state === "later" && sourceExpiry <= next) return null;
  const expiresAt = Math.min(sourceExpiry, next);
  if (!(expiresAt > now.getTime())) return null;
  if (status.state !== "now") return { availability: status, expiresAt };
  const until = deal.venueOpenUntil;
  if (!until || !Number.isFinite(until) || until <= now.getTime() || !boundaries.length) {
    return { availability: { ...status, state: "today" as const, label: "Check venue hours", rank: 2 }, expiresAt };
  }
  return { availability: status, expiresAt: Math.min(expiresAt, until) };
}

/**
 * Keep only deals whose parsed window includes right now. Day-matched deals
 * with a later, earlier, single, or missing time still belong in the Today's
 * specials list, but must not contribute to an "On now" claim.
 */
export function dealsAvailableNow<T extends CheckedDeal & { hours?: string }>(
  deals: T[],
  weekday: string,
  now: Date,
): T[] {
  return deals.filter((deal) => todayDealAvailability(deal.hours, weekday, now, deal).state === "now");
}
