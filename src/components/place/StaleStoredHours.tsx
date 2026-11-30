"use client";

import { useSyncExternalStore } from "react";
import { AlertCircle, Globe, Phone } from "lucide-react";

const NY_WEEKDAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "long",
});

const emptySubscribe = () => () => {};
const getClientWeekday = () => NY_WEEKDAY.format(new Date());
const getServerWeekday = () => null;

/**
 * Reference-only weekly schedule for places whose only stored hours come from
 * an older Google Places snapshot (for example Aug 2026).
 *
 * Isolation invariant: this component NEVER computes or displays live open or
 * closed status. Live open-now state and Open Right Now filtering stay driven
 * strictly by verified-fresh hours.
 */
export default function StaleStoredHours({
  weekdayLines,
  checkedLabel,
  phone,
  website,
}: {
  weekdayLines: string[];
  checkedLabel: string;
  phone?: string;
  website?: string;
}) {
  // Resolve today's weekday on the client after hydration so cached HTML never
  // highlights yesterday's row or causes a hydration mismatch.
  const today = useSyncExternalStore(
    emptySubscribe,
    getClientWeekday,
    getServerWeekday,
  );

  if (weekdayLines.length === 0) return null;

  return (
    <div
      data-stale-stored-hours
      data-stale-checked-label={checkedLabel}
      className="space-y-3"
    >
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-[var(--app-radius-md)] border px-3.5 py-2.5"
        style={{
          background: "var(--app-warning-tint-14)",
          borderColor: "color-mix(in srgb, var(--app-warning) 30%, var(--app-border))",
        }}
      >
        <AlertCircle
          className="mt-0.5 h-4 w-4 shrink-0"
          strokeWidth={2}
          aria-hidden
          style={{ color: "var(--app-warning-text)" }}
        />
        <div className="min-w-0 space-y-0.5">
          <p
            data-stale-hours-notice
            className="text-[13.5px] font-semibold leading-snug"
            style={{ color: "var(--app-ink)" }}
          >
            Hours last checked {checkedLabel}, may have changed.
          </p>
          <p
            className="text-[12.5px] leading-snug"
            style={{ color: "var(--app-ink-2)" }}
          >
            Shown for reference from stored Google Places data. Live open status uses recently verified hours only, so call or check their website before heading out.
          </p>
        </div>
      </div>

      <ul
        aria-label="Stored weekly hours"
        className="divide-y divide-[var(--app-border)] border-t text-[15px]"
        style={{ borderColor: "var(--app-border)" }}
      >
        {weekdayLines.map((line) => {
          const sep = line.indexOf(":");
          const day = sep >= 0 ? line.slice(0, sep).trim() : line;
          const hoursText = sep >= 0 ? line.slice(sep + 1).trim() : "";
          const isToday = today !== null && day === today;
          return (
            <li
              key={line}
              aria-current={isToday ? "date" : undefined}
              className="flex items-center justify-between gap-3 py-2"
              style={{ borderColor: "var(--app-border)" }}
            >
              <span
                className={isToday ? "font-semibold" : undefined}
                style={{ color: isToday ? "var(--app-ink)" : "var(--app-ink-2)" }}
              >
                {day}
                {isToday && (
                  <span
                    className="ml-2 font-mono text-[10px] font-semibold uppercase tracking-[0.1em]"
                    style={{ color: "var(--app-warning-text)" }}
                  >
                    Today
                  </span>
                )}
              </span>
              <span
                className={`text-right font-mono text-[14px] tabular-nums${isToday ? " font-semibold" : ""}`}
                style={{ color: isToday ? "var(--app-ink)" : "var(--app-ink-2)" }}
              >
                {hoursText}
              </span>
            </li>
          );
        })}
      </ul>

      {(phone || website) && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {phone && (
            <a
              href={`tel:${phone}`}
              data-decision-action="call"
              className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1.5 rounded-[var(--app-radius-md)] border px-3 text-[13px] font-semibold"
              style={{
                borderColor: "var(--app-control-border)",
                background: "var(--app-bg-elevated-solid)",
                color: "var(--app-ink)",
              }}
            >
              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Call to confirm</span>
            </a>
          )}
          {website && (
            <a
              href={website}
              target="_blank"
              rel="noopener noreferrer"
              data-decision-action="website"
              className="tap-44 tactile-press inline-flex min-h-11 items-center gap-1.5 rounded-[var(--app-radius-md)] border px-3 text-[13px] font-semibold"
              style={{
                borderColor: "var(--app-control-border)",
                background: "var(--app-bg-elevated-solid)",
                color: "var(--app-ink)",
              }}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Check official website</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
}
