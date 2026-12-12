import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social-metadata";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { MUNICIPALITIES, MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { BY_TOWN_ENABLED } from "@/lib/loaders/events";
import { getTownEventPreview } from "@/lib/loaders/townEventPreview";
import { decoratePlace, publicPlaces, publicPlacesByMunicipality, slimForList } from "@/lib/loaders/places";
import { isRecommendable, isDestinationCategory } from "@/lib/relevance";
import { resolveWithElasticRadiusFallback } from "@/lib/spatial/elasticRadiusFallback";
import PlaceCard from "@/components/place/PlaceCard";
import EventCard from "@/components/event/EventCard";
import Image from "next/image";
import { getTownPhoto, curatedPhotoUrl } from "@/lib/integrations/wikimedia";
import CountyLocator from "@/components/map/CountyLocator";
import TownEmblem from "@/components/town/TownEmblem";
import PhotoCreditLine from "@/components/place/PhotoCreditLine";
import { curatedPhotoCredit } from "@/lib/curated-photo-source";
import TownStrip from "@/components/municipality/TownStrip";
import TownAlmanac from "@/components/municipality/TownAlmanac";
import AerialBeat from "@/components/place/AerialBeat";
import StayDeepLinks from "@/components/municipality/StayDeepLinks";
import LivingHere from "@/components/municipality/LivingHere";
import { municipalCivicFor } from "@/lib/loaders/municipalCivic";
import { breadcrumbJsonLd, jsonLdScript } from "@/lib/seo/jsonld";

/**
 * Town page — answer-first, dense, field-guide (redesign).
 *
 * The page answers "what's this town like, and what's worth going for?" —
 * NOT "list every place." Spine, top → bottom:
 *   1. A reviewed photograph when one is available for the town, plus a
 *      quiet {type} · Frederick County label, the town name in heavy sans
 *      and ONE short blurb. No pop./est. metadata lead.
 *   2. A town-scoped ask/search pill — the first action.
 *   3. A field-guide locator line (mono caps centroid coordinates).
 *   4. Start here: the lead pick and the next handful as one ruled list of
 *      place rows, then a town-scoped place search.
 *   5. Sibling-town nav (TownStrip) as a slim row.
 *   6. Upcoming events (honest empty-state preserved).
 *   7. Living here — civic + town links merged into ONE demoted block.
 *   8. StayDeepLinks footer.
 *
 * Sections still self-hide when empty (honest empty states). Layout/visual
 * only — the data loaders below are unchanged.
 */

export const revalidate = 120;

export function generateStaticParams() {
  return MUNICIPALITIES.map((town) => ({ municipality: town.slug }));
}

export async function generateMetadata(
  { params }: { params: Promise<{ municipality: string }> }
): Promise<Metadata> {
  const { municipality } = await params;
  const m = MUNICIPALITY_BY_SLUG[municipality];
  if (!m) return { title: "Not found" };
  return {
    title: `${m.name}, Maryland`,
    description: m.description,
    alternates: { canonical: `/m/${municipality}` },
    ...socialMetadata({
      title: m.name,
      description: m.hero_blurb,
      url: `/m/${municipality}`,
      image: `/api/og?type=municipality&slug=${municipality}`,
    }),
  };
}

