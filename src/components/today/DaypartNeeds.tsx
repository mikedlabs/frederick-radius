"use client";

import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import styles from "./DaypartNeeds.module.css";
import PlaceCardPhoto, { PlaceCardPhotoCredit } from "@/components/place/PlaceCardPhoto";
import { useHoursClock } from "@/components/ui/useHoursClock";
import { mayAssertOpenState } from "@/lib/hours-freshness";
import HoursEvidence from "@/components/place/HoursEvidence";
import TodayPlacePreview from "./TodayPlacePreview";
import { useTodayPlacePhoto } from "./useTodayPlacePhoto";
import Link from "next/link";
import CategoryIcon from "@/components/place/CategoryIcon";
import TodaySectionHeading from "@/components/today/TodaySectionHeading";
import type { daypartOpenCount, DaypartPick, DaypartRow } from "@/lib/loaders/daypartPicks";
import { getWantAnswer } from "@/lib/want-cache";
import { GEOLOCATION_CHANGE_EVENT } from "@/hooks/useGeolocation";
import { daypartBrowseHref, openNowBrowseHref } from "@/lib/today/daypart-needs";
import { getScope, parseScope, scopeInSentence, scopeLabel, scopeTownSlug, subscribeScopeChange, type Scope } from "@/lib/scope";
import Skeleton from "@/components/ui/Skeleton";
import { persistOfflineTodaySnapshot } from "@/lib/offline-snapshot";
import { easternDayKey } from "@/lib/tz";

type WantRow = Pick<DaypartPick, "hoursExpires" | "hours_verified" | "hours_source" | "hours_updated_at"> & {
  slug: string;
  name: string;
  photo: string | null;
  where: string | null;
  distance: string | null;
  fact: string;
  decisionReasons?: DaypartPick["decisionReasons"];
  confidence?: "confirmed" | "likely" | "unconfirmed";
};

type WantAnswer = {
  hero: WantRow | null;
  also: WantRow[];
  soon?: WantRow | null;
  browseHref: string;
  contextLabel: string;
  contextSource?: "town" | "device" | "home" | "ip" | "county" | "none";
  mayAssertNoneOpen?: boolean;
};

export type LiveShelf = {
  picks: DaypartPick[];
  openingSoon: DaypartPick | null;
  href: string;
  contextLabel: string;
  contextSource: NonNullable<WantAnswer["contextSource"]>;
  mayAssertNoneOpen: boolean;
};

export type DaypartNeedsVariant = "full" | "brief";

const subscribeDaypartScope = (listener: () => void) => subscribeScopeChange(() => listener());
const readStoredDaypartScope = (): Scope => getScope() ?? "county";

export function daypartUsablePickCount(
  shelf: {
    picks: readonly Pick<DaypartPick, "confidence">[];
    openingSoon?: DaypartPick | null;
  },
  variant: DaypartNeedsVariant = "full",
): number {
  const picks =
    variant === "brief"
      ? shelf.picks.filter((place) => place.confidence !== "unconfirmed")
      : shelf.picks;
  return picks.length + (shelf.openingSoon ? 1 : 0);
}

/**
 * Weather can add a useful but sparse category (for example museums on a wet
 * evening) ahead of the daypart's core need. Do not let that empty first row
 * become the whole shelf: start with the first category that already has a
 * trustworthy server result, while keeping every category available as a tab.
 */
export function initialDaypartCategory(
  rows: DaypartRow[],
  variant: DaypartNeedsVariant = "full",
): string {
  return (
    rows.find((row) => daypartUsablePickCount(row, variant) > 0)?.category ??
    rows[0]?.category ??
    ""
  );
}

/**
 * If a context-aware refresh removes the current shelf, keep checking the
 * other needs before settling on an empty answer. Prefer a row that already
 * has a server fallback so the handoff remains useful while its live result is
 * checked. Each category is visited at most once per location revision.
 */
export function nextUnresolvedDaypartCategory(
  rows: DaypartRow[],
  currentCategory: string,
  resolvedCategories: Record<string, boolean>,
  variant: DaypartNeedsVariant = "full",
): string | null {
  const unresolved = rows.filter(
    (row) =>
      row.category !== currentCategory &&
      resolvedCategories[row.category] !== true,
  );
  return (
    unresolved.find((row) => daypartUsablePickCount(row, variant) > 0)
      ?.category ??
    unresolved[0]?.category ??
    null
  );
}

/** Only successful shelves from this context may recover an exhausted brief.
 * Keep category order and each shelf's original ranking; unknown hours remain
 * unknown. A pending category or qualified answer still owns the decision. */
export function retainedDaypartFallbackCategory(
  rows: readonly DaypartRow[],
  shelves: Readonly<Record<string, LiveShelf>>,
  resolvedCategories: Readonly<Record<string, boolean>>,
): string | null {
  if (rows.some((row) => resolvedCategories[row.category] !== true)) return null;
  if (rows.some((row) => shelves[row.category] && daypartUsablePickCount(shelves[row.category], "brief") > 0)) return null;
  return rows.find((row) => shelves[row.category]?.picks.length > 0)?.category ?? null;
}

/** The href mapping lives in lib/today/daypart-needs so the server HTML
 * emits the same availability-ordered destination this client refines.
 * Re-exported here because the client spec and callers reach it through this
 * component's surface. */
export { daypartBrowseHref };

/** Turn the live decision response into the shelf verbatim, including an empty
 * answer. A successful scoped zero is information; only a rejected request may
 * retain the countywide server fallback. */
const WANT_CONFIDENCE_RANK: Record<
  NonNullable<WantRow["confidence"]>,
  number
> = { confirmed: 0, likely: 1, unconfirmed: 2 };

