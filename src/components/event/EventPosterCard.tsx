"use client";

import { ShowtimeCard } from "./ShowtimeCard";
import { hasShowtimes } from "@/lib/events/showtimes";
import Image from "next/image";
import type { EventScheduleMark } from "@/lib/events/day-schedule";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { venuePreview } from "@/lib/venue-preview";
import { eventReasons } from "@/lib/event-reasons";
import { eventDecisionLocation, eventDecisionTime } from "@/lib/events/decision-facts";
import { communicationAccessLabels } from "@/lib/events/communication-access";
import { eventDateBlock, runningRangeStart } from "@/lib/events/format";
import { formatDistance } from "@/lib/geo";
import { eventDisplayTitle } from "@/lib/events/display-title";
import type { EventWithMeta } from "@/lib/loaders/events";
import { isSoldOut } from "@/lib/events/ticket-status";
import { statusLabel } from "@/lib/event-status";
import { eventCardVisual, eventVenuePhotoSlug, reviewedEventVenuePhoto, sameEventPhotoLicense, type EventCardVisual } from "./eventVisuals";
import { useEventVisualWithVenueFallback } from "./useEventVisualWithVenueFallback";
import EventVisualCredit from "./EventVisualCredit";
import EventArtwork from "./EventArtwork";
import ItineraryButton from "@/components/saved/ItineraryButton";
import { isConfirmedLiveEvent } from "@/lib/events/decision-verification";
import { EventEvidence } from "./EventEvidence";
import { eventCredit } from "@/lib/events/source-label";
import { proxyPhotoAtWidth } from "@/lib/format/img";
import styles from "./EventPosterCard.module.css";
import EventRow from "./EventRow";

export type EventPosterCardProps = {
  event: EventWithMeta;
  schedule?: EventScheduleMark;
  /** A visual approved by the surface's source-aware visual planner. */
  visual?: EventCardVisual | null;
  /** Overview photography uses only reviewed free imagery. A null visual
   * deliberately keeps the facts without repeating another pick's picture. */
  venuePhotos?: "all-approved" | "free-reviewed";
  /** The window overview already names Tonight or This weekend. Keep
   * status, attendance details and pricing, without repeating those labels. */
  concise?: boolean;
  /** The overview has reserved this exact venue photo after its preferred
   * publisher artwork. It loads only if that artwork fails. */
  allowVenueFallback?: boolean;
  priorityImage?: boolean;
  whyItMatters?: string;
  live?: boolean;
  /** Server-captured page time keeps started/unknown-end copy stable. */
  nowISO?: string;
  /** "hero" is the page's one lead and carries the coral time block. A
   * "shelf" poster keeps the plain ink time column. */
  layout?: "hero" | "shelf";
  /** The lead uses h2 when it stands directly under the page title and h3
   * when it sits inside a group section under that group's own h2. */
  headingLevel?: 2 | 3;
  /** Optional 44x44 Save control on the lead event row. */
  saveControl?: boolean;
};

/** Never permit an explicit visual to bypass its source or venue binding. */
export function posterVisualForEvent(event: EventWithMeta, explicit?: EventCardVisual | null, venuePhotos: EventPosterCardProps["venuePhotos"] = "all-approved"): EventCardVisual | null {
  if (explicit === null) return null;
  const approved = venuePhotos === "free-reviewed" && explicit?.presentation === "photo"
    ? reviewedEventVenuePhoto(eventVenuePhotoSlug(event))
    : eventCardVisual(event, { venuePhotos });
  if (!approved?.caption.trim()) return null;
  if (explicit && (explicit.key !== approved.key || explicit.src !== approved.src
    || explicit.caption !== approved.caption || explicit.presentation !== approved.presentation
    || explicit.objectPosition !== approved.objectPosition
    || !sameEventPhotoLicense(explicit.licensedCredit, approved.licensedCredit)
    || explicit.attribution?.source_uri !== approved.attribution?.source_uri
    || explicit.sourceHref !== approved.sourceHref)) return null;
  return approved;
}

/** A successful one-pixel proxy signal must still collapse unavailable media. */
export function eventPosterPhotoSrc(src: string): string {
  const narrowed = proxyPhotoAtWidth(src, 720);
  if (!narrowed.startsWith("/api/place-photo")) return narrowed;
  const url = new URL(narrowed, "https://frederickradius.local");
  url.searchParams.set("fallback", "signal");
  return `${url.pathname}?${url.searchParams.toString()}`;
}

/**
 * The page's lead event. It is one row on the white ground: the solid coral
 * time block (the only coral field on Events), then the title and facts. An
 * approved picture sits above the facts, never behind them, so facts never
 * depend on image pixels. Publisher art stays intact, including text at its
 * edges. The credit follows the facts inside the row, above its hairline and
 * outside the event link.
 */
