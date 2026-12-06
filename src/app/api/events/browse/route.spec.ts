import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadEventArchiveSnapshot: vi.fn(),
  isSameOriginRequest: vi.fn(() => true),
  isRateLimited: vi.fn(async () => false),
}));

vi.mock("@/lib/loaders/todayEventSnapshot", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/loaders/todayEventSnapshot")
  >();
  return {
    ...actual,
    loadEventArchiveSnapshot: mocks.loadEventArchiveSnapshot,
  };
});

vi.mock("@/lib/origin-check", () => ({
  isSameOriginRequest: mocks.isSameOriginRequest,
  isRateLimited: mocks.isRateLimited,
}));

import { dynamic, GET } from "./route";

const request = (refresh = false) =>
  new Request(
    `https://frederickradius.app/api/events/browse${refresh ? "?refresh=1" : ""}`,
  );

describe("GET /api/events/browse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSameOriginRequest.mockReturnValue(true);
    mocks.isRateLimited.mockResolvedValue(false);
    mocks.loadEventArchiveSnapshot.mockResolvedValue({
      publicEvents: [],
      sourceHealth: { degraded: false, unavailable: [] },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("always reads the archive at runtime and shares healthy snapshots briefly", async () => {
    const response = await GET(request());

    expect(dynamic).toBe("force-dynamic");
    expect(mocks.loadEventArchiveSnapshot).toHaveBeenCalledWith(expect.any(Date), { cache: true });
    expect(response.headers.get("Cache-Control")).toBe(
      "public, s-maxage=300, stale-while-revalidate=900",
    );
  });

  it("never stores a degraded archive fallback", async () => {
    mocks.loadEventArchiveSnapshot.mockResolvedValue({
      publicEvents: [],
      sourceHealth: {
        degraded: true,
        unavailable: ["permission denied for table event_canonical_records"],
        issues: [{
          code: "event_archive_timeout",
          message: "permission denied for table event_canonical_records",
        }],
      },
    });

    const response = await GET(request());

    expect(response.headers.get("Cache-Control")).toBe(
      "private, no-store, max-age=0",
    );
    expect(await response.json()).toMatchObject({
      sourceHealth: {
        degraded: true,
        unavailable: ["The event schedule is taking longer than expected to load."],
        issues: [{
          code: "event_archive_timeout",
          message: "The event schedule is taking longer than expected to load.",
        }],
      },
    });
  });

  it("returns a safe fail-soft board when the loader rejects unexpectedly", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.loadEventArchiveSnapshot.mockRejectedValue(
      new Error("postgres://user:secret@example.test/db"),
    );

    const response = await GET(request());
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(
      "private, no-store, max-age=0",
    );
    expect(text).not.toContain("secret");
    expect(JSON.parse(text).sourceHealth).toMatchObject({
      degraded: true,
      issues: [{ code: "event_archive_unavailable" }],
      unavailable: ["The event schedule is temporarily unavailable."],
    });
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls[0]?.[1])).not.toContain("secret");
  });

  it("lets Check again bypass a stale shared answer without caching the recovery read", async () => {
    const response = await GET(request(true));

    expect(mocks.loadEventArchiveSnapshot).toHaveBeenCalledWith(expect.any(Date), { cache: false });

    expect(response.headers.get("Cache-Control")).toBe(
      "private, no-store, max-age=0",
    );
    expect(mocks.isSameOriginRequest).toHaveBeenCalledOnce();
    expect(mocks.isRateLimited).toHaveBeenCalledWith(
      expect.any(Request),
      "events-explicit-refresh",
      6,
      60,
    );
  });

  it("blocks a foreign explicit refresh before archive work", async () => {
    mocks.isSameOriginRequest.mockReturnValue(false);

    const response = await GET(request(true));

    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe(
      "private, no-store, max-age=0",
    );
    expect(await response.json()).toEqual({ error: "forbidden-origin" });
    expect(mocks.isRateLimited).not.toHaveBeenCalled();
    expect(mocks.loadEventArchiveSnapshot).not.toHaveBeenCalled();
  });

  it("rate-limits repeated explicit refreshes before archive work", async () => {
    mocks.isRateLimited.mockResolvedValue(true);

    const response = await GET(request(true));

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(await response.json()).toEqual({ error: "rate-limited" });
    expect(mocks.loadEventArchiveSnapshot).not.toHaveBeenCalled();
  });

  it("supports optional ?days=N windowing with 1-365 clamping and invalid fallback", async () => {
    const now = Date.now();
    const mk = (slug: string, offsetDays: number) => ({
      slug,
      title: slug,
      description: "Fixture",
      starts_at: new Date(now + offsetDays * 86_400_000).toISOString(),
      ends_at: new Date(now + (offsetDays + 0.1) * 86_400_000).toISOString(),
      timezone: "America/New_York",
      venue_name: "Baker Park",
      address: "121 N Bentz St",
      geom: { lng: -77.42, lat: 39.41 },
      municipality: "frederick",
      category: "music",
      audience: [],
      is_free: true,
      source: "manual",
      is_verified: true,
      source_id: slug,
      source_url: "https://example.test/" + slug,
      license: "test",
      first_seen_at: new Date(now).toISOString(),
      last_verified_at: new Date(now).toISOString(),
      confidence: "curated",
      geo_confidence: "exact_address",
      category_name: "Music",
      municipality_name: "Frederick",
    });
    mocks.loadEventArchiveSnapshot.mockResolvedValue({
      publicEvents: [mk("soon", 0.5), mk("week", 5), mk("far", 45)],
      sourceHealth: { degraded: false, unavailable: [] },
    });

    const seven = await GET(new Request("https://frederickradius.app/api/events/browse?days=7"));
    expect((await seven.json()).events.map((e: { slug: string }) => e.slug)).toEqual(["soon", "week"]);

    const clampedLow = await GET(new Request("https://frederickradius.app/api/events/browse?days=0"));
    expect((await clampedLow.json()).events.map((e: { slug: string }) => e.slug)).toEqual(["soon"]);

    const invalid = await GET(new Request("https://frederickradius.app/api/events/browse?days=abc"));
    expect((await invalid.json()).events.map((e: { slug: string }) => e.slug)).toEqual(["soon", "week", "far"]);
  });

  it("places multi-month ongoing classes after near-term scheduled events", async () => {
    const now = Date.now();
    const base = {
      description: "Fixture",
      timezone: "America/New_York",
      venue_name: "Delaplaine Arts Center",
      address: "40 S Carroll St",
      geom: { lng: -77.41, lat: 39.41 },
      municipality: "frederick",
      category: "arts",
      audience: [],
      is_free: false,
      source: "manual",
      is_verified: true,
      license: "test",
      first_seen_at: new Date(now).toISOString(),
      last_verified_at: new Date(now).toISOString(),
      confidence: "curated",
      geo_confidence: "exact_address",
      category_name: "Arts",
      municipality_name: "Frederick",
    };
    const multiMonth = {
      ...base,
      slug: "fall-class",
      title: "Fall Studio Class",
      source_id: "fall-class",
      source_url: "https://example.test/fall-class",
      starts_at: new Date(now - 60 * 86_400_000).toISOString(),
      ends_at: new Date(now + 10 * 86_400_000).toISOString(),
    };
    const tonight = {
      ...base,
      slug: "tonight-concert",
      title: "Tonight Concert",
      source_id: "tonight-concert",
      source_url: "https://example.test/tonight-concert",
      starts_at: new Date(now + 2 * 3_600_000).toISOString(),
      ends_at: new Date(now + 4 * 3_600_000).toISOString(),
    };
    mocks.loadEventArchiveSnapshot.mockResolvedValue({
      publicEvents: [multiMonth, tonight],
      sourceHealth: { degraded: false, unavailable: [] },
    });

    const response = await GET(new Request("https://frederickradius.app/api/events/browse?days=7"));
    expect((await response.json()).events.map((e: { slug: string }) => e.slug)).toEqual([
      "tonight-concert",
      "fall-class",
    ]);
  });
});
