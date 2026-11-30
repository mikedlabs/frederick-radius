import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

interface RateLimitWindowConfig {
  bucket: string;
  limit: number;
  windowMs: number;
}

interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  resetAtEpochMs: number;
  ipHash: string;
}

const slidingWindows = new Map<string, number[]>();
const MAX_TRACKED_KEYS = 4_096;

function pruneBuckets(nowMs: number, windowMs: number): void {
  if (slidingWindows.size <= MAX_TRACKED_KEYS) return;
  for (const [key, timestamps] of slidingWindows) {
    const fresh = timestamps.filter((t) => nowMs - t < windowMs);
    if (fresh.length === 0) slidingWindows.delete(key);
    else slidingWindows.set(key, fresh);
    if (slidingWindows.size <= MAX_TRACKED_KEYS / 2) break;
  }
}

function extractClientIp(request: Request): string {
  // Prefer platform-set single-value headers over spoofable leftmost X-Forwarded-For.
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const vercelFwd = request.headers.get("x-vercel-forwarded-for")?.split(",").at(-1)?.trim();
  if (vercelFwd) return vercelFwd;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const rightmost = forwarded.split(",").map((s) => s.trim()).filter(Boolean).at(-1);
    if (rightmost) return rightmost;
  }
  return "127.0.0.1";
}

function hashClientIp(ip: string, salt = "frederick-radius-v2"): string {
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

/**
 * Sliding-window IP rate limiter using privacy-preserving SHA-256 IP hashes.
 */
export function checkSlidingWindowRateLimit(
  request: Request,
  config: RateLimitWindowConfig,
  nowMs = Date.now(),
): RateLimitDecision {
  pruneBuckets(nowMs, config.windowMs);
  const ipHash = hashClientIp(extractClientIp(request));
  const key = `${config.bucket}:${ipHash}`;
  const prior = slidingWindows.get(key) ?? [];
  const active = prior.filter((ts) => nowMs - ts < config.windowMs);

  if (active.length >= config.limit) {
    const oldest = active[0] ?? nowMs;
    slidingWindows.set(key, active);
    return {
      allowed: false,
      remaining: 0,
      resetAtEpochMs: oldest + config.windowMs,
      ipHash,
    };
  }

  active.push(nowMs);
  slidingWindows.set(key, active);
  return {
    allowed: true,
    remaining: Math.max(0, config.limit - active.length),
    resetAtEpochMs: nowMs + config.windowMs,
    ipHash,
  };
}

export function resetRateLimitBucketsForTest(): void {
  slidingWindows.clear();
}

export function rateLimitExceededResponse(decision: RateLimitDecision): NextResponse {
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((decision.resetAtEpochMs - Date.now()) / 1000),
  );
  return NextResponse.json(
    {
      ok: false,
      error: "rate_limit_exceeded",
      message: "Too many requests from this network. Please wait a moment and try again.",
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
        "X-RateLimit-Remaining": "0",
      },
    },
  );
}

/**
 * Strict Zod boundary validator for URLSearchParams or JSON request bodies.
 */
export function parseSearchParamsWithZod<T extends z.ZodTypeAny>(
  searchParams: URLSearchParams,
  schema: T,
): { ok: true; data: z.infer<T> } | { ok: false; response: NextResponse } {
  const raw: Record<string, string> = {};
  for (const [key, value] of searchParams.entries()) {
    raw[key] = value;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: "invalid_query_parameters",
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export async function parseJsonBodyWithZod<T extends z.ZodTypeAny>(
  request: Request,
  schema: T,
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; response: NextResponse }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: "invalid_json_body", message: "Request body must be valid JSON." },
        { status: 400 },
      ),
    };
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: "validation_failed",
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 422 },
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

/**
 * Approved minimal Google Places API (New) field mask — prevents Atmosphere/Enterprise SKU cost cliffs.
 */
const ALLOWED_GOOGLE_PLACES_FIELD_MASK = [
  "id",
  "displayName",
  "formattedAddress",
  "location",
  "regularOpeningHours",
  "currentOpeningHours",
  "businessStatus",
  "websiteUri",
] as const;

export function assertSafeGooglePlacesFieldMask(maskHeader: string): string {
  const requested = maskHeader
    .split(",")
    .map((part) => part.trim().replace(/^places\./, ""))
    .filter(Boolean);
  if (requested.length === 0 || requested.includes("*")) {
    throw new Error("Wildcard or empty Google Places X-Goog-FieldMask is banned.");
  }
  const allowed = new Set<string>(ALLOWED_GOOGLE_PLACES_FIELD_MASK);
  for (const field of requested) {
    if (!allowed.has(field)) {
      throw new Error(`Disallowed high-cost Google Places field requested: ${field}`);
    }
  }
  return requested.join(",");
}

// Shared canonical Zod schemas for public API boundaries
export const FieldPulseCreateSchema = z.object({
  entityKind: z.enum(["place", "event", "garage"]),
  entitySlug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/),
  signalType: z.enum([
    "packed_now",
    "patio_open",
    "live_music_started",
    "garage_full",
    "flag_hours",
  ]),
  municipality: z
    .string()
    .trim()
    .max(48)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
});

export const CommunitySubmissionSchema = z.object({
  submissionKind: z.enum(["event_url", "flyer_text", "venue_tip"]).default("event_url"),
  submittedUrl: z.string().trim().url().max(500).optional(),
  flyerText: z.string().trim().max(2000).optional(),
  title: z.string().trim().min(3).max(160).optional(),
  venueName: z.string().trim().max(120).optional(),
  municipality: z.string().trim().max(48).optional(),
  startsAt: z.string().trim().max(64).optional(),
});

export const HybridSearchQuerySchema = z.object({
  q: z.string().trim().max(160).default(""),
  lng: z.coerce.number().min(-78.0).max(-76.8).default(-77.4105),
  lat: z.coerce.number().min(39.1).max(39.85).default(39.4143),
  radiusM: z.coerce.number().min(250).max(65_000).default(16_000),
  municipality: z.string().trim().max(48).optional(),
  openNow: z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((v) => v === "true" || v === "1"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
