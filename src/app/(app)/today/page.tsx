import type { Metadata } from "next";
import { cookies } from "next/headers";
import { parseScope, SCOPE_COOKIE, type Scope } from "@/lib/scope";
import { Suspense } from "react";
import TodayCard from "@/components/today/TodayCard";
import { WeatherPending } from "@/components/today/TodayWeatherView";
import TodayPlanTonightLink from "@/components/today/TodayPlanTonightLink";
import { easternDayKey } from "@/lib/tz";
import { buildHorizonBounds } from "@/lib/eventHorizon";
import OnNowBand from "@/components/today/OnNowBand";
import CivicAlerts from "@/components/today/CivicAlerts";
import MastheadNotes from "@/components/today/MastheadNotes";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import FromYourSaved from "@/components/today/FromYourSaved";
// CreekHairline removed in the pleasant-layout pass — it was a
// decorative divider between weather/discovery and action; the
// reorder makes the divider unnecessary.

import { loadTodayEventSnapshot } from "@/lib/loaders/todayEventSnapshot";
import guideIndex from "@/components/today/TodayGuideIndex.module.css";
import FreshnessGuard from "@/components/today/FreshnessGuard";
import TomorrowPreview from "@/components/today/TomorrowPreview";
import WeatherSafeGoldenHour from "@/components/today/WeatherSafeGoldenHour";
import { getNwsForecast } from "@/lib/integrations/nws";
import { FREDERICK_CENTER } from "@/lib/geo";
import { leanFromForecast, wetWindowEnd } from "@/lib/today/weatherLean";
import EventSheetBoundary from "@/components/event/EventSheetBoundary";
import PlaceSheetBoundary from "@/components/place/PlaceSheetBoundary";
import { TodayQuickNeeds } from "@/components/today/TodayAsk";
import LocalNewsBrief, { LocalNewsLoading } from "@/components/news/LocalNewsBrief";
import { todayFrame } from "@/lib/today/masthead";
import { formatEasternDateline } from "@/lib/format/easternClock";
import DaypartNeeds from "@/components/today/DaypartNeeds";
import CravingStrip from "@/components/now/CravingStrip";
import { buildDaypartRows } from "@/lib/loaders/daypartPicks";
import TodayEventsRecovery from "@/components/today/TodayEventsRecovery";
import {
  selectTodayEvents,
} from "@/lib/today-events";
import { eventCardVisual, parseRecoveryEventVisual } from "@/components/event/eventVisuals";
import LocalMapGuide from "@/components/today/LocalMapGuide";
import DashboardPicks from "@/components/today/DashboardPicks";
import DashboardPlan from "@/components/today/DashboardPlan";
import DayPreview from "@/components/today/DayPreview";
import { DayPhoto, DayPhase, DayControls } from "@/components/today/DayScenes";
import TodayTransit from "@/components/transit/TodayTransit";
import dashboard from "@/components/today/Dashboard.module.css";
import TodayMasthead from "@/components/today/TodayMasthead";
import TodayGeographicDoorway from "@/components/today/TodayGeographicDoorway";
import TodayOutingAndUpdates from "@/components/today/TodayOutingAndUpdates";
import TodaysHappyHours from "@/components/today/TodaysHappyHours";
import { getOpenNowSnapshot, publicPlaceBySlug, isOperationalPlaceSlug } from "@/lib/loaders/places";
import { isDestinationCategory, isRecommendable } from "@/lib/relevance";
import { LOCAL_DISCOVERY_IDENTITIES } from "@/lib/today/discovery-places";
import { publicDataSnapshot } from "@/lib/public-data-snapshot";
import { downtownFeatureForToday, weekendGuideDateLabel } from "@/lib/today/local-outing-guides";
import { buildSwappableOutingCatalog } from "@/lib/today/swappable-outings";
import styles from "@/components/today/TodayLayout.module.css";

