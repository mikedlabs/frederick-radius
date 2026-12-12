"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import SaveButton from "@/components/saved/SaveButton";
import ItineraryButton from "@/components/saved/ItineraryButton";
import { withBrowseReturnTo } from "@/lib/browse-return";
import type { Scope } from "@/lib/scope";
import { easternParts } from "@/lib/tz";
import { todayFrame } from "@/lib/today/masthead";
import { useDayPreview } from "./DayPreview";
import { dashboardPicks, type DashboardEvent, type DashboardPick } from "./DashboardPicksTime";
import { useDashboardOrigin, useDashboardPhoto } from "./DashboardPicksMedia";
import styles from "./DashboardPicks.module.css";

function Pick({ pick, area, returnTo }: { pick: DashboardPick; area: string; returnTo: string }) {
  const { media, credit } = useDashboardPhoto(pick);
  const destination = pick.type === "event" ? `/events/${pick.slug}` :
    pick.type === "town" ? `/m/${pick.slug}` : `/places/${pick.slug}?in=${area}`;
  return <article className={styles.item}>
    <Link href={withBrowseReturnTo(destination, returnTo)} prefetch={false} className={styles.choice}>
      <span className={styles.media}>
        {media}
        {pick.type === "event" && <time dateTime={pick.event.starts_at}>{pick.event.time}</time>}
      </span>
      <h3>{pick.title}</h3>
      <span className={styles.subtitle}>{pick.subtitle}</span>
    </Link>
    {pick.type !== "town" && <div className={styles.save}>
      {pick.type === "event"
        ? <ItineraryButton eventId={pick.slug} eventName={pick.title} appearance="plain" />
        : <SaveButton refType="place" refId={pick.slug} label={`Save ${pick.title}`} importLocalSavesOnMount={false} />}
    </div>}
    {credit}
  </article>;
}

export default function DashboardPicksView({ events, initialScope, partial }: {
  events: DashboardEvent[]; initialScope: Scope; partial: boolean;
}) {
  const { now, selected } = useDayPreview();
  const { scope, area, returnTo } = useDashboardOrigin(initialScope, "day-picks");
  const picks = dashboardPicks(events, now, selected, scope);
  const first = picks.find(pick => pick.type === "event");
  const hasEvent = Boolean(first);
  const from = first && new Date(Math.max(Date.parse(first.event.starts_at), now.getTime(), selected.getTime()));
  const title = from && scope !== "nearme" ? todayFrame(easternParts(from).hour).shortTitle
    : scope === "county" || scope === "nearme" ? "Around the county" : "Explore town";
  const href = withBrowseReturnTo(hasEvent ? `/events?in=${area}` : `/map?in=${area}`, returnTo);
  return <section id="day-picks" className={styles.picks} aria-labelledby="day-picks-title">
    <div className={styles.heading}>
      <h2 id="day-picks-title">{title}</h2>
      <Link href={href} prefetch={false}>{hasEvent ? "All events" : "Open map"} <ArrowRight aria-hidden size={16} /></Link>
    </div>
    {picks.length > 0 ? <div className={styles.strip}>
      {picks.map(pick => <Pick key={pick.type + pick.slug} pick={pick} area={area} returnTo={returnTo} />)}
    </div> : <Link href={withBrowseReturnTo(`/events?in=${area}`, returnTo)} prefetch={false} className={styles.action}>
      Browse events <ArrowRight aria-hidden size={16} />
    </Link>}
    {hasEvent && partial && <p className={styles.subtitle}>The calendar has partial coverage.</p>}
  </section>;
}
