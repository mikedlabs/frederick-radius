import { SoldOutLabel } from "./SoldOutLabel";
import Link from "next/link";
import { Surface } from "@/components/ui/Row";
import { useId } from "react";
import type { EventScheduleMark } from "@/lib/events/day-schedule";
import EventTimeRail from "./EventTimeRail";
import type { ReactNode } from "react";
import CategoryIcon from "@/components/place/CategoryIcon";
import styles from "./EventRow.module.css";
import { eventRowClockParts as clockParts, eventRowTimingNote } from "./eventRowTiming";

export { eventRowTimingNote };

export type EventRowMediaKind = "photo" | "artwork" | "none";

export type EventRowProps = {
  slug: string;
  schedule?: EventScheduleMark;
  title: string;
  weekday: string;
  month: string;
  day: string;
  startTime: string;
  timing: string;
  category?: string;
  live?: boolean;
  status?: string | null;
  soldOut?: boolean;
  statusColor?: string;
  cancelled?: boolean;
  where?: string | null;
  /** Supporting lines under the facts (recurrence, price, access). */
  extra?: ReactNode;
  evidence?: ReactNode;
  /** The page's one lead row. Its time column becomes the solid coral block,
   * the single bold field on Events. Every other row keeps an ink column. */
  lead?: boolean;
  /** The surrounding group heading already states the day ("Today",
   * "Happening now"), so the visible date line would only repeat it. The
   * date stays available to screen readers. */
  showDate?: boolean;
  /** Replaces the weekday, month and day when the first day is not the day
   * to print: a date-range listing in its run passes "Started Sep 8", so the
   * column reads "through Dec 8" without a months-old date under it. */
  dateLabel?: string;
  /** An approved thumbnail and its credit, placed by the row grid. Rows
   * without one remain purely typographic. */
  media?: ReactNode;
  /** The picture's credit. It follows the facts in reading order and stays
   * outside the event link. */
  mediaCredit?: ReactNode;
  mediaKind?: EventRowMediaKind;
  /** The event's category slug. A list row without a picture keeps the
   * picture's slot and shows this category's glyph there, so the right edge
   * of every title in a list lines up. The lead row never reserves it. */
  glyph?: string;
  /** A control that belongs to the row (Save). It sits above the row's link
   * overlay so it keeps its own tap target. */
  action?: ReactNode;
  /** "below" puts the control under the facts (the itinerary). "trailing"
   * puts it at the row's trailing edge, under the picture or the category
   * glyph, so a list of rows keeps its height (the Events board). */
  actionPlacement?: "below" | "trailing";
  /** A full-width picture above the facts (the pictured lead). */
  banner?: ReactNode;
  /** On the compact weekend shelf the decision facts precede the image. */
  bannerAfterFacts?: boolean;
  position?: "result" | "lead";
  /** Rows sit under a group heading (h2) and use h3. The page lead can sit
   * directly under the page title, so it uses h2. */
  headingLevel?: 2 | 3;
  surface?: "events" | "today";
  layout?: string;
  /** Stable hooks kept from the poster and card contracts. */
  poster?: { kind: "photo" | "artwork" | "category"; layout: "hero" | "shelf" };
};

