import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { PLACES } from "@/data/places";
import { buildRadiusLoop, buildRadiusLoopIcs, parseLoopParam } from "@/lib/loops/radiusLoops";
import {
  checkSlidingWindowRateLimit,
  parseSearchParamsWithZod,
  rateLimitExceededResponse,
} from "@/lib/security/apiShield";

const LoopIcsQuerySchema = z.object({
  loop: z.string().trim().min(2).max(500),
  title: z.string().trim().max(96).optional(),
});

export async function GET(request: NextRequest) {
  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:loops:ics",
    limit: 30,
    windowMs: 60_000,
  });
  if (!limitDecision.allowed) return rateLimitExceededResponse(limitDecision);

  const parsed = parseSearchParamsWithZod(request.nextUrl.searchParams, LoopIcsQuerySchema);
  if (!parsed.ok) return parsed.response;

  const slugs = parseLoopParam(parsed.data.loop);
  if (slugs.length === 0) {
    return NextResponse.json({ ok: false, error: "no_valid_stops" }, { status: 400 });
  }

  const placeBySlug = new Map(PLACES.map((p) => [p.slug, p]));
  const stops = slugs
    .map((slug) => placeBySlug.get(slug))
    .filter((p): p is NonNullable<typeof p> => Boolean(p?.geom))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      municipality: p.municipality,
      address: p.address,
      geom: p.geom!,
    }));

  if (stops.length === 0) {
    return NextResponse.json({ ok: false, error: "stops_not_found" }, { status: 404 });
  }

  const computed = buildRadiusLoop(stops, parsed.data.title || "Frederick Radius Loop");
  const icsBody = buildRadiusLoopIcs(computed);

  return new NextResponse(icsBody, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="frederick-radius-loop.ics"',
      "Cache-Control": "private, no-store",
    },
  });
}
