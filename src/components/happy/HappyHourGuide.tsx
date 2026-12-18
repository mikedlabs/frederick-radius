"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Search, X } from "lucide-react";
import HappyHourBrowser, { happyHourConfirmed, happyHourVenue, usePlacePhotoFailure, type HHRow } from "./HappyHourBrowser";
import { dealHook, splitDeal, figureCount, dealQuality } from "@/lib/happyHourDeal";
import { happyHourTime } from "@/lib/happyHour";
import { isOpenNow } from "@/lib/hours";
import { useOfferClock } from "@/components/today/OfferSchedule";
import { recordedDayTimeZone } from "@/lib/trust";
import DealLines from "@/components/happy/DealLines";

/**
 * HappyHourGuide — "The Last Pour", /happy-hour as a live city-magazine bar
 * guide (picked from a 5-direction design panel: top-scored on beauty +
 * cleverness + brand-fit + making the amount-off the hero).
 *
 * The page opens on a COVER STORY: the single most time-sensitive pour right
 * now (on-now, ending soonest), as a full-bleed photo with the venue name in
 * serif and its extracted deal hook ("50% OFF", "$5 DRAFTS") set huge in gold
 * mono. A venue with no usable photograph gets the same lead as a text cover
 * (see Cover). Below is THE GUIDE: a leader-dotted priced index where every line is
 * "VENUE ········· $5 MARGARITAS" — a serif name, a real dotted leader, the
 * gold mono hook flush-right, like a wine list's contents page. The amount-off
 * is welded to the name as the hero, exactly as asked.
 *
 * The editorial frame IS the live engine: the cover re-casts as windows open
 * and last-call hits (a shared evidence clock, seeded server-side so first paint
 * is honest with no hydration flash). Honest throughout: "on now" only from a
 * real parsed window; no-number deals read "Specials" (never a faked figure);
 * unparseable schedules sit in a calm closing column; a "Now / All week" toggle
 * flips to the day-by-day planner. Ordered by live-status, not by town (the
 * data is mostly Frederick, so town chapters would fragment the index).
 */

const DAY_ABBR = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function fmtMin(m: number): string {
  if (m >= 1440) return "close";
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const mer = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return mm === 0 ? `${h12} ${mer}` : `${h12}:${String(mm).padStart(2, "0")} ${mer}`;
}

