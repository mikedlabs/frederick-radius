"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { CheckCircle2, Clock, AlertCircle } from "lucide-react";
import { HOURS_MAX_AGE_DAYS } from "@/lib/hours-freshness";
import { eventCheckMaxAge } from "@/lib/events/decision-verification";
import { sourceTimeMs } from "@/lib/source-time";
import { recordedDayTimeZone } from "@/lib/trust";

/**
 * FreshnessChip — visible age signal for any timestamped row.
 *
 * Three states based on age. Every label names the fact that was checked, so
 * an hours refresh cannot accidentally imply that the description, menu, and
 * accessibility information were checked at the same time.
 *
 * Says "Checked at source", never "Verified". Per the trust vocabulary each
 * badge means exactly one thing: "Checked" = we checked the available source
 * on this date; "Owner verified" is reserved for approved owner-managed
 * listings (which earn the stronger word). A freshness timestamp is a
 * confirmation date, not an owner endorsement, so it must not say
 * "Verified" — that was the badge-confusion the audit flagged.
 *
 * Honest by design: when the data is old, the chip says so — we'd
 * rather show the truth quietly than imply false freshness.
 */
export type FreshnessSubject = "Listing" | "Hours" | "Event" | "Happy hour" | "Special" | "Forecast" | "Feed";

type DisplayAge = "just now" | `${number}m ago` | `${number}h ago` | `${number}d ago` | "recent" | "stale";

function checkedTime(iso: string | undefined, subject: FreshnessSubject): number {
  if (subject === "Event" || subject === "Hours") return sourceTimeMs(iso);
  return iso ? Date.parse(iso) : Number.NaN;
}

function displayAge(timestamp: number, now: number, subject: FreshnessSubject, maxAgeMs?: number): DisplayAge | null {
  if (!Number.isFinite(timestamp) || !Number.isFinite(now) || timestamp > now) return null;
  const ms = now - timestamp;
  const windowMs = subject === "Listing" ? 90 * 86_400_000
    : subject === "Feed" && maxAgeMs !== undefined && Number.isFinite(maxAgeMs) ? maxAgeMs
    : HOURS_MAX_AGE_DAYS * 86_400_000;
  if (ms > Math.min(maxAgeMs ?? windowMs, windowMs)) return "stale";
  // Reference layers carry their own cadence and use absolute capture dates.
  if (subject === "Feed" && windowMs > HOURS_MAX_AGE_DAYS * 86_400_000) return "recent";
  const days = ms / 86_400_000;
  if (days < 1) {
    if (ms < 60_000) return "just now";
    if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
    return `${Math.floor(ms / 3_600_000)}h ago`;
  }
  if (days < 14) return `${Math.floor(days)}d ago`;
  return days < 90 ? "recent" : "stale";
}

function formatAbsolute(
  d: Date,
  stale: boolean,
  subject: FreshnessSubject,
  iso: string,
): string {
  const timeZone = recordedDayTimeZone(iso);
  const opts: Intl.DateTimeFormatOptions = stale
    ? { month: "short", year: "numeric", timeZone }
    : { month: "short", day: "numeric", timeZone };
  const prefix = stale ? `${subject} last checked` : `${subject} checked`;
  return `${prefix} ${d.toLocaleDateString("en-US", opts)}`;
}

/**
 * The chip's hover title, in the same zone as its visible label. A date-only
 * or midnight-UTC check prints as that day with no time, since no time was
 * recorded; a real timestamp prints its Eastern date and time.
 */
export function freshnessTitle(iso: string): string | null {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return null;
  const timeZone = recordedDayTimeZone(iso);
  return timeZone === "UTC"
    ? new Date(timestamp).toLocaleDateString("en-US", { dateStyle: "long", timeZone })
    : new Date(timestamp).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone });
}

export function freshnessLabel({
  iso,
  now,
  subject,
  maxAgeMs,
}: {
  iso: string;
  maxAgeMs?: number;
  now: number;
  subject: FreshnessSubject;
}): { tier: "fresh" | "recent" | "stale"; label: string } | null {
  const age = displayAge(checkedTime(iso, subject), now, subject, maxAgeMs);
  return age === null ? null : labelForAge(iso, subject, age);
}

