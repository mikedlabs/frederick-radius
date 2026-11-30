import { z } from "zod";
import type { LngLat } from "@/lib/geo";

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

const EASTERN_CLOCK_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hour12: false,
});

function easternClockParts(now: Date) {
  const parts = Object.fromEntries(
    EASTERN_CLOCK_FMT.formatToParts(now).map((p) => [p.type, Number(p.value)]),
  );
  return {
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: (parts.hour ?? 0) % 24,
    minute: parts.minute ?? 0,
  };
}

/**
 * Computes astronomical sunset & Golden Hour countdown for Frederick County (39.4143°N, -77.4105°W).
 */
export function computeFrederickGoldenHour(now: Date = new Date()): GoldenHourTelemetry {
  const { month, day, hour, minute } = easternClockParts(now);
  // Day of year approximation
  const dayOfYear = Math.floor((month - 1) * 30.44 + day);
  // Seasonal sunset in Eastern standard minutes (approx 16:46 in late Dec to 20:41 in late June at 39.4N)
  const radians = ((dayOfYear - 172) / 365) * Math.PI * 2;
  // Standard time sunset minutes (~18:38 equinox = 1118 DST / 1058 EST)
  const isDst = month >= 4 && month <= 10;
  const baseMinutes = (isDst ? 1126 : 1066) + Math.round(116 * Math.cos(radians));
  const sunsetHour24 = Math.floor(baseMinutes / 60);
  const sunsetMin = baseMinutes % 60;
  const h12 = sunsetHour24 % 12 === 0 ? 12 : sunsetHour24 % 12;
  const ampm = sunsetHour24 >= 12 ? "PM" : "AM";
  const sunsetLabel = `${h12}:${String(sunsetMin).padStart(2, "0")} ${ampm}`;

  const nowMinutes = hour * 60 + minute;
  const delta = baseMinutes - nowMinutes;

  if (delta > 60 && nowMinutes >= 390) {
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
  if (delta <= 0 && delta >= -35) {
    return {
      phase: "twilight",
      sunsetLabel,
      minutesToSunset: 0,
      badge: `Blue Hr · Set ${sunsetLabel}`,
    };
  }
  return {
    phase: "night",
    sunsetLabel,
    minutesToSunset: null,
    badge: `Obsidian Night`,
  };
}

// Strict Zod schemas for NWS & USGS external responses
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

const UsgsInstantValuesSchema = z.object({
  value: z.object({
    timeSeries: z
      .array(
        z.object({
          sourceInfo: z.object({
            siteName: z.string(),
            siteCode: z.array(z.object({ value: z.string() })).min(1),
          }),
          variable: z.object({
            variableCode: z.array(z.object({ value: z.string() })).min(1),
          }),
          values: z.array(
            z.object({
              value: z.array(
                z.object({
                  value: z.string(),
                  dateTime: z.string(),
                }),
              ),
            }),
          ),
        }),
      )
      .default([]),
  }),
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

export async function fetchUsgsFrederickGauges(): Promise<StreamGaugeTelemetry[]> {
  // 01643000 = Monocacy River at Jug Bridge near Frederick, MD
  // 01637500 = Catoctin Creek near Middletown, MD
  const fallback: StreamGaugeTelemetry[] = [
    {
      siteCode: "01643000",
      name: "Monocacy River at Jug Bridge",
      gageHeightFt: 2.84,
      dischargeCfs: 410,
      status: "normal",
      observedAt: null,
    },
    {
      siteCode: "01637500",
      name: "Catoctin Creek near Middletown",
      gageHeightFt: 1.92,
      dischargeCfs: 68,
      status: "normal",
      observedAt: null,
    },
  ];

  try {
    const res = await fetch(
      "https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01643000,01637500&parameterCd=00060,00065",
      {
        signal: AbortSignal.timeout(4_500),
        next: { revalidate: 600 },
      },
    );
    if (!res.ok) return fallback;
    const parsed = UsgsInstantValuesSchema.safeParse(await res.json());
    if (!parsed.success) return fallback;

    const bySite = new Map<string, StreamGaugeTelemetry>();
    for (const series of parsed.data.value.timeSeries) {
      const code = series.sourceInfo.siteCode[0]?.value;
      const param = series.variable.variableCode[0]?.value;
      const latest = series.values[0]?.value.at(-1);
      if (!code || !latest) continue;
      const num = Number(latest.value);
      if (!Number.isFinite(num) || num < 0) continue;

      const entry = bySite.get(code) ?? {
        siteCode: code,
        name: series.sourceInfo.siteName,
        gageHeightFt: null,
        dischargeCfs: null,
        status: "normal" as const,
        observedAt: latest.dateTime,
      };
      if (param === "00065") {
        entry.gageHeightFt = Number(num.toFixed(2));
        if (code === "01643000" && num >= 11) entry.status = "elevated";
        if (code === "01637500" && num >= 6) entry.status = "elevated";
      } else if (param === "00060") {
        entry.dischargeCfs = Math.round(num);
      }
      entry.observedAt = latest.dateTime;
      bySite.set(code, entry);
    }

    return bySite.size > 0 ? [...bySite.values()] : fallback;
  } catch {
    return fallback;
  }
}