export default function EventPosterCard({ event, visual, venuePhotos, allowVenueFallback = false, concise = false, priorityImage = true, whyItMatters,
  live = false, nowISO, layout = "hero", headingLevel = 2, schedule, saveControl = false }: EventPosterCardProps) {
  const cardNow = nowISO ? new Date(nowISO) : null;
  const approved = posterVisualForEvent(event, visual, venuePhotos);
  const fallbackSlug = venuePhotos === "free-reviewed" && allowVenueFallback ? eventVenuePhotoSlug(event) : undefined;
  const { identity, visibleVisual, failImage, inspectLoadedImage } = useEventVisualWithVenueFallback(approved, fallbackSlug);
  const photo = visibleVisual?.presentation === "photo" ? visibleVisual : null;
  const artwork = visibleVisual?.presentation === "artwork" ? visibleVisual : null;
  const photoSrc = photo ? eventPosterPhotoSrc(photo.src) : null;
  const date = eventDateBlock(event);
  // A range in its run prints "through <end>" as its time, so its first day
  // is not the day to show. EventCard applies the same rule to its rows.
  const rangeStart = cardNow ? runningRangeStart(event, cardNow) : null;
  const cat = CATEGORY_BY_SLUG[event.category];
  const categoryLabel = cat?.name ?? (event.category || "Event");
  const venueLabel = eventDecisionLocation(event);
  if (hasShowtimes(event)) {
    return <ShowtimeCard title={eventDisplayTitle(event)} venue={venueLabel} surface="events"
      accessLabel={communicationAccessLabels(event).join(" · ")}
      showtimes={event.showtimes} credit={eventCredit(event)} nowMs={cardNow?.getTime()} headingLevel={headingLevel} visual={approved} fallbackVenueSlug={fallbackSlug}
      lead={layout === "hero"} priorityImage={priorityImage} save={saveControl}
      dateLabel={`${date.weekday}, ${date.month} ${date.day}`} />;
  }
  const status = event.status ?? "scheduled";
  const statusText = statusLabel(status);
  const isCancelled = status === "cancelled";
  const confirmedLive = live && cardNow !== null && isConfirmedLiveEvent(event, cardNow);
  const timingText = eventDecisionTime(event, cardNow ?? undefined);
  // Reasons are informational, so they read as plain text in the facts line,
  // not as capsules. Distance and live state are already stated elsewhere.
  const reasonLabels = confirmedLive || concise ? [] : eventReasons(event, cardNow ?? undefined)
    .filter(reason => reason.kind !== "free" && reason.kind !== "near" && reason.kind !== "walkable" && reason.kind !== "live_now")
    .map(reason => reason.label);
  const accessLabel = communicationAccessLabels(event).join(" · ");
  const facts = [
    ...reasonLabels,
    isSoldOut(event) ? null : event.is_free ? "Free" : event.price_text || null,
    accessLabel || null,
    event.distance_m !== undefined ? `${formatDistance(event.distance_m)} away` : null,
  ].filter(Boolean) as string[];
  const poster = { kind: photo ? "photo" : artwork ? "artwork" : "category", layout } as const;

  const shelfSizes = concise && layout === "shelf"
    ? "(max-width: 420px) 68px, 106px" : undefined;
  const banner = photo && photoSrc ? (
    <figure data-event-poster-photo className={styles.photo}>
      <Image key={identity} src={photoSrc} alt="" fill priority={priorityImage}
        unoptimized={photoSrc.startsWith("/api/place-photo")}
        sizes={shelfSizes ?? "(max-width: 640px) 100vw, 720px"}
        placeholder="blur" blurDataURL={venuePreview(photo.src)}
        className="object-cover"
        style={{ objectPosition: photo.objectPosition }}
        onLoad={loadEvent => inspectLoadedImage(loadEvent.currentTarget)} onError={failImage}
      />
    </figure>
  ) : artwork ? (
    <EventArtwork visual={artwork} priority={priorityImage} sizes={shelfSizes} credit={false}
      frame="poster" className={styles.artwork} onUnavailable={failImage} />
  ) : null;

  return (
    <EventRow
      lead={layout === "hero"}
      position={layout === "hero" ? "lead" : "result"}
      headingLevel={headingLevel}
      poster={poster}
      schedule={schedule}
      banner={banner}
      bannerAfterFacts={concise && layout === "shelf"}
      slug={event.slug}
      title={eventDisplayTitle(event)}
      weekday={date.weekday}
      month={date.month}
      day={date.day}
      showDate={!rangeStart}
      dateLabel={rangeStart ? `Started ${rangeStart}` : undefined}
      startTime={date.time}
      timing={timingText}
      category={concise ? undefined : categoryLabel}
      live={confirmedLive}
      evidence={<EventEvidence event={event} nowMs={cardNow?.getTime()} />}
      status={statusText}
      soldOut={isSoldOut(event)}
      statusColor={isCancelled ? "var(--app-danger-text)" : "var(--state-closing)"}
      cancelled={isCancelled}
      where={venueLabel}
      extra={whyItMatters || facts.length > 0 ? <>
        {whyItMatters ? <p className="mt-2 text-small leading-relaxed" style={{ color: "var(--app-ink-2)" }}>{whyItMatters}</p> : null}
        {facts.length > 0 ? <p className="mt-1 text-meta-lg leading-snug tabular-nums" style={{ color: "var(--app-ink-2)" }}>{facts.join(" · ")}</p> : null}
      </> : null}
      action={saveControl ? <ItineraryButton eventId={event.slug} eventName={eventDisplayTitle(event)} appearance="plain" /> : undefined}
      actionPlacement={saveControl ? "trailing" : undefined}
      mediaCredit={visibleVisual ? <EventVisualCredit visual={visibleVisual} listedVenue={venueLabel} discloseLicense={concise} className={styles.credit} /> : null}
    />
  );
}
