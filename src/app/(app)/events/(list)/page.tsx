import Link from "next/link";
import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social-metadata";
import { selectEventHighlights } from "@/lib/events/highlights";
import { featuredEventSlugs } from "@/lib/events/featured";
import { ArrowRight, Building2 } from "lucide-react";
import { loadEventArchiveSnapshot } from "@/lib/loaders/todayEventSnapshot";
import { classifyEvent } from "@/lib/events/classify";
import { buildHorizonBounds } from "@/lib/eventHorizon";
import {
  initialEventsForBrowse,
  prepareEventsForBrowse,
  slimEventForBrowse,
  summarizeEventsForBrowse,
} from "@/lib/events/browsePayload";
import { firstScheduleRows } from "@/components/event/scheduleOrder";
import EventsExplorer from "@/components/event/EventsExplorer";
import FreshnessGuard from "@/components/today/FreshnessGuard";
import EventCard from "@/components/event/EventCard";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { itemListJsonLd, jsonLdScript } from "@/lib/seo/jsonld";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { isConfirmedLiveEvent } from "@/lib/events/decision-verification";
import { eventSourceStatement, ticketingSourcesOn } from "@/lib/events/source-statement";

export const metadata: Metadata = {
  alternates: { canonical: "/events" },
  title: "Events",
  description: "Browse event listings from official calendars and ticketing feeds across Frederick County.",
  ...socialMetadata({
    title: "Events",
    description:
      "Browse event listings from official calendars and ticketing feeds across Frederick County.",
    url: "/events",
  }),
};

// 5 min: the "Tonight" hero + weekend buckets are computed against now,
// so a tight window keeps them from drifting stale. This page is now a
// STATIC (ISR) shell — see the restructure note below — so revalidate is
// the ONLY staleness bound; the warm cron keeps the feed caches hot
// underneath, which makes the revalidation render cheap.
export const revalidate = 300;

/** Keep one bounded archive read and the five-minute static route. Await
 * the county schedule before rendering so the browser never needs a script
 * to swap a streaming placeholder for the only usable event links. */
export default async function EventsIndexPage() {
  const now = new Date();
  const snapshot = await loadEventArchiveSnapshot(now, { cache: true });

  return (
    <div className="relative space-y-4">

      {/* Freshness guard (build review): /events is ISR + carries day-relative
          labels ("today", weekday dateline), so a cached shell served on a
          later day would mislabel the calendar. Same self-healing guard /today
          uses: silent one-time reload, then an honest "rendered on {day}" banner. */}
      <FreshnessGuard renderedAtIso={now.toISOString()} />

      <EventsBoard now={now} snapshot={snapshot} />

      {/* ── Honesty footer — static, so it never waits on the feeds. ──── */}
      <footer
        className="max-w-[720px] space-y-1 border-t pt-3 text-caption"
        style={{ borderColor: "var(--app-border)", color: "var(--app-ink-3)" }}
      >
        {/* Honesty footer = TRUE sources only (June-9 automation audit).
            The sentence is built from which sources are switched on, so it
            cannot credit a ticketing feed that is not running. */}
        <p>
          {eventSourceStatement(ticketingSourcesOn())}
        </p>
        <p>
          Missing an event?{" "}
          <Link
            href="/submit/event" prefetch={false}
            className="tap-44-y inline-flex min-h-11 items-center underline"
            style={{ color: "var(--app-link)" }}
          >
            Submit it <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} />
          </Link>
        </p>
      </footer>
    </div>
  );
}

