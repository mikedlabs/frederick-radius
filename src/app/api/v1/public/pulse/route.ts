import { NextResponse, type NextRequest } from "next/server";
import { clientPlaces } from "@/lib/loaders/places-client";
import {
  computeFrederickGoldenHour,
  fetchNwsFrederickAlerts,
  fetchUsgsFrederickGauges,
  getMunicipalRadarNotices,
} from "@/lib/civic/municipalRadar";
import { isOpenNow } from "@/lib/hours";
import { placeOpenStatus } from "@/lib/hours-availability";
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

  const [nws, gauges] = await Promise.all([
    fetchNwsFrederickAlerts(),
    fetchUsgsFrederickGauges(),
  ]);
  const now = new Date();
  const goldenHour = computeFrederickGoldenHour(now);
  const temporal = resolveTemporalWindow(now, {
    hasRainOrSnowAlert: nws.hasRainOrSnowAlert,
    hasWindAdvisory: nws.hasWindAdvisory,
    conditionSummary: nws.headline ?? undefined,
  });

  const openByTown: Record<string, number> = {};
  const knownByTown: Record<string, number> = {};
  for (const place of clientPlaces(now)) {
    const status = placeOpenStatus(place, now);
    if (status.state === "unknown" || status.state === "unverified") continue;
    knownByTown[place.municipality] = (knownByTown[place.municipality] ?? 0) + 1;
    if (isOpenNow(status)) {
      openByTown[place.municipality] = (openByTown[place.municipality] ?? 0) + 1;
    }
  }

  const municipalities = incorporatedMunicipalities().map((town) => ({
    slug: town.slug,
    name: town.name,
    type: town.type,
    centroid: town.centroid,
    openVenuesRightNow: openByTown[town.slug] ?? 0,
    venuesWithConfirmedStatus: knownByTown[town.slug] ?? 0,
  }));

  return NextResponse.json(
    {
      ok: true,
      service: "Frederick Radius",
      version: "2.0",
      generatedAt: now.toISOString(),
      countBasis: "Only venues with current verified hours are counted. Zero confirmed openings does not imply every venue is closed.",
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
        "Cache-Control": "no-store",
        "X-RateLimit-Remaining": String(limitDecision.remaining),
      },
    },
  );
}