/**
 * Now — the daily briefing.
 *
 * Spine (top to bottom — matches the render below):
 *
 *   1. Identity       → active alerts and the time-aware masthead
 *   2. Conditions     → one verified weather glance before browsing
 *   3. Find and see   → one Find doorway, then exact scoped place photographs
 *                       before the current local answers
 *   4. Current local answers → one location-aware place answer, saved choices,
 *                             then a short event program
 *   5. Keep exploring → four practical shortcuts and the category index
 *   6. Plan the rest  → scheduled utilities, sports, light, and tomorrow
 *   7. Local guides   → secondary local guides, collapsed
 *
 * (The old generated "best move now" card was removed 2026-06-18 because it
 *  promoted ideas without enough evidence. Today may recommend carefully when
 *  time, distance, availability, conditions, and source confidence support the
 *  choice. It must explain the reason and stay quiet on low-confidence days.)
 *
 * What got cut in this pass:
 *   • Answers lead (AnswerCards) — the section only ever rendered the
 *                                  "On tonight" card (open-now + weekend
 *                                  answers were already removed); the
 *                                  event lead now lives in What's on.
 *   • RightNowStrip (On deck)    — overlapped the Upcoming events
 *                                  section and TimeToggle below
 *   • PrimaryActionCard (Plan)   — overlapped MoreSheet's Plan tool
 *
 * What got cut in earlier passes (preserved here for archeology):
 *   • HistoryPulse     — editorial filler; one rotating fact ≠ daily utility
 *   • FromAboveTile    — the photography book has its own home (kept the
 *                        FromAboveCta footer)
 *   • HiddenSectionsBar — managing hidden sections is a feature for a page
 *                        that has too many; a page with 7 sections doesn't
 *   • The /discover crosslink + "More around Frederick" divider
 *   • Hidden Frederick footer doors
 *   • StatStrip "Across Frederick County"  — generic counts, no signal
 *   • PhotoMosaic "Looks like Frederick"   — pretty but redundant
 *   • RedditPulse                          — noisy subreddit posts
 *   • MunicipalityStrip                    — towns reachable via /m
 *   • DecorativeDivider variants           — visual filler
 */
// generateMetadata (not a static object) so the share card is the DAILY
// almanac card: the Eastern day is baked into the image URL, which makes
// each day a distinct URL — social caches can never serve yesterday's
// "today". The date is computed in Eastern time.
export async function generateMetadata(): Promise<Metadata> {
  const day = easternDayKey(new Date());
  const description =
    "Use current conditions and posted listings to decide what to do in Frederick County today.";
  return {
    alternates: { canonical: "/today" },
    title: "Today in Frederick County",
    description,
    openGraph: {
      title: "Today in Frederick County",
      description,
      images: [
        {
          url: `/api/og?type=almanac&day=${day}`,
          width: 1200,
          height: 630,
          alt: `The Frederick County almanac for ${day}`,
        },
      ],
    },
  };
}


// Event lead selection lives in src/lib/today/tonight so Today surfaces one
// agreed headliner and removes duplicate feed occurrences from the rows below.

// Bounded cached data can be reused; the HTML respects the request area.
export const revalidate = 300;

const STATIC_COUNTY_SYMBOL = Symbol.for("frederick-radius.today.static-county");

