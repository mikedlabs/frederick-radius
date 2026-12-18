import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social-metadata";
import Link from "next/link";
import { List } from "lucide-react";
import { getMonthEvents } from "@/lib/loaders/calendar";
import MonthGrid from "@/components/event/MonthGrid";
import { easternDayKey } from "@/lib/tz";
import { isIsoCalendarDate } from "../../../../../../scripts/lib/iso-calendar-date.mjs";

export const metadata: Metadata = {
  alternates: { canonical: "/events/calendar" },
  title: "Events calendar",
  description: "Browse Frederick County events by month and day.",
  ...socialMetadata({
    title: "Events calendar",
    description: "Browse Frederick County events by month and day.",
    url: "/events/calendar",
  }),
};

export const revalidate = 1800;

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string | string[]; d?: string | string[] }>;
}) {
  const { m, d } = await searchParams;
  const now = new Date();
  const today = easternDayKey(now);
  const month = typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : today.slice(0, 7);
  // Every day has a native destination before hydration. Only a real date in
  // this displayed month can select the server-rendered day panel.
  const initialDay = isIsoCalendarDate(d) && d.slice(0, 7) === month
    ? d
    : today.slice(0, 7) === month ? today : null;
  const [y, mo] = month.split("-").map(Number);
  const { byDay, total, sourceHealth } = await getMonthEvents(new Date(Date.UTC(y, mo - 1, 1, 12)), now);

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-caption font-medium uppercase tracking-[0.1em]" style={{ color: "var(--app-ink-3)" }}>
              Monthly calendar
            </p>
            <h1 className="font-serif text-heading font-semibold tracking-tight" style={{ color: "var(--app-ink)" }}>
              Events calendar
            </h1>
          </div>
          <Link
            href="/events"
            className="tap-44 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:bg-[var(--app-bg-sunken)]"
            style={{ borderColor: "var(--app-border)", color: "var(--app-ink-2)" }}
          >
            <List className="h-3.5 w-3.5" strokeWidth={2} aria-hidden /> List view
          </Link>
        </div>
        <p className="text-xs" style={{ color: "var(--app-ink-3)" }}>
          Official calendars and event feeds are combined here. Tap a day to see its listings.
        </p>
      </header>

      {sourceHealth.degraded && (
        <p role="status" className="text-sm" style={{ color: "var(--app-ink-2)" }}>
          {sourceHealth.unavailable.join(" ")} Some listings may be missing.
        </p>
      )}
      <MonthGrid month={month} initialDay={initialDay} nowMs={now.getTime()} byDay={byDay} total={total} degraded={sourceHealth.degraded} />
    </div>
  );
}