export default async function MunicipalityPage(
  { params }: { params: Promise<{ municipality: string }> }
) {
  const { municipality } = await params;
  const m = MUNICIPALITY_BY_SLUG[municipality];
  if (!m) notFound();

  const townPhoto = getTownPhoto(m.slug);

  const now = new Date();
  const townEvents = getTownEventPreview(m, now);
  const places = publicPlacesByMunicipality(m.slug)
    .map((p) => slimForList(decoratePlace(p, m.centroid, now)))
    .sort((a, b) => b.feature_score - a.feature_score);

  // "Worth your time" is a destination-led reel that ranks differently
  // from the raw feature_score order. Two fixes for audit T4 — the page
  // promised breweries/
  // arts but led with Crossfits, training studios, and a meeting house:
  //   1. isRecommendable drops pure institutions (a no-op today since these
  //      rows lack a Google primary_type, but it future-proofs the surface
  //      and keeps it consistent with every other recommendation surface).
  //   2. Destinations (food/arts/outdoors/shops) sort ABOVE personal-service
  //      and civic/utility categories (wellness/services/worship…). Within
  //      each group, feature_score still orders. A stable sort keeps it
  //      deterministic. Down-rank, never delete — a thin town still fills.
  // Evidence floor for a "worth your time" claim: a real rating with a
  // handful of reviews, or a human curation flag. The 2026-06 audit
  // caught a travel agency, a wig shop, and a funeral home leading this
  // module at night: all tagged shopping, none with rating evidence,
  // all sorting as "not closed" because their hours are unknown. A tier,
  // not a filter, so a thin town still fills (down-rank, never delete).
  const hasEvidence = (p: (typeof places)[number]) =>
    p.hidden_gem ||
    p.local_favorite ||
    ((p.google_rating ?? 0) >= 4.0 && (p.google_rating_count ?? 0) >= 5);
  const worthYourTime = places
    .filter(isRecommendable)
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      // 1) Destinations (food/arts/outdoors/shops) over personal-service +
      //    civic/utility — so a CrossFit box or therapy office never leads a
      //    town's "worth your time" (audit §1).
      const da = isDestinationCategory(a.p.category) ? 0 : 1;
      const db = isDestinationCategory(b.p.category) ? 0 : 1;
      if (da !== db) return da - db;
      // 2) Places with rating evidence or curation outrank the phone-book
      //    tail regardless of hours, so junk can never lead on data gaps.
      const ea = hasEvidence(a.p) ? 0 : 1;
      const eb = hasEvidence(b.p) ? 0 : 1;
      if (ea !== eb) return ea - eb;
      // 3) Among those, three open tiers: verified open, unknown, closed.
      //    The old two-tier sort (closed last) let unknown-hours places
      //    rank EQUAL to open ones, which surfaced the tail at 11 PM when
      //    every real destination had closed (2026-06 audit).
      const tier = (s: (typeof a.p)["open_status"]["state"]) =>
        s === "closed" ? 2 : s === "open" || s === "closing-soon" ? 0 : 1;
      const ca = tier(a.p.open_status.state);
      const cb = tier(b.p.open_status.state);
      if (ca !== cb) return ca - cb;
      // 4) Then feature_score, with the original (proximity-aware) order as a
      //    deterministic tiebreak.
      return b.p.feature_score - a.p.feature_score || a.i - b.i;
    })
    .map((x) => x.p);

  // The lead pick heads the list; the next handful follow it as rows.
  const lead = worthYourTime[0];
  const grid = worthYourTime.slice(1, 5);

  // Thin towns (such as Rosemont, with 2 listings inside village limits)
  // expand cleanly to top destinations within a 10-minute drive so visitors
  // never hit an almost-empty page.
  const nearbyPlaces =
    worthYourTime.length < 4 && typeof publicPlaces === "function"
      ? resolveWithElasticRadiusFallback(
          publicPlaces()
            .filter((p) => p.municipality !== m.slug && isRecommendable(p) && isDestinationCategory(p.category))
            .map((p) => slimForList(decoratePlace(p, m.centroid, now)))
            .filter(hasEvidence),
          m.slug,
          { limit: 24, maxCorridorDriveMinutes: 10 },
        )
          .results.filter((entry) => entry.driveMinutes <= 10)
          .sort((a, b) => b.item.feature_score - a.item.feature_score || a.driveMinutes - b.driveMinutes)
          .slice(0, 4)
      : [];

  const { local: upcomingEvents, nearby, degraded } = await townEvents;
  // Buried-civic answers for this town (trash/recycling, hall, permits…),
  // null until the extraction agent populates it. The block self-hides.
  const civic = municipalCivicFor(m.slug);

  // Structured data (June-9 audit P2): the town as a schema.org Place +
  // a BreadcrumbList, so town pages join the knowledge graph like the
  // place/event details already do.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Place",
    name: `${m.name}, Maryland`,
    description: m.description,
    geo: { "@type": "GeoCoordinates", latitude: m.centroid.lat, longitude: m.centroid.lng },
    containedInPlace: { "@type": "AdministrativeArea", name: "Frederick County, Maryland" },
  };

  return (
    <div className="relative space-y-5 sm:space-y-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(
            breadcrumbJsonLd([
              { name: "Towns", path: "/towns" },
              { name: m.name, path: `/m/${m.slug}` },
            ]),
          ),
        }}
      />
      <nav aria-label="Breadcrumb">
        <Link
          href="/towns"
          className="tap-44 inline-flex items-center gap-1.5 text-[12.5px] font-medium hover:underline"
          style={{ color: "var(--app-ink-2)" }}
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          All towns
        </Link>
      </nav>

      {/* Town identity leads the first viewport; keep the image with its attribution. */}
      <header className="grid items-center gap-3 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] md:gap-8">
        <div className="min-w-0 space-y-1.5">
          <p className="inline-flex items-center gap-2 text-[0.8125rem] font-semibold uppercase tracking-[0.08em]" style={{ color: "var(--app-ink-2)" }}>
            <TownEmblem slug={m.slug} size={18} style={{ color: "var(--app-cool-text)" }} />
            <span>{m.type === "city" ? "City" : m.type === "town" ? "Town" : m.type === "village" ? "Village" : "Community"} · Frederick County</span>
          </p>
          <h1 className="break-words text-[2rem] font-extrabold leading-[1.08] tracking-[-0.025em] sm:text-[2.5rem]" style={{ color: "var(--app-ink)" }}>
            {m.name}
          </h1>
          <p className="max-w-[60ch] text-[0.9375rem] leading-relaxed" style={{ color: "var(--app-ink-2)" }}>
            {m.hero_blurb}
          </p>
        </div>
        {townPhoto ? (
          <figure className="min-w-0 space-y-1.5">
            <div className="relative h-40 w-full overflow-hidden rounded-[var(--app-radius-md)] sm:h-48 lg:h-56" style={{ background: "var(--app-bg-sunken)" }}>
              <Image
                src={curatedPhotoUrl(townPhoto, 1200)}
                alt={townPhoto.alt}
                fill
                priority
                sizes="(min-width: 1024px) 480px, (min-width: 768px) 48vw, 100vw"
                className="absolute inset-0 object-cover"
              />
            </div>
            <figcaption data-town-photo-credit style={{ color: "var(--app-ink-3)" }}>
              <PhotoCreditLine credit={curatedPhotoCredit(townPhoto)} />
            </figcaption>
          </figure>
        ) : <CountyLocator town={m.slug} cover={{ title: m.name, href: `/map?in=${m.slug}`, action: "Explore map" }} />}
      </header>

      {/* Town switching belongs near the town identity, not near the footer. */}
      <TownStrip activeSlug={m.slug} />

      {/* 2 — Town-scoped search bar removed (owner call): it stacked a second
          search field directly under the global header search. The link after the
          place list opens Find with this town and place type selected. */}

      {/* 4. Worth your time: the PLACES lead the page (owner call: open with
          what's actionable, not the town's history). The picks are one ruled
          list of place rows, a photo only where a real one exists, then a
          link to search places in this town. */}
      {lead ? (
        <section className="space-y-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-[1.25rem] font-bold leading-tight tracking-[-0.01em]" style={{ color: "var(--app-ink)" }}>
              Start here
            </h2>
            <span className="text-[0.875rem]" style={{ color: "var(--app-ink-2)" }}>
              in {m.name}
            </span>
          </div>

          {/* The selected pick leads the list; the next handful follow as the
              same rows. One hairline above the list and one between rows. The
              list spans the same column as the hero, so the page keeps one
              right edge on desktop. */}
          <ul
            className="border-t [&>li:last-child>*]:border-b-0!"
            style={{ borderColor: "var(--app-border)" }}
          >
            {[lead, ...grid].map((p) => (
              <li key={p.slug}>
                <PlaceCard place={p} variant="row" />
              </li>
            ))}
          </ul>

          <Link
            href={`/search?in=${encodeURIComponent(m.slug)}&kind=place`}
            className="tap-44 inline-flex items-center gap-1 text-[13px] font-semibold"
            style={{ color: "var(--app-link)" }}
          >
            Search places in {m.name}
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
          </Link>
        </section>
      ) : (
        <p className="text-[14px] leading-relaxed" style={{ color: "var(--app-ink-3)" }}>
          No places are listed for {m.name} yet. Check back later, or{" "}
          <Link href="/submit/place" className="font-semibold underline-offset-2 hover:underline" style={{ color: "var(--app-link)" }}>
            submit a place you love
          </Link>
          .
        </p>
      )}

      {nearbyPlaces.length > 0 && (
        <section className="space-y-3" aria-label={`Nearby ${m.name}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="text-[1.125rem] font-bold leading-tight tracking-[-0.01em]" style={{ color: "var(--app-ink)" }}>
              Nearby within 10 minutes
            </h2>
            <span className="text-[0.8125rem]" style={{ color: "var(--app-ink-2)" }}>
              Neighboring towns around {m.name}
            </span>
          </div>
          <ul
            className="border-t [&>li:last-child>*]:border-b-0!"
            style={{ borderColor: "var(--app-border)" }}
          >
            {nearbyPlaces.map(({ item }) => (
              <li key={item.slug}>
                <PlaceCard place={item} variant="row" hoursInMeta />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Cliff notes: the verified almanac (one-liner + FAQ + fun facts +
          local insight): what the town IS, set BELOW the place reel now so
          the visual answer leads and the history is here for the curious. */}
      <TownAlmanac slug={m.slug} townName={m.name} />

      {/* "{Town} from above" — the nearest geotagged drone shot. Only towns
          the aerial archive covers render this; everywhere else self-hides. */}
      <AerialBeat lat={m.centroid.lat} lng={m.centroid.lng} label={m.name} maxMeters={1500} />

      {/* Upcoming — "what's happening." Kept tight (max 3); empty state
          surfaces the submit door + a nearby fallback. */}
      {(upcomingEvents.length > 0 || BY_TOWN_ENABLED) && (
        <section className="space-y-2.5">
          {/* The row wraps: with enlarged text the heading and the link cannot
              share a 320px line, and an unwrapped row pushed the link off screen. */}
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="min-w-0 text-[1.25rem] font-bold leading-tight tracking-[-0.01em]" style={{ color: "var(--app-ink)" }}>
              Upcoming in {m.name}
            </h2>
            <Link
              href={BY_TOWN_ENABLED ? `/events?in=${m.slug}` : "/events?in=county"}
              className="tap-44 inline-flex items-center text-[13px] font-semibold"
              style={{ color: "var(--app-link)" }}
            >
              {BY_TOWN_ENABLED ? `All events in ${m.name}` : "Countywide events"} <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} />
            </Link>
          </div>
          {degraded && upcomingEvents.length > 0 && (
            <p className="text-[13px]" style={{ color: "var(--app-ink-2)" }}>Some event listings may be missing.</p>
          )}
          {upcomingEvents.length > 0 ? (
            // One column of ruled rows, as wide as the hero above. Each row
            // draws its own hairline, so the list needs no gap between rows.
            <ul>
              {upcomingEvents.map((e) => (
                <li key={`${e.slug}-${e.starts_at}`}><EventCard event={e} /></li>
              ))}
            </ul>
          ) : (
            <div className="space-y-2">
              <p className="text-[0.9375rem] leading-relaxed" style={{ color: "var(--app-ink-2)" }}>
                {degraded ? `We couldn’t confirm the current event listings for ${m.name}.` : `Our upcoming calendar has no listings in ${m.name}.`}{" "}
                <Link
                  href={`/submit/event?m=${m.slug}`}
                  className="font-semibold underline underline-offset-2"
                  style={{ color: "var(--app-link)" }}
                >
                  Submit an event for {m.name}
                </Link>
                .
              </p>
              {nearby && (
                <p className="text-[13px]" style={{ color: "var(--app-ink-3)" }}>
                  Nearby:{" "}
                  <Link
                    href={`/events/${nearby.slug}`}
                    className="font-semibold underline-offset-2 hover:underline"
                    style={{ color: "var(--app-ink-2)" }}
                  >
                    {nearby.title} <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} />
                  </Link>
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* 7 — Living here. CivicCard + TownLinks merged into ONE demoted
          block low on the page, with an IconStamp squircle and one heading.
          Self-hides when the town has neither civic data nor a verified site. */}
      <LivingHere slug={m.slug} townName={m.name} civic={civic} />

      {/* 8 — Footer card — the visitor's "where do I sleep?" answer. */}
      <StayDeepLinks townName={m.name} townSlug={m.slug} compact />
    </div>
  );
}