export function liveShelfFromWantAnswer(
  answer: WantAnswer,
  row: DaypartRow,
  scope: Scope | null,
): LiveShelf {
  const toPick = (candidate: WantRow): DaypartPick => ({
    slug: candidate.slug,
    name: candidate.name,
    rating: null,
    photo: candidate.photo,
    photoCredit: null,
    photoAttribution: [...row.picks, row.openingSoon].find((pick) =>
      pick?.slug === candidate.slug && pick.photo === candidate.photo)?.photoAttribution,
    where: candidate.where,
    distance: candidate.distance,
    fact: candidate.fact,
    hours_verified: candidate.hours_verified,
    hoursExpires: candidate.hoursExpires,
    hours_updated_at: candidate.hours_updated_at,
    hours_source: candidate.hours_source,
    decisionReasons: candidate.decisionReasons,
    confidence: candidate.confidence ?? "unconfirmed",
  });
  // `undefined` supports one rollout boundary: an older cached response did
  // not know this field, so retain the countywide transition only without
  // a hard town boundary. An omitted field cannot import a foreign-town place.
  // An explicit null is a successful answer and clears the fallback.
  const openingSoon =
    answer.soon === undefined
      ? scopeTownSlug(scope) ? null : row.openingSoon ?? null
      : answer.soon
        ? toPick(answer.soon)
        : null;
  // Rows WITHOUT a confidence value are the ranker's notable lane: real,
  // quality-ranked places whose hours the county cannot currently vouch for.
  // Dropping them (the filter here used to require a confidence value) is what
  // turned a dark hours refresh into an empty shelf under the sentence
  // "Current hours do not confirm an open match" — five bakeries in hand, none
  // shown. Keep them and mark them unconfirmed; the tile prints their real
  // hours line and the heading stops claiming anything about open.
  const picks = [answer.hero, ...answer.also]
    .filter((candidate): candidate is WantRow => Boolean(candidate))
    .filter((candidate) => candidate.slug !== openingSoon?.slug)
    // Confidence outranks the ranker's order for the LEAD card specifically: a
    // place whose hours confirm it is open now must never sit behind one whose
    // hours are unknown. Sort is stable, so within a tier the ranker's order
    // survives, and it runs before the slice so a confirmed row deeper in the
    // also-list is not cut in favor of an unconfirmed hero.
    .sort(
      (a, b) => WANT_CONFIDENCE_RANK[a.confidence ?? "unconfirmed"]
        - WANT_CONFIDENCE_RANK[b.confidence ?? "unconfirmed"],
    )
    .slice(0, 4)
    .map(toPick);

  return {
    picks,
    openingSoon,
    href:
      daypartBrowseHref(row.category, row.label, scope) ||
      answer.browseHref ||
      row.href,
    contextLabel: answer.contextLabel || "Across Frederick County",
    contextSource: answer.contextSource ?? "county",
    mayAssertNoneOpen: answer.mayAssertNoneOpen === true,
  };
}

export function daypartEmptyCopy(
  contextLabel: string,
  countywide: boolean,
  mayReportNoneOpen: boolean,
  groupLabel = "this group",
): string {
  const scope =
    countywide
      ? "across Frederick County"
      : contextLabel === scopeLabel("nearme")
        ? scopeInSentence(contextLabel)
        : contextLabel.startsWith("Near ")
          ? `${contextLabel.charAt(0).toLocaleLowerCase()}${contextLabel.slice(1)}`
          : `in ${contextLabel}`;
  const group = groupLabel.trim().toLocaleLowerCase() || "this group";
  return mayReportNoneOpen
    ? `No open match for ${group} ${scope} right now.`
    : `Current hours do not confirm an open match for ${group} ${scope}.`;
}

/**
 * What the shelf may honestly claim about its picks as a group. The weakest
 * pick sets the ceiling: one unconfirmed row means the heading cannot say
 * "open now" about the shelf, and a shelf of only unconfirmed rows must not
 * promise open at all. "Places to try" is the honest heading for that case —
 * these are real, quality-ranked places; what is missing is the hours signal,
 * which each tile states for itself.
 */
export function daypartShelfTier(
  picks: readonly DaypartPick[],
): "confirmed" | "likely" | "unconfirmed" {
  if (picks.length === 0) return "confirmed";
  if (picks.every((place) => place.confidence === "unconfirmed")) return "unconfirmed";
  if (picks.every((place) => place.confidence !== "confirmed")) return "likely";
  return "confirmed";
}

// "Confirmed", because the shelf can only speak for the places whose hours
// are current. "Places open now" over one card read as the whole county when
// hours were known for about 2 percent of it (November 2026 feedback review).
export const DAYPART_SHELF_TITLE: Record<
  ReturnType<typeof daypartShelfTier>,
  string
> = {
  confirmed: "Confirmed open now",
  likely: "Places likely open",
  unconfirmed: "Places to try",
};

export const DAYPART_SHELF_ARIA: Record<
  ReturnType<typeof daypartShelfTier>,
  string
> = {
  confirmed: "Places confirmed open right now",
  likely: "Places likely open right now",
  unconfirmed: "Places to try, hours not confirmed",
};

export function daypartShelfHeading(
  picks: readonly DaypartPick[],
  openingSoon: DaypartPick | null | undefined,
): { title: string; aria: string } {
  const tier = daypartShelfTier(picks);
  if (!openingSoon) {
    return {
      title: DAYPART_SHELF_TITLE[tier],
      aria: DAYPART_SHELF_ARIA[tier],
    };
  }
  if (picks.length === 0) {
    return { title: "Opening soon", aria: "Place opening soon" };
  }
  return tier === "confirmed"
    ? {
        title: "Confirmed open now and soon",
        aria: "Places confirmed open now and opening soon",
      }
    : {
        title: "Places for now and soon",
        aria: "Places for now and opening soon",
      };
}

