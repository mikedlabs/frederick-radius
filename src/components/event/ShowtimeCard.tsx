"use client";

import Image from "next/image";
import Link from "next/link";
import { Surface } from "@/components/ui/Row";
import { ChevronRight } from "lucide-react";
import ItineraryButton from "@/components/saved/ItineraryButton";
import { EventCreditLine } from "./EventEvidence";
import type { EventCredit } from "@/lib/events/source-label";
import type { Showtime } from "@/lib/events/showtimes";
import { formatEventDate } from "@/lib/format/eventTime";
import { proxyPhotoAtWidth } from "@/lib/format/img";
import { placePhotoFailureSignalSrc } from "@/lib/place-card-photo";
import { isSoldOut } from "@/lib/events/ticket-status";
import { SoldOutLabel } from "./SoldOutLabel";
import type { EventCardVisual } from "./eventVisuals";
import EventVisualCredit from "./EventVisualCredit";
import { useEventVisualWithVenueFallback } from "./useEventVisualWithVenueFallback";
import styles from "./ShowtimeCard.module.css";

type Props = {
  title: string;
  venue: string;
  showtimes: readonly Showtime[];
  credit?: EventCredit;
  nowMs?: number;
  surface: "today" | "events";
  visual?: EventCardVisual | null;
  fallbackVenueSlug?: string;
  dateLabel?: string;
  accessLabel?: string;
  headingLevel?: 2 | 3;
  save?: boolean;
  preview?: boolean;
  compact?: boolean;
  priorityImage?: boolean;
  lead?: boolean;
};

/** The production itself has no single destination or saved state. Every
 * time keeps its own real link and an independent, adjacent Save control. */
export function ShowtimeCard({
  title, venue, showtimes, credit, nowMs, surface, visual = null, fallbackVenueSlug,
  dateLabel, accessLabel, headingLevel = 3, save = true, preview = false, compact = false, priorityImage = false, lead = false,
}: Props) {
  const Anchor = preview ? "a" : Link;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const { visibleVisual: image, identity, inspectLoadedImage, failImage } =
    useEventVisualWithVenueFallback(visual, fallbackVenueSlug);
  const source = image && placePhotoFailureSignalSrc(proxyPhotoAtWidth(image.src, 112));
  const canSave = save && !preview;
  return (
    <Surface variant="ruled" data-showtime-card data-showtime-surface={surface} data-compact={compact || undefined} className={styles.card}>
      <div className={styles.content}>
        <header className={styles.header}>
          {image && source && (
            <figure className={styles.media} data-artwork={image.presentation === "artwork" || undefined}>
              <Image key={identity} src={source} alt="" fill preload={priorityImage}
                sizes={priorityImage ? "(max-width: 24rem) calc(100vw - 2rem), 7rem" : "auto, (max-width: 24rem) calc(100vw - 2rem), 22rem"}
                unoptimized={source.startsWith("/api/place-photo")}
                style={{ objectPosition: image.objectPosition, objectFit: image.presentation === "photo" ? "cover" : "contain" }}
                onLoad={e => inspectLoadedImage(e.currentTarget)} onError={failImage} />
            </figure>
          )}
          <div className={styles.facts}>
            {dateLabel && <p className={styles.date}>{dateLabel}</p>}
            <Heading className={styles.title}>{title}</Heading>
            {(venue || accessLabel) && <p className={styles.venue}>{[venue, accessLabel].filter(Boolean).join(" · ")}</p>}
          </div>
        </header>
        <ul className={styles.times} aria-label={`Showtimes for ${title}`}>
          {showtimes.map(show => {
            const sold = isSoldOut(show);
            const date = dateLabel || formatEventDate(show.starts_at);
            const name = [title, date, show.time].join(" · ");
            return (
              <li key={show.slug} className={styles.choice} data-showtime={show.slug} data-sold={sold || undefined}
                data-decision-impression={preview ? undefined : "true"} data-decision-entity="event"
                data-decision-id={show.slug} data-decision-surface={surface}
                data-decision-position={lead ? "lead" : "result"}>
                <Anchor href={`/events/${show.slug}`} {...(preview ? { "data-events-preview-link": true } : { prefetch: false, "data-decision-action": "open" })}
                  className={styles.open} data-press-target="control">
                  <span className="sr-only">{title}, {date}, {preview && <span data-events-preview-location>{venue}</span>} </span>
                  <span data-press-face className={styles.face}>
                    <time dateTime={show.starts_at} data-events-preview-time={preview || undefined}>{show.time}</time>
                    {sold ? <SoldOutLabel quiet /> : <>
                      {show.ticket_status === "check_tickets" && <span className={styles.price}>Check tickets</span>}
                      {show.price && <span className={styles.price}>{show.price}</span>}
                    </>}
                    {show.endTime && <span className="sr-only">Ends at {show.endTime}</span>}
                  </span>
                  {!canSave && <ChevronRight size={16} aria-hidden />}
                </Anchor>
                {canSave && <ItineraryButton eventId={show.slug} eventName={name} appearance="plain" />}
              </li>
            );
          })}
        </ul>
        <EventCreditLine sourceLabel={credit?.sourceLabel} checkedAt={credit?.checkedAt} startsAt={showtimes[0]?.starts_at} nowMs={nowMs} />
        {image && <EventVisualCredit visual={image} listedVenue={venue} compact className={styles.credit} />}
      </div>
    </Surface>
  );
}
