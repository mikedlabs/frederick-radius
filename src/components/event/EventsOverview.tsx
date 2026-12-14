"use client";

import { hasShowtimes } from "@/lib/events/showtimes";
import { buildDaySchedule, type EventScheduleMark } from "@/lib/events/day-schedule";
import { easternDayKey } from "@/lib/tz";
import { ArrowRight } from "lucide-react";
import { isEventLiveNow } from "@/lib/eventWhenLabel";
import type { EventWithMeta } from "@/lib/loaders/events";
import EventPosterCard from "./EventPosterCard";
import { eventCardVisual, eventVenuePhotoSlug, reviewedEventVenuePhoto, type EventCardVisual } from "./eventVisuals";
import styles from "./EventsOverview.module.css";

type OverviewWindow = "tonight" | "weekend";
export type EventsOverviewCoverage = "complete" | "partial" | "loading" | "unavailable";

type Props = {
  tonight: readonly EventWithMeta[];
  weekend: readonly EventWithMeta[];
  weekendIncludesTonight?: boolean;
  tonightWindow?: "tonight" | "today" | "upcoming";
  weekendWindow?: "this" | "next";
  nowISO: string;
  coverage: EventsOverviewCoverage;
  schedule?: ReadonlyMap<EventWithMeta, EventScheduleMark>;
  onSelectWindow?: (window: OverviewWindow) => void;
};

function WindowHeading({ window, tonightWindow, weekendWindow, onSelectWindow }: {
  window: OverviewWindow;
  tonightWindow: "tonight" | "today" | "upcoming";
  weekendWindow: "this" | "next";
  onSelectWindow?: Props["onSelectWindow"];
}) {
  const tonight = window === "tonight";
  const heading = tonight
    ? tonightWindow === "upcoming" ? "Coming up next" : tonightWindow === "today" ? "Today" : "Tonight"
    : weekendWindow === "next" ? "Next weekend" : "This weekend";
  const canFilterWindow = Boolean(onSelectWindow) && (tonight ? tonightWindow !== "upcoming" : weekendWindow === "this");
  return <div className={styles.headingRow}>
    <h2 id={`events-overview-${window}`}>{heading}</h2>
    {canFilterWindow && onSelectWindow && <button type="button" className={styles.windowLink} data-events-window-link={window}
      aria-label={tonight ? `See all events ${tonightWindow}` : "See all events this weekend"} onClick={() => onSelectWindow(window)}>
      See all <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
    </button>}
  </div>;
}

function emptyWindow(window: OverviewWindow, coverage: EventsOverviewCoverage, weekendIncludesTonight: boolean) {
  const label = window === "tonight" ? "tonight" : "this weekend";
  if (window === "weekend" && weekendIncludesTonight) return "Tonight’s pick is also this weekend.";
  if (coverage === "loading") return `Checking listings for ${label}…`;
  if (coverage === "unavailable") return `Listings for ${label} are unavailable.`;
  if (coverage === "partial") return `No picks for ${label} in the available listings.`;
  return `No upcoming picks for ${label}.`;
}

/** The selectors supply the occurrences and their order. A repeated venue
 * picture is displayed once. Every card still has its own timing and link. */
