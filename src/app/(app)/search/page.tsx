import type { Metadata } from "next";
import { Suspense } from "react";
import SearchBrowsePosition from "@/components/search/SearchBrowsePosition";
import { cookies } from "next/headers";
import { formatHoursLine } from "@/lib/hours";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { loadEventArchiveSnapshot, EVENT_BROWSE_SNAPSHOT_TIMEOUT_MS } from "@/lib/loaders/todayEventSnapshot";
import { searchEventsFromSnapshot, searchEventCoverageMessage, searchEventRecoveryHref, searchEventRecoveryLabel, type SearchEventCoverage } from "@/lib/search/event-coverage";
import { parseScope, resolveDecisionContext, SCOPE_COOKIE, scopeLabel } from "@/lib/scope";
import PlaceTownSummary, { countPlaceTowns } from "@/components/places/PlaceTownSummary";
import FindStart from "@/components/search/FindStart";
import { queryWithoutSearchArea } from "@/lib/search/refinement";
import SearchRefinements from "@/components/search/SearchRefinements";
import { withBrowseReturnTo } from "@/lib/browse-return";
import SearchPlaceVisual, { SearchPlaceVisualImage, SearchPlaceVisualCredit, SearchPlaceLead } from "@/components/search/SearchPlaceVisual";
import { freeSearchPlaceVisual } from "@/lib/search/place-visual";
import { submittedSearchPlaceVisuals } from "@/lib/search/submitted-place-visual";
import type { PlaceCardPhotoSource } from "@/lib/place-card-photo";
import { contextualSearchResult } from "@/lib/search/index";
import Link from "next/link";
import { MapPin, Calendar, Building2, Tag, ArrowLeft, ArrowRight, ChevronDown, DoorOpen, Phone, MessageCircleQuestion } from "lucide-react";
import { EMERGENCY_PAGE_HIT, qualifiedSearch, type SearchHit } from "@/lib/search";
import { primaryAnswerFor } from "@/lib/search/answer";
import { findDepartments, jurisdictionLabel, formatPhone } from "@/data/departments";
import { canHelpWith, emergencyPlaces, emergencyRequestKind } from "@/lib/ask/emergency";
import { emergencyLines } from "@/data/emergency-lines";
import {
  isHighConfidenceCivicIntent,
  searchCivicActions,
  shouldShowDepartmentAnswers,
} from "@/lib/search/civic";
import { CRAVING_BY_KEY } from "@/data/cravings";
import { CATEGORY_BY_SLUG } from "@/data/categories";
import SearchInput from "@/components/search/SearchInput";
import CategoryIcon from "@/components/place/CategoryIcon";
import {
  withMapSearchQuery,
} from "@/lib/map-return";

const PAID_SUBMITTED_SEARCH_PHOTO_LIMIT = 4;

export const metadata: Metadata = {
  alternates: { canonical: "/search" },
  title: "Search",
  description: "Search Frederick County listings and events by name or area.",
};

/**
 * /search — one ranked list.
 *
 * The previous design partitioned hits into Towns / Categories / Places /
 * Events sections, four parallel scans for the user. That made the page
 * read as four directories stacked, not "the answer to my query." This
 * version uses the same search core (with the same score) but renders
 * a single ranked list where each row tags its own type via a small
 * chip. The user scans top-to-bottom; the most relevant match wins
 * regardless of what kind of thing it is.
 *
 * Display contract per row:
 *   - Type chip (place / event / town / category) at left
 *   - Title (single line, truncated)
 *   - One-line subtitle (category for places, venue for events,
 *     description for towns / categories)
 *   - Whole row is a single tap target into the canonical detail
 *     page (/places/[slug], /events/[slug], /m/[slug], /category/[slug])
 *
 * No PlaceCard / EventCard here — the search row is its own tighter
 * unit purpose-built for ranked results. Saves bytes and gives the
 * scan a consistent rhythm.
 */

type Display = {
  href: string;
  title: string;
  subtitle: string;
  badge: { label: string; color: string };
  Icon: typeof MapPin;
  categorySlug?: string;
};

