"use client";

import { useMemo, type ReactNode } from "react";
import { useEventSheet } from "./EventSheetProvider";
import type { EventWithMeta } from "@/lib/loaders/events";

/**
 * EventSheetBoundary — progressive enhancement by event delegation.
 *
 * Event cards keep their real `/events/[slug]` anchors (SEO, long-press
 * previews, middle-click, copy-link all keep working). Inside this
 * boundary, a PLAIN left-click on one of those anchors is intercepted
 * and answered with the EventSheet instead of a navigation — when, and
 * only when, the slug resolves in the boundary's own event set, so a
 * link to an event we don't have client-side falls through to the page
 * it always went to.
 *
 * Modified clicks (cmd/ctrl/shift/alt, non-primary button) and anchors
 * targeting a new tab always pass through untouched — the browser's
 * contract beats ours.
 */
export default function EventSheetBoundary({
  events = [],
  fetchMissing = false,
  fetchFull = false,
  children,
  className,
}: {
  /** Events already on the client — instant sheet opens (the board). */
  events?: EventWithMeta[];
  /**
   * Lean-surface mode (/today, /live-music): slugs outside `events`
   * open on a skeleton and fetch the one tapped event, instead of the
   * surface shipping its whole corpus to the client just in case.
   */
  fetchMissing?: boolean;
  /**
   * Browse-payload mode (/events): always fetch the canonical full event
   * before opening the sheet, even when a slim event is already in `events`.
   */
  fetchFull?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const { openEventSheet, openEventSheetBySlug, prefetchEventSheet } = useEventSheet();
  const bySlug = useMemo(() => new Map(events.map((e) => [e.slug, e])), [events]);

  const warmAnchorTarget = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return;
    const anchor = target.closest('a[href^="/events/"]');
    if (!(anchor instanceof HTMLAnchorElement)) return;
    if (anchor.target && anchor.target !== "_self") return;
    const slug = (anchor.getAttribute("href") ?? "")
      .replace("/events/", "")
      .split(/[?#]/)[0];
    if (!slug) return;
    const event = bySlug.get(slug);
    if (!event && !fetchMissing) return;
    prefetchEventSheet?.(fetchFull || !event ? slug : undefined);
  };

  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest?.('a[href^="/events/"]');
    if (!(anchor instanceof HTMLAnchorElement)) return;
    if (anchor.target && anchor.target !== "_self") return;
    const slug = (anchor.getAttribute("href") ?? "")
      .replace("/events/", "")
      .split(/[?#]/)[0];
    if (!slug) return;
    const event = bySlug.get(slug);
    // `fetchFull` upgrades known slim browse records; it must not turn every
    // `/events/*` route (notably `/events/calendar`) into a guessed event slug.
    // Only `fetchMissing` is allowed to intercept a slug outside this set.
    if (!event && !fetchMissing) return;
    e.preventDefault();
    e.stopPropagation();
    // Safari touch activation can leave document.activeElement on the body.
    // The provider captures the active opener for native Back/focus return,
    // so establish the actual intercepted link without moving the listing.
    anchor.focus({ preventScroll: true });
    if (fetchFull || !event) openEventSheetBySlug(slug);
    else openEventSheet(event);
  };

  return (
    <div
      onClickCapture={onClickCapture}
      onPointerOverCapture={(event) => warmAnchorTarget(event.target)}
      onFocusCapture={(event) => warmAnchorTarget(event.target)}
      className={className}
    >
      {children}
    </div>
  );
}