function untilLabel(mins: number): string {
  if (mins <= 0) return "now";
  if (mins < 60) return `in ${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `in ${h}h` : `in ${h}h ${m}m`;
}

type Kind = "live" | "later" | "other" | "unconfirmed";
type Item = {
  r: HHRow;
  hook: string | null;
  kind: Kind;
  endsAt?: number;
  lastCall?: boolean;
  startsAt?: number;
  day?: number; // for "other": the soonest future day it runs
};

function classify(rows: HHRow[], at: Date) {
  const { day, min: nowMin } = happyHourTime(at);
  const live: Item[] = [];
  const later: Item[] = [];
  const other: Item[] = [];
  const unconfirmed: Item[] = [];
  const varies: HHRow[] = [];

  for (const r of rows) {
    if (!r.windows.length) { varies.push(r); continue; }
    const hook = dealHook(r.deal);
    const todays = r.windows.filter((w) => w.days.includes(day)).sort((a, b) => a.start - b.start);
    const liveWin = todays.find((w) => nowMin >= w.start && nowMin < w.end);
    const venue = liveWin && happyHourVenue(r, at);
    if (!happyHourConfirmed(r, at) || (venue && !isOpenNow(venue) && venue.state !== "closed")) {
      unconfirmed.push({ r, hook, kind: "unconfirmed" });
      continue;
    }
    if (liveWin && venue && isOpenNow(venue)) {
      live.push({ r, hook, kind: "live", endsAt: liveWin.end, lastCall: liveWin.end < 1440 && liveWin.end - nowMin <= 30 });
      continue;
    }
    const upcoming = todays.find((w) => w.start > nowMin);
    if (upcoming) {
      later.push({ r, hook, kind: "later", startsAt: upcoming.start });
      continue;
    }
    if (venue?.state === "closed") continue;
    // Runs on another day: find the soonest future occurrence (1..7 ahead).
    for (let i = 1; i <= 7; i++) {
      const d = (day + i) % 7;
      const w = r.windows.filter((x) => x.days.includes(d)).sort((a, b) => a.start - b.start)[0];
      if (w) {
        other.push({ r, hook, kind: "other", day: d, startsAt: w.start });
        break;
      }
    }
  }
  // Deal QUALITY leads every section (clear figures above vague), then the
  // section's own urgency tie-breaker — so a clear deal never sinks below a
  // figureless "specials" entry just because the vague one ends sooner.
  const q = (it: Item) => dealQuality(it.r.deal);
  live.sort((a, b) => q(b) - q(a) || Number(b.lastCall) - Number(a.lastCall) || (a.endsAt! - b.endsAt!));
  later.sort((a, b) => q(b) - q(a) || a.startsAt! - b.startsAt!);
  // Other: quality, then day distance from today, then start time.
  other.sort((a, b) => q(b) - q(a) || ((a.day! - day + 7) % 7) - ((b.day! - day + 7) % 7) || a.startsAt! - b.startsAt!);

  return { live, later, other, varies, unconfirmed };
}

/** Cover-worthiness, DEAL QUALITY FIRST: a figure-bearing deal (tier >= 1)
 *  always beats a vague one (tier 0) no matter how good its photo or how soon
 *  it ends, so the hero never leads with "specials at the bar". Within a tier,
 *  a photo carries the full-bleed, then last-call urgency. */
function coverScore(it: Item): number {
  return dealQuality(it.r.deal) * 1000 + (it.r.photo ? 100 : 0) + (it.lastCall ? 40 : 0);
}

/** The status tab + label for the cover, by kind. */
function coverTab(it: Item): { label: string; tone: "live" | "lastcall" | "soon" } {
  if (it.kind === "live") {
    if (it.lastCall) return { label: `Last call · till ${fmtMin(it.endsAt!)}`, tone: "lastcall" };
    return { label: it.endsAt! >= 1440 ? "On now · till close" : `On now · till ${fmtMin(it.endsAt!)}`, tone: "live" };
  }
  if (it.kind === "later") return { label: `Next pour · opens ${fmtMin(it.startsAt!)}`, tone: "soon" };
  return { label: `Opens ${DAY_ABBR[it.day!]} · ${fmtMin(it.startsAt!)}`, tone: "soon" };
}

function CoverBadge({ it, className = "" }: { it: Item; className?: string }) {
  const tab = coverTab(it);
  const live = tab.tone !== "soon";
  // Press variants, not the raw tokens: this badge carries white 10px text,
  // and neither the brand red nor the plum holds 4.5:1 under white.
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.08em] ${className}`}
      style={{ background: live ? "var(--app-brand-press)" : "var(--app-accent-press)", color: "var(--app-on-brand)" }}
    >
      {live && <span aria-hidden className="live-dot h-1 w-1 rounded-full" style={{ background: "var(--app-on-brand)" }} />}
      {tab.label}
    </span>
  );
}

/** The deal under the venue name. A single clean discount gets the big figure
 *  (the punch the lead needs); a multi-part deal shows its clauses stacked
 *  (figure glued to each item, never one ripped out); a vague-at-source entry
 *  shows a muted honest line. `onPhoto` is the white-on-scrim palette. */
function CoverDeal({ deal, onPhoto }: { deal?: string; onPhoto: boolean }) {
  const figure = onPhoto ? "color-mix(in srgb, var(--app-accent) 72%, var(--app-on-brand))" : "var(--app-accent-text)";
  const tone = onPhoto ? "onPhoto" : "ink";
  if (!deal) {
    return <p className="mt-2 font-serif text-[20px] font-semibold" style={{ color: figure }}>Specials</p>;
  }
  const figs = figureCount(deal);
  if (figs === 0) {
    return <DealLines deal={deal} tone={tone} vague className="mt-2 max-w-prose text-[14px]" />;
  }
  const { hook, rest } = splitDeal(deal);
  if (figs === 1 && hook) {
    const subject = rest && rest.toLowerCase() !== hook.toLowerCase() ? rest : "";
    return (
      <>
        <p className="mt-1.5 font-serif text-[40px] font-bold leading-none tracking-[-0.01em]" style={{ color: figure }}>{hook}</p>
        {subject && (
          <p className="mt-1.5 max-w-prose text-[15px] font-medium leading-snug" style={{ color: onPhoto ? "color-mix(in srgb, var(--app-on-brand) 92%, transparent)" : "var(--app-ink-2)" }}>
            {subject}
          </p>
        )}
      </>
    );
  }
  return <DealLines deal={deal} max={3} tone={tone} className="mt-2 max-w-prose space-y-1 text-[15px] font-medium" />;
}

