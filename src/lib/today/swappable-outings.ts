import { CATEGORY_BY_SLUG } from "@/data/categories";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { TOWN_OUTINGS, type TownOuting } from "@/data/town-outings";
import { categoryFamilyIdForSlug, type CategoryFamilyId } from "@/lib/category-visuals";
import { getTownPhoto } from "@/lib/integrations/wikimedia";
import { clientPlaceBySlug, clientPlaces } from "@/lib/loaders/places-client";
import { seasonalDowntownHero } from "@/lib/today/local-outing-guides";

export type OutingStopOption = {
  slug: string;
  name: string;
  category: string;
  categoryLabel: string;
  family: CategoryFamilyId;
  municipality: string;
  townName: string;
  openNow: boolean;
};

export type SwappableOutingPreset = {
  id: string;
  municipality: string;
  townName: string;
  title: string;
  subtitle: string;
  durationLabel: string;
  guideHref?: string;
  photoSrc?: string;
  photoAlt?: string;
  photoCredit?: string;
  stops: OutingStopOption[];
};

export type SwappableOutingCatalog = {
  outings: SwappableOutingPreset[];
  /** Swap pool keyed by `${municipality}:${family}` (plus county fallback `county:${family}`) */
  alternativesByKey: Record<string, OutingStopOption[]>;
};

const MAX_ALTERNATIVES_PER_BUCKET = 6;
const CATALOG_BUCKET_MS = 5 * 60_000;
let cachedCatalog: { bucket: number; value: SwappableOutingCatalog } | null = null;

function toStopOption(slug: string, now: Date): OutingStopOption | null {
  const place = clientPlaceBySlug(slug, now);
  if (!place) return null;
  const family = categoryFamilyIdForSlug(place.category);
  const categoryLabel = CATEGORY_BY_SLUG[place.category]?.name ?? place.category;
  const townName = MUNICIPALITY_BY_SLUG[place.municipality]?.name ?? place.city;
  return {
    slug: place.slug,
    name: place.name,
    category: place.category,
    categoryLabel,
    family,
    municipality: place.municipality,
    townName,
    openNow: place.open_status?.state === "open" || place.open_status?.state === "closing-soon",
  };
}

/**
 * Server-side builder for the swappable Today outing catalog. Produces a lean
 * (~15 KB) JSON-serializable payload containing all 13 town outings plus real
 * local swap alternatives per town and category family, keeping the full 2.5 MB
 * places-client.json out of /today's client bundle.
 */
export function buildSwappableOutingCatalog(now: Date = new Date()): SwappableOutingCatalog {
  const bucket = Math.floor(now.getTime() / CATALOG_BUCKET_MS);
  if (cachedCatalog && cachedCatalog.bucket === bucket) {
    return cachedCatalog.value;
  }
  const allPlaces = clientPlaces(now);
  const downtownHero = seasonalDowntownHero(now);
  const bucketMap = new Map<string, OutingStopOption[]>();

  // Rank candidates so confirmed-open and higher-featured local places appear first
  const ranked = [...allPlaces]
    .filter((p) => p.is_operational !== "closed_permanently" && p.is_operational !== "closed_temporarily")
    .sort((a, b) => {
      const aOpen = a.open_status?.state === "open" ? 1 : 0;
      const bOpen = b.open_status?.state === "open" ? 1 : 0;
      if (bOpen !== aOpen) return bOpen - aOpen;
      const aFav = a.local_favorite ? 1 : 0;
      const bFav = b.local_favorite ? 1 : 0;
      if (bFav !== aFav) return bFav - aFav;
      return (b.feature_score ?? 0) - (a.feature_score ?? 0);
    });

  const neededKeys = new Set<string>();
  const outings: SwappableOutingPreset[] = TOWN_OUTINGS.map((outing: TownOuting) => {
    const stops = outing.stopSlugs
      .map((slug) => toStopOption(slug, now))
      .filter((item): item is OutingStopOption => item !== null);
    for (const stop of stops) {
      neededKeys.add(`${outing.municipality}:${stop.family}`);
      neededKeys.add(`county:${stop.family}`);
    }
    const townPhoto = getTownPhoto(outing.municipality);
    return {
      id: outing.id,
      municipality: outing.municipality,
      townName: MUNICIPALITY_BY_SLUG[outing.municipality]?.name ?? "Frederick",
      title: outing.title,
      subtitle: outing.subtitle,
      durationLabel: outing.durationLabel,
      guideHref: outing.guideHref,
      photoSrc:
        outing.id === "downtown-frederick-2h"
          ? downtownHero.src
          : townPhoto?.localSrc,
      photoAlt:
        outing.id === "downtown-frederick-2h"
          ? downtownHero.alt
          : townPhoto?.alt,
      photoCredit:
        outing.id === "downtown-frederick-2h"
          ? downtownHero.credit
          : townPhoto
            ? `${townPhoto.author} · ${townPhoto.license}`
            : undefined,
      stops,
    };
  });

  for (const place of ranked) {
    const family = categoryFamilyIdForSlug(place.category);
    const townKey = `${place.municipality}:${family}`;
    const countyKey = `county:${family}`;
    for (const key of [townKey, countyKey]) {
      if (!neededKeys.has(key)) continue;
      const list = bucketMap.get(key) ?? [];
      if (list.length >= MAX_ALTERNATIVES_PER_BUCKET) continue;
      if (list.some((existing) => existing.slug === place.slug)) continue;
      list.push({
        slug: place.slug,
        name: place.name,
        category: place.category,
        categoryLabel: CATEGORY_BY_SLUG[place.category]?.name ?? place.category,
        family,
        municipality: place.municipality,
        townName: MUNICIPALITY_BY_SLUG[place.municipality]?.name ?? place.city,
        openNow: place.open_status?.state === "open" || place.open_status?.state === "closing-soon",
      });
      bucketMap.set(key, list);
    }
  }

  const catalog: SwappableOutingCatalog = {
    outings,
    alternativesByKey: Object.fromEntries(bucketMap.entries()),
  };
  cachedCatalog = { bucket, value: catalog };
  return catalog;
}
