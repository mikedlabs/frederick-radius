import { z } from "zod";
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