/**
 * The lead pour. With a photograph it is a full-bleed cover: the venue and its
 * deal sit on a fixed dark scrim. With no photograph (none on file, or the
 * photo proxy answered with its failure signal) it is a text cover on the
 * normal elevated surface in theme ink, so it reads in both appearances and
 * nothing stands in for a photo.
 */
function Cover({ it, bloom }: { it: Item; bloom?: boolean }) {
  const { src, imageProps } = usePlacePhotoFailure(it.r.photo);
  const link = {
    href: `/places/${it.r.slug}`,
    "aria-label": `${it.r.name}${it.hook ? `: ${it.hook}` : ""}${it.r.deal ? `. ${it.r.deal}` : ""}`,
  };
  const pop = bloom ? " pop-in" : "";

  if (!src) {
    return (
      <Link
        {...link}
        data-happy-cover="text"
        className={`tactile-interactive block rounded-[var(--app-radius-lg)] border p-4${pop}`}
        style={{ borderColor: "var(--app-border)", background: "var(--app-bg-elevated)", boxShadow: "var(--app-elev-1), var(--app-hi)" }}
      >
        <CoverBadge it={it} />
        {it.r.town && <p className="mt-3 font-mono text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--app-ink-3)" }}>{it.r.town}</p>}
        <h2 className="mt-0.5 font-serif text-[26px] font-semibold leading-[1.02] tracking-[-0.01em]" style={{ color: "var(--app-ink)" }}>{it.r.name}</h2>
        <CoverDeal deal={it.r.deal} onPhoto={false} />
      </Link>
    );
  }

  return (
    <Link
      {...link}
      data-happy-cover="photo"
      className={`tactile-interactive relative block aspect-[16/9] overflow-hidden rounded-[var(--app-radius-lg)]${pop}`}
      // A fixed dark ground: the white cover text has to read before the
      // photo paints, and while a failed photo is still being detected.
      style={{ background: "var(--app-media-ink)", boxShadow: "var(--app-elev-1), var(--app-hi)" }}
    >
      <Image key={src} {...imageProps} src={src} alt="" fill sizes="(max-width: 640px) 100vw, 640px" unoptimized={src.startsWith("/api/place-photo")} className="object-cover" />
      {/* Bottom scrim for legibility + a faint warm sheen up top. The scrim is
          the fixed media ink: --app-ink turns light in dark appearance and
          would wash out the white cover text. */}
      <div aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(to top, color-mix(in srgb, var(--app-media-ink) 92%, transparent) 4%, color-mix(in srgb, var(--app-media-ink) 60%, transparent) 34%, transparent 62%), linear-gradient(to bottom, color-mix(in srgb, var(--app-accent) 14%, transparent), transparent 30%)" }} />
      <CoverBadge it={it} className="absolute left-3 top-3" />
      <div className="absolute inset-x-0 bottom-0 p-4">
        {it.r.town && <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: "color-mix(in srgb, var(--app-accent) 60%, var(--app-on-brand))" }}>{it.r.town}</p>}
        <h2 className="mt-0.5 font-serif text-[26px] font-semibold leading-[1.02] tracking-[-0.01em]" style={{ color: "var(--app-on-brand)" }}>{it.r.name}</h2>
        <CoverDeal deal={it.r.deal} onPhoto />
      </div>
    </Link>
  );
}