/**
 * Only an explicit town scope filters the candidate set geographically.
 * Device, home, and IP origins rank the same countywide set; their labels must
 * not be turned into fake hard scopes such as "in Ranked from Brunswick."
 */
export function isDaypartCountywideContext(
  source: NonNullable<WantAnswer["contextSource"]>,
): boolean {
  return source !== "town";
}

/** The shelf's small scope line describes how its picks were ranked. An IP
 * estimate is not permission to say "nearby"; only an explicit device/home
 * origin gets that language. A town scope names the town, while the initial
 * server shelf and unscoped live answers stay plainly countywide. */
export function daypartPickScopeLabel(
  source: NonNullable<WantAnswer["contextSource"]>,
  contextLabel: string,
): string {
  // A device fix is the Near me area, so the shelf uses the same name as the
  // page's readout. Ranking around a saved home town is not that area.
  if (source === "device") return `${scopeLabel("nearme")} picks`;
  if (source === "home") return "Nearby picks";
  if (source === "town") {
    const town = contextLabel.trim();
    return town ? `${town} picks` : "Town picks";
  }
  return `${scopeLabel("county")} picks`;
}

function leadAvailabilityClause(place: DaypartPick): string | null {
  if (place.confidence !== "confirmed") return null;
  const fact = place.fact?.trim();
  if (!fact) return null;
  const until = fact.match(/^Open until\s+(.+)$/i);
  if (until) return `It is open until ${until[1]}`;
  const closing = fact.match(/^Closing soon\s*[·-]\s*(.+)$/i);
  if (closing) return `It closes soon at ${closing[1]}`;
  if (/^Open 24 hours$/i.test(fact)) return "It is open 24 hours";
  if (/^Open now$/i.test(fact)) return "Current hours show it is open now";
  return null;
}

function leadDistanceClause(distance: string | null | undefined): string | null {
  const value = distance?.trim();
  if (!value) return null;
  const walk = value.match(/^(\d+)\s+min walk$/i);
  if (walk) return `a ${walk[1]}-minute walk from you`;
  const miles = value.match(/^([\d.]+)\s+mi$/i);
  if (miles) return `${miles[1]} ${miles[1] === "1" ? "mile" : "miles"} from you`;
  const feet = value.match(/^(\d+)\s+ft$/i);
  if (feet) return `${feet[1]} feet from you`;
  return `${value} from you`;
}

/** Explain the lead with the evidence a person can act on first. Exact current
 * hours and consented-device distance beat popularity or review-volume
 * signals; editorial and third-party evidence remain useful tie-breakers when
 * the live answer cannot state either one. */
export function daypartLeadReason(
  picks: readonly DaypartPick[],
  { includeEditorialLabels = true, factsAlreadyShown = false }: { includeEditorialLabels?: boolean; factsAlreadyShown?: boolean } = {},
): string | null {
  const lead = picks[0];
  if (!lead) return null;
  const availability = leadAvailabilityClause(lead);
  const distance = leadDistanceClause(lead.distance);
  if (!factsAlreadyShown) {
    if (availability && distance) return `${availability} and is ${distance}.`;
    if (availability) return `${availability}.`;
    if (distance) return `It is ${distance}.`;
  }

  // A curation tag alone does not explain a concrete benefit in the brief
  // answer. Full comparison surfaces retain their existing editorial labels.
  const reasons = (lead.decisionReasons ?? []).filter((reason) =>
    (includeEditorialLabels || !["local-favorite", "hidden-gem", "review-evidence"].includes(reason.id)) &&
    !(factsAlreadyShown && ((reason.id === "availability" && availability) || (reason.id === "proximity" && distance))));
  const priority = [
    "availability",
    "proximity",
    "intent-fit",
    "local-favorite",
    "hidden-gem",
    "review-evidence",
  ];
  for (const id of priority) {
    const reason = reasons.find((candidate) => candidate.id === id);
    if (reason) return reason.label;
  }
  return reasons[0]?.label ?? null;
}

/** Ask the photo proxy for its 1x1 failure signal. This particular shelf can
 * replace a failed photograph with a much better compact category card, so it
 * should never render the proxy's large decorative placeholder as content. */
export function daypartPhotoSrc(src: string): string {
  if (!src.startsWith("/api/place-photo")) return src;
  const url = new URL(src, "https://frederickradius.local");
  url.searchParams.set("fallback", "signal");
  return `${url.pathname}?${url.searchParams.toString()}`;
}

export function isPhotoFailureSignal(image: {
  naturalWidth: number;
  naturalHeight: number;
}): boolean {
  return image.naturalWidth === 1 && image.naturalHeight === 1;
}

/** The live ranker can honestly return no open places. Keep that answer in the
 * existing shelf instead of turning it into another full-size card. */
export function DaypartEmptyState({
  href = "/open-now",
  label = DAYPART_SHELF_TITLE.confirmed,
  contextLabel = "Across Frederick County",
  countywide = true,
  mayReportNoneOpen = false,
  groupLabel = "this group",
}: {
  href?: string;
  label?: string;
  contextLabel?: string;
  countywide?: boolean;
  mayReportNoneOpen?: boolean;
  groupLabel?: string;
} = {}) {
  return (
    <section aria-label={DAYPART_SHELF_ARIA.confirmed} className="mt-6">
      <TodaySectionHeading
        title={label}
        meta={contextLabel}
        href={href}
        cta={countywide ? "Browse places" : "Expand to county"}
      />
      <div
        role="status"
        className="border-y py-3"
        style={{
          borderColor: "var(--app-border)",
          color: "var(--app-ink-2)",
        }}
      >
        <p className="text-sm leading-snug">
          {daypartEmptyCopy(
            contextLabel,
            countywide,
            mayReportNoneOpen,
            groupLabel,
          )}
        </p>
      </div>
    </section>
  );
}

/** Keep the availability evidence separate from geography, without losing a
 * town name when a device location adds a walking estimate. */
