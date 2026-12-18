"use client";

import SavedArrival from "./SavedArrival";
import { useArrivalPlan } from "@/hooks/useArrivalPlan";
import ParkedGarage from "@/components/parking/ParkedGarage";
import { useParkedGarage } from "@/hooks/useParkedGarage";
import { eventDecisionVerification } from "@/lib/events/decision-verification";
import { eventWalkTarget } from "@/lib/events/parking-walk";
import { townAccent } from "@/lib/townAccent";
import { useSyncExternalStore, useEffect, useLayoutEffect, useMemo, useState } from "react";
import {
  cacheSavedEvents,
  cacheSavedPlaces,
  readCachedSavedEvents,
  readCachedSavedPlaces,
} from "@/lib/saved/hydration-cache";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
import { savedChangeDescription, setEventSaved, useSavedList, useMounted, type SavedRef } from "@/hooks/useSaved";
import { notifyError, notifyRemoved } from "@/lib/feedback/notify";
import { useSavedOutings } from "@/hooks/useSavedOutings";
import SavedOutings from "./SavedOutings";
import { useFollowedSlugs } from "@/hooks/useFollows";
import { useRecentPlaces, useClearRecentPlaces } from "@/hooks/useRecentPlaces";
import { useAllNotes, type PlaceNote } from "@/hooks/useNotes";
import { useAllSavedTags } from "@/hooks/useSavedTags";
import { useBeenList } from "@/hooks/useBeenHere";
// A2.8: SavedList no longer static-imports clientPlaceBySlug, so
// /saved's client bundle no longer ships places-client.json (~2MB).
// Place data is hydrated via /api/places/by-slugs on mount.
import type { PlaceCardData } from "@/lib/loaders/places";
import { MAX_FOLLOWED_PLACES } from "@/lib/follows-contract";
// Saved events hydrate the same way saved places do — via an API, not an
// in-bundle index. The only event index a client could hold is the ~30-row
// curated seed set in src/data/events.ts, and ingested/live slugs are
// namespaced so they can never appear in it. Reading that map here meant
// every event saved from a real feed silently vanished from this page.
import type { EventWithMeta } from "@/lib/loaders/events";
import { fetchSavedEventsHydration, mergeSavedEventHydration } from "@/lib/events/saved-event-hydration";
export { fetchSavedEventsHydration, mergeSavedEventHydration } from "@/lib/events/saved-event-hydration";
import { savedEventPage } from "@/lib/events/eventSlugBatch";
import PlaceCard from "@/components/place/PlaceCard";
import dynamic from "next/dynamic";
import SavedWallet, { walletFocusAfterRemoval } from "@/components/saved/SavedWallet";
import NamedOutingCard from "@/components/saved/NamedOutingCard";
import SavedEventWallet from "@/components/saved/SavedEventWallet";
import { useSavedRides } from "./useSavedRides";
import KeepRadiusCard from "@/components/pwa/KeepRadiusCard";
import { fmtClockShort, savedDateLabel } from "@/components/saved/walletFacts";
import ShareButton from "@/components/place/ShareButton";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { getHomeMuni } from "@/lib/personalize";
import Link from "next/link";
import {
  ArrowRight,
  ParkingCircle,
  ChevronDown,
  Layers,
  MapPin,
  Search,
  Settings,
} from "lucide-react";
import Skeleton from "@/components/ui/Skeleton";
import SortDropdown, { type SortOption } from "@/components/ui/SortDropdown";
import FilterChip from "@/components/ui/FilterChip";
import { isOpenNow } from "@/lib/hours";
import { haversineMeters } from "@/lib/geo";
import { isEventToday } from "@/lib/eventWhenLabel";
import { isUpcomingEvent } from "@/lib/events/visible";
import Passport from "@/components/saved/Passport";
import type { ReactNode } from "react";
import { withBrowseReturnTo } from "@/lib/browse-return";
import DiscoveryPlacePhoto from "@/components/places/DiscoveryPlacePhoto";
import { getScope, scopeTownSlug, subscribeScopeChange } from "@/lib/scope";
import PlaceTownSummary from "@/components/places/PlaceTownSummary";
import discoveryStyles from "./SavedDiscovery.module.css";
import { useSavedJourney } from "./useSavedJourney";

const MyTaps = dynamic(() => import("@/components/beer/MyTaps"), {
  loading: ({ error }) => error ? <Link href="/beer" prefetch={false}>Open saved pours</Link> : <Skeleton.Row />,
});
const AppMapClient = dynamic(() => import("@/components/map/AppMapClient"), {
  loading: ({ error }) => error ? <p role="status">The map could not load. Switch to the list to see your places.</p> : <Skeleton.Row />,
});

type SavedSortKey = "town" | "category" | "recent" | "az" | "distance" | "open";

const SORT_OPTIONS: ReadonlyArray<SortOption<SavedSortKey>> = [
  { key: "town", label: "By town", hint: "Group saved places by town" },
  { key: "open", label: "Open now", hint: "What you can go to right now" },
  { key: "category", label: "By category", hint: "Group by what kind of place" },
  { key: "recent", label: "Recent", hint: "Most recently saved first" },
  { key: "az", label: "A→Z", hint: "Alphabetical by name" },
  { key: "distance", label: "Distance", hint: "From your home town" },
];

const SAVED_SORT_STORAGE_KEY = "fr.saved-sort";
const SAVED_VIEW_STORAGE_KEY = "fr.saved-view";

// Deterministic per-town accent so each town reads as its own colored
// "chapter" of the field guide (matches the town grid on /places).

/**
 * Build a /plan share token from a set of saved place slugs — the same
 * PlanSpec the planner's shared-plan path decodes (`{ v:1, i, s:[{p}] }`,
 * URL-safe base64 of JSON). Mirrored here ON PURPOSE: importing
 * planner.ts would drag the ~2MB client place index into the Saved bundle
 * (see the by-slugs note at the top of this file). Keep in sync with
 * encodeSpec/PlanSpec in src/lib/integrations/planner.ts. `reconstructPlan`
 * preserves stop ORDER, so the slugs go in the order we want them walked.
 */
function planTokenFromSaved(slugs: string[]): string {
  const spec = {
    v: 1,
    i: { audience: "friends", vibe: "easy", duration_hours: 4 },
    s: slugs.map((p) => ({ p })),
  };
  const json = JSON.stringify(spec);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** /api/events/by-slugs returns rows already decorated at the loader
 *  boundary (provenance, geo confidence, category and town names), so this
 *  surface renders them rather than re-deriving anything. */
type DecoratedEvent = EventWithMeta;

/** Existing row-only contract retained for tests and any small callers. */
export async function fetchSavedEventsBySlugs(
  slugs: readonly unknown[],
  signal?: AbortSignal,
): Promise<EventWithMeta[]> {
  return (await fetchSavedEventsHydration(slugs, signal)).events;
}

/** The saved row id per resolved event slug. A row saved under an older
 * event slug hydrates to the renamed event, so its card must remove and
 * restore that row and not write a new one under the current slug. */
export function savedEventRowIds(
  items: readonly { type: string; id: string }[],
  eventsBySlug: ReadonlyMap<string, { slug: string }>,
): Record<string, string> {
  const ids: Record<string, string> = {};
  for (const item of items) {
    if (item.type !== "event") continue;
    const event = eventsBySlug.get(item.id);
    if (event && !(event.slug in ids)) ids[event.slug] = item.id;
  }
  return ids;
}

/** A successful catalog answer can confirm an omitted slug; a failed
 * request cannot. Keep previously loaded cards through a failed refresh. */
export function mergeSavedPlaceHydration(
  previous: ReadonlyMap<string, PlaceCardData>,
  requested: readonly string[],
  places: PlaceCardData[] | null,
): Map<string, PlaceCardData> {
  if (places === null) {
    return new Map([...previous].map(([slug, place]) => [slug, {
      ...place,
      // A previously returned clock state is not proof of being open now.
      open_status: { state: "unknown" as const },
    }]));
  }
  const next = new Map(previous);
  for (const slug of requested) next.delete(slug);
  for (const place of places) next.set(place.slug, place);
  return next;
}

/** Saved places, notes, and recent visits share the same request. Respect
 * the API's per-request cap so a long collection is not mistaken for missing
 * catalog entries. Sequential batches keep recovery traffic bounded. */
export async function fetchSavedPlacesBySlugs(slugs: readonly string[], signal?: AbortSignal): Promise<PlaceCardData[]> {
  const places: PlaceCardData[] = [];
  for (let offset = 0; offset < slugs.length; offset += MAX_FOLLOWED_PLACES) {
    const batch = slugs.slice(offset, offset + MAX_FOLLOWED_PLACES);
    const response = await fetch(`/api/places/by-slugs?slugs=${encodeURIComponent(batch.join(","))}`, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data?.places)) throw new Error("Invalid places response");
    places.push(...data.places);
  }
  return places;
}

const noticeAction = "tap-44 inline-flex items-center text-[13px] font-semibold underline underline-offset-4";
/** The Upcoming section's heading, where focus lands when the event notice's
 *  Remove takes the notice away. */
const SAVED_UPCOMING_HEADING_ID = "saved-upcoming-heading";

