import { isResolvableEventSlug } from "@/lib/events/resolvable-event-slug";
import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social-metadata";
import PlanBuilder from "@/components/plan/PlanBuilder";
import { decodeSpec, reconstructPlan } from "@/lib/integrations/planner";
import { PRODUCT_NAMES } from "@/lib/product-names";
import { cache, Suspense } from "react";
import { outingCardUrl } from "@/lib/seo/outing-card";
import MapReturnLink from "@/components/place/MapReturnLink";
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { parseScope, scopeTownSlug } from "@/lib/scope";
import { isDestinationCategory, isRecommendable } from "@/lib/relevance";
import type { PlanInputs } from "@/lib/integrations/planner";
import { normalizeBrowseReturnTo } from "@/lib/browse-return";
import { planAroundEvent, resolveSharedPlan } from "@/lib/plan/resolve-shared-plan";

// A single request shares the exact resolved stops between preview and page.
const sharedPlan = cache(async (token: string) => {
  const spec = decodeSpec(token);
  return spec ? resolveSharedPlan(spec) : null;
});

export async function generateMetadata({ searchParams }: {
  searchParams: Promise<{ p?: string | string[] }>;
}): Promise<Metadata> {
  const { p } = await searchParams;
  const plan = typeof p === "string" && p ? await sharedPlan(p) : null;
  const image = plan && outingCardUrl(plan.stops);
  return {
    alternates: { canonical: "/plan" },
    title: PRODUCT_NAMES.outingPlanner.pageTitle,
    description: PRODUCT_NAMES.outingPlanner.description,
    ...socialMetadata({
      title: "Plan an outing in Frederick County",
      description: "Build a route from real Frederick County places.",
      url: "/plan",
      ...(image ? { image, imageAlt: "A Frederick County outing and its public stops" } : {}),
    }),
  };
}

/** Shared links land on the itinerary. Everyone else gets the compact,
 * constraint-first builder. */
export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string; place?: string; event?: string; in?: string; returnTo?: string }>;
}) {
  // A shared plan arrives as ?p=<token>. It is rebuilt server-side
  // from canonical data so the link works without JS and is
  // crawlable. An invalid or stale token falls back to the normal
  // builder.
  const { p, place: placeSlug, event: eventSlug, in: scopeParam, returnTo } = await searchParams;
  const spec = typeof p === "string" && p ? decodeSpec(p) : null;
  const shared = spec && p ? await sharedPlan(p) : null;
  const eventSeed = !p && isResolvableEventSlug(eventSlug)
    ? await planAroundEvent(eventSlug) : null;
  const eventInputs = eventSeed ? decodeSpec(eventSeed.share)?.i : undefined;
  const place = !p && placeSlug ? clientPlaceBySlug(placeSlug) : null;
  const town = scopeTownSlug(parseScope(scopeParam));
  const seedInputs: PlanInputs = {
    audience: "friends", vibe: "easy", duration_hours: 3,
    ...(town ? { municipality: town } : { max_distance_m: 60_000 }),
    ...(place ? { anchor_slug: place.slug, start_near: place.geom } : {}),
  };
  const seed = place && isDestinationCategory(place.category) && isRecommendable(place) && place.is_operational !== "closed_permanently"
    ? reconstructPlan({ v: 1, i: seedInputs, s: [{ p: place.slug }] })
    : null;

  return (
    <div className="relative mx-auto max-w-[1080px]">

      <Suspense fallback={null}><MapReturnLink /></Suspense>

      {shared && spec ? (
        <PlanBuilder initialPlan={shared} initialInputs={spec.i} shared={!normalizeBrowseReturnTo(returnTo)} />
      ) : eventSeed ? (
        <PlanBuilder initialPlan={eventSeed} initialInputs={eventInputs} />
      ) : seed && place ? (
        <PlanBuilder initialPlan={seed} initialInputs={seedInputs} fromPlace={place.name} />
      ) : (
        <PlanBuilder initialInputs={scopeParam ? seedInputs : undefined} />
      )}
    </div>
  );
}