export default async function HomePage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const staticRoute = Boolean(
    (query as Record<PropertyKey, unknown>)[STATIC_COUNTY_SYMBOL],
  );
  const rawArea = Array.isArray(query.in) ? query.in[0] : query.in;
  const initialScope = parseScope(rawArea === undefined ? (await cookies()).get(SCOPE_COOKIE)?.value : rawArea) ?? "county";
  const now = new Date();
  const downtown = downtownFeatureForToday(now);
  const outingCatalog = buildSwappableOutingCatalog(now);
  const frame = todayFrame(easternStartHour(now.toISOString()));

  // ONE bounded snapshot read, created here but intentionally NOT awaited.
  // The expensive live-feed fan-out belongs to the warm/archive crons, never a
  // visitor request. Suspense can stream UI, but it cannot end a serverless
  // invocation while an async subtree is still working; starting the live
  // assembly here therefore let one pathological feed parser hold /today open
  // for the full 300-second platform timeout. The durable archive is the
  // last-known-good copy of that same unified set. Its read cancels after
  // one second, falls back to curated rows, and carries an honest degraded signal.
  const eventsPromise = loadTodayEventSnapshot(now);

  // WEATHER-CONDITIONAL COMPOSITION — a wet hour leads the daypart shelf with
  // indoor picks; a 92°+ hour adds cool-down picks. Start the cached NWS read
  // now, but do not await it in the page root. The ordinary shelf is the
  // immediate Suspense fallback and the weather-aware ordering streams within
  // 400ms, so a slow provider cannot delay the document shell or masthead.
  const forecastForLean = Promise.race([
    getNwsForecast(FREDERICK_CENTER).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 400)),
  ]);
  const baseDaypartRows = buildDaypartRows(now, null);
  const countyConfirmedOpenCount = getOpenNowSnapshot(now).count;
  // The route builder can only be seeded by a real, eligible destination.
  // Resolve those identities here so the catalog stays off the client.
  const starters = LOCAL_DISCOVERY_IDENTITIES.flatMap(({ slug }) => {
    const place = publicPlaceBySlug(slug);
    return place && isDestinationCategory(place.category) && isRecommendable(place)
      && isOperationalPlaceSlug(slug, now) ? [slug] : [];
  });

  // Keep the location-aware answer mounted on every render. LocationChip's
  // shared town lens is applied by DaypartNeeds through /api/want; replacing
  // this component with an event headline made a town change look completely
  // inert on any day with a promoted draw. Events still get their editorial
  // feature after the scoped event shortlist below.
  const decisionLead = (
    <Suspense fallback={<OpenPlaceLead rows={baseDaypartRows} note={null} countyConfirmedOpenCount={countyConfirmedOpenCount} />}>
      <WeatherAwareOpenPlaceLead
        now={now}
        baseRows={baseDaypartRows}
        forecastPromise={forecastForLean}
        countyConfirmedOpenCount={countyConfirmedOpenCount}
      />
    </Suspense>
  );

  // These are useful today, but not all of them are live: a first pitch,
  // published special, market, or parking plan may still be hours away. Keep
  // them out of the first decision slot so it remains one honest answer.
  const availableToday = (
    <div id="on-now" style={{ scrollMarginTop: "calc(var(--app-topbar-h, 56px) + 12px)" }}>
      <Suspense fallback={null}>
        <OnNowBand now={now} eventsPromise={eventsPromise} />
      </Suspense>
    </div>
  );

  // The event program streams inside its own Suspense boundary.
  const whatsOn = (
    <div id="whats-on" style={{ scrollMarginTop: "calc(var(--app-topbar-h, 56px) + 12px)" }}>
      <Suspense fallback={null}>
        <WhatsOn eventsPromise={eventsPromise} now={now} initialScope={initialScope} />
      </Suspense>
    </div>
  );

  return (
    // Sheet boundary in lean-surface mode: today's rails deliberately keep
    // the event corpus out of the client payload, so a tap on any event
    // link opens the sheet on a skeleton and fetches just that event.
    // Real anchors, SEO, and modified clicks all pass through untouched.
    <EventSheetBoundary fetchMissing className="relative">
      <PlaceSheetBoundary fetchMissing>

      {/* Stale-shell guard (June-9 review P0): a cached SW/CDN shell can
          present a days-old render as "Right now." The client compares the
          render day with the device day — silently reloads once, then
          shows an honest "this page is from {day}" banner. Fresh pages
          render nothing. */}
      <FreshnessGuard renderedAtIso={now.toISOString()} />

      {/* ── HEADS UP — an ACTIVE civic alert (NWS/NPS: warning, closure,
          incident) LEADS the entire page (owner call: alerts before the
          header). It's the one thing that changes whether anything else on the
          page matters, so nothing — not even the weather hero — sits above it.
          Self-hides when nothing is active (the common case), and the
          :not(:empty) wrapper means it then costs the ordinary day zero space:
          no phantom gap above the sky hero. */}
      <Suspense fallback={null}>
        <div className={styles.alerts}>
          <CivicAlerts compact />
        </div>
      </Suspense>

      {/* Only the photograph, daylight and picks follow the preview clock.
          Reports retain their own clocks and scope. */}
      <DayPreview initial={now.getTime()}>
        <div className={dashboard.frame}>
          <div className={dashboard.grid} data-today-dashboard>
            <TodayMasthead
              title={frame.title}
              shortTitle="Frederick"
              dateline={formatEasternDateline(now)}
              photo={<DayPhoto />}
              phase={<DayPhase />}
              controls={<DayControls />}
              weather={
                <Suspense fallback={<WeatherPending />}>
                  <TodayCard density="masthead" />
                </Suspense>
              }
            />
            <div className={dashboard.picks}>
              <Suspense fallback={null}>
                <DashboardPicks eventsPromise={eventsPromise} now={now} initialScope={initialScope} />
              </Suspense>
            </div>
            <div className={dashboard.transit}><TodayTransit /></div>
            <div className={dashboard.plan}>
              <Suspense fallback={null}>
                <DashboardPlan starters={starters} eventsPromise={eventsPromise} now={now} initialScope={initialScope} />
              </Suspense>
            </div>
          </div>
        </div>
      </DayPreview>

      <div data-today-briefing className={styles.briefing}>
      {/* Reviewed local photographs lead to their actual places. Task links
          retain the selected area; imagery never promises current conditions.
          The URL or mirrored scope cookie identifies their initial area without a provider request. */}
      <TodayGeographicDoorway guidePhotos={{ ...downtown, weekendLabel: weekendGuideDateLabel(now) }} outingCatalog={outingCatalog} initialScope={initialScope} staticRoute={staticRoute} />
      <div data-today-current-content className={styles.currentContent}>
        <div aria-label="Places for your area" className={styles.places}>
          {/* The selected-area recommendation and personal saves are one
              visible choice group. Saving a photo or recommendation uses the
              same confirmed membership, independently of opening hours. */}
          {decisionLead}
          <Suspense fallback={null}><FromYourSaved /></Suspense>
        </div>
      <div data-today-events className={styles.events}>
        {whatsOn}
      </div>
      </div>

      {/* Today's happy hours promoted into the main reading spine */}
      <Suspense fallback={null}>
        <TodaysHappyHours now={now} />
      </Suspense>

      {/* News follows the first local answers. Feed work stays bounded and
          streams independently from weather and the durable event snapshot. */}
      <Suspense fallback={<LocalNewsLoading />}>
        <LocalNewsBrief />
      </Suspense>

      {/* Daily county snapshot and Claim/Add listing entry */}
      <Suspense fallback={null}>
        <TodayDailyReturnSignals eventsPromise={eventsPromise} now={now} />
      </Suspense>

      <section aria-labelledby="today-explore-heading" className={styles.quickNeeds}>
        <h2 id="today-explore-heading" className={styles.utilityHeading}>Practical information</h2>
        {/* Keep all four utility doors together once, after the current local
            answers, with the existing category disclosure below them. */}
        <TodayQuickNeeds><CravingStrip /></TodayQuickNeeds>
        <div className={styles.planLink}>
          <Suspense fallback={null}><TodayPlanTonightLink /></Suspense>
        </div>
      </section>
      <LocalMapGuide />

      </div>

      <CollapsibleSection
        title="Plan the rest"
        preview={<span aria-hidden="true" className={guideIndex.date}>
          <span>{now.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short" })}</span>
          <b>{now.toLocaleDateString("en-US", { timeZone: "America/New_York", day: "numeric" })}</b>
        </span>}
        storageKey="fr.today.plan-rest"
        defaultOpen={false}
        headingLevel={2}
        className="today-plan-rest today-disclosure mt-8 border-t pt-2 [&>h2>button]:min-h-11"
      >
        <div role="group" aria-label="Useful today">
          {availableToday}

          {/* Tonight's light is a scheduled fact like the rest of this chapter.
              It self-hides outside its evening window and in bad weather. */}
          <Suspense fallback={null}>
            <WeatherSafeGoldenHour now={now} />
          </Suspense>

          {/* A forward answer for the night owl. Self-hides during the day; once
              the current day is nearly spent it offers one tomorrow move. */}
          <Suspense fallback={null}>
            <TomorrowPreview now={now} eventsPromise={eventsPromise} />
          </Suspense>

          <MastheadNotes now={now} />
        </div>
      </CollapsibleSection>
      </PlaceSheetBoundary>
    </EventSheetBoundary>
  );
}

