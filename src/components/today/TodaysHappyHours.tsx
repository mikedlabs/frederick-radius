import Link from "next/link";
import { ArrowRight, Clock, PlusCircle } from "lucide-react";
import OfferEvidence from "@/components/happy/OfferEvidence";
import { OfferSchedule, OfferUntil } from "./OfferSchedule";
import { isCurrentOffer, offerExpiresAt, offerTransitionAt, venueOfferWindow, type OfferEvidence as CheckedOffer } from "@/lib/offer-confidence";
import { getMergedHappyHours } from "@/lib/loaders/fieldNotesDb";
// eslint-disable-next-line no-restricted-imports -- SERVER component: client index never enters client bundle here
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { parseHappyHour, type HHWindow } from "@/lib/happyHour";
import { dealQuality } from "@/lib/happyHourDeal";
import DealLines from "@/components/happy/DealLines";
import { CategoryShapeGlyph } from "@/components/place/CategoryBadge";

const SHOW_CAP = 6;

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

type TodayHappyHourRow = {
  slug: string;
  name: string;
  category: string;
  categoryLabel: string;
  town: string;
  deal: string;
  status: "live" | "later";
  timeBadge: string;
  note: CheckedOffer;
  sortKey: number;
  expiresAt: number;
};

/**
 * Promoted "Today's happy hours" section in /today's main reading spine.
 * Draws from sourced field-notes records, highlights active and
 * later-today windows in Eastern time, and always prints honest check dates.
 */
export default async function TodaysHappyHours({ now }: { now: Date }) {
  const { day, min, dayLabel } = easternNowParts(now);
  const entries = await getMergedHappyHours(now);
  const rows: TodayHappyHourRow[] = [];

  for (const entry of entries) {
    if (!isCurrentOffer(entry.happy_hour, now)) continue;
    const place = clientPlaceBySlug(entry.slug, now);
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
    const venue = live && venueOfferWindow(place, now);
    if (live && venue) {
      const expiresAt = offerExpiresAt(entry.happy_hour, now, live.end, venue.venueOpenUntil);
      if (expiresAt <= now.getTime()) continue;
      rows.push({
        slug: entry.slug,
        name: place.name,
        category: place.category,
        categoryLabel,
        town,
        deal,
        status: "live",
        expiresAt,
        timeBadge: live.end >= 1440 || expiresAt < offerTransitionAt(now, live.end)
          ? "On now · check end time"
          : `On now · till ${fmtMin(live.end)}`,
        note: entry.happy_hour,
        sortKey: -100_000 - dealQuality(deal) * 1_000 + live.end,
      });
      continue;
    }

    if (later && isCurrentOffer(entry.happy_hour, new Date(offerTransitionAt(now, later.start)))) {
      rows.push({
        slug: entry.slug,
        name: place.name,
        category: place.category,
        categoryLabel,
        town,
        deal,
        status: "later",
        expiresAt: offerExpiresAt(entry.happy_hour, now, later.start),
        timeBadge:
          later.end >= 1440 || offerExpiresAt(entry.happy_hour, now) < offerTransitionAt(now, later.end)
            ? `${dayLabel} · scheduled ${fmtMin(later.start)}`
            : `${dayLabel} · ${fmtMin(later.start)} to ${fmtMin(later.end)}`,
        note: entry.happy_hour,
        sortKey: later.start * 10 - dealQuality(deal) * 100,
      });
    }
  }

  // Keep the legacy anchor available when the final window passes.
  const empty = (
      <section id="happy-hours" aria-labelledby="today-happy-hours-heading" className="mt-6 border-t pt-5">
        <h2 id="today-happy-hours-heading" className="font-semibold">Happy hours</h2>
        <p className="text-sm">Check with the venue for current offers.</p>
      </section>
  );
  if (!rows.length) return empty;

  rows.sort((a, b) => a.sortKey - b.sortKey);
  const shown = rows.slice(0, SHOW_CAP);
  const liveCount = rows.filter((r) => r.status === "live").length;
  const laterCount = rows.length - liveCount;
  const countExpiresAt = Math.min(...rows.map(row => row.expiresAt));

  return (
    <OfferSchedule checkedAt={now.getTime()} deadlines={[countExpiresAt, ...shown.map(row => row.expiresAt)]} fallback={empty}>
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
            className="editorial-heading text-title font-extrabold leading-tight"
            style={{ color: "var(--app-ink)" }}
          >
            Today&apos;s happy hours
          </h2>
          <OfferUntil expiresAt={countExpiresAt}>
          <p className="mt-1 text-meta-lg" style={{ color: "var(--app-ink-2)" }}>
            {liveCount > 0
              ? laterCount > 0 ? `${liveCount} on now, ${laterCount} scheduled later.` : `${liveCount} on now.`
              : `${laterCount} scheduled later today. Check with the venue.`}
          </p>
          </OfferUntil>
        </div>
        <div className="flex items-center gap-[10px]">
          <Link
            href="/search?q=happy+hour"
            prefetch={false}
            className="tap-44 inline-flex min-h-[44px] items-center gap-[4px] text-meta-lg font-semibold"
            style={{ color: "var(--app-link)" }}
          >
            <span>Search places</span>
            <ArrowRight className="h-[14px] w-[14px]" aria-hidden />
          </Link>
        </div>
      </div>

      <ul className="mt-3 min-w-0 divide-y border-y" style={{ borderColor: "var(--app-border)" }}>
        {shown.map((row) => (
          <OfferUntil key={row.slug} expiresAt={row.expiresAt}>
          <li className="min-w-0">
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
                  <p className="min-w-0 max-w-full truncate text-body-lg font-semibold leading-snug" style={{ color: "var(--app-ink)" }}>
                    {row.name}
                    <span className="font-normal text-meta-lg" style={{ color: "var(--app-ink-3)" }}>
                      {" · "}{row.town}
                    </span>
                  </p>
                  <span
                    className="telemetry-mono inline-flex max-w-full shrink-0 items-center gap-[6px] rounded-full border px-[8px] py-[2px] text-caption font-bold"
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
                    className="text-small"
                  />
                ) : (
                  <p className="text-small" style={{ color: "var(--app-ink-2)" }}>
                    Check specials with the venue.
                  </p>
                )}
                <OfferEvidence note={row.note} subject="Happy hour" now={now} />
              </div>
            </Link>
          </li>
          </OfferUntil>
        ))}
      </ul>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-meta-lg" style={{ color: "var(--app-ink-3)" }}>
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
    </OfferSchedule>
  );
}
