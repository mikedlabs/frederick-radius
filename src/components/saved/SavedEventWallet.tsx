"use client";

/**
 * Each saved performance links to its own event page. Its date, time and
 * ticket notice stay together under the title so they can wrap independently
 * of the 44px disclosure. The expanded ledger keeps the same event identity.
 */
import { SoldOutLabel } from "@/components/event/SoldOutLabel";
import { isSoldOut, type TicketStatus } from "@/lib/events/ticket-status";
import { eventDisplayTitle } from "@/lib/events/display-title";
import { isEventListingEnded } from "@/lib/eventHorizon";
import { publishedEventTime } from "@/lib/events/published-time";
import { useRef, useState } from "react";
import { notifyError, notifyRemoved } from "@/lib/feedback/notify";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import CategoryIcon from "@/components/place/CategoryIcon";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import type { Event } from "@/data/events";
import { googleMapsDirections } from "@/lib/integrations/deeplinks";
import { haptic } from "@/lib/haptics";
import { track } from "@/lib/track";
import { savedDateLabel } from "@/components/saved/walletFacts";
import { walletFocusAfterRemoval } from "@/components/saved/SavedWallet";
import { useToggleSave, savedChangeDescription } from "@/hooks/useSaved";
import { eventLipFact, eventListingNote, eventPriceLabel, eventWhenParts } from "@/components/saved/eventWalletFacts";
import EventSourceLink from "@/components/event/EventSourceLink";
import { eventHasPreciseDisplayLocation, type GeoConfidence } from "@/lib/events/geo-confidence";
import { hasPhysicalAttendance, isLikelyEventActionUrl } from "@/lib/events/attendance";
import { eventDetailDestinations } from "@/lib/events/detail-destinations";
import SourceChip from "@/components/ui/SourceChip";
import FreshnessChip from "@/components/ui/FreshnessChip";
import { statusLabel } from "@/lib/event-status";
import { withBrowseReturnTo } from "@/lib/browse-return";
import styles from "./SavedEventWallet.module.css";

type WalletEvent = Event & { ticket_status?: TicketStatus; geo_confidence?: GeoConfidence };

/**
 * The background MOTIF per event-category family — reuses the place wallet's
 * security-print set (.sw-m-*) so the two decks share one texture language.
 * Events skew arts/family, so the damask emboss carries most of them.
 */
const EVENT_MOTIF: Record<string, string> = {
  arts: "emboss", music: "emboss", theater: "emboss", gallery: "emboss",
  museum: "emboss", "public-art": "emboss", film: "emboss", comedy: "emboss",
  family: "emboss", library: "emboss",
  market: "swirl", food: "swirl", "food-truck": "swirl", restaurant: "swirl", festival: "swirl",
  outdoors: "topo", park: "topo", trail: "topo", sports: "topo", agritourism: "topo",
  civic: "grid", community: "grid", government: "grid", education: "grid",
};
function eventMotifClass(category: string): string {
  return `sw-m-${EVENT_MOTIF[category] ?? "swirl"}`;
}


