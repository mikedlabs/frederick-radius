import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social-metadata";
import { cookies } from "next/headers";
import {
  publicPlaces,
  decoratePlace,
  slimForNearby,
} from "@/lib/loaders/places";
import { CRAVING_BY_KEY, isCravingPlace } from "@/data/cravings";
import RightNow from "@/components/now/RightNow";
import { approxLocation } from "@/lib/ip-geo";
import { isRecommendable } from "@/lib/relevance";
import { parseScope, resolveDecisionContext, SCOPE_COOKIE } from "@/lib/scope";
import { readNearbyQuery, type NearbyQueryValues } from "@/lib/nearby-query";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}): Promise<Metadata> {
  const { c } = await searchParams;
  const hasKnownCraving = Boolean(
    c && Object.prototype.hasOwnProperty.call(CRAVING_BY_KEY, c),
  );
  const craving = hasKnownCraving && c ? CRAVING_BY_KEY[c] : undefined;
  const title = c === "movies" && craving
    ? "Movies"
    : craving
      ? `${craving.label} nearby`
      : "Nearby";
  const canonical = craving && c ? `/nearby?c=${encodeURIComponent(c)}` : "/nearby";
  const description = craving
    ? `Find ${craving.label.toLowerCase()} across Frederick County, ranked from your location when available.`
    : "Find useful places across Frederick County, with location-aware ranking and recently confirmed hours when available.";
  return {
    alternates: { canonical },
    title,
    description,
    ...socialMetadata({ title, description, url: canonical }),
  };
}

// open_status is time-sensitive: a cached page would say "open" after close.
export const dynamic = "force-dynamic";

/**
 * /nearby — the one-tap craving answer (revived for the 2026 free-evening
 * standard: "say the noun, get the closest open answer"). The /today
 * CravingStrip chips deep-link here as /nearby?c=<craving>.
 *
 * We decorate every public place (so open_status is computed for THIS
 * request), keep only the ones a craving can answer, and slim off the
 * heavy detail-only fields before shipping to the client. The client then
 * ranks "nearest open" against the user's live location. Filtering to
 * craving-eligible places keeps the SSR payload a fraction of the full
 * catalog.
 */
export default async function NowPage({
  searchParams,
}: {
  searchParams: Promise<NearbyQueryValues>;
}) {
  const query = await searchParams;
  // Resolve the exact same origin policy as Today/Ask. The legacy ?town=
  // deep link remains supported, but canonical ?in= and the shared cookie
  // preserve county and near-me semantics instead of reducing everything to
  // a nullable town and accidentally letting IP override Whole county.
  const store = await cookies();
  // Edge IP geo: a coarse "which town" seed so a visitor outside Downtown ranks
  // from where they actually are BEFORE granting precise location. Ranking only,
  // never a printed distance. Null (out of area / no header) keeps the Downtown
  // default. Free at the edge; /nearby is already force-dynamic so reading the
  // request headers costs nothing extra. A rejected/outside-county result is
  // labeled in the client and never replaced with a hidden Downtown origin.
  const approx = await approxLocation();
  const { scope } = readNearbyQuery(query, parseScope(store.get(SCOPE_COOKIE)?.value));
  const context = resolveDecisionContext({
    scopeRaw: scope,
    homeMuniRaw: store.get("fr_home_muni")?.value ?? null,
    approximateOrigin: approx.origin,
    approximateStatus: approx.status,
  });
  const places = publicPlaces()
    // This page gives recommendations, not raw directory matches. Keep offices,
    // schools, private clubs, and other non-customer records available to
    // Search and Map without letting them lead a "where can I get..." answer.
    .filter(isRecommendable)
    // Filter to craving-eligible FIRST (the matcher only reads category + name,
    // both on the raw Place), then decorate only that subset instead of
    // decorating all ~1,700 places and discarding most. A per-request CPU cut
    // with zero behavior or freshness change — open-now stays computed live,
    // which is the whole point of this page, so we deliberately do NOT cache it.
    .filter((p) => isCravingPlace(p))
    .map((p) => decoratePlace(p))
    .map(slimForNearby);

  return (
    <RightNow
      places={places}
      initialScope={scope}
      initialOriginSource={context.source}
      approxOrigin={context.origin}
      approxCity={context.source === "home"
        ? context.label.replace(/^Ranked from /, "")
        : context.source === "ip"
          ? approx.city
          : null}
      approxStatus={context.fallbackReason === "outside-county" ? "outside-county" : approx.status}
    />
  );
}
