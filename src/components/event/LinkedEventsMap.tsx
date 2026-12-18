"use client";

import { SoldOutLabel } from "./SoldOutLabel";
import { isSoldOut } from "@/lib/events/ticket-status";
import { useLayoutEffect, useMemo, useRef } from "react";
import Image from "next/image";
import { venuePreview } from "@/lib/venue-preview";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import CategoryIcon from "@/components/place/CategoryIcon";
import { easternDayKey } from "@/lib/tz";
import { withBrowseReturnTo } from "@/lib/browse-return";
import { statusLabel } from "@/lib/event-status";
import { hasPhysicalAttendance } from "@/lib/events/attendance";
import { eventIdentity } from "@/lib/events/browsePayload";
import { EventEvidence } from "./EventEvidence";
import { eventDecisionLocation, eventDecisionTime } from "@/lib/events/decision-facts";
import { eventDetailDestinations } from "@/lib/events/detail-destinations";
import { eventDisplayTitle } from "@/lib/events/display-title";
import { eventDateBlock, runningRangeStart } from "@/lib/events/format";
import { eventHasPreciseDisplayLocation, isAreaCentroid } from "@/lib/events/geo-confidence";
import type { EventWithMeta } from "@/lib/loaders/events";
import EventsMap from "./EventsMap";
import type { EventPin } from "./EventsMapInner";
import EventVisualCredit from "./EventVisualCredit";
import { eventCardVisual, eventVenuePhotoSlug, reviewedEventVenuePhoto, type EventCardVisual } from "./eventVisuals";
import { linkedEventReturnTo } from "./linkedEventLocation";
import { useEventVisualLifecycle } from "./useEventVisualLifecycle";
import { useEventVisualWithVenueFallback } from "./useEventVisualWithVenueFallback";
import styles from "./LinkedEventsMap.module.css";

interface Props {
  events: readonly EventWithMeta[];
  nowISO: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  returnTo: string;
}

function pinFor(event: EventWithMeta, ordinal: number): EventPin | null {
  if (!hasPhysicalAttendance(event) || !eventHasPreciseDisplayLocation(event)
    || (event.geo_confidence !== "venue_match" && isAreaCentroid(event.geom))
    || eventDetailDestinations(event).multipleSites) return null;
  return {
    id: eventIdentity(event), ordinal, slug: event.slug, title: eventDisplayTitle(event),
    venue_name: event.venue_name, geom: event.geom, category: event.category,
  };
}

function when(event: EventWithMeta, now: Date) {
  const clock = eventDecisionTime(event, now);
  if (runningRangeStart(event, now)) return clock;
  const { weekday, month, day } = eventDateBlock(event);
  return [weekday + " " + month + " " + day, clock].filter(Boolean).join(" · ");
}

const visualFor = (event: EventWithMeta) => eventCardVisual(event, { venuePhotos: "free-reviewed" });

function AgendaVenue({ visual }: { visual: EventCardVisual }) {
  const { identity, visibleVisual, failImage, inspectLoadedImage } = useEventVisualLifecycle(visual);
  if (!visibleVisual) return null;
  return (
    <div className={styles.preview} data-agenda-venue>
      <span className={styles.thumb}>
        <Image key={identity} src={visibleVisual.src} alt="" fill sizes="72px"
          placeholder="blur" blurDataURL={venuePreview(visibleVisual.src)}
          style={{ objectFit: "cover", objectPosition: visibleVisual.objectPosition }}
          onLoad={event => inspectLoadedImage(event.currentTarget)} onError={failImage} />
      </span>
      <EventVisualCredit visual={visibleVisual} compact discloseLicense className={styles.credit} />
    </div>
  );
}