// ─── Event-dependent slices ──────────────────────────────────────────────
// Thin async server components that each await the ONE shared events promise
// and render an existing leaf component with its existing props. Moving the
// await + derivation off HomePage into these <Suspense>-bounded children is
// what lets the static chrome paint before the feeds resolve.

type EventsPromise = ReturnType<typeof loadTodayEventSnapshot>;
type DaypartRows = ReturnType<typeof buildDaypartRows>;

/** The non-event first move is already a live, location-aware answer. Keeping
 * it in one helper means the Suspense fallback and the quiet-day result use the
 * exact same component, rows, weather lean, ranking, and trust language. */
function OpenPlaceLead({
  rows,
  note,
  countyConfirmedOpenCount,
}: {
  rows: DaypartRows;
  note: string | null;
  countyConfirmedOpenCount?: number;
}) {
  return (
    <DaypartNeeds
      rows={rows}
      note={note}
      variant="brief"
      countyConfirmedOpenCount={countyConfirmedOpenCount}
    />
  );
}

/** Weather-aware ordering is a progressive enhancement. The ordinary local
 * shelf paints immediately while the cached forecast settles; a cold weather
 * provider can never delay Today's document shell or masthead. */
async function WeatherAwareOpenPlaceLead({
  now,
  baseRows,
  forecastPromise,
  countyConfirmedOpenCount,
}: {
  now: Date;
  baseRows: DaypartRows;
  forecastPromise: ReturnType<typeof getNwsForecast>;
  countyConfirmedOpenCount?: number;
}) {
  const forecast = await forecastPromise;
  const lean = leanFromForecast(forecast, now);
  const rows = lean ? buildDaypartRows(now, lean) : baseRows;
  // Say when the rain stops, not just that it is out there. The full hourly
  // forecast is already awaited here for a one-word lean; wetWindowEnd walks
  // the same array to the first hour that is no longer wet. It returns null
  // when the feed's window ends while it is still raining, so an unknown end
  // stays unstated rather than becoming a guess.
  const wetEnd = lean === "wet" ? wetWindowEnd(forecast, now) : null;
  // "Indoor picks lead" is a claim about the shelf, so only say it when the
  // shelf agrees. DaypartNeeds opens on the first row that HAS picks; on a wet
  // morning before the museums unlock, coffee leads and the ordering half of
  // the sentence would be false. The weather fact itself is always true and
  // always worth a line.
  const leadCategory =
    rows.find(
      (row) =>
        row.picks.some((place) => place.confidence !== "unconfirmed") ||
        Boolean(row.openingSoon),
    )?.category ??
    rows.find((row) => row.picks.length > 0)?.category ??
    null;
  const leanLeads =
    lean != null &&
    leadCategory != null &&
    !baseRows.some((row) => row.category === leadCategory);
  const note =
    lean === "wet"
      ? wetEnd
        ? `${wetEnd.noun} around until ${wetEnd.endsAtLabel}${leanLeads ? ", so indoor picks lead." : "."}`
        : leanLeads
          ? "Rain is around for a while, so indoor picks lead."
          : "Rain is around for a while."
      : lean === "hot"
        ? leanLeads
          ? "It is a hot one, so cool-down picks lead."
          : "It is a hot one out there."
        : lean === "cold"
          ? leanLeads
            ? "It is cold out, so warm indoor picks lead."
            : "Bundle up, it is cold out there."
          : lean === "mild"
            ? leanLeads
              ? "Mild evening out there, so ice cream and stroll stops lead alongside dinner."
              : "Mild evening out there. Good weather for a creek walk or patio dinner."
            : null;
  return <OpenPlaceLead rows={rows} note={note} countyConfirmedOpenCount={countyConfirmedOpenCount} />;
}

