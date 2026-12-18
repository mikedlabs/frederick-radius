"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import ParkedGarage from "@/components/parking/ParkedGarage";
import { linkedEventReturnTo } from "@/components/event/linkedEventLocation";
import { PlannedEvent } from "./PlannedEvent";
import { ArrowRight, Bookmark, ChevronRight, MapPin, ParkingSquare, Route, Utensils } from "lucide-react";
import { SoldOutLabel } from "@/components/event/SoldOutLabel";
import { eventBeforeShowLink } from "@/lib/events/detail-destinations";
import { arrivalTiming, dinnerFits } from "@/lib/plan/arrival";
import { isSoldOut } from "@/lib/events/ticket-status";
import { useFollowedSlugs } from "@/hooks/useFollows";
import { useArrivalPlan } from "@/hooks/useArrivalPlan";
import { useSavedList } from "@/hooks/useSaved";
import { useSavedOutings } from "@/hooks/useSavedOutings";
import type { Scope } from "@/lib/scope";
import { useDayPreview } from "./DayPreview";
import { useDashboardOrigin, useDashboardPhoto } from "./DashboardPicksMedia";
import type { DashboardEvent, SavedTime } from "./DashboardPicksTime";
import { dashboardPlanRows } from "./DashboardPlanRows";
import styles from "./DashboardPicks.module.css";

type Row = ReturnType<typeof dashboardPlanRows>["rows"][number];

function Stop({ row, next }: { row: Row; next: boolean }) {
  const { media, credit } = useDashboardPhoto(row.pick, row.departure ? "auto, (max-width: 16rem) 20vw, (max-width: 23rem) 4.5rem, 6rem" : undefined);
  return <li className={styles.stop} data-arrival={row.departure ? "" : undefined} data-next={next || undefined}>
    <Link href={row.href} prefetch={false} className={styles.stopLink}>
      <span className={styles.clock}>
        {row.time ? <time dateTime={row.startsAt}>{row.departure && "Starts "}{row.time}</time> : <Bookmark aria-hidden size={16} />}
      </span>
      <span className={styles.thumb}>{row.pick ? media : <Route size={21} aria-hidden />}</span>
      <span className={styles.stopCopy}>
        {row.pick?.type === "event" && isSoldOut(row.pick.event) && <SoldOutLabel />}
        {row.departure && <span className={styles.departure}>{row.departure}</span>}
        <strong>{row.title}</strong>
        <span className={styles.detail}>{next && !row.departure && row.pick?.type !== "event" && "Up next · "}{row.detail}</span>
      </span>
      <ChevronRight aria-hidden size={16} />
    </Link>
    {credit}
  </li>;
}

export default function DashboardPlanView({ events, savedTimes, initialScope, children }: {
  children?: ReactNode;
  events: DashboardEvent[]; savedTimes: readonly SavedTime[]; initialScope: Scope;
}) {
  const { now } = useDayPreview();
  const { returnTo } = useDashboardOrigin(initialScope, "day-plan");
  const { slugs, loading } = useFollowedSlugs(undefined, { importLocalSavesOnMount: false });
  const saved = useSavedList();
  const snapshot = useSavedOutings();
  const { plan: arrival } = useArrivalPlan();
  const { rows, nextKey, hasOtherEvents, lapse, recheck } = dashboardPlanRows({
    arrival,
    outings: snapshot.status === "ready" ? snapshot.outings : [],
    saved, places: loading ? new Set() : slugs, events, savedTimes, now, selected: now, returnTo,
  });
  // Leave an empty home alone. A saved reference outside this snapshot
  // still deserves a way back without suggesting it is happening today.
  const upcoming = rows.find(row => row.key === nextKey);
  const next = upcoming?.pick?.type === "event" ? upcoming.pick.event : null;
  const visible = next && upcoming ? [upcoming] : rows;
  const chosen = upcoming?.departure ? arrival : null;
  const dinner = chosen?.dinner && dinnerFits(chosen.start, chosen.afterDinner) && arrivalTiming(chosen.start, chosen).leave >= now.getTime();
  const walk = next?.walk && next.walk.until > now.getTime() ? next.walk : null;
  return <>
    <ParkedGarage venue={walk} />
    {(visible.length > 0 || hasOtherEvents || recheck) && <section id="day-plan" className={styles.plan} aria-labelledby="day-plan-title">
      <div className={styles.heading}>
        <h2 id="day-plan-title">{next && !chosen ? "Saved for today" : "My plan"}</h2>
        <Link href="/my-radius" prefetch={false}>
          {hasOtherEvents ? "See saved events" : "All saved"} <ArrowRight aria-hidden size={16} />
        </Link>
      </div>
      {recheck && <div className={styles.routes}>
        <Link href={recheck} prefetch={false}>
          Check time and venue for {arrival?.title} <ArrowRight aria-hidden size={16} />
        </Link>
      </div>}
      {visible.length > 0 && <ol className={styles.timeline}>
        {visible.map(row => <Stop key={row.key} row={row} next={nextKey === row.key} />)}
      </ol>}
      {next && (walk || dinner) && <div className={styles.routes}>
        {dinner && <Link prefetch={false} href={eventBeforeShowLink(next.slug, returnTo)}>
          <Utensils size={17} aria-hidden />Find dinner
        </Link>}
        {walk && <Link prefetch={false} href={linkedEventReturnTo("/events?in=county&lens=today", `${next.slug}@@${next.starts_at}`)}>
          <MapPin size={17} aria-hidden />See map
        </Link>}
        {walk && chosen?.mode !== "walk" && next.parkingSlug && <Link prefetch={false} href={`/parking#${next.parkingSlug}`} data-plan-parking>
          <ParkingSquare size={17} aria-hidden />Parking
        </Link>}
      </div>}
      {!next && lapse?.verifiedUntil && <p className={styles.subtitle}>
        Check {lapse.title} in Saved. Our last check expired at{" "}
        <time dateTime={new Date(lapse.verifiedUntil).toISOString()}>
          {new Date(lapse.verifiedUntil).toLocaleString("en-US", {
            timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
          })}
        </time>.
      </p>}
      {snapshot.status === "unavailable" && <p className={styles.subtitle}>Saved outings could not be read on this device.</p>}
    </section>}
    <PlannedEvent.Provider value={next?.slug ?? lapse?.slug ?? null}>{children}</PlannedEvent.Provider>
  </>;
}