function PickContext({ place, fact }: { place: DaypartPick; fact: string }) {
  const location = [place.where, place.distance].filter(Boolean).join(" · ");
  return (
    <span data-today-pick-context className={styles.pickContext}>
      <span data-today-pick-fact className={styles.pickFact}>{fact}</span>
      {location ? <span data-today-pick-location className={styles.pickLocation}>{location}</span> : null}
    </span>
  );
}

function DaypartPickCard({ place, category, lead = false, hydratePhoto = false }: {
  place: DaypartPick;
  category: string;
  lead?: boolean;
  hydratePhoto?: boolean;
}) {
  return lead
    ? <TodayPlacePreview place={place} category={category} hydratePhoto={hydratePhoto} className={styles.leadPreview} />
    : <DaypartAlternativeCard place={place} category={category} />;
}

/** Comparison cards retain supplied exact-credit eligibility, without gaining
 * the brief lead's metadata allowance or a second paid byte transport. */
function DaypartAlternativeCard({ place, category }: { place: DaypartPick; category: string }) {
  const photo = useTodayPlacePhoto(place, 172, false);
  const fact = place.fact || (place.confidence === "confirmed" ? "Open now" : place.confidence === "likely" ? "Likely open" : "Hours not confirmed");
  return (
    <article data-today-place-card="alternative" className={`${photo.source ? styles.photoCard : styles.textCard} w-full sm:w-[10.75rem] lg:w-[13.5rem]`}>
      <Link href={`/places/${place.slug}`} prefetch={false} className={styles.pickLink}
        data-decision-impression="true" data-decision-surface="today" data-decision-entity="place"
        data-decision-id={place.slug} data-decision-position="alternative" data-decision-action="open">
        {photo.source ? <span className={styles.photoFace}>
          <PlaceCardPhoto key={photo.source.src} decodeIdentity={photo.sourceKey} source={photo.source} onResult={photo.onResult} width={172} deferGoogleBytes sizes="(max-width: 640px) 50vw, 216px" />
        </span> : <span aria-hidden className={styles.categoryIcon}><CategoryIcon slug={category} className="h-5 w-5" strokeWidth={1.9} /></span>}
        <span className={styles.photoRead}>
          <span data-today-pick-name className={styles.pickName}>{place.name}</span>
          <PickContext place={place} fact={fact} />
          <HoursEvidence place={place} />
          {!place.fact && place.rating ? <span className={styles.rating}>{place.rating.toFixed(1)}★</span> : null}
        </span>
      </Link>
      <PlaceCardPhotoCredit source={photo.source} loaded={photo.loaded} touchTarget />
    </article>
  );
}

type OpeningSoonPickProps = {
  place: DaypartPick;
  category: string;
  hydratePhoto?: boolean;
};

/** The brief shares its preview and scoped actions; full comparison retains
 * its compact transition. Dispatch before either child owns a photo hook. */
function OpeningSoonPick({ brief = false, ...props }: OpeningSoonPickProps & { brief?: boolean }) {
  return brief
    ? <TodayPlacePreview {...props} availability="opening-soon" />
    : <OpeningSoonComparisonPick {...props} />;
}

/** A closed door remains a distinct near-term transition, never an open claim. */
function OpeningSoonComparisonPick({ place, category, hydratePhoto = false }: OpeningSoonPickProps) {
  const photo = useTodayPlacePhoto(place, 192, hydratePhoto);
  return (
    <article className={styles.openingCard}>
      <Link href={`/places/${place.slug}`} prefetch={false}
        data-today-opening-soon="true" data-place-availability="opening-soon"
        data-decision-impression="true" data-decision-surface="today" data-decision-entity="place"
        data-decision-id={place.slug} data-decision-position="opening-soon" data-decision-action="open"
        className={styles.pickLink}>
        {photo.source ? <span className={styles.openingPhoto}>
          <PlaceCardPhoto key={photo.source.src} decodeIdentity={photo.sourceKey} source={photo.source} onResult={photo.onResult} width={192} deferGoogleBytes sizes="92px" />
        </span> : <span aria-hidden className="m-3 grid h-11 w-11 shrink-0 place-items-center self-center rounded-[var(--app-radius-sm)]"
          style={{ color: "var(--state-closing)", background: "var(--app-warning-tint-14)" }}>
          <CategoryIcon slug={category} className="h-5 w-5" strokeWidth={1.9} />
        </span>}
        <span className={styles.openingRead}>
          <span className={styles.openingLabel}>Opening soon</span>
          <span data-today-pick-name className={styles.pickName}>{place.name}</span>
          <PickContext place={place} fact={place.fact || "Opening time available"} />
        </span>
      </Link>
      <PlaceCardPhotoCredit source={photo.source} loaded={photo.loaded} touchTarget />
    </article>
  );
}

/**
 * The daypart's open-now place needs, shown as one focused shelf at a time.
 * The server still decides which categories and places qualify; this client
 * layer only lets the reader switch shelves without stacking several rails
 * down the page.
 */
type DaypartNeedsProps = {
  rows: DaypartRow[];
  note?: string | null;
  variant?: DaypartNeedsVariant;
  /** Countywide count of places confirmed open right now (matches /open-now). */
  countyConfirmedOpenCount?: ReturnType<typeof daypartOpenCount>;
};

/** Only this resolver reads request-specific URL state. The local boundary
 * keeps useful county cards in the cached HTML instead of a page-wide bailout. */
function ScopedDaypartNeeds(props: DaypartNeedsProps) {
  const storedScope = useSyncExternalStore(subscribeDaypartScope, readStoredDaypartScope, () => null);
  const params = useSearchParams();
  const requestedScope = storedScope === null ? "county" : parseScope(params?.get("in")) ?? storedScope;
  return <DaypartNeedsShelf key={storedScope === null ? "server" : requestedScope} {...props}
    requestedScope={requestedScope} enhance={storedScope !== null} />;
}