/** Eastern wall-clock hour (0-23) of an ISO instant — the program's
 *  daypart grouping key. */
function easternStartHour(iso: string): number {
  return Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" })
      .format(new Date(iso)),
  );
}

/** The same bounded, source-verified shortlist powers server paint and client recovery. */
async function WhatsOn({ eventsPromise, now, initialScope }: { eventsPromise: EventsPromise; now: Date; initialScope: Scope }) {
  const snapshot = await eventsPromise;
  const events = selectTodayEvents(snapshot.publicEvents, now, 4, (event) =>
    parseRecoveryEventVisual(eventCardVisual(event, { venuePhotos: "free-reviewed" })),
  );
  const initialResponse = snapshot.sourceHealth.degraded && events.length === 0 ? undefined : { events, partial: snapshot.sourceHealth.degraded };
  const weekendFriday = easternDayKey(new Date(buildHorizonBounds(now).weekendStart));
  return <TodayEventsRecovery initialResponse={initialResponse} scoped initialScope={initialScope} weekendFriday={weekendFriday} evening={easternStartHour(now.toISOString()) >= 17} />;
}

async function TodayDailyReturnSignals({
  eventsPromise,
  now,
}: {
  eventsPromise: EventsPromise;
  now: Date;
}) {
  const snapshot = await eventsPromise;
  const todayKey = easternDayKey(now);
  const todayEventsCount = snapshot.publicEvents.filter(
    (event) => easternDayKey(new Date(event.starts_at)) === todayKey,
  ).length;
  let verifiedHoursCount = 0;
  try {
    verifiedHoursCount = publicDataSnapshot().counts.placesWithCurrentHours.value;
  } catch {
    verifiedHoursCount = 0;
  }
  return (
    <TodayOutingAndUpdates
      verifiedHoursCount={verifiedHoursCount}
      upcomingEventsCount={snapshot.publicEvents.length}
      todayEventsCount={todayEventsCount}
      eventsDegraded={snapshot.sourceHealth.degraded}
    />
  );
}
