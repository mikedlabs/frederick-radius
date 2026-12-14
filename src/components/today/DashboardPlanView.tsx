"use client";

import Link from "next/link";
import { ArrowRight, Bookmark, ChevronRight, Route } from "lucide-react";
import { SoldOutLabel } from "@/components/event/SoldOutLabel";
import { isSoldOut } from "@/lib/events/ticket-status";
import { useFollowedSlugs } from "@/hooks/useFollows";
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
  const { media, credit } = useDashboardPhoto(row.pick);
  return <li className={styles.stop} data-next={next || undefined}>
    <Link href={row.href} prefetch={false} className={styles.stopLink}>
      <span className={styles.clock}>
        {row.time ? <time dateTime={row.startsAt}>{row.time}</time> : <Bookmark aria-hidden size={16} />}
      </span>
      <span className={styles.thumb}>{row.pick ? media : <Route size={21} aria-hidden />}</span>
      <span className={styles.stopCopy}>
        {row.pick?.type === "event" && isSoldOut(row.pick.event) && <SoldOutLabel />}
        <strong>{row.title}</strong>
        <span className={styles.detail}>{next && "Up next · "}{row.detail}</span>
      </span>
      <ChevronRight aria-hidden size={16} />
    </Link>
    {credit}
  </li>;
}

export default function DashboardPlanView({ events, savedTimes, initialScope }: {
  events: DashboardEvent[]; savedTimes: readonly SavedTime[]; initialScope: Scope;
}) {
  const { now } = useDayPreview();
  const { returnTo } = useDashboardOrigin(initialScope, "day-plan");
  const { slugs, loading } = useFollowedSlugs(undefined, { importLocalSavesOnMount: false });
  const saved = useSavedList();
  const snapshot = useSavedOutings();
  const { rows, nextKey, hasOtherEvents } = dashboardPlanRows({
    outings: snapshot.status === "ready" ? snapshot.outings : [],
    saved, places: loading ? new Set() : slugs, events, savedTimes, now, selected: now, returnTo,
  });
  // Leave an empty home alone. A saved reference outside this snapshot
  // still deserves a way back without suggesting it is happening today.
  if (!rows.length && !hasOtherEvents) return null;
  return <section id="day-plan" className={styles.plan} aria-labelledby="day-plan-title">
    <div className={styles.heading}>
      <h2 id="day-plan-title">My plan</h2>
      <Link href="/my-radius" prefetch={false}>
        {hasOtherEvents ? "See saved events" : "All saved"} <ArrowRight aria-hidden size={16} />
      </Link>
    </div>
    {rows.length > 0 && <ol className={styles.timeline}>
      {rows.map(row => <Stop key={row.key} row={row} next={nextKey === row.key} />)}
    </ol>}
    {snapshot.status === "unavailable" && <p className={styles.subtitle}>Saved outings could not be read on this device.</p>}
  </section>;
}
