import { z } from "zod";
import { FREDERICK_CENTER, type LngLat } from "@/lib/geo";
import { getFrederickWaterSites, type WaterSite } from "@/lib/integrations/usgsWater";
import { sunTimes } from "@/lib/sun";

export interface MunicipalRadarNotice {
  id: string;
  municipality: string;
  municipalityName: string;
  category: "planning" | "streetscape" | "parks" | "transit";
  headline: string;
  twoSentenceSummary: string;
  coords: LngLat;
  sourceLabel: string;
  sourceUrl: string;
  updatedAt: string;
}

export interface StreamGaugeTelemetry {
  siteCode: string;
  name: string;
  gageHeightFt: number | null;
  dischargeCfs: number | null;
  status: "normal" | "elevated" | "unavailable";
  observedAt: string | null;
}

export interface GoldenHourTelemetry {
  phase: "daylight" | "golden_hour" | "twilight" | "night";
  sunsetLabel: string;
  minutesToSunset: number | null;
  badge: string;
}

/**
 * Geo-Pinned Municipal Radar: verified 2-sentence plain-English summaries of
 * Frederick County & municipal planning, streetscape, transit, and park notices.
 * Zero bureaucratic jargon and zero em dashes.
 */
export const MUNICIPAL_RADAR_NOTICES: ReadonlyArray<MunicipalRadarNotice> = [
  {
    id: "radar-frederick-east-street-rails",
    municipality: "frederick",
    municipalityName: "Frederick City",
    category: "streetscape",
    headline: "East Street Rails with Trails Phase 2",
    twoSentenceSummary:
      "Protected shared-use path construction continues along North East Street connecting Carroll Creek toward Monocacy Boulevard. Expect brief daytime shoulder shifts near East Patrick and East Church intersections.",
    coords: { lng: -77.4052, lat: 39.4162 },
    sourceLabel: "City of Frederick Engineering",
    sourceUrl: "https://www.cityoffrederickmd.gov",
    updatedAt: "2026-11-29T12:00:00.000Z",
  },
  {
    id: "radar-downtown-holiday-parking",
    municipality: "frederick",
    municipalityName: "Frederick City",
    category: "transit",
    headline: "Downtown Weekend Holiday Garage Access",
    twoSentenceSummary:
      "All five City of Frederick public parking garages offer free weekend holiday parking from Saturday morning through Sunday morning between Thanksgiving and New Year's Day. Carroll Creek and Church Street decks sit within a five-minute walk of Market Street.",
    coords: { lng: -77.4092, lat: 39.4139 },
    sourceLabel: "City of Frederick Parking",
    sourceUrl: "https://www.cityoffrederickmd.gov/219/Parking",
    updatedAt: "2026-11-29T12:00:00.000Z",
  },
  {
    id: "radar-brunswick-potomac-crossing",
    municipality: "brunswick",
    municipalityName: "Brunswick",
    category: "transit",
    headline: "Brunswick MARC & Towpath Trailhead Access",
    twoSentenceSummary:
      "Weekday MARC Brunswick Line commuter trains board from the downtown station steps from the C&O Canal Towpath trailhead. Station surface lots remain open for trail visitors on weekends.",
    coords: { lng: -77.6269, lat: 39.3122 },
    sourceLabel: "MDOT MTA & City of Brunswick",
    sourceUrl: "https://www.mta.maryland.gov/schedule/marc-brunswick",
    updatedAt: "2026-11-29T12:00:00.000Z",
  },
  {
    id: "radar-thurmont-catoctin-loop",
    municipality: "thurmont",
    municipalityName: "Thurmont",
    category: "parks",
    headline: "Catoctin Park Loop Winter Schedule",
    twoSentenceSummary:
      "NPS Catoctin Mountain Park scenic overlooks including Chimney Rock and Hog Rock remain open from dawn until dusk along MD 77 west of Thurmont. Check high-elevation park road gates during freezing rain or snow advisories.",
    coords: { lng: -77.4628, lat: 39.6334 },
    sourceLabel: "NPS Catoctin Mountain Park",
    sourceUrl: "https://www.nps.gov/cato",
    updatedAt: "2026-11-29T12:00:00.000Z",
  },
  {
    id: "radar-middletown-main-street",
    municipality: "middletown",
    municipalityName: "Middletown",
    category: "planning",
    headline: "US 40A Main Street Pedestrian Crossings",
    twoSentenceSummary:
      "High-visibility crosswalk and curb-bulb upgrades are active along West Main Street in the Middletown historic core. Sidewalk access to local cafes and shops remains open throughout the corridor.",
    coords: { lng: -77.5447, lat: 39.4434 },
    sourceLabel: "Town of Middletown Planning",
    sourceUrl: "https://www.middletown.md.us",
    updatedAt: "2026-11-29T12:00:00.000Z",
  },
  {
    id: "radar-walkersville-heritage-park",
    municipality: "walkersville",
    municipalityName: "Walkersville",
    category: "parks",
    headline: "Walkersville Heritage Farm Park Trails",
    twoSentenceSummary:
      "Paved perimeter walking loops and natural meadow trails at Walkersville Heritage Farm Park are open daily from sunrise to sunset. Trailhead parking is available off Devilbiss Bridge Road.",
    coords: { lng: -77.3625, lat: 39.4892 },
    sourceLabel: "Town of Walkersville Parks",
    sourceUrl: "https://www.walkersvillemd.gov",
    updatedAt: "2026-11-29T12:00:00.000Z",
  },
];

