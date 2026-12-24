import { NextResponse, type NextRequest } from "next/server";
import {
  isLiveEventIndependentMapActionQuery,
  qualifiedSearchIndex,
} from "@/lib/search/index";
import { isEventSearchIntent } from "@/lib/search";
import { emergencyRequestKind } from "@/lib/ask/emergency";
import {
  loadEventArchiveSnapshot,
  EVENT_BROWSE_SNAPSHOT_TIMEOUT_MS,
} from "@/lib/loaders/todayEventSnapshot";
import { searchEventsFromSnapshot, type SearchEventCoverage } from "@/lib/search/event-coverage";
import { approxLocation } from "@/lib/ip-geo";
import { roundCoord } from "@/lib/walkTime";
import { parseScope, resolveDecisionContext, SCOPE_COOKIE } from "@/lib/scope";
import { checkSlidingWindowRateLimit, rateLimitExceededResponse } from "@/lib/security/apiShield";
import { searchRadiusHybrid } from "@/lib/spatial/hybridSearch";

function normalizedSearchText(value: string): string {
  return value
    .toLocaleLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * GET /api/search?q=<query>&limit=<n>
 *
 * Server-side search so the SearchOverlay client component does NOT
 * have to static-import lib/search.ts → places-client.json (~2MB) into
 * the every-page client bundle. The overlay debounces user input and
 * fetches this endpoint with AbortController.
 *
 * Trust signals (place hours, event provenance) are attached server-
 * side here too, so the overlay no longer needs clientPlaceBySlug or
 * EVENT_BY_SLUG to resolve them.
 *
 * Caching: results vary by query string; a short s-maxage with a
 * longer SWR window lets the edge serve repeat queries instantly while
 * keeping freshness honest. Empty / overlong queries return an empty
 * list and cache aggressively.
 */
export async function GET(request: NextRequest) {
  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:search",
    limit: 90,
    windowMs: 60_000,
  });
  if (!limitDecision.allowed) {
    return rateLimitExceededResponse(limitDecision);
  }

  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
  const limitRaw = Number(request.nextUrl.searchParams.get("limit") ?? 12);
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(20, Math.floor(limitRaw)))
    : 12;

  // Empty or unreasonably long queries: don't even hit the index. The
  // overlay never sends an empty query, but a misbehaving client could.
  const emergency = emergencyRequestKind(q) !== null;
  // A cry for help is often a whole sentence. The page and Ask stop at 300 too.
  if (q.length === 0 || q.length > 300 || (q.length > 80 && !emergency)) {
    return NextResponse.json(
      { results: [] },
      {
        headers: {
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
        },
      },
    );
  }

  const latRaw = request.nextUrl.searchParams.get("lat");
  const lngRaw = request.nextUrl.searchParams.get("lng");
  const lat = latRaw ? Number(latRaw) : NaN;
  const lng = lngRaw ? Number(lngRaw) : NaN;
  const deviceOrigin =
    Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
      ? { lat: roundCoord(lat), lng: roundCoord(lng) }
      : null;
  // The map ranks around the camera the user is looking at. A town/home cookie
  // is useful for global Find, but must not silently override an explicit map
  // origin after someone pans across the county.
  const mapRequest = request.nextUrl.searchParams.get("origin") === "map";
  const mapOrigin = mapRequest && deviceOrigin;
  const storedScope = parseScope(request.cookies.get(SCOPE_COOKIE)?.value);
  const explicitScope = parseScope(request.nextUrl.searchParams.get("in"));
  const context = explicitScope
    ? resolveDecisionContext({ scopeRaw: explicitScope, homeMuniRaw: null, deviceOrigin })
    : mapOrigin
    ? {
        origin: deviceOrigin,
        filterMunicipality: null,
        label: "Current map area",
        fallbackReason: null,
      }
    : await approxLocation().then((approx) => resolveDecisionContext({
        scopeRaw: storedScope,
        homeMuniRaw: request.cookies.get("fr_home_muni")?.value ?? null,
        deviceOrigin,
        approximateOrigin: approx.origin,
        approximateStatus: approx.status,
      }));

  // Preserve a deliberate Near me selection without requiring a device fix.
  // An explicit area wins. A map camera never inherits the saved selection.
  const eventScope = explicitScope ?? (mapRequest ? null : storedScope);
  const searchContext = {
    origin: context.origin,
    ...(eventScope === "nearme" || (!mapRequest && !eventScope && "source" in context && context.source === "device")
      ? { eventScope: "nearme" as const } : {}),
    municipality: context.filterMunicipality,
    contextLabel: context.label,
    fallbackReason: context.fallbackReason,
  };
  const base = qualifiedSearchIndex(q, limit, undefined, searchContext);
  // Map searches and proven local Find needs can already have a complete
  // answer. Event-shaped and ambiguous phrases retain archive enrichment.
  const normalizedQuery = normalizedSearchText(q);
  const qualifiers = base.meta.qualifiers;
  const normalizedQualifiedQuery = normalizedSearchText(
    qualifiers.cleanedQuery,
  );
  const directCategoryRequest = Boolean(
    qualifiers.categoryKey &&
    (
      qualifiers.nearMe ||
      qualifiers.openNow ||
      normalizedQualifiedQuery === normalizedSearchText(qualifiers.categoryKey) ||
      normalizedQualifiedQuery === normalizedSearchText(
        qualifiers.categoryLabel ?? "",
      )
    ),
  );
  const exactEntityAnswer = base.results.some(
    (result) =>
      (result.type === "place" || result.type === "municipality") &&
      normalizedSearchText(result.title) === normalizedQuery,
  );
  const eventIndependentMapAction = isLiveEventIndependentMapActionQuery(q);
  const baseAnswersMap =
    eventIndependentMapAction ||
    Boolean(qualifiers.compoundIntent || qualifiers.strictPlaceKind) ||
    directCategoryRequest ||
    exactEntityAnswer;
  const baseHasAtmHandoff = base.results.some(
    (result) => result.id === "action:map-atm",
  );
  // With no event intent, the shared qualified ranker already constrains
  // these queries to places. A calendar cannot improve their ranked facts.
  // Require an actual local answer; bare names and unanswered phrases stay
  // mixed searches so an archived event title remains discoverable.
  const qualifiedLocalAnswer = qualifiers.constrained &&
    base.results.some((result) => result.type === "place");
  const skipLiveEventAssembly = emergency ||
    !isEventSearchIntent(q) &&
    (qualifiedLocalAnswer || (mapRequest && baseAnswersMap) || baseHasAtmHandoff ||
      base.results.some((result) => result.id.startsWith("civic:") || result.id.startsWith("department:")));
  // Rank against the promoted event archive, not just the small curated seed
  // set. The archive is refreshed in the background and has a cancellable
  // 2.5-second browse budget, so a search can discover current events without
  // starting publisher fan-out in a visitor request.
  let searchResult = base;
  let eventCoverage: SearchEventCoverage = "complete";
  if (!skipLiveEventAssembly) {
    try {
      // Both Map and global Find use the same durable archive contract. A
      // resolved snapshot may still be degraded because the archive is stale,
      // missing, or timed out; that state is not a healthy empty calendar.
      // Both read the shared envelope that Events reads, so a search does not
      // depend on a fresh database read finishing inside the budget.
      const snapshot = await loadEventArchiveSnapshot(new Date(), {
        timeoutMs: EVENT_BROWSE_SNAPSHOT_TIMEOUT_MS,
        cache: true,
      });
      const events = searchEventsFromSnapshot(snapshot);
      eventCoverage = events.coverage;
      searchResult = qualifiedSearchIndex(
        q,
        limit,
        events.publicEvents,
        searchContext,
      );
    } catch {
      eventCoverage = "unavailable";
      // `base` used the default curated event set. An archive failure must
      // preserve place/page matches without ranking those seeds as live data.
      searchResult = qualifiedSearchIndex(q, limit, [], searchContext);
    }
  }
  // The global ATM action is a handoff into Map's live provider search. Once
  // the request is already coming from Map, returning that same action would
  // route back to /map?q=ATM and prevent AppMap's zero-result fallback from
  // ever running.
  let results = mapRequest
    ? searchResult.results.filter((result) => result.id !== "action:map-atm")
    : searchResult.results;
  if (results.length === 0 && q.length >= 2 && !(mapRequest && baseHasAtmHandoff)) {
    const semanticHits = await searchRadiusHybrid({
      query: q,
      origin: context.origin ?? undefined,
      municipality: context.filterMunicipality ?? null,
      limit,
    });
    results = semanticHits.map((hit) => ({
      id: `place:${hit.slug}`,
      type: "place" as const,
      title: hit.name,
      subtitle: `${hit.category} · ${hit.municipality}`,
      href: `/places/${hit.slug}`,
      municipality: hit.municipality,
      distanceMeters: hit.distanceMeters,
    }));
  }
  const { meta } = searchResult;
  const responseMeta = eventCoverage === "complete"
    ? meta
    // AppMap still consumes the legacy flag as an incomplete-calendar caveat.
    // Newer consumers use eventCoverage to distinguish usable partial rows.
    : { ...meta, eventCoverage, liveEventsUnavailable: true };

  // A degraded event archive plus an empty result set used to answer 503, and
  // the overlay treats any non-ok as a transport failure: it rendered "Check
  // your connection" over the person's own working connection, with ZERO links
  // out. The honest empty state and the Ask handoff are both gated on a done
  // status, so both were unreachable, and the only real exit was a hint row
  // that is hidden on touch. Three of nine realistic queries hit this.
  //
  // The condition is worth reporting, but it is a caveat on the answer, not a
  // failure of the request. It travels in meta.liveEventsUnavailable, which the
  // client now reads, so the person gets the results we do have plus a plain
  // note that live events are missing from them.
  //
  // Do not bank misses from this debounced typeahead request. A person can
  // pause briefly on "piz" while typing "pizza", and treating that network
  // response as an unmet need poisons the owner backlog with partial words.
  // SearchOverlay reports `search_empty` only after the query and zero-result
  // state have remained settled; /api/track records that one deliberate signal.

  return NextResponse.json(
    { results, meta: responseMeta },
    {
      headers: {
        // Scope, device coordinates, and IP approximation can all affect a
        // qualified result. Never let one visitor's "near me" ranking leak
        // through a shared edge cache to another visitor.
        "Cache-Control": "private, no-store",
      },
    },
  );
}
