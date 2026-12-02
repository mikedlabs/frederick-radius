import Link from "next/link";
import { ArrowRight, Clock, PlusCircle } from "lucide-react";
import { fieldNoteCheck, recordedFieldNoteVerificationDate } from "@/lib/loaders/fieldNotes";
import { getMergedHappyHours } from "@/lib/loaders/fieldNotesDb";
// eslint-disable-next-line no-restricted-imports -- SERVER component: client index never enters client bundle here
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { parseHappyHour, type HHWindow } from "@/lib/happyHour";
import { isClosedNow } from "@/lib/hours";
import { dealQuality } from "@/lib/happyHourDeal";
import DealLines from "@/components/happy/DealLines";
import { CategoryShapeGlyph } from "@/components/place/CategoryBadge";

const SHOW_CAP = 6;

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function easternNowParts(now: Date): { day: number; min: number; dayLabel: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const label = get("weekday") || "Today";
  return {
    day: wd[label] ?? 0,
    min: (Number(get("hour")) % 24) * 60 + Number(get("minute")),
    dayLabel: label,
  };
}

function fmtMin(m: number): string {
  if (m >= 1440) return "close";
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const mer = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return mm === 0 ? `${h12} ${mer}` : `${h12}:${String(mm).padStart(2, "0")} ${mer}`;
}

function happyHourCheckedLabel(iso: string | undefined, nowMs: number): string | null {
  const check = fieldNoteCheck(iso, nowMs);
  if (!check) return null;
  if (check.current) {
    return `${check.label.charAt(0).toUpperCase()}${check.label.slice(1)}`;
  }
  const recorded = recordedFieldNoteVerificationDate(iso);
  if (!recorded) return "Confirm on arrival";
  const days = Math.max(1, Math.floor((nowMs - Date.parse(recorded)) / 86_400_000));
  const months = Math.max(2, Math.round(days / 30));
  return `Checked ${months} months ago · confirm on arrival`;
}

type TodayHappyHourRow = {
  slug: string;
  name: string;
  category: string;
  categoryLabel: string;
  town: string;
  deal: string;
  status: "live" | "later" | "upcoming";
  timeBadge: string;
  checkedLabel: string | null;
  sortKey: number;
};

/**
 * Promoted "Today's happy hours" section in /today's main reading spine.
 * Draws from sourced field-notes records (41 venues), highlights active and
 * later-today windows in Eastern time, and always prints honest check dates.
 */