function branchKey(hit: Extract<SearchHit, { type: "place" }>): string {
  return `${hit.place.name.trim().toLocaleLowerCase()}|${hit.place.city.trim().toLocaleLowerCase()}`;
}

/** The street portion is enough to distinguish two branches in the same town.
 *  Keep the full mailing address on the place page instead of stuffing it into
 *  every search row. */
function streetAddress(address: string): string {
  return (address.split(",", 1)[0] ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim();
}

function displayFor(hit: SearchHit, showBranchAddress = false): Display {
  switch (hit.type) {
    case "place":
      return {
        href: `/places/${hit.place.slug}`,
        title: hit.place.name,
        // Display name, never the raw slug — "Ice cream & treats · Frederick",
        // not "ice-cream · Frederick".
        subtitle: [
          CATEGORY_BY_SLUG[hit.place.category]?.name ?? hit.place.category.replace(/-/g, " "),
          showBranchAddress ? streetAddress(hit.place.address) : "",
          hit.place.city,
        ].filter(Boolean).join(" · "),
        badge: { label: "Place", color: CATEGORY_BY_SLUG[hit.place.category]?.color ?? "var(--app-brand)" },
        Icon: MapPin,
        categorySlug: hit.place.category,
      };
    case "event":
      return {
        href: `/events/${hit.event.slug}`,
        title: hit.event.title,
        subtitle: [hit.event.venue_name, MUNICIPALITY_BY_SLUG[hit.event.municipality]?.name ?? hit.event.municipality, new Date(hit.event.starts_at).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" })].filter(Boolean).join(" · "),
        badge: { label: "Event", color: "var(--app-cool-text)" },
        Icon: Calendar,
      };
    case "municipality":
      return {
        href: `/m/${hit.municipality.slug}`,
        title: hit.municipality.name,
        subtitle: hit.municipality.hero_blurb || hit.municipality.description,
        badge: { label: "Town", color: "var(--app-cool-text)" },
        Icon: Building2,
      };
    case "category":
      return {
        href: `/category/${hit.category.slug}`,
        title: hit.category.name,
        subtitle: hit.category.blurb,
        badge: { label: "Category", color: "var(--app-accent-text)" },
        Icon: Tag,
      };
    case "page":
      return {
        href: hit.page.href,
        title: hit.page.title,
        subtitle: hit.page.blurb,
        badge: { label: "Guide", color: "var(--app-brand-text)" },
        Icon: DoorOpen,
      };
  }
}

function keyFor(hit: SearchHit): string {
  return `${hit.type}:${
    hit.type === "place" ? hit.place.slug
      : hit.type === "event" ? hit.event.slug
        : hit.type === "municipality" ? hit.municipality.slug
          : hit.type === "page" ? hit.page.href
            : hit.category.slug
  }`;
}

function SearchResultRow({
  hit,
  dominantType,
  divided,
  showBranchAddress,
  mapReturnTo,
  photoSource,
  lead = false,
}: {
  hit: SearchHit;
  dominantType?: string;
  divided: boolean;
  showBranchAddress?: boolean;
  mapReturnTo?: string;
  /** Bound by the server-only submitted-search budget, with exact credit. */
  photoSource?: PlaceCardPhotoSource;
  lead?: boolean;
}) {
  const d = displayFor(hit, showBranchAddress);
  const Icon = d.Icon;
  const href =
    hit.type === "place" || hit.type === "event" ? withBrowseReturnTo(d.href, mapReturnTo) : d.href;
  const placePhoto = hit.type === "place"
    ? photoSource ?? freeSearchPlaceVisual(hit.place)
    : null;
  if (lead && hit.type === "place" && placePhoto) {
    const mapParams = new URLSearchParams({
      place: hit.place.slug,
      at: `${hit.place.geom.lat.toFixed(5)},${hit.place.geom.lng.toFixed(5)}`,
      in: new URL(mapReturnTo ?? "/search", "https://frederickradius.app").searchParams.get("in") ?? "county",
    });
    const placeMapHref = withBrowseReturnTo(`/map?${mapParams.toString()}`, mapReturnTo);
    return <li className="pb-2 pt-4">
      <SearchPlaceVisual source={placePhoto} lead>
        <SearchPlaceLead fallback={<CategoryIcon slug={hit.place.category} className="h-6 w-6" strokeWidth={1.8} aria-hidden />} actions={<>
          <Link href={href} prefetch={false}
            aria-label={`View place: ${d.title}`}
            data-decision-impression="true" data-decision-surface="search" data-decision-entity="place"
            data-decision-id={hit.place.slug} data-decision-position="lead" data-decision-action="open">
            View place <ArrowRight aria-hidden />
          </Link>
          <Link href={placeMapHref} prefetch={false} aria-label={`Map: ${d.title}`}><MapPin aria-hidden />Map</Link>
        </>}>
          <p className="text-[0.6875rem] font-semibold leading-normal" style={{ color: "var(--app-ink-2)" }}>Best match · Place</p>
          <h2>{d.title}</h2>
          {d.subtitle && <p className="mt-2 text-[0.875rem] leading-normal" style={{ color: "var(--app-ink-2)" }}>{d.subtitle}</p>}
          <p className="mt-2 text-[0.8125rem] leading-normal" style={{ color: hit.place.open_status?.state === "open" ? "var(--state-open)" : "var(--app-ink-2)" }}>
            {hit.place.open_status ? formatHoursLine(hit.place.open_status) : "Hours not posted"}
          </p>
        </SearchPlaceLead>
      </SearchPlaceVisual>
    </li>;
  }
  return (
    <li style={divided ? { borderTop: "1px solid var(--app-border)" } : undefined}>
      <SearchPlaceVisual source={placePhoto}>
      <Link
        href={href}
        data-decision-impression="true"
        data-decision-surface="search"
        data-decision-entity={hit.type === "place" || hit.type === "event" ? hit.type : "tool"}
        data-decision-id={hit.type === "place" ? hit.place.slug : hit.type === "event" ? hit.event.slug : hit.type === "page" ? "search-guide" : hit.type === "category" ? hit.category.slug : hit.municipality.slug}
        data-decision-position={lead ? "lead" : "result"}
        data-decision-action="open"
        prefetch={false}
        className="group flex min-h-[76px] items-start gap-3 py-4 sm:gap-4"
      >
        <SearchPlaceVisualImage size={48} fallback={
          d.categorySlug
            ? <CategoryIcon slug={d.categorySlug} className="h-6 w-6" strokeWidth={1.8} />
            : <Icon className="h-6 w-6" strokeWidth={1.8} />
        } />
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-semibold leading-snug tracking-[-0.01em] group-hover:underline group-hover:decoration-1 group-hover:underline-offset-[3px]" style={{ color: "var(--app-ink)" }}>
            {d.title}
          </span>
          {d.subtitle && (
            <span className="mt-0.5 block text-[14px] leading-normal" style={{ color: "var(--app-ink-2)" }}>
              {d.subtitle}
            </span>
          )}
          {hit.type === "place" && (
            <span className="mt-0.5 block text-[13px] leading-normal" style={{ color: hit.place.open_status?.state === "open" ? "var(--state-open)" : "var(--app-ink-2)" }}>
              {hit.place.open_status ? formatHoursLine(hit.place.open_status) : "Hours not posted"}
            </span>
          )}
        </span>
        {hit.type !== dominantType && (
          <span
            className="shrink-0 pt-1 text-[11px] font-semibold uppercase tracking-[0.09em]"
            style={{ color: "var(--app-ink-2)" }}
          >
            {d.badge.label}
          </span>
        )}
      </Link>
      <SearchPlaceVisualCredit />
      </SearchPlaceVisual>
    </li>
  );
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; returnTo?: string; in?: string; kind?: string }>;
}) {
  const { q, returnTo, in: scopeParam, kind: requestedKind } = await searchParams;
  const kind = requestedKind === "place" || requestedKind === "event" || requestedKind === "page" ? requestedKind : "all";
  const query = (q ?? "").trim();
  const mapReturnHref = withMapSearchQuery(returnTo, query);
  // `search()` already sorts by score descending — keep that order.
  // Cap at 50 results to keep the page scannable; if more rows match
  // a power user can refine the query.
  const cookieStore = await cookies();
  const scope = parseScope(scopeParam ?? cookieStore.get(SCOPE_COOKIE)?.value) ?? "county";
  const context = resolveDecisionContext({ scopeRaw: scope, homeMuniRaw: null });
  // Complete resident tasks already lead with their authoritative local
  // action and suppress unrelated matches. Decide that before awaiting an
  // event archive whose results this view would discard.
  const civicCandidates = query ? searchCivicActions(query, 2) : [];
  const suppressLocalHits = isHighConfidenceCivicIntent(query, civicCandidates);
  const civicOnly = kind === "all" && suppressLocalHits;
  // In an emergency the number to call leads, and only places that can help
  // follow, wherever in the county they are.
  const emergency = emergencyRequestKind(query);
  const nearbyHelp = emergency ? emergencyPlaces(query, emergency) : query;
  const helpFirst = nearbyHelp !== query;
  let eventPool;
  let eventCoverage: SearchEventCoverage = "complete";
  // All results also searches exact event titles that carry no event keyword.
  // This is the bounded archive reader, without a publisher refresh fan-out.
  // It reads the shared envelope that Events reads and the warm job refreshes.
  // A database read on every search missed its budget often enough in
  // production that a search for an event by name returned no event.
  if (query && !civicOnly && !helpFirst && (kind === "all" || kind === "event")) {
    try {
      const snapshot = await loadEventArchiveSnapshot(new Date(), { timeoutMs: EVENT_BROWSE_SNAPSHOT_TIMEOUT_MS, cache: true });
      const events = searchEventsFromSnapshot(snapshot);
      eventPool = events.publicEvents;
      eventCoverage = events.coverage;
    } catch {
      eventPool = [];
      eventCoverage = "unavailable";
    }
  }
  // Keep the existing query/location interpretation for refinement and Back
  // links; civic-only results need neither live nor curated event candidates.
  const result = qualifiedSearch(nearbyHelp ?? query, 80, civicOnly || helpFirst ? [] : eventPool, { municipality: helpFirst ? null : context.filterMunicipality, contextLabel: context.label, resultKind: kind });
  // Under an official answer nothing local follows, unless it is an emergency.
  const officialOnly = suppressLocalHits && !emergency;
  const hits: SearchHit[] = !query ? []
    : helpFirst ? [EMERGENCY_PAGE_HIT, ...(emergency && nearbyHelp ? result.hits.filter((hit) => hit.type === "place" && canHelpWith(emergency, hit.place.name)) : [])]
    : result.hits;
  const town = result.meta.scopeMunicipality ?? (helpFirst ? null : context.filterMunicipality);
  const eventCoverageMessage = searchEventCoverageMessage(eventCoverage);
  const eventScope = scope === "nearme" ? "nearme" : "county";
  const eventsHref = searchEventRecoveryHref(town ?? eventScope, result.meta.eventWindow);
  const resultParams = new URLSearchParams();
  if (query) resultParams.set("q", query);
  resultParams.set("in", town ?? scopeParam ?? "county");
  if (kind !== "all") resultParams.set("kind", kind);
  if (mapReturnHref) resultParams.set("returnTo", mapReturnHref);
  const browseReturnTo = `/search?${resultParams.toString()}`;
  const mapParams = new URLSearchParams({ q: query });
  mapParams.set("in", town ?? "county");
  const mapHref = withBrowseReturnTo(`/map?${mapParams.toString()}`, browseReturnTo);
  // Mark the exception, not the rule: a query like "coffee" returns ~45
  // places plus a stray event, and stamping every row with an identical
  // "PLACE" pill is badge noise that steals ~70px of title width (the
  // colored icon already carries the type). Rows of the DOMINANT type drop
  // the pill; only rows of a different kind keep their label — so a
  // homogeneous list shows none at all (typography over badges).
  // Answer-first: a query like "coffee open now near me" leads with a direct
  // answer that jumps to the nearest-open coffee, instead of only floating
  // coffee up a text list the user has to scan. The ranked list stays below.
  const inferredAnswer = query ? primaryAnswerFor(query, { municipality: town }) : null;
  // Civic layer — the overlay has carried this since the North Star build,
  // but the full /search page didn't: "report a pothole" ranked a church
  // (stray token) with no county answer in sight. Departments with their
  // phone numbers + the county's own How-Do-I links lead the list.
  const departmentCandidates = query ? findDepartments(query) : [];
  // A one-word overlap is not a trustworthy resident-task answer. Keep the
  // official action row for complete civic intents; otherwise let a clearly
  // requested department fallback handle the question without inventing a
  // second, weak recommendation (for example, a water-bill link for "water
  // outage" or any government card for "water park").
  const civicAnswers = officialOnly ? civicCandidates : [];
  // Department matching is intentionally broad for Ask routing, but the
  // visible search page only admits it when the query actually reads like a
  // civic task. This keeps Animal Control out of "dog friendly restaurant"
  // and similarly weak water/health/transit overlaps. When a specific
  // official action exists, it stands alone instead of being followed by a
  // vaguer department card.
  // An injury has no line of its own and keeps the office that was asked for:
  // "I was bitten by a dog, do I have to report it?"
  const helpLines = emergencyLines(emergency);
  const govAnswers = helpLines.length > 0 ? helpLines
    : shouldShowDepartmentAnswers(query, civicCandidates)
      ? departmentCandidates
      : [];
  // A COMPLETE civic task can replace fuzzy local matches. A weak department
  // overlap cannot: "water park", "health food", "bus station", and "dog
  // friendly restaurant" still need their valid places and guides.
  // A complete civic task must lead with its authoritative action. Generic
  // craving inference sees words like "food" or "liquor" inside license
  // questions; letting that card render first would route the user to nearby
  // restaurants or stores instead of the official licensing answer.
  const answer = emergency || suppressLocalHits || kind === "event" || kind === "page" ? null : inferredAnswer;
  // A category door adds no comparison value between actual matches in that
  // category. It stays available through the explicit Tools & areas tab.
  const matchedCategories = new Set(hits.filter((hit) => hit.type === "place").map((hit) => hit.place.category));
  const contextualHits = hits.filter((hit) => kind !== "all" || hit.type !== "category" || !matchedCategories.has(hit.category.slug)).map((hit) => {
    if (hit.type !== "page") return hit;
    const linked = contextualSearchResult({ type: "action", id: hit.page.href, href: hit.page.href, title: hit.page.title, subtitle: hit.page.blurb }, { ...result.meta, scopeMunicipality: town }, query, eventScope);
    return { ...hit, page: { ...hit.page, href: linked.href, title: linked.title, blurb: linked.subtitle } };
  });
  const rankedHits = officialOnly ? [] : contextualHits.filter((hit) => !kind || kind === "all" || hit.type === kind || (kind === "page" && (hit.type === "category" || hit.type === "municipality")));
  const hasPlaceHits = rankedHits.some((hit) => hit.type === "place");
  // A chain can have several branches in the same town. Add street context
  // only to those colliding rows; unique places keep the quieter category +
  // town subtitle.
  const branchCounts = new Map<string, number>();
  for (const hit of rankedHits) {
    if (hit.type !== "place") continue;
    const key = branchKey(hit);
    branchCounts.set(key, (branchCounts.get(key) ?? 0) + 1);
  }
  const duplicateBranches = new Set(
    [...branchCounts.entries()].filter(([, count]) => count > 1).map(([key]) => key),
  );
  const typeCounts = new Map<string, number>();
  for (const h of rankedHits) typeCounts.set(h.type, (typeCounts.get(h.type) ?? 0) + 1);
  const dominantType = [...typeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const primaryHits = rankedHits.slice(0, 12);
  const primaryPhotos = submittedSearchPlaceVisuals(
    primaryHits.flatMap((hit) => hit.type === "place" ? [hit.place] : []),
    PAID_SUBMITTED_SEARCH_PHOTO_LIMIT,
    new Set(primaryHits.slice(0, PAID_SUBMITTED_SEARCH_PHOTO_LIMIT)
      .flatMap((hit) => hit.type === "place" ? [hit.place.slug] : [])),
  );
  const remainingHits = rankedHits.slice(12);
  const answerColor = answer
    ? answer.key === "open-now"
      ? "var(--app-positive)"
      : CRAVING_BY_KEY[answer.key]?.color ?? "var(--app-brand-text)"
    : "var(--app-brand-text)";

  return (
    <div className="space-y-5">
      <Suspense fallback={null}><SearchBrowsePosition returnTo={browseReturnTo} /></Suspense>
      <header className="space-y-4">
        {mapReturnHref && (
          <Link
            href={mapReturnHref}
            className="tap-44-y inline-flex items-center gap-1.5 text-[12.5px] font-semibold"
            style={{ color: "var(--app-ink-2)" }}
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2.25} aria-hidden />
            Back to the map
          </Link>
        )}
        <h1
          className="text-[32px] font-semibold leading-tight tracking-tight"
          style={{ color: "var(--app-ink)" }}
        >
          Find
        </h1>
        <SearchInput key={`${query}:${scopeParam}:${kind}`} defaultValue={query} returnTo={mapReturnHref ?? undefined} scope={town ?? scopeParam ?? "county"} kind={kind} />
        <SearchRefinements town={town ?? null} query={query} />
      </header>

      {/* Generic "ask about this" CTA — suppressed when a direct answer lead is
          present below, so the view never stacks two brand-emphasis blocks
          (one primary action per view). */}
      {query && !answer && rankedHits.length === 0 && !suppressLocalHits && govAnswers.length === 0 ? (
        <Link
          href={`/ask?${new URLSearchParams({ q: query, in: town ?? "county" }).toString()}`}
          className="group flex min-h-12 items-center gap-2.5 border-y py-2"
          style={{ borderColor: "var(--app-border)" }}
        >
          <MessageCircleQuestion className="h-4 w-4 shrink-0" strokeWidth={2} style={{ color: "var(--app-link)" }} aria-hidden />
          <span className="min-w-0 flex-1 text-[14px] leading-snug group-hover:underline group-hover:underline-offset-[3px]" style={{ color: "var(--app-ink)" }}>
            Need a recommendation or a plan? Ask Radius about this.
          </span>
          <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.25} style={{ color: "var(--app-link)" }} aria-hidden />
        </Link>
      ) : null}

      {/* Answer-first lead: the direct answer to an intent query, above the
          ranked list. Links to the nearest-open craving surface (or Open now). */}
      {answer && result.meta.qualifiers.openNow && (
        <Link
          href={answer.href}
          aria-label={`${answer.label}: ${answer.kicker}`}
          className="group flex min-h-[64px] items-center gap-3 border-y py-3"
          style={{ borderColor: "var(--app-border)" }}
        >
          <DoorOpen aria-hidden className="h-5 w-5 shrink-0" strokeWidth={1.75} style={{ color: answerColor }} />
          <span className="min-w-0 flex-1">
            <span className="block font-sans text-[17px] font-semibold leading-tight tracking-[-0.01em] group-hover:underline group-hover:underline-offset-[3px]" style={{ color: "var(--app-ink)" }}>
              {answer.label}
            </span>
            <span className="mt-0.5 block truncate text-[14px]" style={{ color: "var(--app-ink-2)" }}>
              {answer.kicker}
            </span>
          </span>
          <ArrowRight aria-hidden className="h-4 w-4 shrink-0" strokeWidth={2.25} style={{ color: answerColor }} />
        </Link>
      )}

      {/* Who to call / official links — the verified government layer, above
          the ranked list so a civic question is answered before any fuzzy
          place match. Phone numbers render on the card (tel: on mobile). */}
      {(govAnswers.length > 0 || civicAnswers.length > 0) && (
        <section
          aria-label="Official county and city answers"
          className="overflow-hidden border-y"
          style={{ borderColor: "var(--app-border)" }}
        >
          {/* A direct resident task is more useful than a broad department
              match, so it leads when both exist (for example Food Control
              before the generic building-permits department). */}
          {civicAnswers.map((c, index) => (
            <a
              key={c.id}
              href={c.href}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex min-h-[56px] items-center gap-3 py-3"
              style={index > 0
                ? { borderTop: "1px solid var(--app-border)" }
                : undefined}
            >
              <Building2 aria-hidden className="h-5 w-5 shrink-0" strokeWidth={1.75} style={{ color: "var(--app-cool-text)" }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[17px] font-semibold leading-tight tracking-[-0.01em] group-hover:underline group-hover:underline-offset-[3px]" style={{ color: "var(--app-ink)" }}>{c.title}</span>
                <span className="mt-0.5 block truncate text-[14px]" style={{ color: "var(--app-ink-2)" }}>{c.subtitle}</span>
              </span>
              <ArrowRight aria-hidden className="h-4 w-4 shrink-0" strokeWidth={2.25} style={{ color: "var(--app-ink-3)" }} />
            </a>
          ))}
          {govAnswers.map((d, index) => (
            <div
              key={d.slug}
              className="py-3.5"
              style={civicAnswers.length > 0 || index > 0
                ? { borderTop: "1px solid var(--app-border)" }
                : undefined}
            >
              <div className="flex items-start gap-3">
                <Building2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} style={{ color: "var(--app-cool-text)" }} />
                <div className="min-w-0 flex-1">
                  <p className="font-sans text-[17px] font-semibold leading-tight tracking-[-0.01em]" style={{ color: "var(--app-ink)" }}>{d.name}</p>
                  <p className="mt-0.5 text-[14px] leading-snug" style={{ color: "var(--app-ink-2)" }}>{d.about}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {d.phone && (
                      <a href={`tel:${d.phone}`} className="tap-44-y inline-flex items-center gap-1 rounded-[var(--app-radius-md)] px-2.5 py-1.5 text-[13px] font-semibold" style={{ background: "var(--app-ink)", color: "var(--app-bg)" }}>
                        <Phone className="h-3 w-3" strokeWidth={2.5} aria-hidden /> {formatPhone(d.phone)}
                      </a>
                    )}
                    <a href={d.website} target="_blank" rel="noopener noreferrer" className="tap-44-y inline-flex items-center gap-1 rounded-[var(--app-radius-md)] border px-2.5 py-1.5 text-[13px] font-semibold" style={{ borderColor: "var(--app-control-border)", color: "var(--app-ink)" }}>
                      Open site <ArrowRight className="h-3 w-3" strokeWidth={2.5} aria-hidden />
                    </a>
                    <span className="ml-auto text-[10px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--app-ink-3)" }}>
                      {jurisdictionLabel(d.jurisdiction)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {!query && <FindStart town={town ?? null} nearMe={scope === "nearme"} />}

      {query && !eventCoverageMessage && rankedHits.length === 0 && govAnswers.length === 0 && civicAnswers.length === 0 && (
        <section aria-label="No matching results" className="space-y-2 border-y py-5 text-sm" style={{ borderColor: "var(--app-border)", color: "var(--app-ink-2)" }}>
          <h2 className="text-lg font-semibold leading-snug" style={{ color: "var(--app-ink)" }}>There are no matches for &ldquo;{query}&rdquo;{town ? ` in ${MUNICIPALITY_BY_SLUG[town]?.name ?? town}` : ""}.</h2>
          <p>Try a shorter search or a different name.</p>
          {town && <Link className="inline-flex min-h-11 items-center gap-2 font-semibold" style={{ color: "var(--app-link)" }}
            href={`/search?${new URLSearchParams({ q: queryWithoutSearchArea(query), in: "county", ...(kind !== "all" ? { kind } : {}) })}`}>
            Search the whole county <ArrowRight size={16} aria-hidden />
          </Link>}
          <p>
            Need a government office?{" "}
            <Link href="/contacts" className="font-semibold underline underline-offset-2" style={{ color: "var(--app-ink-2)" }}>
              Every service and who to call
            </Link>
          </p>
        </section>
      )}

      {query && !suppressLocalHits && !helpFirst && (
        // The four tabs fit one 320px line at default text with the short
        // "All" label and tighter padding below sm. With enlarged text the row
        // wraps instead of scrolling, so no tab is ever cut at the edge.
        <nav aria-label="Result types" className="flex flex-wrap gap-x-1 border-b" style={{ borderColor: "var(--app-border)" }}>
          {[["all", "All"], ["place", "Places"], ["event", "Events"], ["page", "Tools & areas"]].map(([value, label]) => {
            const params = new URLSearchParams(resultParams);
            if (value === "all") params.delete("kind"); else params.set("kind", value);
            const active = (kind || "all") === value;
            return <Link key={value} href={`/search?${params.toString()}`} aria-current={active ? "page" : undefined} className="min-h-11 shrink-0 whitespace-nowrap border-b-2 px-2 py-3 text-[13px] font-semibold sm:px-3" style={{ borderColor: active ? "var(--app-brand)" : "transparent", color: active ? "var(--app-link)" : "var(--app-ink-2)" }}>{label}</Link>;
          })}
        </nav>
      )}
      {eventCoverageMessage && <p role="status" data-search-event-coverage={eventCoverage} className="border-l-2 pl-3 text-[14px] leading-relaxed" style={{ borderColor: "var(--app-amber)", color: "var(--app-ink-2)" }}>{eventCoverageMessage} <Link href={eventsHref} className="inline-flex min-h-11 items-center underline underline-offset-2">{searchEventRecoveryLabel(result.meta.eventWindow)}</Link></p>}
      {!eventCoverageMessage && result.meta.eventWindow?.label === "Next weekend" &&
        (kind === "event" || (kind === "all" && !suppressLocalHits)) &&
        !rankedHits.some(hit => hit.type === "page" && hit.page.href === eventsHref) && (
        <Link href={eventsHref} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2" style={{ color: "var(--app-link)" }}>
          {searchEventRecoveryLabel(result.meta.eventWindow)}
        </Link>
      )}
      {rankedHits.length > 0 && (
        <section className="space-y-2" aria-label={`${rankedHits.length} results for ${query}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px]" style={{ color: "var(--app-ink-2)" }}>
            {rankedHits.length} {rankedHits.length === 1 ? "match" : "matches"}
            {town ? ` · ${context.filterMunicipality === town ? context.label : MUNICIPALITY_BY_SLUG[town]?.name ?? town.replace(/-/g, " ")}` : ` · ${scopeLabel("county")}`}
            {result.meta.eventWindow?.label ? ` · ${result.meta.eventWindow.label}` : ""}
          </p>
          {hasPlaceHits && <Link href={mapHref} className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold" style={{ color: "var(--app-link)" }}><MapPin className="h-4 w-4" aria-hidden />View on map</Link>}
          </div>
          {!town && !primaryPhotos.size && hasPlaceHits && <PlaceTownSummary
            label="Matching places by town"
            tally={countPlaceTowns(rankedHits.flatMap(hit => hit.type === "place" ? [hit.place] : []))}
          />}
          <ul
            className="reveal-up overflow-hidden border-y"
            style={{ borderColor: "var(--app-border)" }}
          >
            {primaryHits.map((hit, index) => (
              <SearchResultRow
                key={keyFor(hit)}
                hit={hit}
                dominantType={dominantType}
                divided={index > 0}
                photoSource={hit.type === "place" ? primaryPhotos.get(hit.place.slug) : undefined}
                lead={index === 0}
                showBranchAddress={hit.type === "place" && duplicateBranches.has(branchKey(hit))}
                mapReturnTo={browseReturnTo}
              />
            ))}
          </ul>
          {remainingHits.length > 0 && (
            <details data-search-more className="group border-b" style={{ borderColor: "var(--app-border)" }}>
              <summary className="tap-44 flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 text-[13px] font-semibold [&::-webkit-details-marker]:hidden" style={{ color: "var(--app-link)" }}>
                Show {remainingHits.length} more matches
                <ChevronDown aria-hidden className="h-4 w-4 transition-transform group-open:rotate-180" strokeWidth={2} />
              </summary>
              <ul aria-label={`More results for ${query}`}>
                {remainingHits.map((hit, index) => (
                  <SearchResultRow
                    key={keyFor(hit)}
                    hit={hit}
                    dominantType={dominantType}
                    divided={index > 0}
                    showBranchAddress={hit.type === "place" && duplicateBranches.has(branchKey(hit))}
                    mapReturnTo={browseReturnTo}
                  />
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