export function SavedPlaceRefreshNotice({ unavailableCount, missingCount, onRetry, retrying }: {
  unavailableCount: number;
  missingCount: number;
  onRetry: () => void;
  retrying: boolean;
}) {
  if (unavailableCount === 0 && missingCount === 0) return null;
  return (
    <div role="status" className="space-y-2 border-y py-3 text-[13px] leading-relaxed" style={{ borderColor: "var(--app-border)", color: "var(--app-ink-2)" }}>
      {unavailableCount > 0 && <p>We could not refresh {unavailableCount} saved place{unavailableCount === 1 ? "" : "s"}. Your saves are still here. Check current hours on the place page.</p>}
      {missingCount > 0 && <p>{missingCount} saved place{missingCount === 1 ? " is" : "s are"} no longer listed. {missingCount === 1 ? "It remains" : "They remain"} saved on this device.</p>}
      {unavailableCount > 0 && <button type="button" onClick={onRetry} disabled={retrying} className={noticeAction} style={{ color: "var(--app-link)" }}>{retrying ? "Trying again…" : "Try again"}</button>}
    </div>
  );
}

/** A saved event row holds its id and the day it was saved, and nothing
 * else. Once the event is no longer listed, that day is all this device can
 * say about it: one date, or the first and last of several. Null when no row
 * carries a usable stamp. */
export function savedEventDatesLabel(savedAt: readonly string[]): string | null {
  const labels = [...savedAt]
    .map((iso) => ({ time: Date.parse(iso), label: savedDateLabel(iso) }))
    .filter((row): row is { time: number; label: string } => row.label !== null)
    .sort((a, b) => a.time - b.time)
    .map((row) => row.label);
  if (labels.length === 0) return null;
  const first = labels[0];
  const last = labels[labels.length - 1];
  return first === last ? first : `${first} to ${last}`;
}


export function SavedEventRefreshNotice({
  unresolvedCount,
  missingCount,
  missingSavedAt = [],
  onRetry,
  retrying = false,
  onRemoveMissing,
  removing = false,
}: {
  unresolvedCount: number;
  missingCount: number;
  /** The saved_at stamp of each event that is no longer listed. */
  missingSavedAt?: readonly string[];
  /** Ask the catalog again for the events it could not refresh. */
  onRetry?: () => void;
  retrying?: boolean;
  /** Remove the events that are no longer listed from this device. Receives
   *  the pressed button, which leaves the page when the last row does. */
  onRemoveMissing?: (button: HTMLButtonElement) => void;
  removing?: boolean;
}) {
  if (unresolvedCount === 0 && missingCount === 0) return null;
  const one = missingCount === 1;
  const savedOn = savedEventDatesLabel(missingSavedAt);
  return (
    <div
      role="status"
      className="space-y-1 border-y py-2 text-[13px] leading-relaxed"
      style={{
        borderColor: "var(--app-border)",
        color: "var(--app-ink-2)",
      }}
    >
      {unresolvedCount > 0 && (
        <p>
          We could not refresh {unresolvedCount} saved event{unresolvedCount === 1 ? "" : "s"} right now. {unresolvedCount === 1 ? "It is" : "They are"} still saved.
        </p>
      )}
      {unresolvedCount > 0 && onRetry && (
        // The places notice has its own Try again, so this name says which.
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          aria-label={`${retrying ? "Trying again" : "Try again"}: saved events`}
          className={noticeAction}
          style={{ color: "var(--app-link)" }}
        >
          {retrying ? "Trying again…" : "Try again"}
        </button>
      )}
      {missingCount > 0 && (
        <p>
          {missingCount} saved event{one ? " is" : "s are"} no longer listed.{" "}
          {savedOn
            ? `This device kept the date you saved ${one ? "it" : "them"} (${savedOn}), but not ${one ? "its title" : "their titles"}.`
            : `${one ? "It remains" : "They remain"} saved on this device without ${one ? "its title" : "their titles"}.`}
        </p>
      )}
      {missingCount > 0 && onRemoveMissing && (
        <button
          type="button"
          onClick={(event) => onRemoveMissing(event.currentTarget)}
          disabled={removing}
          aria-busy={removing}
          // The name starts with the visible label, then says which events.
          aria-label={`${removing ? "Removing" : "Remove from Saved"}: ${one ? "the event that is no longer listed" : `the ${missingCount} events that are no longer listed`}`}
          className={noticeAction}
          style={{ color: "var(--app-link)" }}
        >
          {removing ? "Removing…" : "Remove from Saved"}
        </button>
      )}
    </div>
  );
}

/** Put removed saved-event rows back with the day each was first saved, so
 * the notice never reports the Undo as the save date. Reports a failure with
 * a retry. */
async function restoreSavedEventRows(rows: readonly SavedRef[]): Promise<void> {
  try {
    for (const row of rows) {
      if (!await setEventSaved(row.id, true, row.saved_at)) throw new Error("Restore not confirmed");
    }
  } catch (error) {
    notifyError({ title: "Could not undo this change", description: savedChangeDescription(error), onRetry: () => void restoreSavedEventRows(rows) });
  }
}

/**
 * Remove the saved rows of events that are no longer listed, through the same
 * device store every other save control writes, and offer Undo for the rows
 * that were removed. Resolves true only when every row was removed.
 */
async function removeUnlistedSavedEvents(rows: readonly SavedRef[]): Promise<boolean> {
  const removed: SavedRef[] = [];
  let failure: unknown = null;
  try {
    for (const row of rows) {
      if (await setEventSaved(row.id, false)) throw new Error("Removal not confirmed");
      removed.push(row);
    }
  } catch (error) {
    failure = error ?? new Error("Removal not confirmed");
  }
  if (removed.length > 0) {
    notifyRemoved({
      label: `${removed.length} unlisted event${removed.length === 1 ? "" : "s"}`,
      onUndo: () => void restoreSavedEventRows(removed),
      item: removed.length === 1 ? { type: "event", id: removed[0].id } : undefined,
    });
  }
  if (failure) notifyError({ title: "Could not remove from Saved", description: savedChangeDescription(failure) });
  return failure === null;
}

/**
 * The saved-event notice wired to this device's saved rows. An event that is
 * no longer listed has no card, so this is the only place its row can be
 * removed. An event the catalog could not refresh keeps its row and gets a
 * second request instead.
 */
export function SavedEventRefresh({
  missing,
  unresolvedCount,
  onRetry,
  retrying,
}: {
  /** The saved rows whose events are no longer listed. */
  missing: readonly SavedRef[];
  unresolvedCount: number;
  onRetry: () => void;
  retrying: boolean;
}) {
  const [removing, setRemoving] = useState(false);
  return (
    <SavedEventRefreshNotice
      unresolvedCount={unresolvedCount}
      missingCount={missing.length}
      missingSavedAt={missing.map((row) => row.saved_at)}
      onRetry={onRetry}
      retrying={retrying}
      removing={removing}
      onRemoveMissing={(button) => {
        if (removing) return;
        // The notice leaves with its last row. When the button held focus,
        // send it to the Upcoming heading beside it, or to the page heading
        // once the section has gone, instead of the document body.
        const moveFocus = walletFocusAfterRemoval(button, SAVED_UPCOMING_HEADING_ID);
        setRemoving(true);
        void removeUnlistedSavedEvents(missing)
          .then((done) => { if (done) moveFocus(); })
          .finally(() => setRemoving(false));
      }}
    />
  );
}

/** Match the request order, keeping an alias and its canonical route from
 * producing duplicate controls. Storage and removal still use the saved ID. */
export function savedEventCards(ids: readonly string[], byId: ReadonlyMap<string, EventWithMeta>) {
  const seen = new Set<string>();
  const result: EventWithMeta[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (!row || seen.has(row.slug)) continue;
    seen.add(row.slug);
    result.push(row);
  }
  return result;
}

/**
 * The masthead standfirst's counts in reading order: places and their towns,
 * then events, outings and transit saves. A kind with nothing saved is left
 * out. Events are counted beside places, since the Upcoming section below
 * shows them on the same page. The caller counts saved event rows, not loaded
 * event cards, so a row that is no longer listed or could not be refreshed
 * still counts, as its notice says it is still saved. `lead` marks the first of places or events,
 * which the masthead sets one step darker.
 */
export function savedStandfirstParts(counts: {
  places: number;
  towns: number;
  events: number;
  outings: number;
  transit: number;
}): { key: string; text: string; lead: boolean }[] {
  const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  const parts: { key: string; text: string; lead: boolean }[] = [];
  if (counts.places > 0) {
    parts.push({ key: "places", text: count(counts.places, "place"), lead: true });
    if (counts.towns > 1) parts.push({ key: "towns", text: count(counts.towns, "town"), lead: false });
  }
  if (counts.events > 0) parts.push({ key: "events", text: count(counts.events, "event"), lead: counts.places === 0 });
  if (counts.outings > 0) parts.push({ key: "outings", text: `${count(counts.outings, "outing")} on this device`, lead: false });
  if (counts.transit > 0) parts.push({ key: "transit", text: count(counts.transit, "transit save"), lead: false });
  return parts;
}

/** The page masthead: title + a mono standfirst that carries the counts as
 *  supporting detail, plus the 44px settings gear. Rendered by every branch
 *  (skeleton, empty, full) so the page opens the same way in all three. */
