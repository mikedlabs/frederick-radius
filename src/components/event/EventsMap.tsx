"use client";

import dynamic from "next/dynamic";
import ErrorBoundary from "@/components/ui/ErrorBoundary";
import type { EventsMapProps } from "./EventsMapInner";
import styles from "./EventsMap.module.css";

const Map = dynamic(() => import("./EventsMapInner"), {
  ssr: false,
  loading: () => <div className={styles.message} role="status">Loading the event map…</div>,
});

export default function EventsMap(props: EventsMapProps) {
  return (
    <div className={styles.frame} data-events-map>
      <ErrorBoundary><Map {...props} /></ErrorBoundary>
    </div>
  );
}