export default function DaypartNeeds(props: DaypartNeedsProps) {
  return <Suspense fallback={<DaypartNeedsShelf {...props} requestedScope="county" enhance={false} />}>
    <ScopedDaypartNeeds {...props} />
  </Suspense>;
}

function DaypartNeedsShelf({
  rows,
  note,
  variant = "full",
  countyConfirmedOpenCount,
  requestedScope,
  enhance,
}: DaypartNeedsProps & { requestedScope: Scope; enhance: boolean }) {
  const [selectedCategory, setSelectedCategory] = useState(() =>
    initialDaypartCategory(rows, variant),
  );
  const dataRevision = useMemo(() => ({ rows, variant }), [rows, variant]);
  const [liveSnapshot, setLiveSnapshot] = useState<{ revision: typeof dataRevision; shelves: Record<string, LiveShelf> }>({ revision: dataRevision, shelves: {} });
  const [resolvedSnapshot, setResolvedSnapshot] = useState<{ revision: typeof dataRevision; categories: Record<string, boolean> }>({ revision: dataRevision, categories: {} });
  // A router refresh retains this client instance. Old live evidence must not
  // override its new server rows, even before the new request effect runs.
  const liveShelves = liveSnapshot.revision === dataRevision ? liveSnapshot.shelves : {};
  const resolvedCategories = resolvedSnapshot.revision === dataRevision ? resolvedSnapshot.categories : {};
  const [contextRevision, setContextRevision] = useState(0);
  const [requestSnapshot, setRequestSnapshot] = useState<{
    revision: typeof dataRevision;
    category: string;
    scope: Scope;
    status: "failed";
  } | null>(null);
  const cacheRevisionRef = useRef(dataRevision);
  const resolvedCategoriesRef = useRef<Record<string, boolean>>({});
  const liveShelvesRef = useRef<Record<string, LiveShelf>>({});
  const contextEpochRef = useRef(0);
  const mayAutoAdvanceRef = useRef(true);
  const shelfRef = useRef<HTMLUListElement>(null);

  const baseActive = rows.find((row) => row.category === selectedCategory) ?? rows[0] ?? null;
  const activeCategory = baseActive?.category ?? "";
  const activeHref = baseActive?.href ?? "";
  const liveActive = baseActive ? liveShelves[baseActive.category] : undefined;
  const projected = useMemo(
    () =>
      baseActive && liveActive
        ? {
            ...baseActive,
            picks: liveActive.picks,
            openingSoon: liveActive.openingSoon,
            href: liveActive.href,
          }
        : baseActive,
    [baseActive, liveActive],
  );
  const contextLabel = liveActive?.contextLabel ?? "Across Frederick County";
  const contextSource = liveActive?.contextSource ?? "county";
  // Invalidate an old response without polling the network. A county-wide
  // fallback and a scoped reply have the same evidence requirement.
  const timedRows = useMemo(() => projected ? [...projected.picks, projected.openingSoon] : [], [projected]);
  const nowMs = useHoursClock(timedRows, countyConfirmedOpenCount?.validUntilMs);
  const expired = nowMs === null ? "" : timedRows.flatMap((pick) =>
    pick && pick.confidence === "confirmed" && (
      !mayAssertOpenState(pick.hours_verified, pick.hours_updated_at, new Date(nowMs)) ||
      (pick.hoursExpires !== undefined && !(Date.parse(pick.hoursExpires) > nowMs))
    ) ? [pick.slug] : []
  ).join("|");
  const active = useMemo(() => {
    if (!projected || !expired) return projected;
    const invalid = new Set(expired.split("|"));
    return { ...projected, picks: projected.picks.filter((p) => !invalid.has(p.slug)),
      openingSoon: projected.openingSoon && invalid.has(projected.openingSoon.slug) ? null : projected.openingSoon };
  }, [projected, expired]);
  const activeRequest = requestSnapshot?.revision === dataRevision && requestSnapshot.category === activeCategory
    ? requestSnapshot : null;
  const requestedTown = scopeTownSlug(requestedScope) ? scopeLabel(requestedScope) : null;
  // Server rows are deliberately countywide. A confirmed card still needs
  // that geography while a town answer loads or its enhancement fails.
  const shelfContextLabel = !liveActive && requestedTown
    ? `${scopeLabel("county")} picks · ${activeRequest?.scope === requestedScope ? `${requestedTown} results unavailable` : `Checking ${requestedTown}`}`
    : contextLabel;
  const browseHref = active && !liveActive
    ? daypartBrowseHref(active.category, active.label, "county") || active.href
    : active?.href;
  const awaitingLive =
    Boolean(activeCategory) &&
    active?.picks.length === 0 &&
    !active?.openingSoon &&
    !resolvedCategories[activeCategory];
  const activePickKey = active
    ? [
        ...active.picks.map((place) => place.slug),
        active.openingSoon?.slug ?? "",
      ].join("|")
    : "";

  // A town/location refresh replaces this ranked shelf in place. Browsers can
  // preserve the old horizontal offset as that list changes, which made the
  // new first (and therefore best) answer arrive half off-screen. A new shelf
  // always begins with its first result; ordinary user scrolling is untouched
  // because this only runs when the category or result identities change.
  useEffect(() => {
    shelfRef.current?.scrollTo({ left: 0, behavior: "auto" });
  }, [activeCategory, activePickKey]);

  // The server renders useful cards immediately, then this shared decision
  // endpoint applies the user's real browsing context. It is the same ranking
  // path used by Today's "I want…" answers, so town scope, device location,
  // hours, chain penalties, and category matching cannot drift between the two
  // sections.
  useEffect(() => {
    if (!enhance) return;
    if (cacheRevisionRef.current !== dataRevision) {
      cacheRevisionRef.current = dataRevision;
      contextEpochRef.current += 1;
      liveShelvesRef.current = {};
      resolvedCategoriesRef.current = {};
    }
    if (!baseActive) return;
    // Returning to a retained brief shelf is presentation, not another query.
    // Full comparison keeps its existing deliberate category navigation.
    if (variant === "brief" && resolvedCategoriesRef.current[baseActive.category]) return;
    let current = true;
    const epoch = contextEpochRef.current;
    const belongsToContext = () => current && epoch === contextEpochRef.current;
    const settleCategory = (pickCount: number) => {
      const resolvedAfter = {
        ...resolvedCategoriesRef.current,
        [baseActive.category]: true,
      };
      resolvedCategoriesRef.current = resolvedAfter;
      setResolvedSnapshot({ revision: dataRevision, categories: resolvedAfter });
      if (pickCount !== 0 || !mayAutoAdvanceRef.current) return;
      const next = nextUnresolvedDaypartCategory(
        rows,
        baseActive.category,
        resolvedAfter,
        variant,
      );
      if (next) {
        setSelectedCategory(next);
      } else if (variant === "brief") {
        const retained = retainedDaypartFallbackCategory(rows, liveShelvesRef.current, resolvedAfter);
        if (retained) setSelectedCategory(retained);
      }
    };
    // Today labels an unset lens as the whole county. Send that default
    // explicitly so the API cannot substitute a home/IP origin or old cookie.
    // Capture one scope for both the request and its eventual browse link.
    const scope = requestedScope;
    getWantAnswer(`cat:${baseActive.category}`, null, scope)
      .then((raw) => {
        if (!belongsToContext()) return;
        const answer = raw as WantAnswer;
        const shelf = liveShelfFromWantAnswer(answer, baseActive, scope);
        setRequestSnapshot(null);
        liveShelvesRef.current = { ...liveShelvesRef.current, [baseActive.category]: shelf };
        setLiveSnapshot((previous) => ({ revision: dataRevision, shelves: {
          ...(previous.revision === dataRevision ? previous.shelves : {}),
          [baseActive.category]: shelf,
        } }));
        settleCategory(daypartUsablePickCount(shelf, variant));
      })
      .catch(() => {
        if (!belongsToContext()) return;
        // Keep the already-rendered countywide shelf. A live refresh is an
        // enhancement, never a reason to replace useful content with an error.
        setRequestSnapshot({ revision: dataRevision, category: baseActive.category, scope, status: "failed" });
        settleCategory(daypartUsablePickCount(baseActive, variant));
      });
    return () => {
      current = false;
    };
  }, [activeCategory, activeHref, baseActive, contextRevision, dataRevision, enhance, requestedScope, rows, variant]);

  // A visitor can grant location from the header after this component mounts.
  // Scope changes remount the keyed shelf above, so only a new device fix
  // needs this additional context revision. Do not fetch twice for one lens.
  useEffect(() => {
    if (!enhance) return;
    const refresh = () => {
      // Invalidate promises synchronously; React's old effect cleanup may not
      // run until after an already queued response microtask.
      contextEpochRef.current += 1;
      liveShelvesRef.current = {};
      setLiveSnapshot({ revision: dataRevision, shelves: {} });
      setRequestSnapshot(null);
      setResolvedSnapshot({ revision: dataRevision, categories: {} });
      resolvedCategoriesRef.current = {};
      setSelectedCategory(initialDaypartCategory(rows, variant));
      mayAutoAdvanceRef.current = true;
      setContextRevision((revision) => revision + 1);
    };
    window.addEventListener(GEOLOCATION_CHANGE_EVENT, refresh);
    return () => {
      window.removeEventListener(GEOLOCATION_CHANGE_EVENT, refresh);
    };
  }, [dataRevision, enhance, rows, variant]);

  // Keep one public, actionable place as the offline Today handoff. This never
  // stores the user's coordinates or distance; the offline page labels the
  // entire read as a saved, potentially changed snapshot.
  useEffect(() => {
    if (!enhance || navigator.onLine === false) return;
    const first = active?.picks[0] ?? active?.openingSoon;
    if (!first) return;
    void persistOfflineTodaySnapshot({
      dayKey: easternDayKey(new Date()),
      lead: {
        kind: "place",
        title: first.name,
        detail: first.fact || first.where || undefined,
        href: `/places/${first.slug}`,
      },
    }).catch(() => {});
  }, [active, enhance]);

  if (!active) return null;

  // A single-category shelf can collapse to one compact answer. A
  // multi-category shelf must keep its tabs: an empty museum (or coffee) query
  // says nothing about dinner, breweries, or the other needs beside it.
  if (
    !awaitingLive &&
    active.picks.length === 0 &&
    !active.openingSoon &&
    rows.length === 1
  ) {
    const countywide = isDaypartCountywideContext(contextSource);
    const countyHref =
      daypartBrowseHref(active.category, active.label, "county") || active.href;
    return (
      <DaypartEmptyState
        href={countywide ? browseHref : countyHref}
        label={DAYPART_SHELF_TITLE.confirmed}
        contextLabel={shelfContextLabel}
        countywide={countywide}
        mayReportNoneOpen={!expired && liveActive?.mayAssertNoneOpen === true}
        groupLabel={active.label}
      />
    );
  }

  const shelfTier = daypartShelfTier(active.picks);
  const pickScopeLabel = daypartPickScopeLabel(contextSource, contextLabel);
  const openingSoonFirst =
    Boolean(active.openingSoon) && shelfTier !== "confirmed";
  // Prefer a current-hours answer. When hours are unavailable everywhere,
  // keep one real option and let the unconfirmed heading explain its limit.
  const knownPicks = active.picks.filter((place) => place.confidence !== "unconfirmed");
  const decisionPicks = variant === "brief" && knownPicks.length > 0 ? knownPicks : active.picks;
  const briefUsesOpeningSoon =
    variant === "brief" &&
    Boolean(active.openingSoon) &&
    (openingSoonFirst || decisionPicks.length === 0);
  // The heading describes what is actually visible. A brief answer may know
  // about both a current place and an opening-soon transition, but it presents
  // only the stronger of those two rather than promising both in its label.
  const shelfHeading =
    variant === "brief"
      ? daypartShelfHeading(
          briefUsesOpeningSoon ? [] : decisionPicks.slice(0, 1),
          briefUsesOpeningSoon ? active.openingSoon : null,
        )
      : daypartShelfHeading(active.picks, active.openingSoon);
  // The default Today briefing asks this component for one concise answer.
  // Its full mode remains available for contexts that need comparison. When
  // opening soon is the more useful transition, it replaces the current-place
  // card instead of becoming a second recommendation.
  const visiblePicks = decisionPicks.slice(
    0,
    variant === "brief"
      ? briefUsesOpeningSoon
        ? 0
        : 1
      : active.openingSoon
        ? 2
        : 3,
  );
  const briefAlsoOpen =
    variant === "brief" && !briefUsesOpeningSoon && visiblePicks.length > 0
      ? decisionPicks.slice(1).filter((pick) => pick.confidence === "confirmed").slice(0, 3)
      : [];
  const showCategoryTabs = variant === "full" && rows.length > 1;
  // Brief mode hides category tabs and prints a generic open-now heading
  // ("Confirmed open now" / "Places likely open"), so its action should open
  // the countywide or town-scoped /open-now list rather than a single
  // daypart category such as bars.
  const briefOpenScope: Scope = !liveActive
    ? "county"
    : liveActive.contextSource === "county"
      ? "county"
      : requestedScope;
  const headingHref =
    variant === "brief" &&
    !briefUsesOpeningSoon &&
    (shelfTier === "confirmed" || shelfTier === "likely")
      ? openNowBrowseHref(briefOpenScope)
      : browseHref;
  // When the transition leads visually, a reason about picks[0] would explain
  // the wrong card. The opening-soon card already carries its actionable hours
  // evidence, so reserve "Why it leads" for a current place that truly leads.
  const leadReason = openingSoonFirst ? null : daypartLeadReason(decisionPicks, {
    includeEditorialLabels: variant !== "brief",
    factsAlreadyShown: variant === "brief",
  });
  const hasVisibleRecommendation =
    visiblePicks.length > 0 || Boolean(active.openingSoon);

  return (
    <section
      aria-label={shelfHeading.aria}
      className={`mt-6 ${variant === "brief" ? styles.brief : ""}`}
      data-today-decision-density={variant}
    >
      <TodaySectionHeading
        title={shelfHeading.title}
        meta={shelfContextLabel}
        href={headingHref}
        cta={variant === "brief" ? "Browse places" : "See all"}
      />
      {note ? (
        <p className="-mt-1 px-0.5 text-meta-lg leading-snug" style={{ color: "var(--app-ink-2)" }}>
          {note}
        </p>
      ) : null}

      {showCategoryTabs ? (
        <div
          role="tablist"
          aria-label="Open places by need"
          className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {rows.map((row) => {
            const selected = row.category === active.category;
            return (
              <button
                key={row.category}
                id={`daypart-tab-${row.category}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="daypart-active-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => {
                  mayAutoAdvanceRef.current = false;
                  setSelectedCategory(row.category);
                }}
                onKeyDown={(event) => {
                  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  const currentIndex = rows.findIndex((candidate) => candidate.category === active.category);
                  const nextIndex =
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? rows.length - 1
                        : event.key === "ArrowRight"
                          ? (currentIndex + 1) % rows.length
                          : (currentIndex - 1 + rows.length) % rows.length;
                  mayAutoAdvanceRef.current = false;
                  setSelectedCategory(rows[nextIndex].category);
                  const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                    '[role="tab"]',
                  );
                  tabs?.[nextIndex]?.focus();
                }}
                className="tap-44 min-h-11 shrink-0 rounded-full border px-3 text-meta-lg font-semibold transition active:scale-[0.98]"
                style={{
                  borderColor: selected ? "var(--app-brand)" : "var(--app-border)",
                  background: selected
                    ? "color-mix(in srgb, var(--app-brand) 10%, var(--app-bg-elevated-solid))"
                    : "var(--app-bg-elevated)",
                  color: selected ? "var(--app-ink)" : "var(--app-ink-2)",
                }}
              >
                {row.label}
              </button>
            );
          })}
        </div>
      ) : variant === "full" ? (
        <h3 className="mt-3 text-meta-lg font-semibold" style={{ color: "var(--app-ink-2)" }}>
          {active.label}
        </h3>
      ) : null}

      <div
        key={active.category}
        id="daypart-active-panel"
        role={showCategoryTabs ? "tabpanel" : undefined}
        aria-labelledby={showCategoryTabs ? `daypart-tab-${active.category}` : undefined}
        className={`${showCategoryTabs ? "mt-2" : "mt-1"} today-decision-swap`}
      >
        {awaitingLive ||
        (visiblePicks.length > 0 && shelfTier !== "confirmed") ? <div className="px-0.5">
          <p className={styles.sourceNote}>
            {awaitingLive
              ? "Checking nearby"
              : shelfTier === "likely"
                ? `${pickScopeLabel} · Posted hours; check before going`
                : `${pickScopeLabel} · Hours not confirmed; call ahead`}
          </p>
        </div> : null}

        {awaitingLive ? (
          <div
            className="today-answer-shelf mt-2 flex gap-2.5 overflow-hidden pb-1"
            aria-busy="true"
            aria-label={`Loading open ${active.label.toLocaleLowerCase()} places`}
          >
            {/* Mirrors the loaded shape (grid on phones, rail from sm) so the
                answer does not jump from a row to a grid when it arrives. */}
            {(variant === "brief" ? [0] : [0, 1, 2]).map((slot) => (
              <div
                key={slot}
                className="w-full shrink-0 sm:w-auto"
                data-shelf-lead={slot === 0 ? "true" : undefined}
              >
                <Skeleton.Block
                  width="100%"
                  height="7.35rem"
                  round="var(--app-radius-md)"
                  className={slot === 0 ? "sm:!w-[14.5rem]" : "sm:!w-[10.75rem]"}
                />
              </div>
            ))}
          </div>
        ) : hasVisibleRecommendation ? (
          <div>
            {openingSoonFirst && active.openingSoon ? (
              <OpeningSoonPick
                place={active.openingSoon}
                category={active.category}
                brief={variant === "brief"}
                hydratePhoto={enhance && variant === "brief"}
              />
            ) : null}
            {/* Phones get an edited grid, not a hidden horizontal rail. One
                lead and two alternatives fit as a complete decision set; See
                all owns the longer inventory. From sm up the same three cards
                become a rail, where the column has room. The decision role is
                layout-independent, so "Why it leads" keeps its subject. */}
            {visiblePicks.length > 0 ? (
              <ul
                ref={shelfRef}
                data-shelf-two={
                  active.openingSoon && visiblePicks.length === 2
                    ? "true"
                    : undefined
                }
                className={`shelf-rail today-answer-shelf mt-2 gap-2.5 pb-1 ${variant === "brief" ? styles.singlePick : ""}`}
              >
                {visiblePicks.map((place, index) => (
                  <li
                    key={place.slug}
                    className="shrink-0"
                    data-shelf-lead={index === 0 ? "true" : undefined}
                  >
                    <DaypartPickCard
                      place={place}
                      category={active.category}
                      lead={index === 0}
                      hydratePhoto={enhance && variant === "brief" && index === 0}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
            {briefAlsoOpen.length > 0 ? (
              <ul
                data-today-brief-also-open
                aria-label="More places confirmed open now"
                className="mt-2 divide-y border-y"
                style={{ borderColor: "var(--app-border)" }}
              >
                {briefAlsoOpen.map((place) => {
                  const detail = [place.where, place.fact].filter(Boolean).join(" · ");
                  return (
                    <li key={place.slug}>
                      <Link
                        href={`/places/${place.slug}`}
                        prefetch={false}
                        data-decision-impression="true"
                        data-decision-surface="today"
                        data-decision-entity="place"
                        data-decision-id={place.slug}
                        data-decision-position="brief-more"
                        data-decision-action="open"
                        className="tap-44 flex min-h-11 min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-small transition [overflow-wrap:anywhere] hover:opacity-85"
                      >
                        <span className="min-w-0 max-w-full font-semibold" style={{ color: "var(--app-ink)" }}>
                          {place.name}
                        </span>
                        {detail ? (
                          <span
                            className="min-w-0 max-w-full text-meta tabular-nums"
                            style={{ color: "var(--app-ink-2)" }}
                          >
                            {detail}
                          </span>
                        ) : null}
                        <span className="basis-full min-w-0"><HoursEvidence place={place} /></span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {variant === "brief" &&
            !briefUsesOpeningSoon &&
            briefOpenScope === "county" &&
            countyConfirmedOpenCount && countyConfirmedOpenCount.count > 0 &&
            (nowMs === null || countyConfirmedOpenCount.validUntilMs > nowMs) ? (
              <div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-x-2 px-0.5 text-meta-lg [overflow-wrap:anywhere]">
                <span className="tabular-nums" style={{ color: "var(--app-ink-2)" }}>
                  <strong style={{ color: "var(--app-ink)" }}>{countyConfirmedOpenCount.count}</strong> confirmed open now across Frederick County
                </span>
                <Link
                  href="/open-now?in=county"
                  prefetch={false}
                  className="tap-44 inline-flex min-h-11 min-w-0 max-w-full items-center font-semibold underline decoration-1 underline-offset-4"
                  style={{ color: "var(--app-link)" }}
                >
                  See all open places
                </Link>
              </div>
            ) : null}
            {!openingSoonFirst &&
            active.openingSoon &&
            (variant === "full" || visiblePicks.length === 0) ? (
              <OpeningSoonPick
                place={active.openingSoon}
                category={active.category}
                brief={variant === "brief"}
                hydratePhoto={enhance && variant === "brief"}
              />
            ) : null}
            {leadReason ? (
              <p
                data-today-decision-reason="true"
                className="mt-2 flex items-baseline gap-2 text-meta-lg leading-snug"
                style={{ color: "var(--app-ink-2)" }}
              >
                <span
                  className="shrink-0 text-caption font-semibold uppercase tracking-[0.1em]"
                  style={{ color: "var(--app-ink-3)" }}
                >
                  Why it leads
                </span>
                <span>{leadReason}</span>
              </p>
            ) : null}
          </div>
        ) : (
          <div
            role="status"
            className="mt-2 flex min-h-11 items-center justify-between gap-3 border-y py-2.5"
            style={{ borderColor: "var(--app-border)" }}
          >
            <p className="text-sm leading-snug" style={{ color: "var(--app-ink-2)" }}>
              {daypartEmptyCopy(
                contextLabel,
                isDaypartCountywideContext(contextSource),
                !expired && liveActive?.mayAssertNoneOpen === true,
                active.label,
              )}
            </p>
            {variant === "full" ? (
              <Link
                href={active.href}
                prefetch={false}
                className="tap-44 shrink-0 text-meta font-semibold underline decoration-1 underline-offset-4"
                style={{ color: "var(--app-link)" }}
              >
                Browse
              </Link>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
