import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Star } from "lucide-react";
import type { MergedFieldHappyHour } from "@/lib/loaders/fieldNotesDb";
import OfferEvidence from "@/components/happy/OfferEvidence";
// eslint-disable-next-line no-restricted-imports -- SERVER component (no "use client"): loader imports render server-side and never enter the client bundle
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { parseHappyHour, type HHWindow } from "@/lib/happyHour";
import { OfferSchedule, OfferUntil } from "./OfferSchedule";
import { isCurrentOffer, offerExpiresAt, offerTransitionAt, venueOfferWindow } from "@/lib/offer-confidence";
import { dealQuality } from "@/lib/happyHourDeal";
import DealLines from "@/components/happy/DealLines";
import { PlaceMedallion } from "@/components/place/PlaceMedallion";
import { CategoryShapeGlyph } from "@/components/place/CategoryBadge";
import { hasTodayPhotoAppearanceReview } from "@/lib/today/place-photo-appearance";

/**
 * HappyHourWallet — the happy hours ON NOW, on /today.
 *
 * Owner arc landed here: fuller, more VISUAL, more DETAILED cards. Each live
 * pour is a rich card — a venue PHOTO thumbnail (readable, on the side, never a
 * dark full-bleed scrim), the serif venue name + its Google rating, the deal
 * (gold hook + what you actually get), and a verified status line (when it
 * runs till + the town). Shown as a clean list of full cards (the tight wallet
 * overlap hid too much detail), most urgent first, capped with a "+N more" door
 * to the full guide.
 *
 * Honest + self-hiding: drawn from the verified Field Notes moat, filtered to
 * windows that include right now (Eastern). Server component.
 */

const SHOW_CAP = 3;

