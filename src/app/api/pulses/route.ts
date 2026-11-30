import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  FieldPulseCreateSchema,
  checkSlidingWindowRateLimit,
  parseJsonBodyWithZod,
  parseSearchParamsWithZod,
  rateLimitExceededResponse,
} from "@/lib/security/apiShield";
import { getActiveFieldPulses, recordFieldPulse } from "@/lib/pulses/fieldPulseStore";

const PulseQuerySchema = z.object({
  entityKind: z.enum(["place", "event", "garage"]).default("place"),
  entitySlug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/),
});

export async function GET(request: NextRequest) {
  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:pulses:read",
    limit: 120,
    windowMs: 60_000,
  });
  if (!limitDecision.allowed) return rateLimitExceededResponse(limitDecision);

  const parsed = parseSearchParamsWithZod(request.nextUrl.searchParams, PulseQuerySchema);
  if (!parsed.ok) return parsed.response;

  const pulses = getActiveFieldPulses(parsed.data.entityKind, parsed.data.entitySlug);
  return NextResponse.json(
    {
      ok: true,
      entityKind: parsed.data.entityKind,
      entitySlug: parsed.data.entitySlug,
      pulses,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:pulses:write",
    limit: 12,
    windowMs: 10 * 60_000,
  });
  if (!limitDecision.allowed) return rateLimitExceededResponse(limitDecision);

  const parsed = await parseJsonBodyWithZod(request, FieldPulseCreateSchema);
  if (!parsed.ok) return parsed.response;

  const pulses = recordFieldPulse({
    entityKind: parsed.data.entityKind,
    entitySlug: parsed.data.entitySlug,
    signalType: parsed.data.signalType,
    ipHash: limitDecision.ipHash,
  });

  return NextResponse.json(
    {
      ok: true,
      entityKind: parsed.data.entityKind,
      entitySlug: parsed.data.entitySlug,
      pulses,
    },
    { status: 201, headers: { "Cache-Control": "private, no-store" } },
  );
}
