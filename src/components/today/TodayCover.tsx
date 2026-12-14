"use client";

import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight } from "lucide-react";
import { withBrowseReturnTo } from "@/lib/browse-return";
import { scopeLabel, scopeToParam, type Scope } from "@/lib/scope";
import { useDashboardOrigin } from "./DashboardPicksMedia";
import { DayPhoto } from "./DayScenes";
import styles from "./Dashboard.module.css";

type Props = { initialScope: Scope; href: string; when: string; title: string };

/** County photography is decorative. A scoped link must never promise that
 * the scene depicts a particular town, today's weather or an open business. */
export function CoverLink({ scope, returnTo, href, when, title }: Omit<Props, "initialScope"> & {
  scope: Scope; returnTo: string;
}) {
  const walk = scope === "county" || scope === "town:frederick";
  const destination = walk ? href : `/map?in=${scopeToParam(scope)}`;
  const heading = walk
    ? (title === "Two Hours Downtown" ? "A walk downtown" : title)
    : scope === "nearme" ? "Explore nearby" : `Explore ${scopeLabel(scope)}`;
  return (
    <Link data-today-cover tabIndex={0} href={withBrowseReturnTo(destination, returnTo)}
      prefetch={false} className={styles.cover}>
      <span className={styles.scene}>
        <DayPhoto />
        <span className={styles.archive} aria-hidden>Frederick archive</span>
      </span>
      <span className={styles.caption}>
        <span>
          <strong>{heading}</strong>
          <small>{walk ? `Frederick City · ${when}` : "View the map"}</small>
        </span>
        <span className={styles.go}><ArrowRight aria-hidden size={21} /></span>
      </span>
    </Link>
  );
}

function ScopedCover({ initialScope, ...cover }: Props) {
  const { scope, returnTo } = useDashboardOrigin(initialScope, "main-content");
  return <CoverLink {...cover} scope={scope} returnTo={returnTo} />;
}

export default function TodayCover(props: Props) {
  const { initialScope: scope, ...cover } = props;
  return (
    <Suspense fallback={<CoverLink {...cover} scope={scope} returnTo={`/today?in=${scopeToParam(scope)}#main-content`} />}>
      <ScopedCover {...props} />
    </Suspense>
  );
}
