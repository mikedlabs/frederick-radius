"use client";

import Image from "next/image";
import Link from "next/link";
import ItineraryButton from "@/components/saved/ItineraryButton";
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
  surface: "today" | "events";
  visual?: EventCardVisual | null;
  fallbackVenueSlug?: string;
  dateLabel?: string;
  accessLabel?: string;
  headingLevel?: 2 | 3;
  save?: boolean;
  lead?: boolean;
};

/** The production itself has no single destination or saved state. Every
 * time keeps its own real link and an independent, adjacent Save control. */
export function ShowtimeCard({
  title, venue, showtimes, surface, visual = null, fallbackVenueSlug,
  dateLabel, accessLabel, headingLevel = 3, save = true, lead = false,
}: Props) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const { visibleVisual: image, identity, inspectLoadedImage, failImage } =
    useEventVisualWithVenueFallback(visual, fallbackVenueSlug);
  const source = image && placePhotoFailureSignalSrc(proxyPhotoAtWidth(image.src, 320));
  return (
    <article data-showtime-card data-showtime-surface={surface} className={styles.card}>
      <div className={styles.content}>
        <header className={styles.header}>
          {image && source && (
            <figure className={styles.media}>
              <Image key={identity} src={source} alt="" fill sizes="112px"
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
              <li key={show.slug} className={styles.choice} data-showtime={show.slug}
                data-decision-impression="true" data-decision-entity="event"
                data-decision-id={show.slug} data-decision-surface={surface}
                data-decision-position={lead ? "lead" : "result"}>
                <Link href={`/events/${show.slug}`} prefetch={false} data-decision-action="open"
                  className={styles.open} data-press-target="control">
                  <span className="sr-only">{title}, {date}, </span>
                  <time dateTime={show.starts_at}>{show.time}</time>
                  {sold ? <SoldOutLabel /> : show.price ? <span className={styles.price}>{show.price}</span> : null}
                  {show.endTime && <span className="sr-only">Ends at {show.endTime}</span>}
                </Link>
                {save && <ItineraryButton eventId={show.slug} eventName={name} appearance="plain" />}
              </li>
            );
          })}
        </ul>
        {image && <EventVisualCredit visual={image} compact className={styles.credit} />}
      </div>
    </article>
  );
}
