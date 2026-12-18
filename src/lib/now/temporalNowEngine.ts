import type { Hours } from "@/data/places";
import { isOpenNow, type OpenStatus } from "@/lib/hours";
import { currentPlaceHours } from "@/lib/hours-availability";
import { mayAssertCompactHours } from "@/lib/hours-freshness";
import { easternParts } from "@/lib/tz";

type TemporalWindowKey = "morning" | "midday" | "evening";

interface WeatherContextSignal {
  hasRainOrSnowAlert?: boolean;
  hasWindAdvisory?: boolean;
  precipProbabilityPct?: number;
  conditionSummary?: string;
}

export interface TemporalWindowDescriptor {
  key: TemporalWindowKey;
  headline: string;
  subline: string;
  weatherIndoorElevated: boolean;
  weatherNote: string | null;
  priorityCategories: ReadonlyArray<string>;
}

interface TemporalPlaceCandidate {
  slug: string;
  name: string;
  category: string;
  subcategory?: string;
  subcategories?: string[];
  municipality: string;
  hours?: Hours;
  hours_verified?: boolean;
  hours_updated_at?: string;
  hoursExpires?: string;
  open_status?: OpenStatus;
  openStatusState?: "open" | "closing-soon" | "closed" | "unknown" | "unverified";
  is_verified?: boolean;
  feature_score?: number;
  hasCuratedPhoto?: boolean;
  tags?: string[];
  distanceMeters?: number;
}

export interface RankedTemporalPlace extends TemporalPlaceCandidate {
  openRightNow: boolean;
  closesInMinutes: number | null;
  closingBadge: string | null;
  temporalScore: number;
  indoorFriendly: boolean;
}

const OUTDOOR_EXPOSED_CATEGORIES = new Set([
  "park",
  "trail",
  "nature",
  "playground",
  "garden",
  "water_access",
]);

const INDOOR_SHELTER_CATEGORIES = new Set([
  "coffee",
  "cafe",
  "bakery",
  "restaurant",
  "brewery",
  "winery",
  "bar",
  "museum",
  "gallery",
  "arts",
  "theater",
  "library",
  "shop",
]);

export function resolveTemporalWindow(
  now: Date = new Date(),
  weather: WeatherContextSignal = {},
): TemporalWindowDescriptor {
  const { hour } = easternParts(now);
  const inclement = Boolean(
    weather.hasRainOrSnowAlert ||
      weather.hasWindAdvisory ||
      (weather.precipProbabilityPct ?? 0) >= 60,
  );

  const weatherNote = inclement
    ? weather.conditionSummary
      ? `${weather.conditionSummary}. Indoor venues are elevated first.`
      : "Active weather advisory. Indoor venues are elevated first."
    : null;

  if (hour >= 6 && hour < 11) {
    return {
      key: "morning",
      headline: "Morning Radius",
      subline: inclement
        ? "Open roasters, warm bakeries, and commuter status across the county."
        : "Open coffee roasters, bakeries, commuter rail, and trail conditions.",
      weatherIndoorElevated: inclement,
      weatherNote,
      priorityCategories: inclement
        ? ["coffee", "cafe", "bakery", "library", "museum", "restaurant"]
        : ["coffee", "cafe", "bakery", "farmers-market", "park", "trail"],
    };
  }

  if (hour >= 11 && hour < 16) {
    return {
      key: "midday",
      headline: "Midday Radius",
      subline: inclement
        ? "Lunch tables, galleries, museums, and indoor family stops."
        : "Lunch spots, downtown galleries, county parks, and afternoon happenings.",
      weatherIndoorElevated: inclement,
      weatherNote,
      priorityCategories: inclement
        ? ["restaurant", "cafe", "gallery", "museum", "arts", "shop", "brewery"]
        : ["restaurant", "cafe", "park", "gallery", "museum", "shop", "brewery"],
    };
  }

  return {
    key: "evening",
    headline: "Evening Radius",
    subline: "Live music tonight, late kitchens, closing countdowns, and garage walk times.",
    weatherIndoorElevated: inclement,
    weatherNote,
    priorityCategories: [
      "restaurant",
      "brewery",
      "bar",
      "music",
      "theater",
      "arts",
      "winery",
      "ice-cream",
    ],
  };
}