/** Compact venue row. Timing stays visible; town and deal sit below it. */
function PricedRow({ it, nowMin }: { it: Item; nowMin: number }) {
  const live = it.kind === "live";
  const sub = it.kind === "unconfirmed" ? it.r.schedule :
    it.kind === "live"
      ? it.lastCall ? `last call · till ${fmtMin(it.endsAt!)}` : it.endsAt! >= 1440 ? "till close" : `till ${fmtMin(it.endsAt!)}`
      : it.kind === "later"
        ? `opens ${fmtMin(it.startsAt!)} · ${untilLabel(it.startsAt! - nowMin)}`
        : `${DAY_ABBR[it.day!]} ${fmtMin(it.startsAt!)}`;
  return (
    <Link href={`/places/${it.r.slug}`} aria-label={`${it.r.name}${it.r.deal ? `: ${it.r.deal}` : ""}`} className="tactile-interactive group block py-1.5">
      <div className="flex min-w-0 items-baseline gap-2">
        {live && <span aria-hidden className="live-dot mb-0.5 h-1.5 w-1.5 shrink-0 self-center rounded-full" style={{ background: "var(--app-brand)" }} />}
        <span className="min-w-0 flex-1 truncate font-serif text-[15.5px] font-semibold tracking-[-0.01em]" style={{ color: "var(--app-ink)" }}>{it.r.name}</span>
        <span className="max-w-[52%] text-right font-mono text-[11px] font-bold uppercase tracking-[0.04em]" style={{ color: live ? "var(--app-link)" : "var(--app-ink-3)" }}>{sub}</span>
      </div>
      {it.r.town && <span className="mt-0.5 block truncate text-[11px] font-medium" style={{ color: "var(--app-ink-3)" }}>{it.r.town}</span>}
      {/* The deal — figures flow inline (glued to each item), clamped to keep the
          row compact. The full deal is on the place page. */}
      {it.r.deal ? (
        <DealLines deal={it.r.deal} max={4} layout="inline" vague={figureCount(it.r.deal) === 0} className="mt-0.5 line-clamp-2 text-[12.5px]" />
      ) : (
        <p className="mt-0.5 text-[12.5px]" style={{ color: "var(--app-ink-3)" }}>Specials</p>
      )}
    </Link>
  );
}

function IndexSection({ label, count, tone, items, nowMin }: { label: string; count: number; tone: string; items: Item[]; nowMin: number }) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-0.5">
      <div className="flex items-baseline gap-2 pb-0.5">
        <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: tone }}>{label}</h3>
        <span className="font-mono text-[11px] tabular-nums" style={{ color: "var(--app-ink-3)" }}>{count}</span>
      </div>
      <ul className="divide-y" style={{ borderColor: "color-mix(in srgb, var(--app-border) 70%, transparent)" }}>
        {items.map((it) => <li key={it.r.slug}><PricedRow it={it} nowMin={nowMin} /></li>)}
      </ul>
    </section>
  );
}

/**
 * What the completeness strip may say about the source checks. "verified" and
 * the at-source seal need every row's check inside the window. Otherwise the
 * strip counts the current checks, prints the one month every row shares, or
 * says plainly that no row has a current or recorded check. An undated row is
 * never given another row's date.
 */
export function happyHourCheckStrip(
  rows: Pick<HHRow, "verified" | "verifiedCurrent">[],
  windowDays: number,
): { allCurrent: boolean; age: string | null } {
  const current = rows.filter((r) => r.verifiedCurrent === true).length;
  if (rows.length > 0 && current === rows.length) return { allCurrent: true, age: null };
  if (current > 0) {
    return { allCurrent: false, age: `${current} of ${rows.length} checked in the last ${windowDays} days` };
  }
  const labels = rows.map((r) => r.verified).filter((label): label is string => Boolean(label));
  if (labels.length === 0) return { allCurrent: false, age: "check dates not recorded" };
  const shared = new Set(labels);
  if (labels.length === rows.length && shared.size === 1) return { allCurrent: false, age: labels[0] };
  return { allCurrent: false, age: `none checked in the last ${windowDays} days` };
}

