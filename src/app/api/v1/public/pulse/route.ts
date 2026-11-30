import { NextResponse, type NextRequest } from "next/server";
import { clientPlaces } from "@/lib/loaders/places-client";
import {
  computeFrederickGoldenHour,
  fetchNwsFrederickAlerts,
  fetchUsgsFrederickGauges,
  getMunicipalRadarNotices,
} from "@/lib/civic/municipalRadar";
import { getOpenStatus, isOpenNow } from "@/lib/hours";
import { resolveTemporalWindow } from "@/lib/now/temporalNowEngine";
import {
  checkSlidingWindowRateLimit,
  rateLimitExceededResponse,
} from "@/lib/security/apiShield";
import { incorporatedMunicipalities } from "@/lib/spatial/semanticZoomLayers";

export async function GET(request: NextRequest) {
  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:v1:public:pulse",
    limit: 60,
    windowMs: 60_000,
  });
  if (!limitDecision.allowed) return rateLimitExceededResponse(limitDecision);

  const now = new Date();
  const [nws, gauges] = await Promise.all([
    fetchNwsFrederickAlerts(),
    fetchUsgsFrederickGauges(),
  ]);
  const goldenHour = computeFrederickGoldenHour(now);
  const temporal = resolveTemporalWindow(now, {
    hasRainOrSnowAlert: nws.hasRainOrSnowAlert,
    hasWindAdvisory: nws.hasWindAdvisory,
    conditionSummary: nws.headline ?? undefined,
  });

  const openByTown: Record<string, number> = {};
  for (const place of clientPlaces(now)) {
    if (
      place.hours &&
      isOpenNow(getOpenStatus(place.hours, { verified: place.hours_verified ?? false }, now))
    ) {
      openByTown[place.municipality] = (openByTown[place.municipality] ?? 0) + 1;
    }
  }

  const municipalities = incorporatedMunicipalities().map((town) => ({
    slug: town.slug,
    name: town.name,
    type: town.type,
    centroid: town.centroid,
    openVenuesRightNow: openByTown[town.slug] ?? 0,
  }));

  return NextResponse.json(
    {
      ok: true,
      service: "Frederick Radius",
      version: "2.0",
      generatedAt: now.toISOString(),
      temporalWindow: temporal.key,
      goldenHour,
      weatherAlerts: nws,
      streamGauges: gauges,
      municipalRadar: getMunicipalRadarNotices(null),
      municipalities,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, s-maxage=180, stale-while-revalidate=600",
        "X-RateLimit-Remaining": String(limitDecision.remaining),
      },
    },
  );
}
