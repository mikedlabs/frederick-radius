"use client";

import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { CalendarDays, MapPin } from "lucide-react";
import PlaceCardPhoto, { PlaceCardPhotoCredit } from "@/components/place/PlaceCardPhoto";
import EventVisualCredit from "@/components/event/EventVisualCredit";
import { useEventVisualLifecycle } from "@/components/event/useEventVisualLifecycle";
import { curatedPhotoCredit } from "@/lib/curated-photo-source";
import { recordPlaceCardPhotoResult, selectedPlaceCardPhoto, type PlaceCardPhotoState } from "@/lib/place-card-photo";
import { getScope, parseScope, scopeToParam, subscribeScopeChange, type Scope } from "@/lib/scope";
import type { DashboardPick } from "./DashboardPicksTime";
import styles from "./DashboardPicks.module.css";

const subscribe = (listener: () => void) => subscribeScopeChange(() => listener());

export function useDashboardOrigin(initialScope: Scope, section: string) {
  const params = useSearchParams();
  const stored = useSyncExternalStore(subscribe, getScope, () => initialScope);
  const scope = params.has("in") ? parseScope(params.get("in")) ?? "county" : stored ?? initialScope;
  const area = scopeToParam(scope);
  const origin = new URLSearchParams(params.toString());
  origin.set("in", area);
  return { scope, area, returnTo: `/today?${origin}#${section}` };
}

/** A selection owns both its pixels and its credit. Keep the latter outside
 * all destination links, including the smaller itinerary rows. */
export function useDashboardPhoto(pick: DashboardPick | undefined, compact = false) {
  const sizes = compact ? "54px" : "(max-width: 639px) 72vw, (max-width: 960px) 280px, 320px";
  const [state, setState] = useState<PlaceCardPhotoState | null>(null);
  const plan = pick && "photoPlan" in pick ? pick.photoPlan : null;
  const source = plan ? selectedPlaceCardPhoto(plan, state) : null;
  const loaded = Boolean(source && state?.planKey === plan?.key && state?.loadedSrc === source.src);
  const { identity, visibleVisual, failImage, inspectLoadedImage } = useEventVisualLifecycle(
    pick?.type === "event" ? pick.event.visual : null,
  );
  if (visibleVisual) {
    return {
      media: <Image key={identity} fill sizes={sizes} src={visibleVisual.src} alt=""
        style={{ objectFit: "cover", objectPosition: visibleVisual.objectPosition }}
        onLoad={event => inspectLoadedImage(event.currentTarget)} onError={failImage} />,
      credit: <EventVisualCredit className={styles.credit} visual={visibleVisual} discloseLicense compact />,
    };
  }
  if (source && plan) {
    const facts = source.kind === "curated" ? curatedPhotoCredit(source.photo) : null;
    const line = <PlaceCardPhotoCredit source={source} loaded={loaded} touchTarget />;
    return {
      media: <PlaceCardPhoto key={source.src} source={source} sizes={sizes}
        onResult={(src, result) => setState(current => recordPlaceCardPhotoResult(plan, current, src, result))} />,
      credit: facts ? (
        <details className={styles.credit} key={source.src} inert={!loaded || undefined}
          style={{ visibility: loaded ? undefined : "hidden" }}>
          <summary>
            <span className="sr-only">Photo credit for {pick?.title}. </span>
            {facts.author}{facts.year && <> · {facts.year}</>} · {facts.license}
          </summary>
          {line}
        </details>
      ) : line,
    };
  }
  const Icon = pick?.type === "event" ? CalendarDays : MapPin;
  return { media: <Icon size={compact ? 22 : 32} aria-hidden />, credit: null };
}