function parseClockToMinutes(clock: string | undefined): number | null {
  if (!clock) return null;
  const match = clock.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

const EASTERN_MINUTE_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  minute: "numeric",
});

function computeClosesInMinutes(status: OpenStatus, now: Date): number | null {
  if (status.state !== "open" && status.state !== "closing-soon") return null;
  if (status.state === "open" && status.allDay) return null;
  if (!("closesAt" in status) || !status.closesAt) return null;

  const closesMins = parseClockToMinutes(status.closesAt);
  if (closesMins === null) return null;

  const { hour } = easternParts(now);
  const minute = Number(EASTERN_MINUTE_FMT.format(now)) || 0;
  const nowMins = hour * 60 + minute;
  let delta = closesMins - nowMins;
  if (delta <= 0) delta += 24 * 60;
  return delta <= 180 ? delta : null;
}

/**
 * Ranks venues for the active temporal window, elevating indoor destinations
 * during inclement NWS weather and attaching `"Closes in Xm"` monospace badges.
 */
export function sequencePlacesForNow(
  places: ReadonlyArray<TemporalPlaceCandidate>,
  options: {
    now?: Date;
    weather?: WeatherContextSignal;
    openRightNowOnly?: boolean;
    limit?: number;
  } = {},
): {
  window: TemporalWindowDescriptor;
  items: RankedTemporalPlace[];
} {
  const now = options.now ?? new Date();
  const windowDesc = resolveTemporalWindow(now, options.weather);
  const ranked: RankedTemporalPlace[] = [];

  for (const place of places) {
    // A state string alone cannot restore a cached opening. Compact pins
    // carry the actual closing time and the producer's earlier cutoff.
    const schedule = !place.hours && place.open_status && mayAssertCompactHours(place, now)
      ? { hours: undefined, hours_verified: true, open_status: place.open_status }
      : currentPlaceHours(place, now);
    const openRightNow = isOpenNow(schedule.open_status);
    if (options.openRightNowOnly && !openRightNow) continue;

    const catLower = `${place.category} ${place.subcategory ?? ""} ${(place.subcategories ?? []).join(" ")}`.toLowerCase();
    const isOutdoor = [...OUTDOOR_EXPOSED_CATEGORIES].some((c) => catLower.includes(c));
    const indoorFriendly =
      !isOutdoor && [...INDOOR_SHELTER_CATEGORIES].some((c) => catLower.includes(c));

    const priorityIdx = windowDesc.priorityCategories.findIndex((p) => catLower.includes(p));
    let score = priorityIdx !== -1 ? 1.0 - priorityIdx * 0.09 : 0.25;
    if (openRightNow) score += 0.65;
    if (place.hasCuratedPhoto) score += 0.3;
    if (place.is_verified) score += 0.22;
    if (typeof place.feature_score === "number" && place.feature_score > 0) {
      score += Math.min(0.25, place.feature_score * 0.05);
    }

    if (windowDesc.weatherIndoorElevated) {
      if (indoorFriendly) score += 0.35;
      if (isOutdoor) score -= 0.45;
    }

    if (typeof place.distanceMeters === "number") {
      score += Math.max(0, 0.25 * (1 - place.distanceMeters / 16_000));
    }

    const closesInMinutes = openRightNow ? computeClosesInMinutes(schedule.open_status, now) : null;
    const closingBadge =
      closesInMinutes !== null && closesInMinutes <= 120
        ? `Closes in ${closesInMinutes}m`
        : null;

    ranked.push({
      ...place,
      hours: schedule.hours,
      hours_verified: schedule.hours_verified,
      open_status: schedule.open_status,
      openStatusState: schedule.open_status.state,
      openRightNow,
      closesInMinutes,
      closingBadge,
      temporalScore: Number(score.toFixed(4)),
      indoorFriendly,
    });
  }

  ranked.sort(
    (a, b) =>
      b.temporalScore - a.temporalScore ||
      (a.distanceMeters ?? 99_999) - (b.distanceMeters ?? 99_999) ||
      a.name.localeCompare(b.name),
  );

  return {
    window: windowDesc,
    items: ranked.slice(0, options.limit ?? 24),
  };
}
