"use client";

import { useEffect, useState } from "react";
import type { Hours } from "@/data/places";
import { formatFullHours, formatWindows, getOpenStatus, hoursForDate, isDisplayOnlyHours, isScheduleEvidenceCurrent, unconfirmedHoliday } from "@/lib/hours";
import { easternDayKey, easternParts } from "@/lib/tz";

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
import { placeHoursTrust } from "@/lib/trust";
import { mayAssertOpenState } from "@/lib/hours-freshness";
import TrustChip from "@/components/ui/TrustChip";
import { ChevronDown, AlertCircle } from "lucide-react";

/** Everything the block says about today, computed against one clock. */
function hoursTodayFacts(hours: Hours, verified: boolean, qualified: boolean, now: Date) {
  const status = getOpenStatus(hours, { verified }, now);
  const dayKey = easternDayKey(now);
  const scheduleCurrent = verified && isScheduleEvidenceCurrent(hours, now);
  const holidayUnconfirmed = unconfirmedHoliday(hours, dayKey);
  return {
    today: hoursForDate(hours, now),
    exception: hours._official?.exceptions.find((item) => item.date === dayKey),
    trust: holidayUnconfirmed
      ? {
          level: "unconfirmed" as const,
          label: "Unconfirmed",
          basis: `${holidayUnconfirmed} hours haven’t been confirmed. Check with the venue before going.`,
        }
      : placeHoursTrust(status, { hours, verified, now }),
    scheduleCurrent,
    holidayUnconfirmed,
    needsNewCheck: Boolean(holidayUnconfirmed) || (qualified ? !scheduleCurrent : (!verified || status.state === "unknown")),
  };
}

/**
 * The weekly schedule disclosure for a place that HAS hours. A place with no
 * schedule renders no hours block at all: its status line under the title
 * already states "Hours not recently confirmed" and the date the hours were
 * last checked, and the page's action bar carries Call and Website.
 *
 * Like LiveOpenStatus, nothing that depends on today is painted from the
 * server. The place page is prerendered and cached, so a build on Tuesday
 * night baked "Hours today · Closed" and a Tuesday trust chip into the HTML a
 * Wednesday-morning visitor received (November 2026 feedback review), and the
 * server and client text disagreed at hydration. Until the first effect sets
 * the visitor's clock, the summary is the plain label and the details hold
 * the weekly table, sources and provenance, which are true on any day. The
 * today line, the trust chip, today's dated exception and the "needs a new
 * check" warning arrive with that first tick, and a minute tick keeps them
 * current.
 */