export default function EventRow({
  schedule,
  slug,
  title,
  weekday,
  month,
  day,
  startTime,
  timing,
  category,
  live = false,
  status,
  soldOut,
  statusColor,
  cancelled = false,
  where,
  extra,
  evidence,
  lead = false,
  showDate = true,
  dateLabel,
  media,
  mediaCredit,
  mediaKind,
  glyph,
  action,
  actionPlacement = "below",
  banner,
  bannerAfterFacts = false,
  position = "result",
  headingLevel = 3,
  surface = "events",
  layout,
  poster,
}: EventRowProps) {
  const scheduleId = useId();
  const timeId = useId();
  const soldOutId = useId();
  // The rail already describes the clock range. Read it once, then the ticket status.
  const timingId = schedule ? scheduleId : timeId;
  const description = soldOut ? `${timingId} ${soldOutId}` : timingId;
  const { clock, meridiem } = clockParts(startTime);
  const note = eventRowTimingNote(startTime, timing);
  // Published ends fit under the start in the schedule's time column.
  // Keep timing cautions with the event text, where they can wrap freely.
  const endInColumn = layout === "schedule" && note?.startsWith("Until ");
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const eyebrowItems: ReactNode[] = [];
  if (category) eyebrowItems.push(<span key="category">{category}</span>);
  if (live) {
    eyebrowItems.push(
      <span key="live" className={styles.live}>
        <span aria-hidden className={styles.liveDot} />
        Happening now
      </span>,
    );
  }
  if (soldOut) eyebrowItems.push(<span key="tickets" id={soldOutId}><SoldOutLabel /></span>);
  if (status) eyebrowItems.push(<span key="status" style={{ color: statusColor, fontWeight: 600 }}>{status}</span>);
  const showGlyph = !media && !lead && !banner && Boolean(glyph);
  const trailingAction = Boolean(action) && actionPlacement === "trailing";
  const className = [
    styles.row,
    lead ? styles.lead : "",
    media || showGlyph ? styles.withMedia : "",
    showGlyph ? styles.withGlyph : "",
    trailingAction ? styles.withTrailingAction : "",
    banner ? styles.withBanner : "",
    cancelled ? styles.cancelled : "",
  ].filter(Boolean).join(" ");
  const bannerElement = banner ? <div data-event-banner className={styles.banner}>{banner}</div> : null;
  return (
    <Surface variant="ruled"
      data-decision-impression="true"
      data-decision-surface={surface}
      data-decision-entity="event"
      data-decision-id={slug}
      data-decision-position={position}
      data-event-row={lead ? "lead" : "row"}
      data-event-media={mediaKind ?? (media ? "photo" : "none")}
      data-event-card-layout={layout}
      data-event-poster={poster?.kind}
      data-event-fallback={poster?.kind === "category" ? "date-category" : undefined}
      data-event-poster-layout={poster?.layout}
      className={className}
    >
      {!bannerAfterFacts && bannerElement}
      {/* The thumbnail leads the DOM so the picture is announced and loaded
          before the facts; the grid places it at the right of the row. */}
      {media}
      {showGlyph && glyph ? (
        <span
          aria-hidden
          data-event-row-glyph
          className={`${styles.glyph} ${eyebrowItems.length > 0 ? styles.glyphAfterEyebrow : ""}`}
        >
          <CategoryIcon slug={glyph} className={styles.glyphIcon} strokeWidth={1.75} />
        </span>
      ) : null}
      <div id={timeId} className={styles.when} data-event-row-when>
        <span className={styles.time} data-clock={meridiem ? "clock" : "label"}>
          <span>{clock}</span>
          {meridiem ? <span className={styles.meridiem}>{meridiem}</span> : null}
        </span>
        {endInColumn && <span data-event-card-time className={styles.ends}>{note}</span>}
        {dateLabel ? (
          <span className={showDate ? styles.date : "sr-only"} data-event-row-date-label>{dateLabel}</span>
        ) : showDate ? (
          <span className={styles.date}>
            <span>{weekday}</span>{" "}
            <span className={styles.monthDay}><span>{month}</span>{" "}<span>{day}</span></span>
          </span>
        ) : (
          <span className="sr-only">{weekday} {month} {day}</span>
        )}
      </div>
      <div className={styles.body} data-event-card-heading>
        {eyebrowItems.length > 0 && (
          <p className={styles.eyebrow}>
            {eyebrowItems.flatMap((item, index) => (index === 0 ? [item] : [" ", item]))}
          </p>
        )}
        <Heading className={styles.title}>
          <Link href={`/events/${slug}`} data-decision-action="open" data-press-target="card" prefetch={false} aria-describedby={description} className={styles.link}>
            {/* The press contract: the link's hit rectangle stays still and
                only this face responds to a press. */}
            <span data-press-face className="block">{title}</span>
          </Link>
        </Heading>
        {where ? <p data-event-card-venue className={styles.where}>{where}</p> : null}
        {note && !endInColumn ? <p data-event-card-time className={styles.note}>{note}</p> : null}
        {extra}
        {evidence}
        {action && !trailingAction ? <div className={styles.action}>{action}</div> : null}
      </div>
      {/* After the facts in reading and tab order, outside the event link. */}
      {trailingAction ? <div data-event-row-action="trailing" className={styles.trailingAction}>{action}</div> : null}
      {bannerAfterFacts && bannerElement}
      {mediaCredit}
      {schedule && <EventTimeRail mark={schedule} id={scheduleId} />}
    </Surface>
  );
}