export default function EventsOverview({
  tonight,
  weekend,
  weekendIncludesTonight = false,
  tonightWindow = "tonight",
  weekendWindow = "this",
  nowISO,
  coverage,
  onSelectWindow,
  schedule,
}: Props) {
  const now = new Date(nowISO);
  const seenKeys = new Set<string>();
  const seenSources = new Set<string>();
  function reserve(visual: EventCardVisual | null) {
    if (!visual || seenKeys.has(visual.key) || seenSources.has(visual.src)) return null;
    seenKeys.add(visual.key);
    seenSources.add(visual.src);
    return visual;
  }
  const leadTonight = tonight[0];
  const timed = schedule ?? buildDaySchedule(
    tonightWindow !== "upcoming" ? tonight.slice(0, 1).filter(row => !hasShowtimes(row)) : [],
    easternDayKey(now),
  );
  const weekendPicks = weekend.slice(0, 2);
  const events = leadTonight ? [leadTonight, ...weekendPicks] : weekendPicks;
  // Reserve all primary artwork and photographs first. A fallback can never
  // displace another event's primary image or repeat another fallback.
  const primary = new Map<EventWithMeta, EventCardVisual | null>();
  const sharedArtwork: EventWithMeta[] = [];
  for (const event of events) {
    const preferred = eventCardVisual(event, { venuePhotos: "free-reviewed" });
    const reserved = reserve(preferred);
    primary.set(event, reserved);
    if (!reserved && preferred?.presentation === "artwork") sharedArtwork.push(event);
  }
  for (const event of sharedArtwork) {
    primary.set(event, reserve(reviewedEventVenuePhoto(eventVenuePhotoSlug(event))));
  }
  // Start with a real, illustrated pick when there is one. When photography
  // is unavailable, the occurrence itself remains the lead; time and place
  // carry it. Ranking selects the picks, chronology orders the remaining rows.
  const lead = events.find((event) => primary.get(event)?.presentation === "artwork")
    ?? events.find((event) => primary.get(event)?.presentation === "photo")
    ?? events[0];
  const leadWindow: OverviewWindow = lead && lead !== leadTonight ? "weekend" : "tonight";
  const allWindows: OverviewWindow[] = leadWindow === "tonight" ? ["tonight", "weekend"] : ["weekend", "tonight"];
  const weekendAgenda = [...weekendPicks].sort((a, b) =>
    Number(b === lead) - Number(a === lead) || Date.parse(a.starts_at) - Date.parse(b.starts_at));

  // When coverage is complete, omit empty windows instead of rendering
  // "No upcoming picks" boxes above an active board of listings. Partial,
  // loading, and unavailable coverage keep both shells to disclose status.
  const visibleWindows = coverage === "complete"
    ? allWindows.filter((window) =>
        window === "tonight"
          ? tonight.length > 0
          : weekendAgenda.length > 0 || weekendIncludesTonight,
      )
    : allWindows;

  if (visibleWindows.length === 0) return null;

  function pick(event: EventWithMeta) {
    const isLead = event === lead;
    const visual = primary.get(event) ?? null;
    const allowVenueFallback = visual?.presentation === "artwork" && Boolean(reserve(reviewedEventVenuePhoto(eventVenuePhotoSlug(event))));
    return <div key={`${event.slug}:${event.starts_at}`} className={isLead ? styles.lead : styles.supporting} data-events-overview-pick={isLead ? "lead" : "supporting"}>
      <EventPosterCard event={event} visual={visual} schedule={event === leadTonight && tonightWindow !== "upcoming" ? timed.get(event) : undefined} venuePhotos="free-reviewed" allowVenueFallback={allowVenueFallback}
        concise headingLevel={3} priorityImage={isLead} layout={isLead ? "hero" : "shelf"} nowISO={nowISO} live={isEventLiveNow(event, now)} saveControl={!isLead || hasShowtimes(event)} />
    </div>;
  }
  return <div data-events-overview className={styles.overview} data-has-lead={Boolean(lead)}>
    {visibleWindows.map((window) => {
      const picks = window === "tonight" ? tonight.slice(0, 1) : weekendAgenda;
      return <section key={window} data-events-window={window} data-feature-window={window === leadWindow && Boolean(lead) || undefined}
        aria-labelledby={`events-overview-${window}`} className={styles.window}>
        <WindowHeading
          window={window}
          tonightWindow={tonightWindow}
          weekendWindow={weekendWindow}
          onSelectWindow={onSelectWindow}
        />
        {picks.length ? <div className={styles.agenda}>{picks.map(pick)}</div> :
          <p className={styles.empty}>{emptyWindow(window, coverage, window === "weekend" && weekendIncludesTonight)}</p>}
      </section>;
    })}
  </div>;
}