export function getMunicipalRadarNotices(municipalitySlug?: string | null): MunicipalRadarNotice[] {
  if (!municipalitySlug) return [...MUNICIPAL_RADAR_NOTICES];
  const exact = MUNICIPAL_RADAR_NOTICES.filter((n) => n.municipality === municipalitySlug);
  return exact.length > 0 ? exact : MUNICIPAL_RADAR_NOTICES.slice(0, 3);
}

const EASTERN_TIME_LABEL_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/**
 * Computes astronomical sunset & Golden Hour countdown for Frederick County
 * using the shared NOAA solar calculator (`src/lib/sun.ts`) so `/map` and
 * `/today` always agree to the exact minute in Eastern time.
 */
export function computeFrederickGoldenHour(now: Date = new Date()): GoldenHourTelemetry {
  const { sunrise, sunset, dusk } = sunTimes(now, FREDERICK_CENTER.lat, FREDERICK_CENTER.lng);
  if (!sunset) {
    return {
      phase: "night",
      sunsetLabel: "Unavailable",
      minutesToSunset: null,
      badge: "After sunset",
    };
  }

  const sunsetLabel = EASTERN_TIME_LABEL_FMT.format(sunset);
  const nowMs = now.getTime();
  const delta = Math.round((sunset.getTime() - nowMs) / 60_000);
  const sunriseMs = sunrise ? sunrise.getTime() : sunset.getTime() - 10 * 3_600_000;
  const duskMs = dusk ? dusk.getTime() : sunset.getTime() + 30 * 60_000;

  if (delta > 60 && nowMs >= sunriseMs) {
    return {
      phase: "daylight",
      sunsetLabel,
      minutesToSunset: delta,
      badge: `Sunset ${sunsetLabel}`,
    };
  }
  if (delta > 0 && delta <= 60) {
    return {
      phase: "golden_hour",
      sunsetLabel,
      minutesToSunset: delta,
      badge: `Golden Hr · ${delta}m`,
    };
  }
  if (delta <= 0 && nowMs <= duskMs) {
    return {
      phase: "twilight",
      sunsetLabel,
      minutesToSunset: 0,
      badge: `Dusk · Set ${sunsetLabel}`,
    };
  }
  return {
    phase: "night",
    sunsetLabel,
    minutesToSunset: null,
    badge: "After sunset",
  };
}

// Strict Zod schema for NWS external responses
const NwsAlertsResponseSchema = z.object({
  features: z
    .array(
      z.object({
        properties: z.object({
          event: z.string(),
          severity: z.string().optional(),
          headline: z.string().nullable().optional(),
        }),
      }),
    )
    .default([]),
});