function easternParts(now: Date): { day: number; min: number } {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const wd: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { day: wd[get("weekday")] ?? 0, min: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
}

function fmtMin(m: number): string {
  if (m >= 1440) return "close";
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const mer = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return mm === 0 ? `${h12} ${mer}` : `${h12}:${String(mm).padStart(2, "0")} ${mer}`;
}

/** Category shape plate fallback when no verified venue photo is on file. */
function PhotoFallback({ category }: { category: string }) {
  return (
    <div
      aria-hidden
      className="grid h-full w-full place-items-center border"
      style={{
        background: "var(--app-bg-sunken)",
        borderColor: "var(--app-border)",
      }}
    >
      <CategoryShapeGlyph slug={category} size="lg" />
    </div>
  );
}

type LivePour = {
  note: MergedFieldHappyHour["happy_hour"];
  expiresAt: number;
  slug: string;
  name: string;
  category: string;
  town?: string;
  photo?: string;
  rating?: number;
  deal: string;
  endsAt: number; // Eastern minutes; 1440 = close
  lastCall: boolean;
};

type NextPour = {
  note: MergedFieldHappyHour["happy_hour"];
  expiresAt: number;
  slug: string;
  name: string;
  category: string;
  photo?: string;
  deal: string;
  label: string;
};

/** Only surface a later window on this day while the note remains current. */
function nextPour(now: Date, entries: MergedFieldHappyHour[]): NextPour | null {
  const { day, min } = easternParts(now);
  let best: { slug: string; start: number; note: MergedFieldHappyHour["happy_hour"] } | null = null;
  for (const v of entries) {
    if (!isCurrentOffer(v.happy_hour, now) || !clientPlaceBySlug(v.slug, now)) continue;
    for (const w of parseHappyHour(v.happy_hour.schedule)) {
      if (!w.days.includes(day) || w.start <= min || (best && w.start >= best.start)) continue;
      if (!isCurrentOffer(v.happy_hour, new Date(offerTransitionAt(now, w.start)))) continue;
      best = { slug: v.slug, start: w.start, note: v.happy_hour };
    }
  }
  if (!best) return null;
  const p = clientPlaceBySlug(best.slug, now);
  if (!p) return null;
  const time = fmtMin(best.start);
  const label = "Scheduled " + time;
  return {
    slug: best.slug,
    name: p.name,
    category: p.category,
    photo: p.google_photo_url,
    note: best.note,
    expiresAt: offerExpiresAt(best.note, now, best.start),
    deal: best.note.details ?? "",
    label,
  };
}

export default function HappyHourWallet({ now, entries }: { now: Date; entries: MergedFieldHappyHour[] }) {
  const { day, min } = easternParts(now);
  const fallback = <Link href="/search?q=happy+hour" className="tap-44">Search for happy hours</Link>;

  const pours: LivePour[] = [];
  for (const v of entries) {
    if (!isCurrentOffer(v.happy_hour, now)) continue;
    const windows = parseHappyHour(v.happy_hour.schedule);
    const live = windows.find((w: HHWindow) => w.days.includes(day) && min >= w.start && min < w.end);
    if (!live) continue;
    const p = clientPlaceBySlug(v.slug, now);
    if (!p) continue;
    const venue = venueOfferWindow(p, now);
    if (!venue) continue;
    const expiresAt = offerExpiresAt(v.happy_hour, now, live.end, venue.venueOpenUntil);
    if (expiresAt <= now.getTime()) continue;
    pours.push({
      expiresAt,
      note: v.happy_hour,
      slug: v.slug,
      name: p.name,
      category: p.category,
      town: p.municipality ? (MUNICIPALITY_BY_SLUG[p.municipality]?.name ?? undefined) : undefined,
      photo: hasTodayPhotoAppearanceReview(v.slug, p.google_photo_url ?? null, undefined, now)
        ? p.google_photo_url : undefined,
      rating: p.google_rating,
      deal: v.happy_hour.details || "",
      endsAt: live.end,
      lastCall: live.end < 1440 && live.end - min <= 30,
    });
  }
  if (pours.length === 0) {
    // Later today: surface the NEXT verified pour rather than vanish, so the
    // wedge stays present + useful. Returns null only if nothing is scheduled.
    const next = nextPour(now, entries);
    if (!next) return null;
    return (
      <OfferSchedule checkedAt={now.getTime()} deadlines={[next.expiresAt]} fallback={fallback}>
      <section aria-labelledby="hh-wallet-eyebrow" className="space-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <h3 id="hh-wallet-eyebrow" className="text-body font-semibold" style={{ color: "var(--app-ink)" }}>
            Happy hour
          </h3>
          <Link href="/search?q=happy+hour" className="tap-44 shrink-0 font-mono text-caption font-semibold uppercase tracking-[0.08em]" style={{ color: "var(--app-link)" }}>
            Search places <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} />
          </Link>
        </div>
        <Link
          href={`/places/${next.slug}`}
          aria-label={`Scheduled happy hour at ${next.name}, ${next.label.toLowerCase()}.`}
          className="tactile-interactive flex items-center gap-3 overflow-hidden rounded-[var(--app-radius-md)] p-2.5"
          style={{
            backgroundColor: "var(--app-bg-elevated-solid)",
            backgroundImage: "var(--app-paper-light)",
            boxShadow: "var(--app-elev-1), var(--app-hi), var(--app-edge)",
          }}
        >
          <PlaceMedallion
            requireCurrentAppearance
            appearanceAsOf={now}
            place={{
              slug: next.slug,
              name: next.name,
              category: next.category,
              google_photo_url: next.photo,
            }}
            size={64}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="font-mono text-caption font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--app-ink-3)" }}>
              Later today
            </p>
            <h3 className="truncate font-sans text-body-lg font-semibold leading-tight tracking-[-0.01em]" style={{ color: "var(--app-ink)" }}>
              {next.name}
            </h3>
            <p className="truncate text-meta-lg leading-snug" style={{ color: "var(--app-ink-2)" }}>
              <span className="font-mono font-bold uppercase tracking-[0.06em]" style={{ color: "var(--app-link)" }}>{next.label}</span>
              {next.deal && <span>{"  ·  "}{next.deal}</span>}
            </p>
            <OfferEvidence note={next.note} subject="Happy hour" now={now} />
          </div>
        </Link>
      </section>
      </OfferSchedule>
    );
  }

  // Deal QUALITY leads (a clear figure beats a vague "specials" entry no matter
  // how soon it ends), then last-call urgency, then ending soonest. So the top
  // card is always a clear, actionable deal, never a figureless one.
  const score = (p: LivePour) => dealQuality(p.deal) * 1e6 + (p.lastCall ? 1e5 : 0) + (1440 - p.endsAt);
  pours.sort((a, b) => score(b) - score(a));
  const shown = pours.slice(0, SHOW_CAP);
  const n = pours.length;
  const countExpiresAt = Math.min(...pours.map(pour => pour.expiresAt));

  return (
    <OfferSchedule checkedAt={now.getTime()} deadlines={[countExpiresAt, ...shown.map(pour => pour.expiresAt)]} fallback={fallback}>
    <section aria-labelledby="hh-wallet-eyebrow" className="space-y-2.5">
      {/* LIVE masthead — this is the most time-urgent thing on the page, so it
          leads with a confident serif title + a pulsing vermilion ON-NOW line.
          A deliberately different identity from Today's specials' calm Forest
          verified-seal dossier below: vermilion live language = "act before it
          ends," so the "now" section reads as the priority. */}
      <div className="flex items-end justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <h3 id="hh-wallet-eyebrow" className="font-sans text-lead font-semibold leading-none tracking-tight" style={{ color: "var(--app-ink)" }}>
            Happy hour
          </h3>
          <OfferUntil expiresAt={countExpiresAt}>
          <p className="mt-1.5 flex items-center gap-1.5 font-mono text-caption font-bold uppercase tracking-[0.12em]" style={{ color: "var(--app-link)" }}>
            <span aria-hidden className="live-dot h-1.5 w-1.5 rounded-full" style={{ background: "var(--app-brand)" }} />
            {n} {n === 1 ? "deal" : "deals"} available now
          </p>
          </OfferUntil>
        </div>
        <Link href="/search?q=happy+hour" className="tap-44 shrink-0 font-mono text-caption font-semibold uppercase tracking-[0.08em]" style={{ color: "var(--app-link)" }}>
          Search places <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} />
        </Link>
      </div>

      {/* Rich photo cards — each shows the venue, rating, the full deal, and a
          verified status line. */}
      <ul className="space-y-2">
        {shown.map((pour) => {
          const tab = pour.endsAt >= 1440 || pour.expiresAt < offerTransitionAt(now, pour.endsAt)
            ? "On now · check end time"
            : `${pour.lastCall ? "Last call" : "On now"} · till ${fmtMin(pour.endsAt)}`;
          return (
            <OfferUntil key={pour.slug} expiresAt={pour.expiresAt}>
            <li>
              <Link
                href={`/places/${pour.slug}`}
                aria-label={`${pour.name}${pour.deal ? `: ${pour.deal.replace(/[.!?]+$/, "")}` : ""}. Happy hour: ${tab.toLowerCase()}.`}
                className="tactile-interactive relative flex items-center gap-3 overflow-hidden rounded-[var(--app-radius-md)] py-2.5 pl-3 pr-2.5"
                style={{
                  backgroundColor: "var(--app-bg-elevated-solid)",
                  backgroundImage: "var(--app-paper-light)",
                  boxShadow: "var(--app-elev-1), var(--app-hi), var(--app-edge)",
                }}
              >
                {/* Vermilion live edge — the at-a-glance "this is happening now"
                    cue that sets the live board apart from the briefing dossier. */}
                <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: pour.lastCall ? "var(--app-brand-press)" : "var(--app-brand)" }} />

                {/* Photo thumbnail — text stays on paper beside it (readable). */}
                <div className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-[var(--app-radius-sm)]" style={{ backgroundColor: "var(--app-brand-2)" }}>
                  {pour.photo ? (
                    <Image
                      src={pour.photo}
                      alt=""
                      fill
                      unoptimized={pour.photo.startsWith("/api/place-photo")}
                      sizes="72px"
                      className="object-cover"
                    />
                  ) : (
                    <PhotoFallback category={pour.category} />
                  )}
                </div>

                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  {/* Live timing leads — the urgent fact ("till 7 PM"), in
                      vermilion, as a small badge so it reads before the deal. */}
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-caption font-bold uppercase tracking-[0.08em]"
                      style={{
                        background: `color-mix(in srgb, ${pour.lastCall ? "var(--app-brand-press)" : "var(--app-brand)"} 12%, transparent)`,
                        color: "var(--app-link)",
                      }}
                    >
                      <span aria-hidden className="live-dot h-1 w-1 rounded-full" style={{ background: "currentColor" }} />
                      {tab}
                    </span>
                    {pour.rating != null && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-caption tabular-nums" style={{ color: "var(--app-ink-3)" }}>
                        <Star className="h-3 w-3" strokeWidth={0} fill="var(--app-accent-press)" aria-hidden />
                        {pour.rating.toFixed(1)}
                      </span>
                    )}
                  </div>

                  {/* Venue + town. */}
                  <h3 className="truncate font-sans text-body-lg font-semibold leading-tight tracking-[-0.01em]" style={{ color: "var(--app-ink)" }}>
                    {pour.name}
                    {pour.town ? <span className="font-sans text-meta font-normal" style={{ color: "var(--app-ink-3)" }}>{"  ·  "}{pour.town}</span> : null}
                  </h3>

                  {/* The deal: each discount on its own line, figure glued to
                      what it's for (never a bare number). */}
                  {pour.deal ? (
                    <DealLines deal={pour.deal} max={2} vague={dealQuality(pour.deal) === 0} className="space-y-0.5 text-meta-lg" />
                  ) : (
                    <p className="text-meta-lg leading-snug" style={{ color: "var(--app-ink-2)" }}>Specials</p>
                  )}
                  <OfferEvidence note={pour.note} subject="Happy hour" now={now} />
                </div>
              </Link>
            </li>
            </OfferUntil>
          );
        })}
      </ul>

    </section>
    </OfferSchedule>
  );
}