function Card({
  event,
  savedId,
  unresolved,
  open,
  savedAt,
  now,
  onToggle,
}: {
  event: WalletEvent;
  /** The id of the saved row this card stands for. A row saved under an
   *  older event slug resolves to the renamed event, so this can differ
   *  from `event.slug`. Removal and Undo must target the row itself. */
  savedId: string;
  unresolved: boolean;
  open: boolean;
  savedAt?: string;
  now: Date;
  onToggle: () => void;
}) {
  const cat = CATEGORY_BY_SLUG[event.category];
  const town = MUNICIPALITY_BY_SLUG[event.municipality]?.name ?? null;
  const kind = cat?.name ?? "Event";
  const fact = eventLipFact(event, now);
  // Un-save from the card itself, the same device-local toggle the save
  // side wrote with. One tap, no confirm: the toast that names the event
  // carries Undo.
  const toggleSave = useToggleSave("event", savedId);
  const removingRef = useRef(false);
  const [removing, setRemoving] = useState(false);
  // Lifecycle changes outrank a ticket notice. A sold-out show can still
  // go ahead for someone who already has tickets.
  const soldOut = isSoldOut(event);
  const title = eventDisplayTitle(event);
  const summaryId = `swe-summary-${event.slug}`;
  const status = event.status ?? "scheduled";
  const statusText = statusLabel(status);
  const showSummary = !open || Boolean(statusText) || unresolved;
  const live = fact.live && !unresolved;
  // The listing expiry can include an assumed runtime. It can retire a
  // prompt but cannot tell us the show actually ended or is still playing.
  const timing = publishedEventTime(event);
  const unknownEnd = timing === "start" && Date.parse(event.starts_at) <= now.getTime();
  const canAttend = !unresolved && status === "scheduled" && !unknownEnd &&
    !isEventListingEnded(event, now) && (timing !== "range" || Date.parse(event.ends_at) > now.getTime());
  const ticketUrl = canAttend && isLikelyEventActionUrl(event.ticket_url) ? event.ticket_url : null;
  // Cream ON a filled chip, not colored text. Both tokens are sized for cream
  // backgrounds (--app-danger #B4231E, --app-warning-press #7A4D12), so as
  // TEXT on this card's dark category ground they measure about 2.5:1 and
  // 2.3:1. As a fill under cream they measure 5.7:1 and 6.3:1, which is what
  // the token's own comment means by "Cream-on-warning fill".
  const statusFill =
    status === "cancelled" ? "var(--app-danger)" : "var(--app-warning-press)";
  const when = eventWhenParts(event);
  const price = eventPriceLabel(event);
  const listingNote = open ? eventListingNote(event) : null;
  // The same link rule and provider-named label as the event page and sheet.
  const destination = open ? eventDetailDestinations(event) : null;
  const saved = open ? savedDateLabel(savedAt) : null;
  // Area pins, online events and multi-site listings are not directions
  // to a doorstep. Keep the named listing link for those cases.
  const canRoute = destination && canAttend && !destination.multipleSites &&
    hasPhysicalAttendance(event) && eventHasPreciseDisplayLocation(event);
  const dash = "Not available";

  function toggle() {
    onToggle();
    haptic("light");
    track(open ? "saved_event_wallet_collapse" : "saved_event_wallet_raise", {
      category: event.category,
    });
  }

  // Undo usually runs after this card has left the deck. The saved store is
  // module state, so the same toggle still restores the event from here.
  async function restore() {
    try {
      if (!await toggleSave(true)) throw new Error("Restore not confirmed");
    } catch (error) {
      notifyError({ title: "Could not undo this change", description: savedChangeDescription(error), onRetry: () => void restore() });
    }
  }

  return (
    <div
      className={`sw-card${open ? " is-open" : ""}${live ? " sw-live-card" : ""}`}
      style={{ background: "var(--app-bg-elevated-solid)" }}
    >
      {/* Same full-card motif + watermark treatment the place cards wear, so
          the two decks read as one wallet. One texture idea per card. */}
      <span className={`sw-art ${eventMotifClass(event.category)}`} aria-hidden />
      <span className="sw-glyph" aria-hidden>
        <CategoryIcon slug={event.category} className="h-full w-full" strokeWidth={1.5} />
      </span>

      {/* The closed row must fit the 44px opener even when root text
          sizing grows. Keep vertical padding at 16px; horizontal padding
          continues to use the shared spacing token. */}
      <div className="sw-face" style={{ paddingBlock: 16 }}>
        <div className="sw-top">
          <Link
            prefetch={false}
            href={withBrowseReturnTo(`/events/${event.slug}`, "/my-radius")}
            className="sw-brand min-h-[44px]"
            aria-label={title}
            aria-describedby={showSummary ? summaryId : undefined}
            onClick={() =>
              track("saved_event_wallet_open", { category: event.category })
            }
          >
            <CategoryIcon slug={event.category} className="h-[21px] w-[21px]" strokeWidth={2.25} />
            <span className={styles.identity}>
              <span className={`sw-name${statusText ? " is-struck" : ""}${open ? "" : " line-clamp-2"}`}>
                {title}
              </span>
              {showSummary && (
                <span id={summaryId} className={styles.summary}>
                  {statusText && (
                    <span className="sw-lipfact is-status"
                      style={{ display: "inline-flex", background: statusFill, color: "var(--app-on-brand)" }}>
                      {statusText}
                    </span>
                  )}
                  {unresolved && <span>Could not refresh</span>}
                  {!open && <>
                    {live && <span className="sw-lipfact"><b className="sw-dot" aria-hidden />{fact.text}</span>}
                    <span className={`sw-lipfact${fact.dim ? " is-dim" : ""}`}>
                      {statusText && "Was "}{fact.live ? when.date : fact.text}
                    </span>
                    <span>{when.time}</span>
                    {unknownEnd && !statusText && !unresolved && <span>End time not listed</span>}
                    {soldOut && <SoldOutLabel />}
                    {ticketUrl && event.ticket_status === "check_tickets" && <span>Check tickets</span>}
                  </>}
                </span>
              )}
            </span>
          </Link>
          <span className="sw-card-summary self-center">
            <button
              type="button"
              className="sw-disclosure tap-44"
              aria-expanded={open}
              aria-controls={`swe-stub-${event.slug}`}
              aria-label={`${open ? "Hide" : "Show"} details for ${title}`}
              aria-describedby={showSummary ? summaryId : undefined}
              onClick={toggle}
            >
              <ChevronDown aria-hidden className="h-4 w-4" strokeWidth={2.2} />
            </button>
          </span>
        </div>
      </div>

      {/* THE STUB — the same cream specimen label the place cards tear out,
          with the event's mono ledger printed in ink on paper. */}
      <div className="sw-stub" id={`swe-stub-${event.slug}`}>
        {open && <>
          <div className="sw-stub-grid">
            <dl className="sw-ledger">
              <div className="sw-cell sw-cell-wide">
                {/* Past tense in the label, not a second copy of the state: the
                    lip chip and the struck title already say which state it is,
                    and a "Cancelled" label over a date would not describe its
                    own value. */}
                <dt>{statusText ? "Was" : "When"}</dt>
                <dd className={styles.when}>
                  {when.date}
                  {when.time ? ` · ${when.time}` : ""}
                  {unknownEnd && !statusText && !unresolved && " · End time not listed"}
                </dd>
              </div>
              <div className="sw-cell sw-cell-wide">
                <dt>Where</dt>
                <dd>{event.venue_name || dash}</dd>
              </div>
              <div className="sw-cell">
                <dt>Town</dt>
                <dd>{town ?? dash}</dd>
              </div>
              <div className="sw-cell">
                <dt>Kind</dt>
                <dd>{kind}</dd>
              </div>
              <div className="sw-cell sw-cell-wide">
                <dt>Admission</dt>
                <dd>{soldOut ? <SoldOutLabel /> : price ?? dash}</dd>
              </div>
              {saved && (
                <div className="sw-cell">
                  <dt>Saved</dt>
                  <dd>{saved}</dd>
                </div>
              )}
            </dl>
          </div>
          {listingNote ? (
            <div data-event-listing-note className="mt-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p
                  className="text-small leading-[1.5]"
                  style={{ color: "var(--app-ink-2)" }}
                >
                  <SourceChip label={listingNote.sentence} />
                </p>
                <FreshnessChip iso={event.last_verified_at ?? undefined} subject="Event" compact nowMs={now.getTime()}
                  eventStartsAt={event.starts_at} />
              </div>
              {destination?.sourceHref && destination.sourceLabel ? (
                <div className="mt-1 text-meta-lg">
                  <EventSourceLink href={destination.sourceHref} label={destination.sourceLabel} />
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="sw-actions">
            <Link prefetch={false} href={withBrowseReturnTo(`/events/${event.slug}`, "/my-radius")} className="sw-act-primary">
              Open event
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </Link>
            {canRoute && (
              <a
                href={googleMapsDirections(event.geom.lat, event.geom.lng)}
                aria-label={destination.directionsLabel}
                target="_blank"
                rel="noopener noreferrer"
                className="sw-act-quiet"
              >
                Directions
              </a>
            )}
            {ticketUrl && (
              <a
                href={ticketUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sw-act-quiet"
              >
                {soldOut ? "Ticket details" : "Tickets"}
              </a>
            )}
            <button
              type="button"
              onClick={async (click) => {
                if (removingRef.current) return;
                removingRef.current = true;
                const moveFocus = walletFocusAfterRemoval(click.currentTarget);
                setRemoving(true);
                try {
                  if (await toggleSave(false)) throw new Error("Removal not confirmed");
                  haptic("light");
                  notifyRemoved({ label: title, onUndo: () => void restore(), item: { type: "event", id: savedId } });
                  moveFocus();
                } catch (error) {
                  notifyError({ title: "Could not remove from Saved", description: savedChangeDescription(error) });
                } finally {
                  setRemoving(false);
                  removingRef.current = false;
                }
              }}
              disabled={removing}
              aria-busy={removing}
              className="sw-act-quiet"
              style={{ marginLeft: "auto" }}
              aria-label={`Remove ${title} from saved`}
            >
              {removing ? "Removing…" : "Remove"}
            </button>
          </div>
        </>}
      </div>
    </div>
  );
}

export default function SavedEventWallet({
  events,
  savedAt,
  savedIds,
  unresolvedSavedIds,
  now,
  startRaised = false, // decks always start fully closed unless a caller opts in
  openSlug: controlledSlug,
  onOpenSlug,
}: {
  events: WalletEvent[];
  /** saved_at ISO per saved row id, for the stub ledger's Saved cell. */
  savedAt?: Record<string, string>;
  /** The saved row id per event slug, when a row saved under an older slug
   *  resolved to this event. Missing entries mean the row id is the slug. */
  savedIds?: Record<string, string>;
  /** Cached rows whose most recent refresh failed, keyed by device ID. */
  unresolvedSavedIds?: ReadonlySet<string>;
  /** One render-stable "now" from the page, for the live-now gate. */
  now: Date;
  /** Whether the top card starts raised (true for the active deck, false for
   *  the calm past archive so it stays closed). */
  startRaised?: boolean;
  openSlug?: string | null;
  onOpenSlug?: (slug: string | null) => void;
}) {
  // One card raised at a time (accordion), keyed by slug so a re-sort keeps
  // the SAME card raised. The active deck opens on its top card; the past
  // deck opens on nothing.
  const [internalSlug, setInternalSlug] = useState<string | null>(startRaised ? events[0]?.slug ?? null : null);
  const openSlug = controlledSlug === undefined ? internalSlug : controlledSlug;
  const setOpenSlug = (slug: string | null) => {
    if (controlledSlug === undefined) setInternalSlug(slug);
    onOpenSlug?.(slug);
  };
  if (events.length === 0) return null;
  const openValid = events.some((e) => e.slug === openSlug);
  return (
    <div className="sw-stack" role="list" aria-label="Saved events, as a card wallet">
      {events.map((e, i) => {
        const open = openValid ? e.slug === openSlug : startRaised && i === 0;
        const savedId = savedIds?.[e.slug] ?? e.slug;
        return (
          // The SLOT carries the row seam (1px, shared hairline); it
          // must live on this wrapper, not .sw-card (the shipped first-child
          // bug the place wallet documents). Distinct id prefix from places.
          <div
            role="listitem"
            key={`${e.slug}-${e.starts_at}`}
            id={`swe-slot-${e.slug}`}
            className={`sw-slot${open ? " is-open" : ""}`}
          >
            <Card
              event={e}
              savedId={savedId}
              unresolved={unresolvedSavedIds?.has(savedId) ?? false}
              open={open}
              savedAt={savedAt?.[savedId]}
              now={now}
              onToggle={() => setOpenSlug(open ? null : e.slug)}
            />
          </div>
        );
      })}
    </div>
  );
}
