import Link from "next/link";
import { ArrowRight } from "lucide-react";
import styles from "./TodayEventChoices.module.css";

const month = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The server supplies the Events board's Eastern Friday, including on
 * Saturday and Sunday. UTC calendar arithmetic advances printed dates only. */
export function EventWeekendCalendar({ friday, eventsHref }: { friday: string; eventsHref: string }) {
  const first = new Date(`${friday}T12:00:00Z`);
  if (!Number.isFinite(first.getTime()) || first.getUTCDay() !== 5 || first.toISOString().slice(0, 10) !== friday) return null;
  const days = [0, 1, 2].map((offset) => new Date(first.getTime() + offset * 86400000));
  const base = `${eventsHref}${eventsHref.includes("?") ? "&" : "?"}`;
  return <nav aria-label="Weekend events" className={styles.weekend} data-events-weekend-calendar>
    <div className={styles.weekendDates}>
      <span className={styles.calendarMonth} aria-hidden="true">{month.formatRange(days[0], days[2])}</span>
      {days.map((date, index) => {
        const day = date.toISOString().slice(0, 10);
        return <Link key={day} href={`${base}d=${day}`}
          prefetch={false} className={styles.dateLeaf}
          aria-label={`Events on ${longDay.format(date)}`}>
          <span>{["Fri", "Sat", "Sun"][index]}</span>
          <time dateTime={day}>{date.getUTCDate()}</time>
        </Link>;
      })}
    </div>
    <Link href={`${base}when=weekend`} prefetch={false} className={styles.weekendText}
      aria-label={`All weekend events from ${longDay.format(days[0])} evening through ${longDay.format(days[2])}`}>
      <strong>All weekend <ArrowRight aria-hidden="true" /></strong><span>Friday evening through Sunday</span>
    </Link>
  </nav>;
}
