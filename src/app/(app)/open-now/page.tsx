import type { Metadata } from "next";
import GuideHeader from "@/components/layout/GuideHeader";
import { cookies } from "next/headers";
import Link from "next/link";
import { MapIcon, ArrowRight } from "lucide-react";
import {
  getOpenNowSnapshot,
  likelyOpenPlaces,
  openNowProofModule,
  type PlaceCardData,
} from "@/lib/loaders/places";
import { formatTime } from "@/lib/hours";
import { publicDataSnapshot } from "@/lib/public-data-snapshot";
import { openNowHeaderCopy } from "./coverage-note";
import { openNowNameQualifiers } from "./name-qualifiers";
import { isRecommendable } from "@/lib/relevance";
import { MUNICIPALITY_BY_SLUG, MUNICIPALITIES } from "@/data/municipalities";
import ScopeBar from "@/components/nav/ScopeBar";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import type { LngLat } from "@/lib/geo";
import { resolveServerTownRankingContext } from "@/lib/scope";
import { fieldNotesFor } from "@/lib/loaders/fieldNotes";
import PlaceIndex, { type IndexRow, type IndexSection } from "@/components/place/PlaceIndex";
import FreshnessGuard from "@/components/today/FreshnessGuard";

/**
 * /open-now — the fast list answer to the app's most urgent question.
 *
 * June-9 review §4: "What's open right now?" routed to /map?open=now —
 * a ~2MB Mapbox surface — making the heaviest page in the app the front
 * door for the most time-critical need. The review's rule: question →
 * list answer first → optional map. This page is that list: server-
 * rendered, no Mapbox, ranked from the user's home town (fr_home_muni
 * cookie, downtown fallback) exactly like category pages (C2).
 *
 * Honesty rules:
 *   - The headline count is derived from THE SAME list rendered below,
 *     so the number can never contradict the content (review §7 caught
 *     "146 open" next to "Open now 0" — numbers from different sources).
 *   - Verified-open (Google hours say open) leads; "likely open" places
 *     (curated reliable windows, hours unverified) are labeled as such.
 *   - FreshnessGuard: a cached shell never presents an old evening as
 *     "right now."
 */

export const revalidate = 300;

export const metadata: Metadata = {
  alternates: { canonical: "/open-now" },
  title: "Open now",
  description:
    "Places confirmed open right now in Frederick County, from recently checked hours and ranked from your town.",
  openGraph: {
    title: "Open now",
    description:
      "Places confirmed open right now in Frederick County, from recently checked hours and ranked from your town.",
    images: [{ url: "/api/og", width: 1200, height: 630 }],
  },
};

const STATIC_COUNTY_OPEN_NOW_SYMBOL = Symbol.for("frederick-radius.open-now.static-county");
const EMPTY_COOKIE_STORE = {
  get: (): { value: string } | undefined => undefined,
};