export default function HappyHourGuide({
  rows, nowIso, checkWindowDays,
}: {
  rows: HHRow[];
  nowIso: string;
  /** Days a source check counts as current. The server page passes the
   *  loader's window so the strip never restates it as a literal. */
  checkWindowDays: number;
}) {
  const [mode, setMode] = useState<"now" | "week">("now");
  const tick = useOfferClock(rows);
  const at = useMemo(() => new Date(tick ?? nowIso), [tick, nowIso]);
  const { min: nowMin } = happyHourTime(at);
  const [query, setQuery] = useState("");
  const [showAllMore, setShowAllMore] = useState(false);
  const [showAllChecks, setShowAllChecks] = useState(false);
  const [showAllVaries, setShowAllVaries] = useState(false);
  const prevCover = useRef<string | null>(null);
  const [coverBloom, setCoverBloom] = useState(false);

  // Search over venue, town, deal text, and schedule, so "drafts", "oysters",
  // "half off", "wine", or a town/venue narrows the whole guide. Filters the
  // rows BEFORE they're classified, so every section (and the week planner)
  // reflects it. The quick chips just seed common searches.
  const q = query.trim().toLowerCase();
  const searching = q.length > 0;
  const shownRows = useMemo(
    () =>
      searching
        ? rows.filter((r) =>
            `${r.name} ${r.town ?? ""} ${r.deal ?? ""} ${r.schedule}`.toLowerCase().includes(q),
          )
        : rows,
    [rows, q, searching],
  );

  const { live, later, other, varies, unconfirmed } = useMemo(() => classify(shownRows, at), [shownRows, at]);
  const checksVisible = searching || showAllChecks ? unconfirmed : unconfirmed.slice(0, 6);

  // Cover = the best on-now pour to feature, DEAL QUALITY FIRST: prefer a live
  // pour with a real figure (Roasthouse "50% OFF"), ranked by coverScore then
  // ending soonest. A vague "specials" entry is eligible only if literally
  // nothing figure-bearing is live. With nothing live at all, demote honestly
  // to the next to open today, then the soonest this week. Never a faked "now".
  const cover = useMemo(() => {
    if (live.length > 0) {
      const byScore = (a: Item, b: Item) => coverScore(b) - coverScore(a) || (a.endsAt! - b.endsAt!);
      const clearLive = live.filter((x) => dealQuality(x.r.deal) > 0);
      return (clearLive.length > 0 ? [...clearLive] : [...live]).sort(byScore)[0];
    }
    return later[0] ?? other[0] ?? null;
  }, [live, later, other]);
  // While searching the cover is hidden, so don't also strip its spot from the
  // sections — every match should show.
  const coverSlug = searching ? null : cover?.r.slug;
  const liveRest = live.filter((x) => x.r.slug !== coverSlug);
  const laterRest = later.filter((x) => x.r.slug !== coverSlug);
  const otherRest = other.filter((x) => x.r.slug !== coverSlug);
  const moreVisible = searching || showAllMore ? otherRest : otherRest.slice(0, 8);
  const hiddenMoreCount = otherRest.length - moreVisible.length;
  const variesVisible = searching || showAllVaries ? varies : varies.slice(0, 6);
  const hiddenVariesCount = varies.length - variesVisible.length;

  // Animate only a change of venue, not a freshness tick on the same cover.
  useEffect(() => {
    const slug = cover?.r.slug ?? null;
    if (prevCover.current && prevCover.current !== slug) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- transient animation flag fired by the live tick changing the cover; guarded so it can't loop
      setCoverBloom(true);
      const t = setTimeout(() => setCoverBloom(false), 1200);
      prevCover.current = slug;
      return () => clearTimeout(t);
    }
    prevCover.current = slug;
  }, [cover]);

  const liveCount = live.length;
  const townCount = useMemo(() => new Set(rows.map((r) => r.town).filter(Boolean)).size, [rows]);
  const { allCurrent: allChecksCurrent, age: checkAge } = useMemo(
    () => happyHourCheckStrip(rows.map(r => {
      const verifiedCurrent = happyHourConfirmed(r, at);
      let verified = r.verified;
      if (!verifiedCurrent && !verified?.startsWith("last checked")) {
        const stamp = r.last_verified;
        verified = r.verifiedCurrent && stamp && Date.parse(stamp) <= at.getTime()
          ? "last checked " + new Date(stamp).toLocaleDateString("en-US", {
              month: "short", year: "numeric", timeZone: recordedDayTimeZone(stamp),
            })
          : null;
      }
      return { verified, verifiedCurrent };
    }), checkWindowDays),
    [rows, checkWindowDays, at],
  );

  return (
    <div className="space-y-4">
      {/* Completeness strip: answers "what's on now AND how complete is this?"
          at a glance: the live count (vermilion), the listed total + town
          reach, then the at-source seal when every check is current or the
          age of the checks when not (happyHourCheckStrip). The toggle to the
          week planner sits opposite. Counts are supporting detail, never the
          headline. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p data-happy-check-strip className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums" style={{ color: "var(--app-ink-3)" }}>
          <span className="inline-flex items-center gap-1.5 font-bold" style={{ color: liveCount > 0 ? "var(--app-link)" : "var(--app-ink-2)" }}>
            <span aria-hidden className="live-dot h-1.5 w-1.5 rounded-full" style={{ background: liveCount > 0 ? "var(--app-brand)" : "var(--app-ink-3)" }} />
            <span aria-live="polite">{liveCount > 0 ? `${liveCount} on now` : later.length > 0 ? `next ${fmtMin(later[0].startsAt!)}` : "none confirmed now"}</span>
          </span>
          <span aria-hidden>·</span>
          <span style={{ color: "var(--app-ink-2)" }}>{rows.length} {allChecksCurrent ? "verified" : "listed"}</span>
          <span aria-hidden>·</span>
          <span style={{ color: "var(--app-ink-2)" }}>{townCount} {townCount === 1 ? "town" : "towns"}</span>
          <span aria-hidden>·</span>
          {allChecksCurrent ? (
            <span className="font-bold" style={{ color: "var(--app-positive)" }}>&#10003; at source</span>
          ) : (
            <span data-happy-check-age style={{ color: "var(--app-ink-2)" }}>{checkAge}</span>
          )}
        </p>
        <div role="tablist" aria-label="View" className="flex shrink-0 items-center gap-1 rounded-full p-0.5" style={{ background: "var(--app-bg-sunken)", boxShadow: "var(--app-edge)" }}>
          {(["now", "week"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              type="button"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className="tactile-interactive tap-44-y rounded-full px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.1em] transition"
              style={mode === m ? { background: "var(--app-ink)", color: "var(--app-bg)" } : { color: "var(--app-ink-3)" }}
            >
              {m === "now" ? "Now" : "All week"}
            </button>
          ))}
        </div>
      </div>

      {/* Find what you want — a search over venue/town/deal, plus quick taps
          for the common asks. Narrows every section below and the week
          planner, so 26 spots become the handful you're actually after. */}
      <div className="space-y-2">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" strokeWidth={2} style={{ color: "var(--app-ink-3)" }} />
          <input
            type="search"
            inputMode="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search happy hours by deal, venue, or town"
            placeholder="Search: drafts, wine, oysters, a spot…"
            className="w-full rounded-[var(--app-radius-md)] border py-2.5 pl-10 pr-10 text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-accent)]"
            style={{ borderColor: "var(--app-border-strong)", background: "var(--app-bg-elevated-solid)", color: "var(--app-ink)", boxShadow: "var(--app-hi)" }}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="tap-44 absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full" style={{ color: "var(--app-ink-3)" }}>
              <X className="h-4 w-4" strokeWidth={2.2} aria-hidden />
            </button>
          )}
        </div>
        <div className="max-w-full overflow-hidden">
          <ul className="flex max-w-full gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {["Drafts", "Wine", "Cocktails", "Oysters", "Half off", "Wings"].map((label) => {
              const key = label.toLowerCase();
              const on = q === key;
              return (
                <li key={label} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => setQuery(on ? "" : key)}
                    aria-pressed={on}
                    className="inline-flex min-h-11 items-center rounded-full border px-3 py-1.5 text-[12.5px] font-semibold"
                    style={
                      on
                        ? { borderColor: "var(--app-accent)", background: "var(--app-accent)", color: "var(--app-on-brand, #fff)" }
                        : { borderColor: "var(--app-border)", background: "var(--app-bg-elevated)", color: "var(--app-ink-2)" }
                    }
                  >
                    {label}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        {searching && (
          <p role="status" aria-live="polite" className="px-0.5 font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--app-ink-3)" }}>
            {shownRows.length === 0 ? "No matches" : `${shownRows.length} ${shownRows.length === 1 ? "spot" : "spots"} for “${query.trim()}”`}
          </p>
        )}
        {searching && shownRows.length === 0 && (
          <p className="rounded-[var(--app-radius-md)] border px-3.5 py-3 text-[13px] leading-relaxed" style={{ borderColor: "var(--app-border)", background: "var(--app-bg-sunken)", color: "var(--app-ink-2)" }}>
            No happy hour matches “{query.trim()}”. Try a plainer word like “beer” or “wine,” or clear the search.
          </p>
        )}
      </div>

      {mode === "week" ? (
        <HappyHourBrowser rows={shownRows} at={at} />
      ) : (
        <div className="space-y-5">
          {/* The "now" lead — framed by what's actually pouring this minute, so
              the headline is the answer ("pouring now"), not just a photo.
              Hidden while searching: a filtered set wants results, not a pick. */}
          {!searching && cover && (
            <div className="space-y-2">
              <p className="fg-eyebrow flex items-center gap-1.5">
                {cover.kind === "live" ? (
                  <>
                    <span aria-hidden className="live-dot h-1.5 w-1.5 rounded-full" style={{ background: "var(--app-brand)" }} />
                    <span style={{ color: "var(--app-link)" }}>Pouring now · {liveCount} {liveCount === 1 ? "spot" : "spots"}</span>
                  </>
                ) : (
                  <span>{cover.kind === "later" ? "Next pour today" : "Next pour this week"}</span>
                )}
              </p>
              <Cover it={cover} bloom={coverBloom} />
            </div>
          )}

          <IndexSection label="Also pouring now" count={liveRest.length} tone="var(--app-link)" items={liveRest} nowMin={nowMin} />
          <IndexSection label="Opening later today" count={laterRest.length} tone="var(--app-accent-text)" items={laterRest} nowMin={nowMin} />
          <IndexSection label="More this week" count={otherRest.length} tone="var(--app-ink-2)" items={moreVisible} nowMin={nowMin} />
          {hiddenMoreCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAllMore(true)}
              className="min-h-11 w-full border-y text-[13px] font-semibold"
              style={{ borderColor: "var(--app-border)", color: "var(--app-link)" }}
            >
              Show all {otherRest.length} later this week
            </button>
          )}

          <IndexSection label="Check with the venue" count={unconfirmed.length} tone="var(--app-ink-2)" items={checksVisible} nowMin={nowMin} />
          {checksVisible.length < unconfirmed.length && (
            <button
              type="button"
              onClick={() => setShowAllChecks(true)}
              className="min-h-11 w-full border-y text-small font-semibold"
              style={{ borderColor: "var(--app-border)", color: "var(--app-link)" }}
            >
              Show all {unconfirmed.length} unconfirmed schedules
            </button>
          )}

          {/* Schedule varies: listed spots whose hours don't parse to a day. */}
          {varies.length > 0 && (
            <section className="space-y-0.5">
              <div className="flex items-baseline gap-2 pb-0.5">
                <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: "var(--app-ink-3)" }}>Schedule varies</h3>
                <span className="font-mono text-[11px] tabular-nums" style={{ color: "var(--app-ink-3)" }}>{varies.length}</span>
              </div>
              <ul className="divide-y" style={{ borderColor: "color-mix(in srgb, var(--app-border) 70%, transparent)" }}>
                {variesVisible.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/places/${r.slug}`} aria-label={`${r.name}${r.deal ? `: ${r.deal}` : ""}`} className="tactile-interactive block py-1.5">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate font-serif text-[15.5px] font-semibold tracking-[-0.01em]" style={{ color: "var(--app-ink)" }}>{r.name}</span>
                        <span className="max-w-[48%] shrink-0 truncate text-right font-mono text-[11px] uppercase tracking-[0.04em]" style={{ color: "var(--app-ink-3)" }}>{r.schedule}</span>
                      </div>
                      {r.town && <span className="mt-0.5 block truncate text-[11px] font-medium" style={{ color: "var(--app-ink-3)" }}>{r.town}</span>}
                      {r.deal ? (
                        <DealLines deal={r.deal} max={4} layout="inline" vague={figureCount(r.deal) === 0} className="mt-0.5 line-clamp-2 text-[12.5px]" />
                      ) : (
                        <p className="mt-0.5 text-[12.5px]" style={{ color: "var(--app-ink-3)" }}>Specials</p>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
              {hiddenVariesCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllVaries(true)}
                  className="min-h-11 w-full border-t text-[13px] font-semibold"
                  style={{ borderColor: "var(--app-border)", color: "var(--app-link)" }}
                >
                  Show all {varies.length} schedules
                </button>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
