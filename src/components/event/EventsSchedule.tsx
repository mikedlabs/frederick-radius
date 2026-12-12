import Link from "next/link";
import Image from "next/image";
import { eventIdentity } from "@/lib/events/browsePayload";
import { eventMatchesTonight, boardEveningStart } from "@/lib/events/highlights";
import { easternDayKey } from "@/lib/tz";
import { seasonalPanorama } from "@/lib/today/seasonal-panorama";
import type { EventWithMeta } from "@/lib/loaders/events";
import { eventAgendaGroups } from "./EventAgenda";
import EventCard from "./EventCard";
import { SCHEDULE_PREVIEW_SIZE } from "./scheduleOrder";
import styles from "./EventsSchedule.module.css";

export function CalendarPanorama({ nowMs }: { nowMs: number }) {
  return (
    <div data-events-panorama className={styles.panorama}>
      <Image alt="" src={seasonalPanorama(new Date(nowMs), 2)} fill loading="eager"
        sizes="(max-width: 1280px) 100vw, 1280px" className="object-cover" />
    </div>
  );
}

export default function EventsSchedule({
  events,
  town,
  nowMs,
  tomorrowMs,
  live,
  expanded,
  hasContinuation,
  loading,
  onToggle,
  onRetry,
}: {
  events: EventWithMeta[];
  town: string | null;
  nowMs: number;
  tomorrowMs: number;
  live: ReadonlySet<string>;
  expanded: boolean;
  hasContinuation: boolean;
  loading: boolean;
  onToggle: () => void;
  onRetry: () => void;
}) {
  const limit = expanded ? 40 : SCHEDULE_PREVIEW_SIZE;
  const now = new Date(nowMs);
  const today = easternDayKey(now);
  const tomorrow = easternDayKey(new Date(tomorrowMs));
  const evening = boardEveningStart(now);
  const groups = eventAgendaGroups(events.slice(0, limit), nowMs, limit);
  const more = events.length > SCHEDULE_PREVIEW_SIZE || hasContinuation;
  return (
    <div data-events-schedule className={styles.schedule}>
      {groups.map(group => {
        const firstDay = new Date(group.events[0].starts_at);
        const key = easternDayKey(firstDay);
        const [weekday, date] = group.heading.split(" · ");
        const title = group.ongoing ? "Ongoing listings"
          : key === today ? group.events.every(e => eventMatchesTonight(e, now, evening)) ? "Tonight" : "Today"
          : key === tomorrow ? "Tomorrow"
          : weekday;
        return (
          <section key={group.key} className={styles.day} data-events-day={group.ongoing ? "ongoing" : key}>
            <h2 className={styles.heading}>
              {title}
              {!group.ongoing && <time dateTime={key}><span> · </span>{date}</time>}
            </h2>
            <ol className={styles.rows}>
              {group.events.map(event => (
                <li key={eventIdentity(event)}>
                  <EventCard event={event} variant="schedule" selectedTown={town} showDate={false}
                    nowISO={now.toISOString()} live={live.has(event.slug)} saveControl />
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      {more && (
        <div className={styles.actions}>
          <button type="button" disabled={loading} aria-expanded={expanded}
            onClick={expanded && hasContinuation ? onRetry : onToggle}>
            {!expanded ? "Show more" : loading ? "Loading more…" : hasContinuation ? "Try loading more" : "Show fewer"}
          </button>
          {expanded && events.length > limit && (
            <Link href="/events/calendar">See more on the calendar</Link>
          )}
        </div>
      )}
    </div>
  );
}