export default async function TodaysHappyHours({ now }: { now: Date }) {
  const { day, min, dayLabel } = easternNowParts(now);
  const entries = await getMergedHappyHours(now);
  const rows: TodayHappyHourRow[] = [];

  for (const entry of entries) {
    const place = clientPlaceBySlug(entry.slug);
    if (!place) continue;
    const windows = parseHappyHour(entry.happy_hour.schedule);
    if (windows.length === 0) continue;

    const todayWindows = windows.filter((w: HHWindow) => w.days.includes(day));
    const live = todayWindows.find((w) => min >= w.start && min < w.end);
    const later = todayWindows
      .filter((w) => w.start > min)
      .sort((a, b) => a.start - b.start)[0];

    const town = MUNICIPALITY_BY_SLUG[place.municipality]?.name ?? place.city;
    const categoryLabel = CATEGORY_BY_SLUG[place.category]?.name ?? place.category;
    const deal = entry.happy_hour.details ?? "";
    const checkedLabel = happyHourCheckedLabel(entry.happy_hour.last_verified, now.getTime());

    if (live && !isClosedNow(place.hours, place.hours_verified ?? false, now)) {
      rows.push({
        slug: entry.slug,
        name: place.name,
        category: place.category,
        categoryLabel,
        town,
        deal,
        status: "live",
        timeBadge: live.end >= 1440 ? "On now · till close" : `On now · till ${fmtMin(live.end)}`,
        checkedLabel,
        sortKey: -100_000 - dealQuality(deal) * 1_000 + live.end,
      });
      continue;
    }

    if (later) {
      rows.push({
        slug: entry.slug,
        name: place.name,
        category: place.category,
        categoryLabel,
        town,
        deal,
        status: "later",
        timeBadge:
          later.end >= 1440
            ? `${dayLabel} · ${fmtMin(later.start)} to close`
            : `${dayLabel} · ${fmtMin(later.start)} to ${fmtMin(later.end)}`,
        checkedLabel,
        sortKey: later.start * 10 - dealQuality(deal) * 100,
      });
    }
  }

  // Fallback when nothing runs today (e.g. quiet late night): show soonest upcoming
  if (rows.length === 0) {
    for (const entry of entries) {
      const place = clientPlaceBySlug(entry.slug);
      if (!place) continue;
      const windows = parseHappyHour(entry.happy_hour.schedule);
      let soonest: { offset: number; start: number; end: number; targetDay: number } | null = null;
      for (const w of windows) {
        for (const d of w.days) {
          let offset = (d - day + 7) % 7;
          if (offset === 0 && w.start <= min) offset = 7;
          const total = offset * 1440 + w.start;
          if (!soonest || total < soonest.offset * 1440 + soonest.start) {
            soonest = { offset, start: w.start, end: w.end, targetDay: d };
          }
        }
      }
      if (!soonest) continue;
      const town = MUNICIPALITY_BY_SLUG[place.municipality]?.name ?? place.city;
      const categoryLabel = CATEGORY_BY_SLUG[place.category]?.name ?? place.category;
      rows.push({
        slug: entry.slug,
        name: place.name,
        category: place.category,
        categoryLabel,
        town,
        deal: entry.happy_hour.details ?? "",
        status: "upcoming",
        timeBadge: `${WEEKDAY_NAMES[soonest.targetDay]} · ${fmtMin(soonest.start)}${soonest.end < 1440 ? ` to ${fmtMin(soonest.end)}` : ""}`,
        checkedLabel: happyHourCheckedLabel(entry.happy_hour.last_verified, now.getTime()),
        sortKey: soonest.offset * 10_000 + soonest.start,
      });
    }
  }

  if (rows.length === 0) return null;

  rows.sort((a, b) => a.sortKey - b.sortKey);
  const shown = rows.slice(0, SHOW_CAP);
  const liveCount = rows.filter((r) => r.status === "live").length;
  const totalToday = rows.filter((r) => r.status === "live" || r.status === "later").length;

  return (
    <section
      id="happy-hours"
      aria-labelledby="today-happy-hours-heading"
      data-today-happy-hours
      className="mt-6 min-w-0 max-w-full border-t pt-5"
      style={{ borderColor: "var(--app-border)" }}
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-[8px]">
        <div className="min-w-0">
          <h2
            id="today-happy-hours-heading"
            className="editorial-heading text-[20px] font-extrabold leading-tight"
            style={{ color: "var(--app-ink)" }}
          >
            Today&apos;s happy hours
          </h2>
          <p className="mt-1 text-[13px]" style={{ color: "var(--app-ink-2)" }}>
            {liveCount > 0
              ? `${liveCount} running right now and ${totalToday} scheduled today across Frederick County.`
              : totalToday > 0
                ? `${totalToday} scheduled later today. Confirm specials on arrival.`
                : "These are the next scheduled happy hours across Frederick County."}
          </p>
        </div>
        <div className="flex items-center gap-[10px]">
          <Link
            href="/search?q=happy+hour"
            prefetch={false}
            className="tap-44 inline-flex min-h-[44px] items-center gap-[4px] text-[13px] font-semibold"
            style={{ color: "var(--app-link)" }}
          >
            <span>All {entries.length} spots</span>
            <ArrowRight className="h-[14px] w-[14px]" aria-hidden />
          </Link>
        </div>
      </div>

      <ul className="mt-3 min-w-0 divide-y border-y" style={{ borderColor: "var(--app-border)" }}>
        {shown.map((row) => (
          <li key={row.slug} className="min-w-0">
            <Link
              href={`/places/${row.slug}`}
              prefetch={false}
              className="group flex min-w-0 items-start gap-[10px] py-[12px] transition hover:opacity-90"
            >
              <span className="mt-[2px] shrink-0">
                <CategoryShapeGlyph slug={row.category} size="md" />
              </span>
              <div className="min-w-0 flex-1 space-y-[4px]">
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-[8px] gap-y-[2px]">
                  <p className="min-w-0 max-w-full truncate text-[15.5px] font-semibold leading-snug" style={{ color: "var(--app-ink)" }}>
                    {row.name}
                    <span className="font-normal text-[13px]" style={{ color: "var(--app-ink-3)" }}>
                      {" · "}{row.town}
                    </span>
                  </p>
                  <span
                    className="telemetry-mono inline-flex max-w-full shrink-0 items-center gap-[6px] rounded-full border px-[8px] py-[2px] text-[11px] font-bold"
                    style={{
                      borderColor: row.status === "live" ? "var(--app-signal)" : "var(--app-border)",
                      background: row.status === "live" ? "var(--app-brand-tint-14)" : "var(--app-bg-sunken)",
                      color: row.status === "live" ? "var(--app-link)" : "var(--app-ink-2)",
                    }}
                  >
                    {row.status === "live" ? (
                      <span aria-hidden className="live-dot h-[6px] w-[6px] rounded-full" style={{ background: "var(--app-signal)" }} />
                    ) : (
                      <Clock className="h-[12px] w-[12px] shrink-0" aria-hidden />
                    )}
                    {row.timeBadge}
                  </span>
                </div>
                {row.deal ? (
                  <DealLines
                    deal={row.deal}
                    max={2}
                    layout="inline"
                    uniform
                    vague={dealQuality(row.deal) === 0}
                    className="text-[13.5px]"
                  />
                ) : (
                  <p className="text-[13.5px]" style={{ color: "var(--app-ink-2)" }}>
                    Specials are posted on site.
                  </p>
                )}
                {row.checkedLabel && (
                  <p className="text-[12px]" style={{ color: "var(--app-ink-3)" }}>
                    {row.checkedLabel}
                  </p>
                )}
              </div>
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px]" style={{ color: "var(--app-ink-3)" }}>
        <span>Schedules come from local field notes and venue menus.</span>
        <Link
          href="/submit/place"
          prefetch={false}
          className="tap-44 inline-flex min-h-11 items-center gap-1.5 font-semibold"
          style={{ color: "var(--app-link)" }}
        >
          <PlusCircle className="h-3.5 w-3.5" aria-hidden />
          <span>Update or add a happy hour</span>
        </Link>
      </div>
    </section>
  );
}