function labelForAge(iso: string, subject: FreshnessSubject, age: DisplayAge) {
  if (age === "recent" || age === "stale") {
    return { tier: age, label: formatAbsolute(new Date(iso), age === "stale", subject, iso) };
  }
  return { tier: "fresh" as const, label: `${subject} checked at source · ${age}` };
}

// One timer for all visible checks. Recheck immediately on return to a parked tab.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
function tick() {
  listeners.forEach((notify) => notify());
}
export function subscribeToEvidenceClock(notify: () => void) {
  if (!listeners.size) {
    timer = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
  }
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
    }
  };
}

// An undated row has no age boundary. It should not start the shared timer.
const subscribeUndated = () => () => {};

export default function FreshnessChip({
  iso,
  subject = "Listing",
  compact = false,
  nowMs,
  maxAgeMs,
  eventStartsAt,
  fallback,
  issuedLabel,
  className = "",
}: {
  iso: string | undefined;
  subject?: FreshnessSubject;
  compact?: boolean;
  nowMs?: number;
  maxAgeMs?: number;
  eventStartsAt?: string;
  fallback?: ReactNode;
  /** A forecast carries its original issue time, never a listing check date. */
  issuedLabel?: string;
  className?: string;
}) {
  // A millisecond clock changes between React's render and commit reads.
  // The primitive displayed age stays equal until a real label boundary.
  const timestamp = checkedTime(iso, subject);
  const read = (now: number) => displayAge(timestamp, now, subject,
    subject === "Event" && eventStartsAt ? eventCheckMaxAge(eventStartsAt, now) : maxAgeMs);
  const age = useSyncExternalStore(
    Number.isFinite(timestamp) ? subscribeToEvidenceClock : subscribeUndated,
    () => read(Date.now()),
    () => nowMs !== undefined ? read(nowMs) : "dated" as const,
  );
  if (!iso || !Number.isFinite(timestamp) || age === null) return fallback ?? null;
  if (age === "dated" && subject === "Event" && compact) return fallback ?? <span>Check time with organizer</span>;
  if (subject === "Forecast" && issuedLabel) {
    return <>Issued <time data-freshness-chip dateTime={iso}>{issuedLabel}</time></>;
  }
  if (compact || age === "dated") {
    if (!compact && age === "dated") return null;
    // Neutral dates carry no inference about verification or availability.
    const checked = new Date(iso).toLocaleDateString("en-US", {
      month: "short", day: "numeric", year: "numeric", timeZone: recordedDayTimeZone(iso),
    });
    const description = age === "dated" || age === "stale" || age === "recent"
      ? checked : age;
    return (
      <time data-freshness-chip dateTime={iso} title={freshnessTitle(iso) ?? undefined}
        className={`text-xs leading-snug ${className}`}>
        {subject} {age === "stale" ? "last checked" : "checked"} {description}
      </time>
    );
  }
  const { tier, label: finalLabel } = labelForAge(iso, subject, age);

  // Hue lives on the ICON (graphical, 3:1 is enough); the readable label
  // uses a text token that clears AA on the page ground in both
  // appearances. The stale state in particular must not render its amber
  // on small text.
  const palette =
    tier === "fresh"
      ? { color: "var(--app-forest-text)", textColor: "var(--app-forest-text)", Icon: CheckCircle2 }
      : tier === "recent"
      ? { color: "var(--app-ink-3)", textColor: "var(--app-ink-3)", Icon: Clock }
      : { color: "var(--app-warning-text)", textColor: "var(--app-ink-2)", Icon: AlertCircle };
  const { Icon } = palette;

  return (
    <span
      data-freshness-chip
      className={`inline-flex items-center gap-1 text-xs font-medium ${className}`}
      style={{ color: palette.textColor }}
      title={freshnessTitle(iso) ?? undefined}
    >
      <Icon className="h-3 w-3 shrink-0" strokeWidth={2.25} aria-hidden style={{ color: palette.color }} />
      {finalLabel}
    </span>
  );
}
