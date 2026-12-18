import type { SourceConfidence } from "@/lib/provenance";
import { sourceTimeMs } from "@/lib/source-time";
import { isEventLiveNow } from "@/lib/eventWhenLabel";
import { publishedEventTime } from "./published-time";

type EventDecisionVerificationInput = {
  starts_at: string;
  source_url?: string | null;
  confidence: SourceConfidence;
  last_verified_at?: string | null;
};

export type EventDecisionVerification = {
  sourceUrl?: string;
  verifiedAt?: string;
  verificationExpiresAt?: string;
  sourceVerified: boolean;
};

const TRUSTED_EVENT_CONFIDENCE = new Set<SourceConfidence>([
  "curated",
  "partner",
  "verified",
]);
const HOUR_MS = 60 * 60 * 1_000;
const MAP_EVENT_NEAR_TERM_MS = 48 * HOUR_MS;
const MAP_EVENT_NEAR_TERM_FRESHNESS_MS = 24 * HOUR_MS;
const MAP_EVENT_LATER_FRESHNESS_MS = 7 * 24 * HOUR_MS;

/** Display the same age limit used for decisions. Without a reliable clock
 * apply the shorter limit until the browser has one. */
export function eventCheckMaxAge(startsAt: string | undefined, nowMs?: number): number {
  const start = startsAt ? Date.parse(startsAt) : Number.NaN;
  return Number.isFinite(start) && nowMs !== undefined && start - nowMs > MAP_EVENT_NEAR_TERM_MS
    ? MAP_EVENT_LATER_FRESHNESS_MS
    : MAP_EVENT_NEAR_TERM_FRESHNESS_MS;
}

export type LiveEventInput = Partial<EventDecisionVerificationInput> & {
  starts_at: string;
  ends_at?: string | null;
  is_all_day?: boolean;
  status?: string;
  source?: string;
  published_time?: "date" | "start" | "range";
};

/** A calendar overlap alone is useful for discovery but cannot support
 * "Happening now". Require an actual published end and fresh publisher evidence. */
export function isConfirmedLiveEvent(event: LiveEventInput, now: Date): boolean {
  if ((event.status ?? "scheduled") !== "scheduled" || !event.ends_at ||
      !event.confidence || !isEventLiveNow(event, now)) return false;
  return publishedEventTime({ ...event, ends_at: event.ends_at }) === "range" &&
    eventDecisionVerification({ ...event, confidence: event.confidence }, now).sourceVerified;
}

/** A far-future performance enters the stricter window while a tab is open.
 * Never let the original seven-day deadline carry a stale check across that boundary. */
export function eventArrivalDeadline(event: EventDecisionVerificationInput, now: Date) {
  const check = eventDecisionVerification(event, now);
  const start = Date.parse(event.starts_at);
  if (!check.sourceVerified || !check.verifiedAt || !check.verificationExpiresAt || !Number.isFinite(start) || start <= now.getTime()) return null;
  const near = start - MAP_EVENT_NEAR_TERM_MS;
  const deadline = Math.min(start, Date.parse(check.verificationExpiresAt));
  const nearExpiry = Date.parse(check.verifiedAt) + MAP_EVENT_NEAR_TERM_FRESHNESS_MS;
  return near > now.getTime() ? Math.min(Math.max(near, nearExpiry), deadline) : deadline;
}

/** Only an http(s) page may be offered as an event's public source link. */
function publicSourceUrl(value: string | null | undefined): string | undefined {
  const url = typeof value === "string" ? value.trim() : undefined;
  if (!url || !/^https?:\/\//i.test(url)) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.hostname && !parsed.username && !parsed.password ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The freshness contract for any event used to make a decision. A near-term
 * recommendation needs a publisher check from the last day; a later event may
 * use a check from the last week. Pins can still exist outside this contract,
 * but Today and Map Highlights may not promote them as a next move.
 */
export function eventDecisionVerification(
  event: EventDecisionVerificationInput,
  now: Date = new Date(),
): EventDecisionVerification {
  const sourceUrl = publicSourceUrl(event.source_url);
  const verifiedAtMs = sourceTimeMs(event.last_verified_at);
  const nowMs = now.getTime();
  const maxAge = eventCheckMaxAge(event.starts_at, nowMs);
  const verificationAge = nowMs - verifiedAtMs;
  // A recorded check must already have happened on the decision clock.
  // Keep an old timestamp for attribution, but never let it earn a live label.
  const acceptedVerifiedAt = Number.isFinite(verificationAge) && verificationAge >= 0
    ? new Date(verifiedAtMs).toISOString()
    : undefined;
  const verificationExpiresAt = acceptedVerifiedAt
    ? new Date(verifiedAtMs + maxAge).toISOString()
    : undefined;
  const sourceVerified = Boolean(
    sourceUrl &&
      acceptedVerifiedAt &&
      TRUSTED_EVENT_CONFIDENCE.has(event.confidence) &&
      verificationAge <= maxAge,
  );

  return {
    sourceUrl,
    verifiedAt: acceptedVerifiedAt,
    verificationExpiresAt,
    sourceVerified,
  };
}
