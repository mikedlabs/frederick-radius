import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { haversineMeters, type LngLat } from "@/lib/geo";

/**
 * 10-minute rural/corridor drive envelope (~12 km straight-line, ~15 km road distance
 * at ~38 mph average rural corridor speed across Middletown Valley / Catoctin / Potomac).
 */
const TEN_MINUTE_DRIVE_CORRIDOR_METERS = 12_500;
const ROAD_WINDING_FACTOR = 1.24;
const CORRIDOR_SPEED_METERS_PER_MIN = 1_020; // ~38 mph

interface SpatiallyLocatableItem {
  slug: string;
  municipality: string;
  geom?: LngLat | null;
}

export interface ElasticCorridorResult<T extends SpatiallyLocatableItem> {
  item: T;
  inSelectedTown: boolean;
  distanceMiles: number;
  driveMinutes: number;
  corridorBadge: string | null;
}

interface ElasticFallbackEnvelope<T extends SpatiallyLocatableItem> {
  municipalitySlug: string | null;
  municipalityName: string;
  usedElasticFallback: boolean;
  bannerCopy: string | null;
  inTownCount: number;
  results: ElasticCorridorResult<T>[];
}

function estimateCorridorDrive(from: LngLat, to: LngLat): {
  distanceMiles: number;
  driveMinutes: number;
  badge: string;
} {
  const straightM = haversineMeters(from, to);
  const roadMeters = straightM * ROAD_WINDING_FACTOR;
  const distanceMiles = Number((roadMeters / 1609.344).toFixed(1));
  const driveMinutes = Math.max(2, Math.round(roadMeters / CORRIDOR_SPEED_METERS_PER_MIN));
  return {
    distanceMiles,
    driveMinutes,
    badge: `${driveMinutes} min drive · ${distanceMiles} mi`,
  };
}

/**
 * Enforces the Anti-Ghost-Town rule across all 12 incorporated municipalities:
 * if a selected smaller town (`burkittsville`, `rosemont`, `woodsboro`, `myersville`,
 * `new-market`, etc.) has `0` active items right now, automatically expands to a
 * 10-minute drive corridor and attaches explicit drive-time/distance badges.
 */
export function resolveWithElasticRadiusFallback<T extends SpatiallyLocatableItem>(
  allItems: ReadonlyArray<T>,
  municipalitySlug: string | null | undefined,
  options: { maxCorridorDriveMinutes?: number; limit?: number } = {},
): ElasticFallbackEnvelope<T> {
  const maxDriveMins = options.maxCorridorDriveMinutes ?? 12;
  const limit = options.limit ?? 24;

  if (!municipalitySlug || !MUNICIPALITY_BY_SLUG[municipalitySlug]) {
    return {
      municipalitySlug: null,
      municipalityName: "Frederick County",
      usedElasticFallback: false,
      bannerCopy: null,
      inTownCount: allItems.length,
      results: allItems.slice(0, limit).map((item) => ({
        item,
        inSelectedTown: true,
        distanceMiles: 0,
        driveMinutes: 0,
        corridorBadge: null,
      })),
    };
  }

  const town = MUNICIPALITY_BY_SLUG[municipalitySlug]!;
  const inTown = allItems.filter((item) => item.municipality === town.slug);

  if (inTown.length > 0) {
    return {
      municipalitySlug: town.slug,
      municipalityName: town.name,
      usedElasticFallback: false,
      bannerCopy: null,
      inTownCount: inTown.length,
      results: inTown.slice(0, limit).map((item) => ({
        item,
        inSelectedTown: true,
        distanceMiles: 0,
        driveMinutes: 0,
        corridorBadge: null,
      })),
    };
  }

  // Zero active items inside town limits -> expand along 10-minute drive corridor!
  const corridorCandidates: ElasticCorridorResult<T>[] = [];
  for (const item of allItems) {
    if (!item.geom) continue;
    const straightM = haversineMeters(town.centroid, item.geom);
    if (straightM > TEN_MINUTE_DRIVE_CORRIDOR_METERS * 1.35) continue;

    const drive = estimateCorridorDrive(town.centroid, item.geom);
    if (drive.driveMinutes > maxDriveMins) continue;

    const neighborName = MUNICIPALITY_BY_SLUG[item.municipality]?.name ?? item.municipality;
    corridorCandidates.push({
      item,
      inSelectedTown: false,
      distanceMiles: drive.distanceMiles,
      driveMinutes: drive.driveMinutes,
      corridorBadge: `${drive.badge} (${neighborName})`,
    });
  }

  corridorCandidates.sort(
    (a, b) => a.driveMinutes - b.driveMinutes || a.distanceMiles - b.distanceMiles,
  );

  // Guarantee non-empty county corridor fallback even if maxDriveMins was tight
  if (corridorCandidates.length === 0) {
    const nearest = allItems
      .filter((item): item is T & { geom: LngLat } => Boolean(item.geom))
      .map((item) => {
        const drive = estimateCorridorDrive(town.centroid, item.geom);
        const neighborName = MUNICIPALITY_BY_SLUG[item.municipality]?.name ?? item.municipality;
        return {
          item,
          inSelectedTown: false,
          distanceMiles: drive.distanceMiles,
          driveMinutes: drive.driveMinutes,
          corridorBadge: `${drive.badge} (${neighborName})`,
        };
      })
      .sort((a, b) => a.driveMinutes - b.driveMinutes)
      .slice(0, limit);

    return {
      municipalitySlug: town.slug,
      municipalityName: town.name,
      usedElasticFallback: true,
      bannerCopy: `Quiet inside ${town.name} limits right now. Showing nearest open spots across nearby Frederick County corridors.`,
      inTownCount: 0,
      results: nearest,
    };
  }

  return {
    municipalitySlug: town.slug,
    municipalityName: town.name,
    usedElasticFallback: true,
    bannerCopy: `Quiet inside ${town.name} right now. Showing active spots within a ${maxDriveMins}-minute drive.`,
    inTownCount: 0,
    results: corridorCandidates.slice(0, limit),
  };
}
