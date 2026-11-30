import { beforeEach, describe, expect, it } from "vitest";
import {
  FieldPulseCreateSchema,
  HybridSearchQuerySchema,
  assertSafeGooglePlacesFieldMask,
  checkSlidingWindowRateLimit,
  parseJsonBodyWithZod,
  parseSearchParamsWithZod,
  resetRateLimitBucketsForTest,
} from "./apiShield";

describe("apiShield — Zod schemas, sliding-window rate limits, and Places field mask guard", () => {
  beforeEach(() => {
    resetRateLimitBucketsForTest();
  });

  it("enforces sliding-window IP rate limits and hashes client IPs with SHA-256", () => {
    const req = new Request("https://frederickradius.app/api/pulses", {
      headers: { "x-forwarded-for": "203.0.113.42" },
    });
    const r1 = checkSlidingWindowRateLimit(req, { bucket: "pulses", limit: 2, windowMs: 60_000 }, 1_000);
    const r2 = checkSlidingWindowRateLimit(req, { bucket: "pulses", limit: 2, windowMs: 60_000 }, 2_000);
    const r3 = checkSlidingWindowRateLimit(req, { bucket: "pulses", limit: 2, windowMs: 60_000 }, 3_000);

    expect(r1.allowed).toBe(true);
    expect(r1.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);

    const afterWindow = checkSlidingWindowRateLimit(
      req,
      { bucket: "pulses", limit: 2, windowMs: 60_000 },
      62_000,
    );
    expect(afterWindow.allowed).toBe(true);
  });

  it("validates query parameters and JSON payloads with Zod", async () => {
    const validParams = new URLSearchParams({
      q: "quiet coffee patio",
      lng: "-77.4105",
      lat: "39.4143",
      openNow: "true",
    });
    const parsedQuery = parseSearchParamsWithZod(validParams, HybridSearchQuerySchema);
    expect(parsedQuery.ok).toBe(true);
    if (parsedQuery.ok) {
      expect(parsedQuery.data.openNow).toBe(true);
      expect(parsedQuery.data.q).toBe("quiet coffee patio");
    }

    const badBodyReq = new Request("https://frederickradius.app/api/pulses", {
      method: "POST",
      body: JSON.stringify({ entityKind: "place", entitySlug: "BAD SLUG!", signalType: "unknown" }),
    });
    const parsedBody = await parseJsonBodyWithZod(badBodyReq, FieldPulseCreateSchema);
    expect(parsedBody.ok).toBe(false);
    if (!parsedBody.ok) {
      expect(parsedBody.response.status).toBe(422);
    }
  });

  it("rejects wildcard and unapproved high-cost Google Places fields", () => {
    expect(
      assertSafeGooglePlacesFieldMask("id,displayName,formattedAddress,regularOpeningHours"),
    ).toBe("id,displayName,formattedAddress,regularOpeningHours");
    expect(() => assertSafeGooglePlacesFieldMask("*")).toThrow(/Wildcard/);
    expect(() => assertSafeGooglePlacesFieldMask("id,reviews,editorialSummary")).toThrow(
      /Disallowed high-cost/,
    );
  });
});
