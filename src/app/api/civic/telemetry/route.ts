import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  computeFrederickGoldenHour,
  fetchNwsFrederickAlerts,
  fetchUsgsFrederickGauges,
  getMunicipalRadarNotices,
} from "@/lib/civic/municipalRadar";
import { resolveTemporalWindow } from "@/lib/now/temporalNowEngine";
import {
  checkSlidingWindowRateLimit,
  parseSearchParamsWithZod,
  rateLimitExceededResponse,
} from "@/lib/security/apiShield";

const TelemetryQuerySchema = z.object({
  town: z.string().trim().max(48).optional(),
});

export async function GET(request: NextRequest) {
  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:civic:telemetry",
    limit: 90,
    windowMs: 60_000,
  });
  if (!limitDecision.allowed) {
    return rateLimitExceededResponse(limitDecision);
  }

  const parsed = parseSearchParamsWithZod(request.nextUrl.searchParams, TelemetryQuerySchema);
  if (!parsed.ok) return parsed.response;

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
  const radar = getMunicipalRadarNotices(parsed.data.town ?? null);

  return NextResponse.json(
    {
      ok: true,
      observedAt: now.toISOString(),
      temporal,
      goldenHour,
      nws,
      gauges,
      radar,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=180, stale-while-revalidate=600",
      },
    },
  );
}
