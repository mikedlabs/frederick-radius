import Link from "next/link";
import { CalendarDays, Clock, PlusCircle, ShieldCheck } from "lucide-react";

type TodayOutingAndUpdatesProps = {
  verifiedHoursCount: number;
  upcomingEventsCount: number;
  todayEventsCount: number;
  eventsDegraded?: boolean;
};

/**
 * Daily county snapshot + calm business/organizer "Add or fix your listing" doorway.
 * The primary outing now lives in the swappable hero at the top of Today so it never duplicates.
 */
export default function TodayOutingAndUpdates({
  verifiedHoursCount,
  upcomingEventsCount,
  todayEventsCount,
  eventsDegraded = false,
}: TodayOutingAndUpdatesProps) {
  return (
    <div className="mt-6 min-w-0 max-w-full space-y-6" data-today-return-signals>
      {/* County snapshot today */}
      <section
        aria-labelledby="today-daily-delta-heading"
        data-today-daily-delta
        className="min-w-0 border-t pt-5"
        style={{ borderColor: "var(--app-border)" }}
      >
        <h2
          id="today-daily-delta-heading"
          className="text-[13px] font-bold uppercase tracking-[0.08em]"
          style={{ color: "var(--app-ink-3)" }}
        >
          County snapshot today
        </h2>
        <ul className="mt-3 divide-y border-y" style={{ borderColor: "var(--app-border)" }}>
          <li className="flex min-w-0 items-center justify-between gap-[10px] py-[10px] text-[14px]">
            <span className="flex min-w-0 flex-1 items-center gap-[10px]" style={{ color: "var(--app-ink)" }}>
              <CalendarDays className="h-[16px] w-[16px] shrink-0" style={{ color: "var(--app-link)" }} aria-hidden />
              <span className="min-w-0 break-words">
                {eventsDegraded ? (
                  "Event coverage is temporarily incomplete. Open Events for current listings."
                ) : (
                  <>
                    <strong className="telemetry-mono">{todayEventsCount}</strong> scheduled today and{" "}
                    <strong className="telemetry-mono">{upcomingEventsCount}</strong> verified upcoming listings across the county.
                  </>
                )}
              </span>
            </span>
            <Link
              href="/events"
              prefetch={false}
              className="tap-44 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end text-[13px] font-semibold"
              style={{ color: "var(--app-link)" }}
            >
              Events
            </Link>
          </li>
          <li className="flex min-w-0 items-center justify-between gap-[10px] py-[10px] text-[14px]">
            <span className="flex min-w-0 flex-1 items-center gap-[10px]" style={{ color: "var(--app-ink)" }}>
              <Clock className="h-[16px] w-[16px] shrink-0" style={{ color: "var(--state-open)" }} aria-hidden />
              <span className="min-w-0 break-words">
                <strong className="telemetry-mono">{verifiedHoursCount}</strong> local places carry fresh verified hours checked from official websites and OpenStreetMap.
              </span>
            </span>
            <Link
              href="/open-now"
              prefetch={false}
              className="tap-44 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end text-[13px] font-semibold"
              style={{ color: "var(--app-link)" }}
            >
              Browse open
            </Link>
          </li>
          <li className="flex min-w-0 items-center justify-between gap-[10px] py-[10px] text-[14px]">
            <span className="flex min-w-0 flex-1 items-center gap-[10px]" style={{ color: "var(--app-ink)" }}>
              <ShieldCheck className="h-[16px] w-[16px] shrink-0" style={{ color: "var(--app-cool-text)" }} aria-hidden />
              <span className="min-w-0 break-words">Weather alerts, road closures, and school notices are checked live on County status.</span>
            </span>
            <Link
              href="/pulse"
              prefetch={false}
              className="tap-44 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end text-[13px] font-semibold"
              style={{ color: "var(--app-link)" }}
            >
              Status
            </Link>
          </li>
        </ul>
      </section>

      {/* Add or fix your listing doorway */}
      <section
        aria-label="Local business and organizer listings"
        data-today-claim-listing
        className="flex min-w-0 flex-wrap items-center justify-between gap-[10px] border-y py-[14px]"
        style={{ borderColor: "var(--app-border)" }}
      >
        <div className="min-w-0">
          <p className="text-[15px] font-bold" style={{ color: "var(--app-ink)" }}>
            Run a local business or community event?
          </p>
          <p className="text-[13.5px]" style={{ color: "var(--app-ink-2)" }}>
            Keep your hours, menu, and calendar listings accurate across Frederick County for free.
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-[8px]">
          <Link
            href="/submit/place"
            prefetch={false}
            className="tap-44 tactile-press inline-flex min-h-[44px] max-w-full items-center gap-[6px] rounded-[var(--app-radius-md)] border px-[12px] text-[13px] font-semibold"
            style={{
              borderColor: "var(--app-control-border)",
              background: "var(--app-bg-elevated-solid)",
              color: "var(--app-ink)",
            }}
          >
            <PlusCircle className="h-[16px] w-[16px] shrink-0" aria-hidden />
            <span>Add or fix your listing</span>
          </Link>
          <Link
            href="/submit/event"
            prefetch={false}
            className="tap-44 inline-flex min-h-[44px] items-center px-[8px] text-[13px] font-semibold underline underline-offset-4"
            style={{ color: "var(--app-link)" }}
          >
            Add an event
          </Link>
        </div>
      </section>
    </div>
  );
}