export default async function OpenNowPage({
  searchParams,
}: {
  searchParams?: Promise<{ in?: string | string[] }>;
} = {}) {
  const params = await (searchParams ?? Promise.resolve(undefined));
  const staticRoute = Boolean(
    params && (params as Record<PropertyKey, unknown>)[STATIC_COUNTY_OPEN_NOW_SYMBOL],
  );
  const store = staticRoute ? EMPTY_COOKIE_STORE : await cookies();
  const rawIn = Array.isArray(params?.in) ? params.in[0] : params?.in;
  // Rank from an explicit ?in= URL scope first, then the browsing SCOPE cookie
  // (UX-02), then the long-term home town. A selected town is also a hard
  // boundary. Whole county has no artificial downtown origin, so it uses the
  // same quality-first county order as the category pages even when a home town
  // is saved.
  const rankingContext = resolveServerTownRankingContext(
    rawIn ?? store.get("fr_scope")?.value ?? null,
    store.get("fr_home_muni")?.value ?? null,
  );
  const homeMuni = rankingContext.originMunicipality;
  const homeCentroid: LngLat | null = homeMuni
    ? (MUNICIPALITY_BY_SLUG[homeMuni]?.centroid ?? null)
    : null;
  const origin = homeCentroid ?? undefined;
  const now = new Date();
  const openNowRanking = {
    municipality: rankingContext.filterMunicipality ?? undefined,
    originSource: rankingContext.source,
  };

  // Destinations (food/arts/outdoors/shops) sort above personal-service
  // and civic categories — same rule as the town "worth your time" rail
  // (#500): a counseling office being open is true but it's never the
  // answer to "what's open right now?". Stable sort keeps the quality+
  // proximity order within each group.
  // The shared isOpenNow predicate (open OR closing-soon), so this
  // page's headline and /today's briefing read the same number from
  // the same rule. A place closing in 40 minutes IS open right now;
  // its card already says "closing soon" (2026-06 audit, offender 2).
  const snapshot = getOpenNowSnapshot(now, origin, 0, openNowRanking);
  const verified = snapshot.places;
  const verifiedSlugs = new Set(verified.map((p) => p.slug));
  const likely = likelyOpenPlaces(origin, now, openNowRanking).filter(
    (p) =>
      isRecommendable(p) &&
      openNowProofModule(p) !== null &&
      !verifiedSlugs.has(p.slug),
  );

  const asOf = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(snapshot.asOf));
  const dateline = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
  })
    .format(now)
    .toUpperCase();

  // ── Index rows (the judged card system: serif name, one support line,
  //    one mono data line). Every field here earns its slot by decision
  //    value; what a cell can't say honestly, it doesn't say.
  // Photo URLs ride inline for the first screenful only. Each Google photo
  // token is ~700B of incompressible base64; the 800 this page used to
  // serialize were 88% of its compressed document (322KB -> ~35KB measured
  // 2026-08-19) while roughly 30 ever painted. Rows past the fold hydrate on
  // scroll through PlaceIndex's lazyPhotos path, which answers via the full
  // server loader so the photo-suppression verdicts keep applying. The first
  // rows keep inline URLs so the above-the-fold anchors paint with the page
  // (and prioritizeFirstPhoto keeps its subject).
  const inlinePhotoSlugs = new Set(
    verified
      .filter((p) => p.google_photo_url)
      .slice(0, 6)
      .map((p) => p.slug),
  );
  // A repeated name gets a qualifier computed over exactly the rows printed
  // below (see openNowNameQualifiers).
  const likelyShown = likely.slice(0, 12);
  const nameQualifiers = openNowNameQualifiers([...verified, ...likelyShown]);
  const toRow = (p: PlaceCardData, withStatus: boolean): IndexRow => {
    const cat = CATEGORY_BY_SLUG[p.category];
    // Support line takes CURATED intel only (known_for); scraped blurbs leak
    // first-person marketing copy ("We are a new family owned…") and schedule
    // fragments. A hook that restates the place name or runs long says
    // nothing at cell size — category alone is honest support.
    const rawHook = p.known_for?.[0] ?? "";
    const hook =
      rawHook &&
      rawHook.length <= 52 &&
      !rawHook.toLowerCase().startsWith(p.name.toLowerCase().slice(0, 10))
        ? rawHook
        : "";
    const s = p.open_status;
    let status: IndexRow["status"] = null;
    let closesMin: number | null = null;
    if (withStatus && (s.state === "open" || s.state === "closing-soon")) {
      const closes = s.closesAt;
      const [hh, mm] = closes.split(":").map(Number);
      closesMin = Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : null;
      // A close in the small hours (midnight, 1am, 2am) is TOMORROW's clock:
      // without the day rollover, "Until 12am" sorts as the soonest close on
      // the closing-soonest sort when it is in fact the latest.
      if (closesMin != null && closesMin < 300) closesMin += 1440;
      if (s.state === "open" && s.allDay) {
        status = { kind: "open", label: "Open 24 hours" };
        closesMin = 2879;
      } else if (s.state === "closing-soon" || (s.state === "open" && s.closingSoon)) {
        status = { kind: "soon", label: `Closes ${formatTime(closes)}` };
      } else {
        status = { kind: "open", label: `Until ${formatTime(closes)}` };
      }
    }
    const fn = fieldNotesFor(p.slug);
    const mark = fn?.happy_hour
      ? "happy hour"
      : fn?.deals?.length
        ? "deal"
        : fn?.insider?.length || fn?.parking
          ? "field notes"
          : null;
    return {
      slug: p.slug,
      name: p.name,
      meta: [cat?.name ?? p.category, nameQualifiers.get(p.slug), hook].filter(Boolean).join(" · "),
      photo: inlinePhotoSlugs.has(p.slug) ? p.google_photo_url ?? null : null,
      category: p.category,
      accent: cat?.color ?? "var(--app-ink-2)",
      status,
      closesMin,
      rating:
        p.google_rating != null && (p.google_rating_count ?? 0) >= 20 ? p.google_rating : null,
      mark,
      // No printed distance on /open-now: ranking uses the town centroid,
      // and a centroid-to-place figure would read as YOUR distance.
      distance: null,
    };
  };

  // Three honest sections: what you'd cross town for, split eat-and-drink
  // first (the most common "open now" intent), everything everyday last.
  const eat: IndexRow[] = [];
  const todo: IndexRow[] = [];
  const shop: IndexRow[] = [];
  const everyday: IndexRow[] = [];
  for (const p of verified) {
    const row = toRow(p, true);
    const proofModule = openNowProofModule(p);
    if (proofModule === "eat-drink") eat.push(row);
    else if (proofModule === "things-to-do") todo.push(row);
    else if (proofModule === "shop-local") shop.push(row);
    else everyday.push(row);
  }
  const sections: IndexSection[] = [
    { key: "eat", label: "Eat & drink", rows: eat },
    { key: "todo", label: "Things to do", rows: todo },
    { key: "shop", label: "Shops & markets", rows: shop },
    { key: "everyday", label: "Everyday & services", rows: everyday },
  ];
  // A supporting sentence must never take the page down, so a snapshot that
  // cannot be built leaves the coverage sentence out. openNowHeaderCopy owns
  // when that sentence may print (only beside the count lede).
  let coverage: { current: number; total: number } | null = null;
  try {
    const { counts } = publicDataSnapshot();
    coverage = { current: counts.placesWithCurrentHours.value, total: counts.activePublicPlaces.value };
  } catch {
    coverage = null;
  }
  const { lede, coverageNote } = openNowHeaderCopy({
    confirmedOpen: snapshot.count,
    likelyOpen: likely.length,
    currentHours: coverage?.current ?? null,
    totalPlaces: coverage?.total ?? null,
  });

  const likelySections: IndexSection[] = [
    {
      key: "likely",
      label: "Likely open · check hours",
      rows: likelyShown.map((p) => toRow(p, false)),
    },
  ];

  return (
    <div className="relative space-y-6">
      <FreshnessGuard renderedAtIso={now.toISOString()} />

      <GuideHeader title="Open now" href="/today" parent="Today" detail={`${dateline} · ${asOf} Eastern`}>
        {lede}
        {/* Supporting detail under the count lede, never the headline: the
            list covers only the places whose hours are current, and /trust
            shows the same count. */}
        {coverageNote && (
          <>
            {" "}
            {coverageNote}{" "}
            <Link
              href="/trust"
              className="tap-44-y inline-block font-semibold underline underline-offset-2"
              style={{ color: "var(--app-ink-2)" }}
            >
              How Radius checks data
            </Link>
          </>
        )}
      </GuideHeader>

      {/* Where the list ranks from — always shown, always changeable, writes
          the shared scope (beta feedback 2026-07-12: no way to change location
          once set). Carries the "ranked from X" that used to ride the count
          line, now interactive. */}
      <ScopeBar
        current={homeMuni}
        selectedTown={rankingContext.filterMunicipality}
        municipalities={MUNICIPALITIES.map((m) => ({ slug: m.slug, name: m.name }))}
      />

      {verified.length > 0 ? (
        <PlaceIndex sections={sections} prioritizeFirstPhoto lazyPhotos />
      ) : (
        <p className="text-[14px]" style={{ color: "var(--app-ink-2)" }}>
          {/* Only promise the "below" list when it actually renders (likely
              can be empty overnight or in a sparse scope). Otherwise point at
              the map link that follows, so the copy never references a section
              that isn't there. */}
          {likely.length > 0
            ? "These places are usually open at this hour based on their posted schedules. Check before you go."
            : "Open the map to look for places nearby, or check back a little later."}
        </p>
      )}

      {likely.length > 0 && <PlaceIndex sections={likelySections} showSort={false} lazyPhotos />}

      {/* Optional map fallback — the review's rule: list answer first,
          map second. This is the ONE door into the heavy surface. */}
      <Link
        href="/map?mode=browse&open=now"
        className="tactile-interactive group flex min-h-[52px] items-center gap-3 border-y px-1 py-2.5"
        style={{
          borderColor: "var(--app-border)",
        }}
      >
        <MapIcon
          className="h-[18px] w-[18px] shrink-0"
          strokeWidth={2.25}
          style={{ color: "var(--app-link)" }}
          aria-hidden
        />
        <span className="min-w-0 flex-1 text-[14px] font-medium" style={{ color: "var(--app-ink-2)" }}>
          View open places on the map
        </span>
        <ArrowRight
          className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5"
          strokeWidth={2.5}
          style={{ color: "var(--app-link)" }}
          aria-hidden
        />
      </Link>
    </div>
  );
}
