"use client";

import Link from "next/link";
import { ArrowRight, Bookmark, ChevronRight, Route } from "lucide-react";
import { useFollowedSlugs } from "@/hooks/useFollows";
import { useSavedList } from "@/hooks/useSaved";
import { useSavedOutings } from "@/hooks/useSavedOutings";
import { withBrowseReturnTo } from "@/lib/browse-return";
import { scopeLabel, scopeTownSlug, type Scope } from "@/lib/scope";
import { useDayPreview } from "./DayPreview";
import { useDashboardOrigin, useDashboardPhoto } from "./DashboardPicksMedia";
import { dashboardPicks, type DashboardEvent, type DashboardPick } from "./DashboardPicksTime";
import { localDiscoveryPlace, localDiscoveryPlaces } from "@/lib/today/discovery-places";
import { dashboardPlanRows } from "./DashboardPlanRows";
import styles from "./DashboardPicks.module.css";

type Row = ReturnType<typeof dashboardPlanRows>["rows"][number];

function Stop({ row, next }: { row: Row; next: boolean }) {
  const { media, credit } = useDashboardPhoto(row.pick, true);
  return <li className={styles.stop} data-next={next || undefined}>
    <Link href={row.href} prefetch={false} className={styles.stopLink}>
      <span className={styles.clock}>
        {row.time ? <time dateTime={row.startsAt}>{row.time}</time> : <Bookmark aria-hidden size={16} />}
      </span>
      <span className={styles.dot} aria-hidden />
      <span className={styles.thumb}>{row.pick ? media : <Route size={21} aria-hidden />}</span>
      <span className={styles.stopCopy}>
        <strong>{row.title}</strong>
        <span>{next && "Up next · "}{row.detail}</span>
      </span>
      <ChevronRight aria-hidden size={16} />
    </Link>
    {credit}
  </li>;
}

function Starter({ pick, href }: { pick: DashboardPick; href: string }) {
  const { media, credit } = useDashboardPhoto(pick);
  return <article>
    <Link href={href} prefetch={false} className={styles.choice} aria-label={`Plan from here at ${pick.title} in ${pick.subtitle}`}>
      <span className={`${styles.media} ${styles.starter}`}>{media}</span>
      <h3>{pick.title}</h3>
      <span className={styles.subtitle}>{pick.subtitle} · <span className={styles.fromHere}>Plan from here <ArrowRight size={15} aria-hidden /></span></span>
    </Link>
    {credit}
  </article>;
}

export default function DashboardPlanView({ events, initialScope, starters }: {
  events: DashboardEvent[]; initialScope: Scope; starters: string[];
}) {
  const { now, selected } = useDayPreview();
  const { area, returnTo, scope } = useDashboardOrigin(initialScope, "day-plan");
  const { slugs, loading } = useFollowedSlugs(undefined, { importLocalSavesOnMount: false });
  const saved = useSavedList();
  const snapshot = useSavedOutings();
  const { rows, nextKey } = dashboardPlanRows({
    outings: snapshot.status === "ready" ? snapshot.outings : [],
    saved, places: loading ? new Set() : slugs, events, now, selected, returnTo,
  });
  const planner = withBrowseReturnTo(`/plan?in=${area}`, returnTo);
  const place = scope === "county" ? "Frederick County" : scope === "nearme" ? "" : scopeLabel(scope);
  const used = new Set(dashboardPicks(events, now, selected, scope).map(pick => pick.slug));
  if (scope === "county") localDiscoveryPlaces(scope).forEach(lead => used.add(lead.slug));
  const town = scopeTownSlug(scope);
  const starter = !rows.length && scope !== "nearme" && starters.map(localDiscoveryPlace)
    .find(candidate => candidate && !used.has(candidate.slug) && (!town || town === candidate.municipality));
  return <section id="day-plan" className={styles.plan} aria-labelledby="day-plan-title">
    <div className={styles.heading}>
      <h2 id="day-plan-title">My plan</h2>
      <Link href="/my-radius" prefetch={false}>All saved <ArrowRight aria-hidden size={16} /></Link>
    </div>
    {rows.length > 0
      ? <ol className={styles.timeline}>{rows.map(row => <Stop key={row.key} row={row} next={nextKey === row.key} />)}</ol>
      : starter ? <Starter pick={{ type: "place", slug: starter.slug, title: starter.shortName ?? starter.name,
        subtitle: starter.town, photoPlan: starter.photoPlan }}
        href={withBrowseReturnTo(`/plan?place=${starter.slug}&in=${area}`, returnTo)} />
      : <div className={styles.empty}>
        <Route aria-hidden size={27} strokeWidth={1.6} />
        <h3>Build a day{place ? ` in ${place}` : " out"}</h3>
        <p>Pick a start time and see which stops fit your route.</p>
      </div>}
    {snapshot.status === "unavailable" && <p className={styles.subtitle}>Saved outings could not be read on this device.</p>}
    <Link className={styles.action} href={planner} prefetch={false}>
      {starter ? "Choose a different start" : "Plan an outing"} <ArrowRight aria-hidden size={16} />
    </Link>
  </section>;
}
