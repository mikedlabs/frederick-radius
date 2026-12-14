import { z } from "zod";
import { NWS_ALERTS_FUTURE_TOLERANCE_MS, NWS_ALERTS_MAX_CHECK_AGE_MS } from "@/lib/weather-safety";
import { getFrederickWaterSites, type WaterSite } from "@/lib/integrations/usgsWater";
export {
  computeFrederickGoldenHour,
  getMunicipalRadarNotices,
  MUNICIPAL_RADAR_NOTICES,
  type GoldenHourTelemetry,
  type MunicipalRadarNotice,
} from "./municipalRadarClient";

export interface StreamGaugeTelemetry {
  siteCode: string;
  name: string;
  gageHeightFt: number | null;
  dischargeCfs: number | null;
  status: "normal" | "elevated" | "unavailable";
  observedAt: string | null;
}

// A missing features array is an unavailable feed, never a verified empty one.
const NwsAlertsResponseSchema = z.object({
  features: z.array(z.object({
    properties: z.object({
      event: z.string().trim().min(1),
      headline: z.string().nullable().optional(),
      expires: z.string().nullish(),
      ends: z.string().nullish(),
    }),
  })),
});

export type CivicWeather = {
  status: "current" | "stale" | "unavailable";
  checkedAt: string | null;
  validUntil: string | null;
  activeCount: number;
  headline: string | null;
  hasRainOrSnowAlert: boolean;
  hasWindAdvisory: boolean;
};

const unavailableWeather: CivicWeather = {
  status: "unavailable", checkedAt: null, validUntil: null,
  activeCount: 0, headline: null, hasRainOrSnowAlert: false, hasWindAdvisory: false,
};

export async function fetchNwsFrederickAlerts(): Promise<CivicWeather> {
  try {
    const res = await fetch("https://api.weather.gov/alerts/active?zone=MDZ004", {
      headers: {
        Accept: "application/geo+json",
        "User-Agent": "FrederickRadius/2.0 (https://frederickradius.app)",
      },
      signal: AbortSignal.timeout(4_500),
      next: { revalidate: 300 },
    });
    if (!res.ok) return unavailableWeather;
    const parsed = NwsAlertsResponseSchema.safeParse(await res.json());
    if (!parsed.success) return unavailableWeather;

    // Next may return a cached response. Only the upstream clock can establish
    // freshness. Never extend the lifetime when assembling a civic response.
    const checked = Date.parse(res.headers.get("date") ?? "");
    const now = Date.now();
    const alerts = parsed.data.features.map((feature) => feature.properties);
    let until = checked + NWS_ALERTS_MAX_CHECK_AGE_MS;
    for (const { expires, ends } of alerts) {
      if (expires != null) until = Math.min(until, Date.parse(expires));
      if (ends != null) until = Math.min(until, Date.parse(ends));
    }
    const current = checked <= now + NWS_ALERTS_FUTURE_TOLERANCE_MS && now < until;
    const joined = alerts.map((alert) => alert.event).join(" ").toLowerCase();
    return {
      status: current ? "current" : "stale",
      checkedAt: Number.isFinite(checked) ? new Date(checked).toISOString() : null,
      validUntil: Number.isFinite(until) ? new Date(until).toISOString() : null,
      activeCount: alerts.length,
      headline: alerts[0]?.headline?.trim() || alerts[0]?.event || null,
      hasRainOrSnowAlert: current && /(rain|flood|snow|winter|ice|storm|shower)/.test(joined),
      hasWindAdvisory: current && /(wind|gale)/.test(joined),
    };
  } catch {
    return unavailableWeather;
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