function EventsBoard({ now, snapshot }: {
  now: Date;
  snapshot: Awaited<ReturnType<typeof loadEventArchiveSnapshot>>;
}) {
  const { unified, publicEvents, sourceHealth } = snapshot;
  const civicEvents = unified.filter((e) => classifyEvent(e) === "civic_meeting").map(slimEventForBrowse);
  const reminderEvents = unified.filter((e) => classifyEvent(e) === "town_reminder").map(slimEventForBrowse);
  // Derive liveness from the complete unified public set. Using only the
  // bundled seed catalog omitted legitimately live external-feed events even
  // though the horizon correctly filed them under Happening now.
  const liveSlugs = publicEvents
    .filter((event) => isConfirmedLiveEvent(event, now))
    .map((event) => event.slug);

  // Facet lists, only for values actually present.
  const catSlugs = [...new Set(publicEvents.map((e) => e.category).filter(Boolean))];
  const categories = catSlugs
    .map((s) => ({ slug: s, name: CATEGORY_BY_SLUG[s]?.name ?? s }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const townSlugs = [...new Set(publicEvents.map((e) => e.municipality).filter(Boolean))];
  const towns = townSlugs
    .map((s) => ({ slug: s, name: MUNICIPALITY_BY_SLUG[s]?.name ?? s }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Server-computed window boundaries, in America/New_York wall time, from
  // ONE source: buildHorizonBounds. This carries the weekend fix — when
  // today is Fri/Sat/Sun the "This weekend" window CONTAINS today, instead
  // of the old inline daysToFri math that jumped to NEXT Friday the moment
  // it was already the weekend (so a Saturday showed next weekend). next24
  // is the next Eastern midnight, so "Today" never spills into tomorrow.
  const bounds = buildHorizonBounds(now, new Set(liveSlugs));
  // Build one compact complete collection, then serialize only a useful first
  // window into the page. The complete set stays behind /api/events/browse and
  // is fetched only after an explicit filter, expansion, sort or view change.
  // This is the main /events payload fix: the first response no longer embeds
  // hundreds of event records in both HTML and React Flight data.
  const browseEvents = prepareEventsForBrowse(publicEvents, bounds);
  const featured = featuredEventSlugs(now);
  const highlights = selectEventHighlights(browseEvents, bounds, featured);
  const initialEvents = initialEventsForBrowse(
    browseEvents,
    bounds,
    undefined,
    featured,
    [...firstScheduleRows(browseEvents, bounds.now), ...highlights.tonight, ...highlights.weekend],
  );
  const browseSummary = summarizeEventsForBrowse(browseEvents, bounds);
  const friday = new Date(bounds.weekendStart);
  const monday = new Date(bounds.weekendEnd);
  const todayEnd = new Date(bounds.next24);

  // The deep-link view (?cats/?m/?when/?d) is parsed CLIENT-side now —
  // EventsExplorer and EventWeekRibbon read the URL themselves, which is
  // what keeps this route static (reading searchParams here would opt
  // the whole page out of ISR).

  // Structured data (June-9 audit P2): the listing as an ItemList of the
  // next public events, mirroring what the page renders.
  const eventsJsonLd = itemListJsonLd(
    "Events in Frederick County",
    browseEvents.slice(0, 25).map((e) => ({ name: e.title, path: `/events/${e.slug}` })),
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(eventsJsonLd) }}
      />

      {/* The initial county list needs no scripts. Location and filter
          preferences belong to the enhanced board after hydration. */}
      <div className="min-h-[calc(100dvh-var(--app-topbar-h))]">
        <EventsExplorer
          events={initialEvents}
          initialHighlightWindows={{
            tonight: highlights.tonight.length > 0,
            weekend: highlights.weekend.length > 0 || highlights.weekendIncludesTonight,
          }}
          liveSlugs={liveSlugs}
          categories={categories}
          towns={towns}
          summary={browseSummary}
          sourceHealth={sourceHealth}
          nowISO={now.toISOString()}
          next24ISO={todayEnd.toISOString()}
          weekendStartISO={friday.toISOString()}
          weekendEndISO={monday.toISOString()}
        />
      </div>

      {/* ── 6b. GOVERNMENT & NOTICES — civic meetings + town reminders,
          fenced off from social discovery by a clear divider + label so
          municipal listings never read as "something to do". The #civic-
          meetings anchor is the target of the Civic mood tile above. */}
      {(civicEvents.length > 0 || reminderEvents.length > 0) && (
        <div
          id="civic-meetings"
          className="flex items-center gap-3 scroll-mt-20 pt-2"
        >
          <span className="h-px flex-1" style={{ background: "var(--app-border)" }} aria-hidden />
          <span className="inline-flex items-center gap-1.5 text-caption font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--app-ink-3)" }}>
            <Building2 className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
            Government &amp; notices
          </span>
          <span className="h-px flex-1" style={{ background: "var(--app-border)" }} aria-hidden />
        </div>
      )}

      {/* CIVIC MEETINGS — boards, commissions, hearings, council sessions
          classified out of the live feed. Present + findable in their own
          lane, never in "What's on". COLLAPSED, self-hides. */}
      {civicEvents.length > 0 && (
        <CollapsibleSection
          title="Civic meetings"
          count={civicEvents.length}
          countLabel={civicEvents.length === 1 ? "meeting" : "meetings"}
          countAriaOnly
          storageKey="fr.events.civic-meetings"
          defaultOpen={false}
          className="[&>button]:min-h-11"
        >
          <ol className="max-w-[720px]">
            {civicEvents.slice(0, 24).map((e) => (
              <li key={`${e.slug}-${e.starts_at}`}>
                <EventCard
                  event={e}
                  variant="glance"
                  live={liveSlugs.includes(e.slug)}
                  nowISO={now.toISOString()}
                  saveControl
                />
              </li>
            ))}
          </ol>
        </CollapsibleSection>
      )}

      {/* ── 6c. TOWN REMINDERS — municipal service notices (trash, yard
          waste, curbside, closures). Useful, but not "something to do". */}
      {reminderEvents.length > 0 && (
        <CollapsibleSection
          title="Town reminders"
          count={reminderEvents.length}
          countLabel={reminderEvents.length === 1 ? "notice" : "notices"}
          countAriaOnly
          storageKey="fr.events.town-reminders"
          defaultOpen={false}
          className="[&>button]:min-h-11"
        >
          <ol className="max-w-[720px]">
            {reminderEvents.slice(0, 24).map((e) => (
              <li key={`${e.slug}-${e.starts_at}`}>
                <EventCard
                  event={e}
                  variant="glance"
                  live={false}
                  nowISO={now.toISOString()}
                  saveControl
                />
              </li>
            ))}
          </ol>
        </CollapsibleSection>
      )}

      {/* ── 7. SUBSCRIBE — the county in your own calendar app. webcal://
          is the subscription protocol every major calendar client claims
          (Apple/Outlook natively; Google via "from URL"), backed by
          /api/calendar/[feed]. The feed refreshes itself, so additions and
          cancellations arrive without reopening the app. */}
      <section aria-labelledby="events-subscribe-heading" className="border-t pt-5" style={{ borderColor: "var(--app-border)" }}>
        <h2
          id="events-subscribe-heading"
          className="text-caption font-bold uppercase tracking-[0.12em]"
          style={{ color: "var(--app-ink-2)" }}
        >
          Put the county on your calendar
        </h2>
        <p className="mt-1.5 max-w-[46ch] text-meta-lg leading-relaxed" style={{ color: "var(--app-ink-3)" }}>
          Subscribe once and your calendar keeps itself current, new events and cancellations
          included. Works with Apple, Google, and Outlook calendars.
        </p>
        <ul className="mt-3 space-y-1.5">
          <li>
            <a
              href="webcal://frederickradius.app/api/calendar/all.ics"
              className="tap-44-y inline-flex min-h-11 items-center gap-2 text-meta-lg font-semibold underline decoration-[var(--app-brand)] underline-offset-4"
              style={{ color: "var(--app-ink)" }}
            >
              All county events
              <span className="font-mono text-caption font-normal" style={{ color: "var(--app-ink-3)" }}>
                next 30 days
              </span>
            </a>
          </li>
          <li>
            <a
              href="webcal://frederickradius.app/api/calendar/live-music.ics"
              className="tap-44-y inline-flex min-h-11 items-center gap-2 text-meta-lg font-semibold underline decoration-[var(--app-brand)] underline-offset-4"
              style={{ color: "var(--app-ink)" }}
            >
              Live music only
              <span className="font-mono text-caption font-normal" style={{ color: "var(--app-ink-3)" }}>
                next 30 days
              </span>
            </a>
          </li>
        </ul>
      </section>
    </>
  );
}