export async function fetchNwsFrederickAlerts(): Promise<{
  activeCount: number;
  headline: string | null;
  hasRainOrSnowAlert: boolean;
  hasWindAdvisory: boolean;
}> {
  try {
    const res = await fetch("https://api.weather.gov/alerts/active?zone=MDZ004", {
      headers: {
        Accept: "application/geo+json",
        "User-Agent": "FrederickRadius/2.0 (https://frederickradius.app)",
      },
      signal: AbortSignal.timeout(4_500),
      next: { revalidate: 300 },
    });
    if (!res.ok) {
      return { activeCount: 0, headline: null, hasRainOrSnowAlert: false, hasWindAdvisory: false };
    }
    const parsed = NwsAlertsResponseSchema.safeParse(await res.json());
    if (!parsed.success || parsed.data.features.length === 0) {
      return { activeCount: 0, headline: null, hasRainOrSnowAlert: false, hasWindAdvisory: false };
    }
    const events = parsed.data.features.map((f) => f.properties.event);
    const joined = events.join(" ").toLowerCase();
    return {
      activeCount: events.length,
      headline: parsed.data.features[0]?.properties.headline ?? events[0] ?? null,
      hasRainOrSnowAlert: /(rain|flood|snow|winter|ice|storm|shower)/.test(joined),
      hasWindAdvisory: /(wind|gale)/.test(joined),
    };
  } catch {
    return { activeCount: 0, headline: null, hasRainOrSnowAlert: false, hasWindAdvisory: false };
  }
}

const PRIMARY_FREDERICK_GAUGES: ReadonlyArray<{
  siteCode: string;
  label: string;
  elevatedFt: number;
}> = [
  { siteCode: "01643000", label: "Monocacy River at Jug Bridge", elevatedFt: 11 },
  { siteCode: "01637500", label: "Catoctin Creek near Middletown", elevatedFt: 6 },
];

function gaugeTelemetryFromWaterSite(
  site: WaterSite,
  label: string,
  elevatedFt: number,
): StreamGaugeTelemetry {
  const height =
    typeof site.gageHeightFt === "number" && Number.isFinite(site.gageHeightFt)
      ? Number(site.gageHeightFt.toFixed(2))
      : null;
  const flow =
    typeof site.streamflowCfs === "number" && Number.isFinite(site.streamflowCfs)
      ? Math.round(site.streamflowCfs)
      : null;
  const threshold = site.floodStages?.action ?? elevatedFt;
  const status: StreamGaugeTelemetry["status"] =
    height === null && flow === null
      ? "unavailable"
      : height !== null && height >= threshold
        ? "elevated"
        : "normal";
  return {
    siteCode: site.id,
    name: label,
    gageHeightFt: height,
    dischargeCfs: flow,
    status,
    observedAt: site.observedAt ?? null,
  };
}

export async function fetchUsgsFrederickGauges(): Promise<StreamGaugeTelemetry[]> {
  const fallback: StreamGaugeTelemetry[] = PRIMARY_FREDERICK_GAUGES.map((spec) => ({
    siteCode: spec.siteCode,
    name: spec.label,
    gageHeightFt: null,
    dischargeCfs: null,
    status: "unavailable",
    observedAt: null,
  }));

  try {
    const sites = await getFrederickWaterSites();
    if (sites.length === 0) return fallback;
    const byId = new Map(sites.map((site) => [site.id, site]));
    return PRIMARY_FREDERICK_GAUGES.map((spec) => {
      const site = byId.get(spec.siteCode);
      if (!site) {
        return {
          siteCode: spec.siteCode,
          name: spec.label,
          gageHeightFt: null,
          dischargeCfs: null,
          status: "unavailable",
          observedAt: null,
        };
      }
      return gaugeTelemetryFromWaterSite(site, spec.label, spec.elevatedFt);
    });
  } catch {
    return fallback;
  }
}