export default function HoursBlock({
  hours,
  verified = false,
  hoursCheckedAt,
  provenance,
}: {
  hours: Hours;
  verified?: boolean;
  hoursCheckedAt?: string;
  /** Hours source + freshness line (e.g. "Hours from Google, confirmed 3
   *  days ago."). Lives inside the expanded details so it stays honest
   *  without competing with the open/closed dot in the decision zone. */
  provenance?: string;
}) {
  // Null means "not computed in this browser yet" (see the comment above).
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const week = formatFullHours(hours);
  const currentDay = now ? WEEKDAY_KEYS[easternParts(now).weekday] : null;
  const qualification = isDisplayOnlyHours(hours) ? hours._official?.qualification : undefined;
  const todayFacts = now ? hoursTodayFacts(hours,
    mayAssertOpenState(verified, hours._official?.observed_at ?? hoursCheckedAt, now),
    Boolean(qualification), now) : null;
  const label = qualification ? qualification.label : "Hours";

  const disclosure = (
    // PLAIN TOOL: an unboxed disclosure; the page's hairlines frame it.
    <details className="group/hours">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-[var(--app-radius-sm)] py-1 list-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-focus)] [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {/* The SCHEDULE fact, not open/closed: the header's LiveOpenStatus
              is the page's one status voice, and this summary used to
              restate it (the duplicate the July 2026 review flagged). */}
          <span className="text-row-title font-semibold" style={{ color: "var(--app-ink)" }}>
            {todayFacts
              ? `${label} today · ${!todayFacts.needsNewCheck && todayFacts.today ? formatWindows(todayFacts.today) : "Hours not confirmed"}`
              : label}
          </span>
          {todayFacts && <TrustChip signal={todayFacts.trust} className="shrink-0" />}
        </span>
        {/* Keep the rotating icon's corners inside its own box at large text sizes. */}
        <span aria-hidden className="size-4 shrink-0 overflow-clip">
          <ChevronDown
            className="size-full transition-transform group-open/hours:rotate-180 motion-reduce:transition-none"
            style={{ color: "var(--app-ink-3)" }}
          />
        </span>
      </summary>
      <div className="pt-2">
        {todayFacts?.needsNewCheck && (
          <p
            className="mb-2 flex items-start gap-1.5 text-caption leading-relaxed"
            style={{ color: "var(--app-ink-2)" }}
          >
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={2} aria-hidden style={{ color: "var(--app-warning-text)" }} />
            <span>
              {todayFacts.holidayUnconfirmed ? todayFacts.trust.basis : qualification
                ? "This posted schedule needs a new source check. Check the official source before going."
                : "These stored weekly hours are not current enough to confirm a visit. Check the official source before going."}
            </span>
          </p>
        )}
        {hours._official && (
          <p className="mb-2 text-xs" style={{ color: "var(--app-ink-2)" }}>
            {hours._official.kind === "merchant"
              ? hours._official.schedule_kind === "dated_week"
                ? `The business published this schedule for ${hours._official.coverage_from} through ${hours._official.coverage_through}.`
                : qualification
                  ? "Special-date changes may not be included in this posted schedule. Check the official website before going."
                : "The table shows the business's posted weekly hours. Special-date changes may not be included. Check the official website before going."
              : <>{todayFacts?.exception && todayFacts.today ? `${todayFacts.exception.reason}. ` : ""}The table shows normal weekly hours. Dated closures take priority.</>}
          </p>
        )}
        <ul aria-label={qualification ? `${qualification.label} by day` : "Weekly hours"} className="divide-y divide-[var(--app-border)] border-t text-body" style={{ borderColor: "var(--app-border)" }}>
          {week.map((row) => {
            const isToday = currentDay === row.day;
            return (
              <li
                key={row.day}
                aria-current={isToday ? "date" : undefined}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span
                  className={isToday ? "flex flex-wrap items-baseline gap-x-2 font-semibold" : undefined}
                  style={{ color: isToday ? "var(--app-ink)" : "var(--app-ink-2)" }}
                >
                  {row.label}
                  {isToday && (
                    <span
                      className="font-mono text-caption font-semibold uppercase tracking-[0.1em]"
                      style={{ color: "var(--app-cool-text)" }}
                    >
                      Today
                    </span>
                  )}
                </span>
                <span
                  className={`text-right tabular-nums${isToday ? " font-semibold" : ""}`}
                  style={{ color: "var(--app-ink)" }}
                >
                  {isToday && todayFacts?.holidayUnconfirmed ? "Hours not confirmed" : formatWindows(row.windows)}
                </span>
              </li>
            );
          })}
        </ul>
        {hours._official && (
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
            <a href={hours._official.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline">{qualification ? `Official ${qualification.label.toLowerCase()}` : hours._official.kind === "merchant" ? "Official business hours" : "Official branch hours"}</a>
            {hours._official.closures_url && <a href={hours._official.closures_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline">FCPL holiday closures</a>}
          </p>
        )}
        {provenance && (
          <p className="mt-2 text-caption" style={{ color: "var(--app-ink-3)" }}>
            {provenance}
          </p>
        )}
      </div>
    </details>
  );
  if (!qualification) return disclosure;
  return (
    <section aria-label={qualification.label} className="space-y-2">
      <p className="text-sm leading-relaxed" style={{ color: "var(--app-ink-2)" }}>
        {todayFacts && !todayFacts.scheduleCurrent && <span className="font-medium">Previously posted: </span>}
        {qualification.note}
      </p>
      {disclosure}
    </section>
  );
}