/** One occurrence list owns order and numbers. Only the precise subset gets pins. */
export function LinkedEventsMap({ events, nowISO, selectedId, onSelect, returnTo }: Props) {
  const surface = useRef<HTMLElement>(null);
  const opener = useRef<HTMLAnchorElement>(null);
  const agenda = useRef<HTMLOListElement>(null);
  // Replacing a long, scrolled list can leave its first map screen above
  // the viewport. Preserve an in-view entry and scroll only a lost one.
  useLayoutEffect(() => {
    const node = surface.current;
    if (node && node.getBoundingClientRect().top < 0) node.scrollIntoView?.({ block: "start" });
  }, []);
  const now = useMemo(() => new Date(nowISO), [nowISO]);
  const { rows, pins, initial } = useMemo(() => {
    const used = new Set<string>();
    const rows = events.map((event, i) => {
      // A venue appears once in the agenda, even with a run of performances.
      const photo = reviewedEventVenuePhoto(eventVenuePhotoSlug(event));
      const preview = photo && !used.has(photo.src) ? photo : null;
      if (preview) used.add(preview.src);
      return { event, id: eventIdentity(event), pin: pinFor(event, i + 1), title: eventDisplayTitle(event), preview, venueSrc: photo?.src };
    });
    const pins = rows.flatMap(row => row.pin ? [row.pin] : []);
    // Prefer a photograph on the first available day. Never reorder results,
    // change the requested occurrence or promote a cancelled performance.
    const first = rows.find(row => row.pin && !statusLabel(row.event.status ?? "scheduled"))
      ?? rows.find(row => row.pin) ?? rows[0];
    const opening = rows.slice(0, 12).filter(row => first && row.pin
      && !statusLabel(row.event.status ?? "scheduled")
      && easternDayKey(new Date(row.event.starts_at)) === easternDayKey(new Date(first.event.starts_at)));
    const initial = opening.find(row => visualFor(row.event)?.presentation === "photo")
      ?? opening.find(row => visualFor(row.event)) ?? first;
    return { rows, pins, initial };
  }, [events]);
  const selected = rows.find(row => row.id === selectedId) ?? initial;
  const { identity, visibleVisual, inspectLoadedImage, failImage } = useEventVisualWithVenueFallback(
    selected ? visualFor(selected.event) : null,
    selected ? eventVenuePhotoSlug(selected.event) : undefined,
  );
  // Formatting the whole county board on every marker press is costly on
  // phones. Keep the time strings for this clock and this result set.
  const labels = useMemo(() => rows.map(row => when(row.event, now)), [rows, now]);
  const index = rows.indexOf(selected);
  useLayoutEffect(() => {
    const list = agenda.current;
    if (!list || list.scrollHeight <= list.clientHeight) return;
    const item = list.children[index] as HTMLElement | undefined;
    if (!item || item.contains(document.activeElement)) return;
    // Center the chosen row inside its own scroll area, never the document.
    list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2;
  }, [index]);
  if (!selected) return null;
  // Keep the venue preview alongside artwork. If the venue image itself
  // failed on the card, avoid requesting the same bytes again in the list.
  const cardPhoto = visibleVisual ? visibleVisual.src : selected.venueSrc;
  const { event, title, id, pin } = selected;
  const status = statusLabel(event.status ?? "scheduled");
  const destination = withBrowseReturnTo("/events/" + encodeURIComponent(event.slug), linkedEventReturnTo(returnTo, id));
  const price = isSoldOut(event) ? null : event.is_free ? "Free" : event.price_text;
  const atVenue = pin ? pins.filter(p => p.geom.lat === pin.geom.lat && p.geom.lng === pin.geom.lng) : [];
  const nextHere = atVenue.length > 1 ? atVenue[(atVenue.findIndex(p => p.id === id) + 1) % atVenue.length] : null;

  function choose(nextId: string, fromList = false) {
    onSelect(nextId);
    if (fromList) {
      opener.current?.focus({ preventScroll: true });
      surface.current?.scrollIntoView?.({ block: "start" });
    }
  }
  const step = (delta: number) => choose(rows[(index + delta + rows.length) % rows.length].id);

  return (
    <section ref={surface} aria-label="Events and map" data-linked-events className={styles.surface}>
      <div className={styles.layout} data-mapped={pins.length > 0}>
        {pins.length > 0 ? (
          <div className={styles.map} data-event-map-frame>
            <EventsMap events={pins} selectedId={pin?.id ?? null} onSelect={choose} />
          </div>
        ) : (
          <p className={styles.unmapped} role="status">These events have no confirmed map locations.</p>
        )}
        <div className={styles.panel}>
          <div className={styles.pager}>
            <span className={styles.counter}>Event {index + 1} of {rows.length}</span>
            {rows.length > 1 && <>
              <button type="button" aria-label="Previous event" onClick={() => step(-1)}>
                <ChevronLeft aria-hidden size={22} />
              </button>
              <button type="button" aria-label="Next event" onClick={() => step(1)}>
                <ChevronRight aria-hidden size={22} />
              </button>
            </>}
          </div>
          <article className={styles.selection} data-selected-occurrence={id}>
            <Link ref={opener} href={destination} prefetch={false} className={styles.open}>
              {visibleVisual && (
                <span className={styles.picture} data-event-map-image={visibleVisual.presentation}>
                  <Image key={identity} src={visibleVisual.src} alt="" fill loading="eager"
                    placeholder="blur" blurDataURL={venuePreview(visibleVisual.src)}
                    sizes="(min-width: 1200px) 480px, (min-width: 720px) 44vw, 100vw"
                    style={{ objectFit: visibleVisual.presentation === "photo" ? "cover" : "contain",
                      objectPosition: visibleVisual.objectPosition }}
                    onLoad={e => inspectLoadedImage(e.currentTarget)} onError={failImage} />
                </span>
              )}
              <span className={styles.facts} aria-live="polite" aria-atomic="true">
                {status && <strong className={styles.status}>{status}</strong>}
                <span className={styles.when}>{labels[index]}{isSoldOut(event) && <SoldOutLabel className="ml-1" />}</span>
                <span className={styles.headline}>
                  {!visibleVisual && <CategoryIcon slug={event.category} className={styles.glyph} />}
                  <strong>{title}</strong>
                  <ArrowUpRight aria-hidden size={20} />
                </span>
                <span className={styles.where}>{[eventDecisionLocation(event), price].filter(Boolean).join(" · ")}</span>
                <EventEvidence event={event} nowMs={now.getTime()} />
                {!pin && pins.length > 0 && <span className={styles.where}>No confirmed map location</span>}
              </span>
            </Link>
            {visibleVisual && <EventVisualCredit visual={visibleVisual} compact discloseLicense className={styles.credit} />}
            {nextHere && (
              <button type="button" className={styles.also} onClick={() => choose(nextHere.id)}>
                <MapPin aria-hidden size={16} /> Next at this location ({atVenue.length}) <ChevronRight aria-hidden size={16} />
              </button>
            )}
          </article>
          {rows.length > 1 && (
            <ol className={styles.agenda} aria-label="Choose an event" ref={agenda}>
              {rows.map((row, i) => (
                <li key={row.id}>
                  <button type="button" aria-pressed={row.id === id} onClick={() => choose(row.id, true)}>
                    <span className={styles.number} aria-hidden>{row.pin ? i + 1 : null}</span>
                    <span>
                      <span className={styles.time}>{[statusLabel(row.event.status ?? "scheduled"), labels[i]].filter(Boolean).join(" · ")}{isSoldOut(row.event) && <SoldOutLabel className="ml-1" />}</span>
                      <strong>{row.title}</strong>
                      <span className={styles.location}>{eventDecisionLocation(row.event)}{!row.pin && pins.length > 0 && " · No pin"}</span>
                      <EventEvidence event={row.event} nowMs={now.getTime()} />
                    </span>
                  </button>
                  {row.preview && row.preview.src !== cardPhoto &&
                    <AgendaVenue visual={row.preview} />}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