function Masthead({ stand }: { stand: ReactNode }) {
  return (
    <header className="sv-mast">
      <div className="min-w-0">
        <h1 id="saved-page-heading" tabIndex={-1}>
          Saved
        </h1>
        <p className="sv-stand">{stand}</p>
      </div>
      <Link href="/settings" aria-label="Settings" className="sv-gear">
        <Settings className="h-[17px] w-[17px]" strokeWidth={2} aria-hidden />
      </Link>
    </header>
  );
}

export default function SavedList({
  userId,
  userEmail,
  initialFollowSlugs,
  initialFollowsTruncated = false,
  initialPlaces = [],
}: {
  userId?: string | null;
  userEmail?: string | null;
  initialFollowSlugs?: string[];
  initialFollowsTruncated?: boolean;
  initialPlaces?: PlaceCardData[];
}) {
  const mounted = useMounted();
  const items = useSavedList();
  const parked = useParkedGarage();
  const { plan: arrival, status: arrivalStatus } = useArrivalPlan();
  const arrivalRow = arrival ? <SavedArrival plan={arrival} /> : arrivalStatus === "unavailable"
    ? <p role="status">Can’t read arrival plans on this device.</p> : null;
  const savedOutings = useSavedOutings();
  const { stores, stops: savedTransitStops, buses: savedTransitBuses, pending: ridesPending, unavailable: ridesUnavailable } = useSavedRides();
  const SavedTransitSection = stores?.Section;
  // ── Split-store fix (experience review, save-loop finding #1). Signed-in
  // saves are written to the DB (useToggleFollow) while `items` is
  // localStorage-only, so this page silently omitted DB follows: save on the
  // place page, open Saved, gone (and a second device showed nothing). Every
  // OTHER consumer (AppMap, FromYourSaved, PlanBuilder) already reads the
  // auth-aware truth via useFollowedSlugs — merge it here too. When signed in
  // and hydrated, DB membership WINS (an unfollow on another device removes
  // the card here); saved_at keeps the local ref's stamp when we have it,
  // else epoch (sorts oldest under "Recent": honest, we don't know when).
  // While hydrating, and for anonymous users, local refs pass through
  // untouched. Events, radii, and beer saves stay device-local by contract.
  const followBootstrap = useMemo(
    () => ({
      user: userId ? { id: userId, email: userEmail ?? null } : null,
      slugs: initialFollowSlugs,
      truncated: initialFollowsTruncated,
    }),
    [initialFollowSlugs, initialFollowsTruncated, userEmail, userId],
  );
  const {
    slugs: followedSlugs,
    loading: followsLoading,
    authed: followsAuthed,
    truncated: followsTruncated,
  } = useFollowedSlugs(followBootstrap);
  const placeRefsAll = useMemo<SavedRef[]>(() => {
    const local = items.filter((i) => i.type === "place");
    if (!followsAuthed || followsLoading) return local;
    const bySlug = new Map(local.map((i) => [i.id, i]));
    return [...followedSlugs].map(
      (slug) => bySlug.get(slug) ?? { type: "place" as const, id: slug, saved_at: "1970-01-01T00:00:00.000Z" },
    );
  }, [items, followedSlugs, followsAuthed, followsLoading]);
  // Soft signal — slugs the user has opened (PlaceSheet) but maybe
  // never bookmarked. Filtered to slugs still in the client place
  // index and to ones not already in the explicit Saved set so the
  // section never duplicates a card the user has already bookmarked.
  const recentSlugs = useRecentPlaces();
  const clearRecent = useClearRecentPlaces();
  // The user's own margin notes ("great patio, ask for Maria") keyed by slug.
  const notes = useAllNotes();
  // Places the user tapped "Been here" on (the visited list). Same per-device
  // localStorage + useSyncExternalStore store as notes/saved, so toggling on a
  // place page updates the Visited section here live.
  const beenSlugs = useBeenList();
  // The user's personal lists ("date night", "takeout") keyed by slug, plus the
  // currently selected list filter (null = show all).
  const savedTags = useAllSavedTags();

  // Union of every slug this component might need: saved bookmarks,
  // recently viewed, and the empty-state seeds. We hand the whole set
  // to /api/places/by-slugs in a single request and hydrate from the
  // returned map. slugsKey is a primitive string so React's effect
  // identity check is reference-stable across renders.
  const { slugsToFetch, slugsKey } = useMemo(() => {
    const set = new Set<string>();
    for (const i of placeRefsAll) set.add(i.id);
    for (const s of recentSlugs) set.add(s);
    // Noted places too — a note can exist on a place the user never bookmarked,
    // and its card must still resolve for the Notes section.
    for (const s of Object.keys(notes)) set.add(s);
    // Visited places too — "been here" can be set on a place that was never
    // saved or noted, and its card must still resolve for the Visited section.
    for (const s of beenSlugs) set.add(s);
    const slugsToFetch = Array.from(set);
    return { slugsToFetch, slugsKey: slugsToFetch.join(",") };
  }, [placeRefsAll, recentSlugs, notes, beenSlugs]);

  // Start empty so a truly blank device can render its honest empty state in
  // the server shell. When saved slugs hydrate, `placesPending` below detects
  // missing records and swaps in the stable loading region until one request
  // resolves them.
  const [placesBySlug, setPlacesBySlug] = useState<Map<string, PlaceCardData>>(
    () => new Map(initialPlaces.map((place) => [place.slug, place])),
  );
  // Which slugsKey the by-slugs request has ANSWERED (success or collapse).
  // Pending must key off this, not off every slug being present in the map:
  // the API quietly drops unknown slugs, so a single stale ref (a place
  // later removed from the catalog) would otherwise pin the whole page on
  // the loading skeleton forever.
  const [resolvedKey, setResolvedKey] = useState<string | null>(
    initialFollowSlugs ? initialFollowSlugs.join(",") : null,
  );
  const [placeRefreshFailed, setPlaceRefreshFailed] = useState(false);
  const [missingPlaceSlugs, setMissingPlaceSlugs] = useState<string[]>([]);
  const [placeRetry, setPlaceRetry] = useState(0);
  const [placesRetrying, setPlacesRetrying] = useState(false);

  useIsomorphicLayoutEffect(() => {
    if (!mounted || slugsToFetch.length === 0) return;
    const cached = readCachedSavedPlaces(slugsToFetch);
    if (cached.places.size > 0) {
      setPlacesBySlug((previous) => {
        const next = new Map(previous);
        for (const [slug, place] of cached.places) next.set(slug, place);
        return next;
      });
    }
    if (cached.complete) {
      setResolvedKey((prev) => prev ?? slugsKey);
    }
  }, [mounted, slugsKey, slugsToFetch]);

  useEffect(() => {
    if (!mounted) return;
    if (slugsToFetch.length === 0) {
      return;
    }
    const ctrl = new AbortController();
    fetchSavedPlacesBySlugs(slugsKey.split(","), ctrl.signal)
      .then((places) => {
        if (ctrl.signal.aborted) return;
        const requested = slugsKey.split(",");
        cacheSavedPlaces(requested, places);
        const returned = new Set(places.map((place) => place.slug));
        setPlacesBySlug((previous) => mergeSavedPlaceHydration(previous, requested, places));
        setMissingPlaceSlugs(requested.filter((slug) => !returned.has(slug)));
        setPlaceRefreshFailed(false);
        setPlacesRetrying(false);
        setResolvedKey(slugsKey);
      })
      .catch(() => {
        // Only a superseded request is silent. A timeout must allow Retry.
        if (!ctrl.signal.aborted) {
          setPlacesBySlug((previous) => mergeSavedPlaceHydration(previous, [], null));
          setPlaceRefreshFailed(true);
          setPlacesRetrying(false);
          setResolvedKey(slugsKey);
        }
      });
    return () => ctrl.abort();
  }, [mounted, slugsKey, slugsToFetch.length, placeRetry]);

  // ── Saved events, hydrated the same way. Events are device-local by
  // contract, so the local refs ARE the truth about which slugs to ask for;
  // the server owns what each slug resolves to.
  // A place save also changes items. Only a change to the validated event
  // IDs should restart the event request. Slugs cannot contain commas.
  const [requestedPage, setRequestedPage] = useState(0);
  const eventPage = useMemo(() => savedEventPage(
    items.filter(item => item.type === "event").map(item => item.id), requestedPage,
  ), [items, requestedPage]);
  const eventKey = eventPage.ids.join(",");
  const eventSlugsToFetch = useMemo(() => eventKey ? eventKey.split(",") : [], [eventKey]);

  const [eventsBySlug, setEventsBySlug] = useState<Map<string, EventWithMeta>>(
    () => new Map(),
  );
  // Unlike the place gate above, this records only that a FIRST answer has
  // arrived. Saving another event must not blank a deck the reader is already
  // looking at: the newly requested slug lands when it resolves, and every
  // card already hydrated keeps rendering in the meantime.
  const [eventsResolved, setEventsResolved] = useState(false);
  // Keep the existing response by reference. A restored cache alone can
  // populate the wallet, but cannot start directions from the parked garage.
  const [confirmedEvents, setConfirmedEvents] = useState<readonly EventWithMeta[]>([]);
  const [unresolvedEventSlugs, setUnresolvedEventSlugs] = useState<string[]>([]);
  const [missingEventSlugs, setMissingEventSlugs] = useState<string[]>([]);
  // The notice's Try again asks for the same slugs a second time.
  const [eventRetry, setEventRetry] = useState(0);
  const [eventsRetrying, setEventsRetrying] = useState(false);
  function showEventPage(index: number) {
    setRequestedPage(index);
    setEventsResolved(false);
    setMissingEventSlugs([]);
    setUnresolvedEventSlugs([]);
    setEventsRetrying(false);
  }

  useIsomorphicLayoutEffect(() => {
    if (!mounted || eventSlugsToFetch.length === 0) return;
    const cached = readCachedSavedEvents(eventSlugsToFetch);
    if (cached.events.size > 0) {
      setEventsBySlug((previous) => {
        const next = new Map(previous);
        for (const [slug, event] of cached.events) next.set(slug, event);
        return next;
      });
    }
    if (cached.complete) {
      setEventsResolved(true);
    }
  }, [mounted, eventSlugsToFetch]);

  useEffect(() => {
    if (!mounted) return;
    if (eventSlugsToFetch.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a device with no saved events has nothing to wait for; this releases the section's loading state
      setEventsResolved(true);
      return;
    }
    const ctrl = new AbortController();
    fetchSavedEventsHydration(eventSlugsToFetch, ctrl.signal)
      .then((result) => {
        if (ctrl.signal.aborted) return;
        cacheSavedEvents(result);
        setConfirmedEvents(result.events);
        setEventsBySlug((previous) =>
          mergeSavedEventHydration(previous, result),
        );
        setUnresolvedEventSlugs(result.unresolvedSlugs);
        setMissingEventSlugs(result.missingSlugs);
        setEventsRetrying(false);
        setEventsResolved(true);
      })
      .catch(() => {
        // Only our own abort supersedes this request. Even a transport
        // timeout called AbortError must release the deck and offer Retry.
        if (!ctrl.signal.aborted) {
          setConfirmedEvents([]);
          setUnresolvedEventSlugs(eventSlugsToFetch);
          setMissingEventSlugs([]);
          setEventsRetrying(false);
          setEventsResolved(true);
        }
      });
    return () => ctrl.abort();
  }, [mounted, eventSlugsToFetch, eventRetry]);
  // The saved rows behind the events that are no longer listed. Derived from
  // the live rows, so a removed row leaves the notice without a second fetch.
  const pageEvents = useMemo(() => {
    const visible = new Set(eventSlugsToFetch);
    return items.filter(i => i.type === "event" && visible.has(i.id.trim()));
  }, [items, eventSlugsToFetch]);
  const missingEventRows = useMemo(
    () => pageEvents.filter(i => missingEventSlugs.includes(i.id.trim())),
    [pageEvents, missingEventSlugs],
  );

  // The API returns requested IDs, including old aliases. Only failed
  // refreshes of still-saved rows are uncertain. A confirmed miss has its
  // own notice and a removal must immediately leave both counts.
  const unresolvedSavedIds = useMemo(() => {
    const uncertain = new Set(unresolvedEventSlugs);
    for (const slug of missingEventSlugs) uncertain.delete(slug);
    return new Set(eventSlugsToFetch.filter(id => uncertain.has(id)));
  }, [eventSlugsToFetch, unresolvedEventSlugs, missingEventSlugs]);

  const { journey, updateJourney } = useSavedJourney(
    mounted && !(Boolean(userId) && followsLoading) &&
    (slugsToFetch.length === 0 || resolvedKey !== null) &&
    (eventSlugsToFetch.length === 0 || eventsResolved),
  );
  const { activeList, organizerOpen, raisedSlug, showPast } = journey;
  const setActiveList = (value: string | null) => updateJourney({ activeList: value });
  const setRaisedSlug = (value: string | null) => updateJourney({ raisedSlug: value });

  // Persisted sort preference (defaults to "category" — the original
  // grouping behavior). Read on mount so SSR + first paint stay
  // consistent (mounted gate above already prevents server/client mismatch).
  const [sort, setSort] = useState<SavedSortKey>("town");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SAVED_SORT_STORAGE_KEY);
      // Validate against the live SORT_OPTIONS, not a hand-kept list — the old
      // hardcoded check omitted "open", so choosing "Open now" silently failed
      // to persist (2026-07-12 audit). Deriving it means a new sort can never
      // desync again.
      if (saved && SORT_OPTIONS.some((o) => o.key === saved)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- canonical post-mount hydration of a localStorage preference; SSR can't read localStorage
        setSort(saved as SavedSortKey);
      }
    } catch {
      /* localStorage unavailable; keep default */
    }
  }, []);
  function setSortAndStore(next: SavedSortKey) {
    setSort(next);
    try {
      window.localStorage.setItem(SAVED_SORT_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }

  // List vs map view of the Places section. Persisted like the sort so a user
  // who prefers the map lands on it next time. The Mapbox canvas only mounts in
  // map view (AppMapClient dynamic-imports AppMap), so list-view visitors never
  // pay the map JS.
  // Default to the WALLET fan (owner call 2026-07-02): saved places are a
  // personal collection, so the "cards you carry" treatment leads; List + Map
  // stay a tap away and a returning user's stored choice wins. Neither wallet
  // nor list pays the map JS (only "map" dynamic-imports AppMap).
  const [view, setView] = useState<"wallet" | "list" | "map">("wallet");
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(SAVED_VIEW_STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- post-mount localStorage hydration of a view preference; SSR can't read it
      if (v === "map" || v === "list" || v === "wallet") setView(v);
    } catch {
      /* ignore */
    }
  }, []);
  function setViewAndStore(next: "wallet" | "list" | "map") {
    setView(next);
    try {
      window.localStorage.setItem(SAVED_VIEW_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }

  // The wallet's raised card, lifted here so the On-now running line can
  // raise a card by name — the strip and the deck are one instrument.
  // null = the wallet's default (top card).
  function raiseCard(slug: string) {
    setRaisedSlug(slug);
    // Raising implies the wallet. Deliberately setView, not setViewAndStore:
    // a chip tap shouldn't overwrite the user's stored view preference.
    if (view !== "wallet") setView("wallet");
    // Bring the raised card into view once the accordion margins settle.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => {
      document
        .getElementById(`sw-slot-${slug}`)
        ?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    }, 60);
  }

  // Past saved events are kept (you saved them) but tucked behind a toggle so a
  // months-old show never clutters the upcoming list.

  // The "distance" sort needs an origin. Read the user's home muni
  // from localStorage (the same key PreferencesPanel writes); fall
  // back to no-origin (places-without-geom safely sort last via the
  // Infinity sentinel below).
  const [homeOrigin, setHomeOrigin] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    try {
      // Use the canonical home-town source (getHomeMuni reads "fr:home-muni:v1");
      // this used to read a stale "fr_home_muni" key that was never written, so
      // the Distance sort silently tied every row at Infinity (audit 2026-07).
      const slug = getHomeMuni();
      if (slug) {
        const m = MUNICIPALITY_BY_SLUG[slug];
        // eslint-disable-next-line react-hooks/set-state-in-effect -- canonical post-mount hydration of a localStorage preference; SSR can't read localStorage
        if (m) setHomeOrigin(m.centroid);
      }
    } catch {
      /* ignore */
    }
  }, []);

  // Places the user has written a margin note on, freshest note first. Resolves
  // each note's slug against the hydrated place map; a note whose place didn't
  // resolve is simply skipped (never a broken card).
  const notedPlaces = useMemo<Array<{ place: PlaceCardData; note: PlaceNote }>>(() => {
    if (!placesBySlug) return [];
    return Object.entries(notes)
      .map(([slug, note]) => ({ place: placesBySlug.get(slug), note }))
      .filter((x): x is { place: PlaceCardData; note: PlaceNote } => Boolean(x.place))
      .sort((a, b) => (b.note.updated_at || "").localeCompare(a.note.updated_at || ""));
  }, [notes, placesBySlug]);

  // Places the user has marked "been here." Resolves each visited slug against
  // the hydrated map; un-deduped from Saved/Notes on purpose — "I saved it",
  // "I noted it", and "I've been" are distinct, so a place can honestly appear
  // in more than one section.
  const visitedPlaces = useMemo<PlaceCardData[]>(() => {
    if (!placesBySlug) return [];
    return beenSlugs
      .map((slug) => placesBySlug.get(slug))
      .filter((p): p is PlaceCardData => Boolean(p));
  }, [beenSlugs, placesBySlug]);

  // Refresh the day and the live/ended boundary when the tab comes back.
  // While visible, only a wallet with events needs a minute clock. This
  // updates presentation without refetching saved places or event details.
  const [now, setNow] = useState(() => new Date());
  const hasSavedEvents = eventSlugsToFetch.length > 0;
  useEffect(() => {
    if (!hasSavedEvents) return;
    let timer: number | undefined;
    function sync() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const instant = new Date();
      setNow(instant);
      timer = window.setTimeout(sync, 60_000 - instant.getTime() % 60_000);
    }
    sync();
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [hasSavedEvents]);

  // ── ON NOW IN YOUR RADIUS — the actionable lead. Saved places OPEN right now
  // (closing-soonest first, so the page reads as a "go" tool, not an archive),
  // computed from open_status the by-slugs API already hydrates. Independent of
  // the sort/list filter below — this is always "what of mine is live now".
  const liveNowPlaces = useMemo<PlaceCardData[]>(() => {
    if (!placesBySlug) return [];
    const open = placeRefsAll
      .map((i) => placesBySlug.get(i.id))
      .filter((p): p is PlaceCardData => p !== undefined && isOpenNow(p.open_status));
    return open.sort((a, b) => {
      const ca = a.open_status.state === "open" || a.open_status.state === "closing-soon" ? a.open_status.closesAt ?? "99:99" : "99:99";
      const cb = b.open_status.state === "open" || b.open_status.state === "closing-soon" ? b.open_status.closesAt ?? "99:99" : "99:99";
      return ca.localeCompare(cb);
    });
  }, [placeRefsAll, placesBySlug]);

  // Distinct personal lists across SAVED places, with counts, for the filter row.
  const availableLists = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of placeRefsAll) {
      for (const t of savedTags[i.id] ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [placeRefsAll, savedTags]);

  // Derive the EFFECTIVE filter during render (not via a state-resetting effect):
  // if the selected label no longer exists (its last place was unlabeled or
  // unsaved), it resolves to null so the list can't get stuck showing nothing.
  const effectiveList =
    activeList && availableLists.some(([l]) => l === activeList) ? activeList : null;

  const { places, byCategory, byTown, townTally } = useMemo(() => {
    // Build (ref, place) tuples so we can sort by saved_at when the
    // user picks "Recent". Other sorts only need the place itself.
    const placeRefs = placeRefsAll
      .map((i) => ({ ref: i, place: placesBySlug.get(i.id) }))
      .filter((x): x is { ref: typeof x.ref; place: PlaceCardData } => Boolean(x.place));

    // Personal-list filter: when a list is selected, keep only saved places
    // the user has labelled with it. Applied BEFORE sort + bucketing so every
    // view (town/category/flat) honours the filter.
    const visibleRefs = effectiveList
      ? placeRefs.filter((x) => (savedTags[x.place.slug] ?? []).includes(effectiveList))
      : placeRefs;

    // Apply the user's sort. "category" keeps the original recent-first
    // order before bucketing (so within each category, the freshest
    // saves still come first).
    let sorted: typeof placeRefs;
    switch (sort) {
      case "az":
        sorted = [...visibleRefs].sort((a, b) =>
          a.place.name.localeCompare(b.place.name, undefined, { sensitivity: "base" }),
        );
        break;
      case "open":
        // Open places first, the one closing soonest leading — the
        // saved list as a "right now" tool, not a museum. Closed and
        // unverified places keep their recency order below the fold.
        sorted = [...visibleRefs].sort((a, b) => {
          const oa = isOpenNow(a.place.open_status);
          const ob = isOpenNow(b.place.open_status);
          if (oa !== ob) return oa ? -1 : 1;
          if (oa && ob) {
            const ca = a.place.open_status.state === "open" || a.place.open_status.state === "closing-soon" ? a.place.open_status.closesAt : "99:99";
            const cb = b.place.open_status.state === "open" || b.place.open_status.state === "closing-soon" ? b.place.open_status.closesAt : "99:99";
            return ca.localeCompare(cb);
          }
          return +new Date(b.ref.saved_at) - +new Date(a.ref.saved_at);
        });
        break;
      case "distance":
        sorted = [...visibleRefs].sort((a, b) => {
          const da = homeOrigin && a.place.geom ? haversineMeters(homeOrigin, a.place.geom) : Infinity;
          const db = homeOrigin && b.place.geom ? haversineMeters(homeOrigin, b.place.geom) : Infinity;
          return da - db;
        });
        break;
      case "category":
      case "recent":
      default:
        sorted = [...visibleRefs].sort(
          (a, b) => +new Date(b.ref.saved_at) - +new Date(a.ref.saved_at),
        );
        break;
    }
    const places = sorted.map((x) => x.place);

    // Bucket places by their top-level category — gives the page a
    // "shape" so the user can scan what kind of Frederick they're
    // collecting (mostly food, mostly outdoors, a mix). Only used
    // when sort === "category"; other sorts render a flat list.
    const byCategory = new Map<string, PlaceCardData[]>();
    for (const p of places) {
      const top = CATEGORY_BY_SLUG[p.category]?.parent ?? p.category;
      const arr = byCategory.get(top) ?? [];
      arr.push(p);
      byCategory.set(top, arr);
    }

    // Town tally — if a town dominates, the page can surface a "make a
    // route" suggestion. Only counts places (events have venues but
    // their town signal is noisier).
    const townTally = new Map<string, number>();
    for (const p of places) {
      townTally.set(p.municipality, (townTally.get(p.municipality) ?? 0) + 1);
    }

    // Bucket places by town — the field-guide view ("what I'm keeping in
    // Frederick, in Brunswick…"). Used when sort === "town" (default).
    const byTown = new Map<string, PlaceCardData[]>();
    for (const p of places) {
      const arr = byTown.get(p.municipality) ?? [];
      arr.push(p);
      byTown.set(p.municipality, arr);
    }

    return { places, byCategory, byTown, townTally };
  }, [placeRefsAll, placesBySlug, sort, homeOrigin, savedTags, effectiveList]);

  // The same performance may have been saved again after a URL change.
  // The latest page that resolves it owns the card. Keep the original IDs
  // for Remove and Undo, and never fetch another page to guess an alias.
  const { events, repeated } = useMemo(() => {
    const current = savedEventCards(eventSlugsToFetch, eventsBySlug);
    const newer = new Set<string>();
    for (const id of eventPage.newerIds) {
      const row = eventsBySlug.get(id);
      if (row) newer.add(row.slug);
    }
    const unique = newer.size ? current.filter(row => !newer.has(row.slug)) : current;
    return { events: unique, repeated: unique.length !== current.length };
  }, [eventSlugsToFetch, eventPage.newerIds, eventsBySlug]);

  // Saved-event hygiene: upcoming (soonest first) vs past (most-recent first).
  // A saved event whose end is behind us is "past" — kept, not deleted, but
  // demoted so it stops cluttering the active list.
  const { upcomingEvents, pastEvents } = useMemo(() => {
    const up: DecoratedEvent[] = [];
    const pa: DecoratedEvent[] = [];
    for (const e of events) {
      if (isUpcomingEvent(e, now)) up.push(e);
      else pa.push(e);
    }
    up.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    pa.sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
    return { upcomingEvents: up, pastEvents: pa };
  }, [events, now]);

  // Keep a single actionable card per performance. When time matters, put
  // the chronological wallet before places instead of duplicating a teaser.
  const eventsFirst = upcomingEvents.some(e => isEventToday(e.starts_at, now));
  // Shareable read-only "radius": the ordered saved PLACE slugs, encoded into a
  // /radius/shared link. Places only (events are time-bound; a shared list is a
  // "here's my Frederick" recommendation, which is about places).
  // SCOPED to the active personal list: sharing your "date night" list used to
  // ship your ENTIRE radius — the URL ignored the filter the screen showed.
  const scopedSlugs = useMemo(
    () =>
      placeRefsAll
        .map((i) => i.id)
        .filter((slug) => !effectiveList || (savedTags[slug] ?? []).includes(effectiveList)),
    [placeRefsAll, effectiveList, savedTags],
  );
  const shareUrl = useMemo(
    () => (scopedSlugs.length > 0 ? `/radius/shared?p=${scopedSlugs.map(encodeURIComponent).join(",")}` : null),
    [scopedSlugs],
  );
  // The missing bridge from "saved 20 places" to "planned my Saturday": when a
  // personal list is active, one tap builds an itinerary from THAT list.
  const listPlanHref = useMemo(
    () =>
      effectiveList && scopedSlugs.length >= 2
        ? withBrowseReturnTo(`/plan?p=${planTokenFromSaved(scopedSlugs.slice(0, 6))}`, "/my-radius")
        : null,
    [effectiveList, scopedSlugs],
  );

  // Resolve recent slugs to PlaceCardData, drop ones now-saved (the
  // "Saved" sections already surface them) and ones not in the place
  // index. Capped to 6 so the row stays scannable.
  const savedSlugs = useMemo(
    () => new Set(placeRefsAll.map((i) => i.id)),
    [placeRefsAll],
  );
  const recentPlaces = useMemo<PlaceCardData[]>(() => {
    if (!placesBySlug || !recentSlugs.length) return [];
    const out: PlaceCardData[] = [];
    for (const slug of recentSlugs) {
      if (savedSlugs.has(slug)) continue;
      const p = placesBySlug.get(slug);
      if (p) out.push(p);
      if (out.length >= 6) break;
    }
    return out;
  }, [recentSlugs, savedSlugs, placesBySlug]);

  // saved_at per slug for the wallet stub's Saved cell. The epoch sentinel
  // (a DB follow whose local stamp we never saw) is refused downstream by
  // walletFacts.savedDateLabel, so it never prints as Jan 1 1970.
  const savedAtBySlug = useMemo(() => {
    const m: Record<string, string> = {};
    for (const r of placeRefsAll) m[r.id] = r.saved_at;
    return m;
  }, [placeRefsAll]);

  // saved_at per EVENT slug, for the event wallet stub's Saved cell. Events
  // are device-local by contract, so the local ref's stamp is the truth.
  const savedAtByEventSlug = useMemo(() => {
    const m: Record<string, string> = {};
    for (const i of items) if (i.type === "event") m[i.id] = i.saved_at;
    return m;
  }, [items]);
  // The saved row id per resolved event slug. A row saved under an older
  // event slug renders the renamed event, and removal and Undo must still
  // change that row rather than write a new one under the current slug.
  const savedIdByEventSlug = useMemo(
    () => savedEventRowIds(pageEvents, eventsBySlug),
    [pageEvents, eventsBySlug],
  );

  // The whole-page skeleton is for ARRIVAL only: the first paint on a device
  // whose saved slugs have not resolved yet. It used to gate on the exact
  // slug set (resolvedKey !== slugsKey), which meant every LATER save — tap
  // save on a place page, come back here — blanked the entire page to
  // skeleton while one slug fetched. Once anything has resolved, the page
  // keeps rendering what it has and the new card simply appears when its
  // fetch lands; the by-slugs effect above refetches on every change either
  // way. The unknown-slug protection (task #45) is untouched: resolvedKey is
  // still set on success AND on collapse, so a stale ref cannot pin arrival.
  const placesPending = slugsToFetch.length > 0 && resolvedKey === null;
  // Events resolve in their own section, NOT in the whole-page gate above.
  // Their tail can reach the durable archive for a long-past save, and no
  // reader should wait on that to see their places, notes, or transit saves.
  const eventsPending = eventSlugsToFetch.length > 0 && !eventsResolved;
  // The server already knows whether this request belongs to an account.
  // Use that signal to prevent a signed-in visitor from seeing the anonymous
  // empty state while /api/follows is still hydrating. Anonymous visitors do
  // not wait on the background auth check; after the one hydration frame,
  // their device-local saves render immediately.
  const hasAccountBootstrap = Boolean(userId) && initialFollowSlugs !== undefined;
  const savedStatePending =
    (!mounted && !hasAccountBootstrap) || (Boolean(userId) && followsLoading);
  if (savedStatePending || placesPending) {
    return (
      <div aria-busy="true" className="space-y-4">
        <Masthead stand="Loading saved places" />
        <ParkedGarage />
        {arrivalRow}
        {savedOutings.status !== "loading" && <SavedOutings snapshot={savedOutings} />}
        <div className="space-y-3">
          <Skeleton.Block height={46} round="var(--app-radius-sm)" />
          <Skeleton.Block height={56} round="var(--app-radius-md)" />
          <Skeleton.Row />
          <Skeleton.Row />
          <Skeleton.Row />
        </div>
      </div>
    );
  }

  // Notes OR visited places alone are enough to skip the blank-journal empty
  // state — a user can annotate or mark "been here" without bookmarking.
  // (placesBySlug is resolved by here, so both lists are final — no flash.)
  if (
    items.length === 0 &&
    placeRefsAll.length === 0 &&
    notedPlaces.length === 0 &&
    visitedPlaces.length === 0 &&
    !ridesPending && !ridesUnavailable &&
    savedTransitStops.length === 0 &&
    savedTransitBuses.length === 0 &&
    savedOutings.status === "ready" &&
    savedOutings.outings.length === 0
  ) {
    return (
      <div className="space-y-4">
        <Masthead stand={arrivalRow ? "On this device" : parked ? "Parking saved on this device" : "Nothing saved yet"} />
        {parked && <ParkedGarage />}
        {arrivalRow}
        {!parked && !arrivalRow && <><EmptyState /><KeepRadiusCard variant="row" /></>}
      </div>
    );
  }

  // Cluster signal: if ≥3 places are in one town, suggest a route.
  const dominantTown = [...townTally.entries()]
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])[0];
  const dominantMuni = dominantTown
    ? MUNICIPALITY_BY_SLUG[dominantTown[0]]
    : null;

  // Plan a day from the cluster: the dominant town's saved places (cap 6 — a
  // day out, not a march), encoded into the planner's shared-plan token so
  // /plan rebuilds them into a real itinerary. Order = current Places order.
  const planClusterSlugs = dominantTown
    ? (byTown.get(dominantTown[0]) ?? []).slice(0, 6).map((p) => p.slug)
    : [];
  const planHref =
    withBrowseReturnTo(planClusterSlugs.length >= 2 ? `/plan?p=${planTokenFromSaved(planClusterSlugs)}` : "/plan", "/my-radius");

  // Masthead standfirst: the counts as supporting detail, never a headline.
  // Events count the saved event rows, the same rows the Upcoming deck and
  // its notice draw from, so the count does not wait on the catalog or drop
  // an event the notice says is still saved.
  const standParts = savedStandfirstParts({
    places: places.length,
    towns: townTally.size,
    events: eventPage.count,
    outings: savedOutings.status === "ready" ? savedOutings.outings.length : 0,
    transit: savedTransitStops.length + savedTransitBuses.length,
  });
  const hasOrganizerContent =
    items.some(item => item.type !== "beer") ||
    placeRefsAll.length > 0 ||
    notedPlaces.length > 0 ||
    visitedPlaces.length > 0;
  // Wallet is the calm default. Legacy stored "wallet" preferences map to the
  // organizer's list view; Map only mounts after the person opens the advanced
  // disclosure and explicitly keeps that preference.
  const organizerView: "list" | "map" = view === "map" ? "map" : "list";

  const usefulNow = liveNowPlaces.length > 0 && (
    <section aria-labelledby="saved-useful-now" className="space-y-2">
      <h2
        id="saved-useful-now"
        className="font-mono text-[10px] font-bold uppercase tracking-[0.12em]"
        style={{ color: "var(--app-ink-3)" }}
      >
        Useful now
      </h2>
      {/* Saved places open this minute, closing-soonest first; each name
        raises its card in the wallet below. */}
      <div className="sv-onnow" role="group" aria-label="Open right now">
        <span className="sv-onnow-label">
          <span aria-hidden className="sw-dot" />
          Open
        </span>
        <div className="sv-onnow-scroll">
          {liveNowPlaces.map((p) => {
            const allDay = p.open_status.state === "open" && p.open_status.allDay;
            const till =
              !allDay && (p.open_status.state === "open" || p.open_status.state === "closing-soon")
                ? fmtClockShort(p.open_status.closesAt)
                : null;
            const when = allDay ? "24 hours" : till ? `till ${till}` : "open now";
            return (
              <button
                key={p.slug}
                type="button"
                className="sv-onnow-chip"
                onClick={() => raiseCard(p.slug)}
                aria-label={`${p.name}, open now${allDay ? ", 24 hours" : till ? ` till ${till}` : ""}. Raise its card`}
              >
                <b>{p.name}</b>
                {when}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
  const placeDeck = places.length > 0 && (
    <section key="places" aria-labelledby="saved-places-heading" className="space-y-3">
      <NamedOutingCard places={places} />
      <header className="flex items-baseline gap-2.5">
        <h2
          id="saved-places-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.09em]"
          style={{ color: "var(--app-ink)" }}
        >
          Saved places
        </h2>
        <span className="font-mono text-[11px] tabular-nums" style={{ color: "var(--app-ink-3)" }}>
          {places.length}
        </span>
      </header>
      {!placeRefreshFailed && missingPlaceSlugs.length === 0 && <PlaceTownSummary tally={townTally} label="Saved places by town" />}
      <SavedWallet
        places={places}
        savedAt={savedAtBySlug}
        openSlug={raisedSlug}
        onOpenSlug={setRaisedSlug}
      />
    </section>
  );
  const eventDeck = (events.length > 0 || hasSavedEvents) && (
    <section key="events"
      aria-label="Upcoming saved events"
      className="space-y-2"
      aria-busy={eventsPending || undefined}
    >
      {eventPage.pages > 1 && (
        <nav aria-label="Saved event pages" className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" aria-label="Newer saves" className="tap-44 disabled:opacity-50"
            disabled={eventPage.index === 0} onClick={() => showEventPage(eventPage.index - 1)}>Newer</button>
          <span aria-live="polite">Page {eventPage.index + 1} of {eventPage.pages}</span>
          <button type="button" aria-label="Older saves" className="tap-44 disabled:opacity-50"
            disabled={eventPage.index + 1 === eventPage.pages} onClick={() => showEventPage(eventPage.index + 1)}>Older</button>
        </nav>
      )}
      <header className="flex items-baseline gap-2.5">
        <h2
          id={SAVED_UPCOMING_HEADING_ID}
          tabIndex={-1}
          className="text-[13px] font-semibold uppercase tracking-[0.09em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-focus)]"
          style={{ color: "var(--app-ink-3)" }}
        >
          Upcoming
        </h2>
        {!eventsPending && (
          <span className="font-mono text-[11px] tabular-nums" style={{ color: "var(--app-ink-3)" }}>
            {upcomingEvents.length}
          </span>
        )}
      </header>
      {eventsPending ? (
        <div className="space-y-2">
          <Skeleton.Block height={62} round="var(--app-radius-md)" />
          <Skeleton.Block height={62} round="var(--app-radius-md)" />
        </div>
      ) : upcomingEvents.length > 0 ? (
        <SavedEventWallet
          events={upcomingEvents}
          savedAt={savedAtByEventSlug}
          savedIds={savedIdByEventSlug}
          unresolvedSavedIds={unresolvedSavedIds}
          now={now}
          openSlug={journey.eventSlug}
          onOpenSlug={(eventSlug) => updateJourney({ eventSlug })}
        />
      ) : repeated && !pastEvents.length ? (
        <p className="text-sm" style={{ color: "var(--app-ink-2)" }}>
          You can find repeat saves on a newer page.
        </p>
      ) : pastEvents.length > 0 && !unresolvedSavedIds.size && !missingEventRows.length ? (
        <p className="px-0.5 text-[12.5px]" style={{ color: "var(--app-ink-3)" }}>
          {eventPage.pages > 1 ? "This page has no upcoming events." : "You have no upcoming events in Saved."}
        </p>
      ) : unresolvedSavedIds.size === 0 && missingEventRows.length === 0 ? (
        // Defensive fallback for an invalid/legacy empty response. Normal
        // misses now carry unresolved or missing status below.
        <p className="px-0.5 text-[12.5px]" style={{ color: "var(--app-ink-3)" }}>
          We could not load your saved events right now. Reload the page to
          try again.
        </p>
      ) : null}
      {!eventsPending && (
        <SavedEventRefresh
          missing={missingEventRows}
          unresolvedCount={unresolvedSavedIds.size}
          retrying={eventsRetrying}
          onRetry={() => { setEventsRetrying(true); setEventRetry((value) => value + 1); }}
        />
      )}
      {pastEvents.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => updateJourney({ showPast: !showPast })}
            className="tap-44 text-[11px] font-semibold underline-offset-2 hover:underline"
            style={{ color: "var(--app-ink-3)" }}
            aria-expanded={showPast}
          >
            {showPast ? "Hide" : "Show"} {pastEvents.length} earlier event{pastEvents.length === 1 ? "" : "s"}
          </button>
          {showPast && (
            <div className="opacity-70">
              <SavedEventWallet
                events={pastEvents}
                savedAt={savedAtByEventSlug}
                savedIds={savedIdByEventSlug}
                unresolvedSavedIds={unresolvedSavedIds}
                now={now}
                startRaised={false}
                openSlug={journey.pastEventSlug}
                onOpenSlug={(pastEventSlug) => updateJourney({ pastEventSlug })}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );

  // Use the open wallet row only. A garage never stores the show or its
  // location, and an unresolved cached performance cannot supply a route.
  const selected = parked && eventsResolved && !eventsRetrying
    ? upcomingEvents.find(event => event.slug === journey.eventSlug) : null;
  const verification = selected && confirmedEvents.includes(selected)
    && !unresolvedSavedIds.has(savedIdByEventSlug[selected.slug] ?? selected.slug)
    ? eventDecisionVerification(selected, now) : null;
  const target = selected && verification?.sourceVerified ? eventWalkTarget(selected) : null;
  const venue = target && verification?.verificationExpiresAt
    ? { ...target, until: Math.min(target.until, Date.parse(verification.verificationExpiresAt)) } : null;

  return (
    <div className="space-y-4">
      <Masthead
        stand={
          <>
            {standParts.length > 0
              ? standParts.map((part, i) => (
                  <span key={part.key}>{i > 0 ? " · " : ""}{part.lead ? <em>{part.text}</em> : part.text}</span>
                ))
              : "Outings, places, and events you want to keep"}
          </>
        }
      />

      <ParkedGarage venue={venue} />
      {arrivalRow}

      <SavedOutings snapshot={savedOutings} />

      <SavedPlaceRefreshNotice
        unavailableCount={placeRefreshFailed ? placeRefsAll.length : 0}
        missingCount={placeRefreshFailed ? 0 : placeRefsAll.filter((place) => missingPlaceSlugs.includes(place.id)).length}
        retrying={placesRetrying}
        onRetry={() => { setPlacesRetrying(true); setPlaceRetry((value) => value + 1); }}
      />

      {followsTruncated && (
        <p
          role="status"
          className="border-l-2 py-1 pl-3 text-[13px] leading-relaxed"
          style={{
            borderColor: "var(--app-control-border)",
            color: "var(--app-ink-2)",
          }}
        >
          Showing your {MAX_FOLLOWED_PLACES} most recent saved places. Older
          saves are still in your account.
        </p>
      )}

      {usefulNow}
      {eventsFirst ? [eventDeck, placeDeck] : [placeDeck, eventDeck]}

      {items.some(item => item.type === "beer") && <MyTaps />}

      {/* Transit is useful personal context, but a delayed live feed must not
          outrank the places and events the person explicitly came to Saved to
          revisit. Keep it after those saves and collapse it when there is
          already stronger organizer content on the page. */}
      {ridesPending && <p role="status">Loading saved transit…</p>}
      {ridesUnavailable && <p role="status">Saved transit could not load. <Link className="tap-44 underline" href="/transit" prefetch={false}>Open transit</Link></p>}
      {stores && SavedTransitSection && (
        <SavedTransitSection
          stops={savedTransitStops}
          buses={savedTransitBuses}
          collapsed={hasOrganizerContent}
          onRemoveStop={stores.stops.remove}
          onRemoveBus={stores.buses.remove}
        />
      )}

      <KeepRadiusCard variant="row" />

      {hasOrganizerContent ? (
      <details
        id="saved-organizer"
        open={organizerOpen}
        onToggle={(event) => { if (event.currentTarget.open !== organizerOpen) updateJourney({ organizerOpen: event.currentTarget.open }); }}
        className="group border-y"
        style={{ borderColor: "var(--app-border)" }}
      >
        <summary className="tap-44 flex cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
          <span
            aria-hidden
            className="grid h-6 w-6 shrink-0 place-items-center"
            style={{ color: "var(--app-ink-3)" }}
          >
            <Layers className="h-5 w-5" strokeWidth={2} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-semibold" style={{ color: "var(--app-ink)" }}>
              Organize and revisit
            </span>
            <span className="block text-[11px]" style={{ color: "var(--app-ink-3)" }}>
              Lists, map, notes, visits, and sharing
            </span>
          </span>
          <ChevronDown
            className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
            strokeWidth={2.25}
            style={{ color: "var(--app-ink-3)" }}
            aria-hidden
          />
        </summary>
        <div className="space-y-6 border-t py-4" style={{ borderColor: "var(--app-border)" }}>

      {places.length > 0 && (
        <section aria-label="Organize saved places" className="space-y-3">
          {/* The calm wallet is already above. This disclosed workspace offers
              the two analytical views: grouped list or map. */}
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Organize saved places as a list or map"
              className="inline-flex rounded-[var(--app-radius-md)] border p-0.5"
              style={{ borderColor: "var(--app-control-border)", background: "var(--app-bg)" }}
            >
              {(["list", "map"] as const).map((v) => {
                const active = organizerView === v;
                return (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setViewAndStore(v)}
                    className="tap-44-y flex min-w-11 items-center justify-center gap-1 rounded-[var(--app-radius-sm)] px-2.5 py-1 text-[12px] font-semibold transition-colors"
                    style={{
                      background: active ? "var(--app-ink)" : "transparent",
                      color: active ? "var(--app-bg)" : "var(--app-ink-2)",
                    }}
                  >
                    {v === "map" && <MapPin className="h-3 w-3" strokeWidth={2.25} aria-hidden />}
                    {v === "list" ? "List" : "Map"}
                  </button>
                );
              })}
            </div>
            {organizerView !== "map" && (
              <SortDropdown
                options={SORT_OPTIONS}
                value={sort}
                onChange={setSortAndStore}
              />
            )}
          </div>

          {/* Personal lists filter — the user's own labels ("date night",
              "takeout") become one-tap collections. Only shows once at least
              one saved place has been labelled (on the place page). */}
          {availableLists.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <FilterChip label="All" active={effectiveList === null} onClick={() => setActiveList(null)} />
              {availableLists.map(([label, n]) => (
                <FilterChip
                  key={label}
                  label={label}
                  count={n}
                  active={effectiveList === label}
                  onClick={() => setActiveList(effectiveList === label ? null : label)}
                />
              ))}
              {listPlanHref && (
                <Link
                  href={listPlanHref}
                  className="tap-44-y ml-auto inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold"
                  style={{ color: "var(--app-link)" }}
                >
                  Plan this list
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                </Link>
              )}
            </div>
          )}

          {organizerView === "map" && organizerOpen ? (
            (() => {
              const mapPlaces = places.filter((p) => p.geom);
              return mapPlaces.length > 0 ? (
                <div
                  className="relative h-[60vh] min-h-[360px] w-full overflow-hidden rounded-[var(--app-radius-lg)] border"
                  style={{ borderColor: "var(--app-border)" }}
                >
                  <AppMapClient places={mapPlaces} fullBleed />
                </div>
              ) : (
                <p
                  className="rounded-[var(--app-radius-md)] border border-dashed px-4 py-8 text-center text-[13px]"
                  style={{ borderColor: "var(--app-border)", color: "var(--app-ink-3)" }}
                >
                  None of your saved places have a location to map yet.
                </p>
              );
            })()
          ) : sort === "town" || sort === "category" ? (
            <div className="space-y-4">
              {(sort === "town"
                ? [...byTown.entries()]
                    .sort((a, b) => b[1].length - a[1].length)
                    .map(([slug, group]) => {
                      const m = MUNICIPALITY_BY_SLUG[slug];
                      return {
                        key: slug,
                        label: m?.name ?? slug,
                        color: townAccent(slug),
                        // The town's identity line — its one-liner fact,
                        // else population — turns a header into a chapter.
                        subtitle: m?.fact ?? (m ? `pop. ${m.population.toLocaleString()}` : null),
                        group,
                      };
                    })
                : [...byCategory.entries()]
                    .sort((a, b) => b[1].length - a[1].length)
                    .map(([catSlug, group]) => ({
                      key: catSlug,
                      label: CATEGORY_BY_SLUG[catSlug]?.name ?? catSlug,
                      color: CATEGORY_BY_SLUG[catSlug]?.color ?? "var(--app-cool)",
                      subtitle: null as string | null,
                      group,
                    }))
              ).map(({ key, label, subtitle, group }) => (
                <section key={key} className="space-y-2">
                  {/* Group identity is carried by the title and count. */}
                  <header
                    className="flex items-center gap-3 border-b py-3"
                    style={{ borderColor: "var(--app-border)" }}
                  >
                    <span
                      aria-hidden
                      className="block h-5 w-px shrink-0"
                      style={{ background: "var(--app-border)" }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <h3
                          className="truncate font-sans text-[15px] font-semibold tracking-tight"
                          style={{ color: "var(--app-ink)" }}
                        >
                          {label}
                        </h3>
                        <span
                          className="shrink-0 text-[11px] font-medium tabular-nums"
                          style={{ color: "var(--app-ink-3)" }}
                        >
                          {group.length}
                        </span>
                      </div>
                      {subtitle && (
                        <p
                          className="truncate text-[11px] leading-tight"
                          style={{ color: "var(--app-ink-3)" }}
                        >
                          {subtitle}
                        </p>
                      )}
                    </div>
                  </header>
                  <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                    {group.map((p) => (
                      <li key={p.slug}>
                        <PlaceCard place={p} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
              {places.map((p) => (
                <li key={p.slug}>
                  <PlaceCard place={p} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Plan-a-day — one ruled line, only when there's a real cluster. */}
      {dominantMuni && (
        <Link href={planHref} className="sv-planline">
          <span className="txt">
            <b>{dominantTown![1]} of your saves are in {dominantMuni.name}.</b>{" "}
            String them into one day out.
          </span>
          <span className="go">Plan a day <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} /></span>
        </Link>
      )}

      {/* Your notes — the user's own margin notes on places. A naturalist's
          jottings ("great patio, ask for Maria"), shown under each place as an
          accent-ruled note. Distinct from the verified Field Notes moat. */}
      {notedPlaces.length > 0 && (
        <section aria-label="Your notes" className="space-y-2">
          <header className="flex items-baseline gap-2.5">
            <h2
              className="text-[13px] font-semibold uppercase tracking-[0.09em]"
              style={{ color: "var(--app-ink-2)" }}
            >
              Your notes
            </h2>
            <span className="font-mono text-[11px] tabular-nums" style={{ color: "var(--app-ink-3)" }}>
              {notedPlaces.length}
            </span>
          </header>
          <ul className="space-y-2.5">
            {notedPlaces.map(({ place, note }) => (
              <li key={place.slug} className="space-y-1">
                <PlaceCard place={place} />
                <p
                  className="ml-3 border-l-2 pl-2.5 font-sans text-[14px] italic leading-snug"
                  style={{ borderColor: "var(--app-accent)", color: "var(--app-ink-2)" }}
                >
                  {note.text}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Visited — places the user tapped "Been here" on, from the place page.
          Same calm slate accent as the toggle; a plain noun header to sit
          alongside Places / Your notes / Events. */}
      {visitedPlaces.length > 0 && (
        <section aria-label="Visited" className="space-y-2">
          <header className="flex items-baseline gap-2.5">
            <h2
              className="text-[13px] font-semibold uppercase tracking-[0.09em]"
              style={{ color: "var(--app-ink-3)" }}
            >
              Visited
            </h2>
            <span className="font-mono text-[11px] tabular-nums" style={{ color: "var(--app-ink-3)" }}>
              {visitedPlaces.length}
            </span>
          </header>
          <ul className="space-y-2.5">
            {visitedPlaces.map((place) => (
              <li key={place.slug}>
                <PlaceCard place={place} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Passport — the earned layer. Field-guide cancellation stamps derived
          from real local signals (saves, been-here, notes, taps); presses the
          first-earned date into each stamp. Self-hides for a brand-new user. */}
      <Passport placesBySlug={placesBySlug} />

      {/* Recently viewed — soft signal. Surfaces places the user has opened
          (via PlaceSheet) but hasn't explicitly bookmarked. Quieter visual
          weight than the deliberate Saved sections above. */}
      {recentPlaces.length > 0 && (
        <section aria-label="Recently viewed" className="space-y-2">
          <header className="flex items-baseline gap-2.5">
            <h2
              className="text-[13px] font-semibold uppercase tracking-[0.09em]"
              style={{ color: "var(--app-ink-3)" }}
            >
              Recently viewed
            </h2>
            <button
              type="button"
              onClick={clearRecent}
              className="tap-44 ml-auto text-[11px] font-semibold underline-offset-2 hover:underline"
              style={{ color: "var(--app-ink-3)" }}
            >
              Clear
            </button>
          </header>
          <ul className="space-y-2">
            {recentPlaces.map((p) => (
              <li key={p.slug}>
                <PlaceCard place={p} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Quiet utility colophon: sharing and place sync only. */}
      <footer className="sv-colophon" aria-label="About this page">
        <div className="inner">
          {shareUrl && (
            <div className="sv-colophon-row">
              <span className="k">Share this list with a friend</span>
              <ShareButton
                title="My saved Frederick list"
                text="Places I'm keeping an eye on in Frederick County"
                url={shareUrl}
                className="v tap-44-y inline-flex items-center gap-1 font-semibold"
              />
            </div>
          )}
          {!userEmail && (
            <Link className="sv-colophon-row" href="/auth/login?next=/my-radius">
              <span className="k">Keep saved places on your other devices</span>
              <span className="v link">Magic link <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} /></span>
            </Link>
          )}
        </div>
        <p className="sv-colophon-fin">
          {userEmail ? `Saved places synced as ${userEmail}` : "Saved on this device"}
          {places.length > 0 && ` · ${places.length} place${places.length === 1 ? "" : "s"}`}
          {events.length > 0 && (
            userEmail
              ? ` · ${events.length} device-only event${events.length === 1 ? "" : "s"}`
              : ` · ${events.length} event${events.length === 1 ? "" : "s"}`
          )}
          {savedOutings.status === "ready" && savedOutings.outings.length > 0 && ` · ${savedOutings.outings.length} device-only outing${savedOutings.outings.length === 1 ? "" : "s"}`}
          {savedTransitStops.length > 0 &&
            ` · ${savedTransitStops.length} stop${savedTransitStops.length === 1 ? "" : "s"}`}
          {savedTransitBuses.length > 0 &&
            ` · ${savedTransitBuses.length} bus${savedTransitBuses.length === 1 ? "" : "es"}`}
          {userEmail && " · transit and taps stay on this device"}
        </p>
      </footer>
        </div>
      </details>
      ) : null}
    </div>
  );
}


/** Honest and never a dead end: one sentence, then the two places where saves
 * begin. The app shell already exposes the rest of Radius. */
export function EmptyState() {
  const scope = useSyncExternalStore(subscribeScopeChange, getScope, () => null);
  const town = scopeTownSlug(scope);
  const showCarillon = scope !== "nearme" && (!town || town === "frederick");
  return (
    <div data-saved-empty-state="true" className={discoveryStyles.empty}>
      <div className={discoveryStyles.emptyCopy}>
      <p
        className="font-sans text-[18px] font-semibold leading-snug"
        style={{ color: "var(--app-ink)" }}
      >
        Use Save on a place, event or outing to return to it here.
      </p>
      {/* Plain tool: one action, then the other two routes as plain text
          links rather than a row of competing buttons. */}
      <Link
        href="/search"
        className="inline-flex min-h-11 items-center gap-2 rounded-[var(--app-radius-md)] px-4 text-[14px] font-semibold"
        style={{ background: "var(--app-ink)", color: "var(--app-bg)" }}
      >
        <Search className="h-4 w-4" strokeWidth={2} aria-hidden />
        Find a place or event
        <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
      </Link>
      <div className="flex flex-wrap gap-x-6">
        <Link
          href={withBrowseReturnTo("/plan", "/my-radius")}
          className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-semibold underline-offset-[3px] hover:underline"
          style={{ color: "var(--app-link)" }}
        >
          Plan an outing
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
        </Link>
        <Link
          href="/parking" prefetch={false}
          className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-semibold underline-offset-[3px] hover:underline"
          style={{ color: "var(--app-link)" }}
        >
          <ParkingCircle className="h-4 w-4" strokeWidth={2} aria-hidden />
          Find parking
        </Link>
      </div>
      </div>
      {showCarillon && <Link href={withBrowseReturnTo("/places/joseph-dill-baker-memorial-carillon-bell-tower", "/my-radius")} className={discoveryStyles.suggestion}>
        <span className={discoveryStyles.suggestionLabel}>Frederick City</span>
        <DiscoveryPlacePhoto slug="joseph-dill-baker-memorial-carillon-bell-tower" sizes="(max-width: 736px) 100vw, 450px" />
        <span className={discoveryStyles.suggestionTitle}>Baker Park’s memorial carillon <ArrowRight aria-hidden size={17}/></span>
      </Link>}
    </div>
  );
}
