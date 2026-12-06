import {
  isCityGarage,
  PARKING_GARAGES,
  type ParkingGarage,
} from "@/data/parking-garages";
import { haversineMeters, WALKING_MPS, type LngLat } from "@/lib/geo";
import { GARAGE_NEAR_METERS } from "@/lib/parking-forecast";

/** Urban street-grid factor so straight-line garage distance reflects real block walking. */
const DOWNTOWN_WALK_GRID_FACTOR = 1.2;

export type GarageWalkOption = {
  slug: string;
  name: string;
  address: string;
  walkMinutes: number;
  meters: number;
};

export type DowntownGarageWalk = {
  primary: GarageWalkOption;
  backup: GarageWalkOption | null;
};

/**
 * Deterministic walking time from the nearest City of Frederick public garage
 * for any non-garage place inside downtown Frederick's garage radius. Returns
 * null outside downtown, for garages themselves, or when coordinates are missing.
 */
export function nearestDowntownGarageWalk(
  place: {
    slug: string;
    category?: string;
    geom?: LngLat | null;
  },
  garages: readonly ParkingGarage[] = PARKING_GARAGES,
): DowntownGarageWalk | null {
  if (!place.geom) return null;
  if (place.category === "parking" || isCityGarage(place.slug)) return null;

  const ranked: GarageWalkOption[] = [];
  for (const garage of garages) {
    if (!garage.geom) continue;
    const straightMeters = haversineMeters(place.geom, garage.geom);
    if (!Number.isFinite(straightMeters)) continue;
    const walkMeters = straightMeters * DOWNTOWN_WALK_GRID_FACTOR;
    const walkMinutes = Math.max(1, Math.round(walkMeters / WALKING_MPS / 60));
    ranked.push({
      slug: garage.slug,
      name: garage.name,
      address: garage.address,
      walkMinutes,
      meters: Math.round(straightMeters),
    });
  }

  ranked.sort((a, b) => a.meters - b.meters);
  const primary = ranked[0];
  if (!primary || primary.meters > GARAGE_NEAR_METERS) return null;

  const candidateBackup = ranked[1] ?? null;
  const backup =
    candidateBackup && candidateBackup.meters <= GARAGE_NEAR_METERS * 1.5
      ? candidateBackup
      : null;

  return { primary, backup };
}
