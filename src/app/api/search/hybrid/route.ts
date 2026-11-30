import { NextResponse, type NextRequest } from "next/server";
import {
  HybridSearchQuerySchema,
  checkSlidingWindowRateLimit,
  parseSearchParamsWithZod,
  rateLimitExceededResponse,
} from "@/lib/security/apiShield";
import { searchRadiusHybrid } from "@/lib/spatial/hybridSearch";

export async function GET(request: NextRequest) {
  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:search:hybrid",
    limit: 60,
    windowMs: 60_000,
  });
  if (!limitDecision.allowed) {
    return rateLimitExceededResponse(limitDecision);
  }

  const parsed = parseSearchParamsWithZod(
    request.nextUrl.searchParams,
    HybridSearchQuerySchema,
  );
  if (!parsed.ok) {
    return parsed.response;
  }

  const startedAt = performance.now();
  const hits = await searchRadiusHybrid({
    query: parsed.data.q,
    origin: { lng: parsed.data.lng, lat: parsed.data.lat },
    radiusMeters: parsed.data.radiusM,
    municipality: parsed.data.municipality ?? null,
    openNowOnly: parsed.data.openNow ?? false,
    limit: parsed.data.limit,
  });
  const executionMs = Number((performance.now() - startedAt).toFixed(2));

  return NextResponse.json(
    {
      ok: true,
      executionMs,
      count: hits.length,
      hits,
    },
    {
      headers: {
        "Cache-Control": "private, no-store",
        "X-RateLimit-Remaining": String(limitDecision.remaining),
      },
    },
  );
}
