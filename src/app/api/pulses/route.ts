import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSql } from "@/lib/db/client";
import { isSameOriginMutationRequest } from "@/lib/origin-check";
import {
  FieldPulseCreateSchema,
  checkSlidingWindowRateLimit,
  parseJsonBodyWithZod,
  parseSearchParamsWithZod,
  rateLimitExceededResponse,
} from "@/lib/security/apiShield";
import {
  FIELD_PULSE_OPTIONS,
  getActiveFieldPulses,
  recordFieldPulse,
  type AggregatedPulseCount,
  type FieldPulseSignalType,
} from "@/lib/pulses/fieldPulseStore";

const PulseQuerySchema = z.object({
  entityKind: z.enum(["place", "event", "garage"]).default("place"),
  entitySlug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/),
});

async function queryDbPulses(
  entityKind: "place" | "event" | "garage",
  entitySlug: string,
): Promise<AggregatedPulseCount[] | null> {
  const sql = getSql();
  if (!sql) return null;
  try {
    const rows = (await sql`
      SELECT signal_type,
             COUNT(DISTINCT ip_hash)::int AS count,
             MAX(expires_at) AS max_expires
      FROM public.field_pulses
      WHERE entity_kind = ${entityKind}
        AND entity_slug = ${entitySlug}
        AND expires_at > now()
      GROUP BY signal_type
    `) as Array<{ signal_type: string; count: number; max_expires: Date | string }>;
    const byType = new Map(rows.map((r) => [r.signal_type, r]));
    return FIELD_PULSE_OPTIONS.filter((opt) => byType.has(opt.type)).map((opt) => {
      const row = byType.get(opt.type)!;
      return {
        signalType: opt.type as FieldPulseSignalType,
        label: opt.label,
        count: Number(row.count),
        expiresAtIso: new Date(row.max_expires).toISOString(),
      };
    });
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:pulses:read",
    limit: 120,
    windowMs: 60_000,
  });
  if (!limitDecision.allowed) return rateLimitExceededResponse(limitDecision);

  const parsed = parseSearchParamsWithZod(request.nextUrl.searchParams, PulseQuerySchema);
  if (!parsed.ok) return parsed.response;

  const dbPulses = await queryDbPulses(parsed.data.entityKind, parsed.data.entitySlug);
  const persistence = dbPulses !== null ? "database" : "ephemeral-preview";
  const pulses = dbPulses ?? getActiveFieldPulses(parsed.data.entityKind, parsed.data.entitySlug);

  return NextResponse.json(
    {
      ok: true,
      persistence,
      entityKind: parsed.data.entityKind,
      entitySlug: parsed.data.entitySlug,
      pulses,
    },
    {
      headers: {
        "Cache-Control": "private, no-store",
        "X-Pulse-Persistence": persistence,
      },
    },
  );
}

export async function POST(request: NextRequest) {
  if (!isSameOriginMutationRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "forbidden_origin", message: "Cross-origin pulse writes are blocked." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const limitDecision = checkSlidingWindowRateLimit(request, {
    bucket: "api:pulses:write",
    limit: 12,
    windowMs: 10 * 60_000,
  });
  if (!limitDecision.allowed) return rateLimitExceededResponse(limitDecision);

  const parsed = await parseJsonBodyWithZod(request, FieldPulseCreateSchema);
  if (!parsed.ok) return parsed.response;

  let dbPulses: AggregatedPulseCount[] | null = null;
  const sql = getSql();
  if (sql) {
    try {
      const spec = FIELD_PULSE_OPTIONS.find((o) => o.type === parsed.data.signalType);
      const ttlMinutes = spec?.ttlMinutes ?? 90;
      const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
      await sql`
        INSERT INTO public.field_pulses (
          entity_kind, entity_slug, signal_type, ip_hash, expires_at
        ) VALUES (
          ${parsed.data.entityKind},
          ${parsed.data.entitySlug},
          ${parsed.data.signalType},
          ${limitDecision.ipHash},
          ${expiresAt}::timestamptz
        )
      `;
      dbPulses = await queryDbPulses(parsed.data.entityKind, parsed.data.entitySlug);
    } catch {
      dbPulses = null;
    }
  }

  const persistence = dbPulses !== null ? "database" : "ephemeral-preview";
  const pulses =
    dbPulses ??
    recordFieldPulse({
      entityKind: parsed.data.entityKind,
      entitySlug: parsed.data.entitySlug,
      signalType: parsed.data.signalType,
      ipHash: limitDecision.ipHash,
    });

  return NextResponse.json(
    {
      ok: true,
      persistence,
      entityKind: parsed.data.entityKind,
      entitySlug: parsed.data.entitySlug,
      pulses,
    },
    {
      status: 201,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Pulse-Persistence": persistence,
      },
    },
  );
}
