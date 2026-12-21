import type { Metadata } from "next";
import Link from "next/link";
import Form from "next/form";
import { ArrowLeft } from "lucide-react";
import { easternDayKey, easternWallToUtcISO } from "@/lib/tz";
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { nearestEventParking } from "@/lib/events/parking";
import { reviewedEventVenuePhoto } from "@/components/event/eventVisuals";
import EventVenuePhoto from "@/components/event/EventVenuePhoto";
import { planPersonalVisit, THEATERS } from "@/lib/plan/before-show";
import { formatEventDate, formatEventTime } from "@/lib/format/eventTime";
import ParkOnce from "../../events/[slug]/before-the-show/ParkOnce";
import styles from "../../events/[slug]/before-the-show/page.module.css";

export const metadata: Metadata = { title: "Park Once in downtown Frederick", robots: { index: false } };
const path = "/parking/park-once";
type Query = Record<string, string | string[] | undefined>;

export default async function Outing({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const now = new Date();
  const today = easternDayKey(now);
  const dates = Array.from({ length: 8 }, (_, i) => new Date(Date.parse(today) + i * 86400000).toISOString().slice(0, 10));
  const at = (date: string, time: string) => {
    const [year, month, day] = date.split("-").map(Number);
    const [hour, minute] = time.split(":").map(Number);
    return easternWallToUtcISO(year, month, day, hour, minute);
  };
  const time = typeof query.time === "string" && /^(?:1[2-9]|2[0-3]):[0-5]\d$/.test(query.time) ? query.time : "19:30";
  const date = typeof query.date === "string" && dates.includes(query.date) ? query.date
    : Date.parse(at(today, time)) > now.getTime() ? today : dates[1];
  const show = at(date, time);
  const slug = THEATERS.find(t => t === query.venue) ?? THEATERS[0];
  const valid = (query.time === undefined || time === query.time) && (query.date === undefined || date === query.date)
    && (query.venue === undefined || slug === query.venue) && Date.parse(show) > now.getTime();
  const venue = clientPlaceBySlug(slug, now);
  const visit = valid && venue ? planPersonalVisit(venue, show, now) : null;
  const garage = visit && venue && nearestEventParking(venue.geom);
  const visual = reviewedEventVenuePhoto(slug);
  const url = path + "?" + new URLSearchParams({ venue: slug, date, time });
  return <article className={styles.page}>
    <div className={styles.split} data-visit>
      <header className={styles.header}>
        {visual && <EventVenuePhoto visual={visual} compact priority className={styles.cover} />}
        <div className={styles.summary}>
          <p className={styles.date}>Park Once</p>
          <h1>{venue?.name ?? "Plan a theater visit"}</h1>
          <p className={styles.venue}>{formatEventDate(show)} · {formatEventTime(show)} ET</p>
        </div>
        <details key={url} className={styles.edit} open={!visit}>
          <summary>Change theater or time</summary>
          <p className={styles.leg}>Use the date and time on your ticket.</p>
          <Form key={url} action={path} className={styles.visit} prefetch={false}>
            <label className={styles.field}>Theater
              <select name="venue" defaultValue={slug}>{THEATERS.map(id =>
                <option key={id} value={id}>{clientPlaceBySlug(id, now)?.name ?? id}</option>)}</select>
            </label>
            <div className={styles.when}>
              <label className={styles.field}>Date<select name="date" defaultValue={date}>
                {dates.map(d => <option value={d} key={d}>{formatEventDate(at(d, "12:00"))}</option>)}
              </select></label>
              <label className={styles.field}>Start (ET)<input type="time" min="12:00" required name="time" defaultValue={time} /></label>
            </div>
            <button type="submit">Update plan</button>
          </Form>
        </details>
      </header>
      {visit && garage && venue ? <ParkOnce personal key={url} walking={visit.walking} destination={venue.geom}
        venue={venue.name} show={show} title={venue.name} target={visit.target} meal={60} now={now.getTime()}
        initialGarage={garage.slug} returnTo={url} /> : <p role="status">{valid
          ? "This venue needs a new check before we can plan a visit."
          : "Select a theater and a future start time from noon onward within the next week."}</p>}
    </div>
    <nav className={styles.nav} aria-label="Parking"><Link href="/parking"><ArrowLeft aria-hidden />Parking</Link></nav>
  </article>;
}
