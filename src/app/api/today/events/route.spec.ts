import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadTodayEventSnapshot: vi.fn(),
  isSameOriginRequest: vi.fn(() => true),
  isRateLimited: vi.fn(async () => false),
}));

vi.mock("@/lib/loaders/todayEventSnapshot", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/loaders/todayEventSnapshot")
  >();
  return {
    ...actual,
    loadTodayEventSnapshot: mocks.loadTodayEventSnapshot,
  };
});

vi.mock("@/lib/origin-check", () => ({
  isSameOriginRequest: mocks.isSameOriginRequest,
  isRateLimited: mocks.isRateLimited,
}));

import { dynamic, GET } from "./route";

const request = (refresh = false) =>
  new Request(
    `https://frederickradius.app/api/today/events${refresh ? "?refresh=1" : ""}`,
  );

describe("GET /api/today/events", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSameOriginRequest.mockReturnValue(true);
    mocks.isRateLimited.mockResolvedValue(false);
    mocks.loadTodayEventSnapshot.mockResolvedValue({
      publicEvents: [],
      sourceHealth: { degraded: false, unavailable: [] },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("always reads the archive at runtime and shares healthy snapshots briefly", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T17:00:00Z"));
    const response = await GET(request());

    expect(dynamic).toBe("force-dynamic");
    expect(response.headers.get("Cache-Control")).toBe(
      "public, s-maxage=300, stale-while-revalidate=900",
    );
  });

  it.each([
    ["2026-03-09T03:59:01Z", "public, s-maxage=58, stale-while-revalidate=0"],
    ["2026-11-02T04:50:00Z", "public, s-maxage=300, stale-while-revalidate=299"],
    ["2027-01-01T04:59:59Z", "private, no-store, max-age=0"],
  ])("never shares the previous Eastern date across midnight at %s", async (clock, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(clock));
    expect((await GET(request())).headers.get("Cache-Control")).toBe(expected);
  });

  it("never stores a degraded archive fallback", async () => {
    mocks.loadTodayEventSnapshot.mockResolvedValue({
      publicEvents: [],
      sourceHealth: {
        degraded: true,
        unavailable: ["read rejected: postgres://user:secret@example.test/db"],
        issues: [{
          code: "event_archive_timeout",
          message: "read rejected: postgres://user:secret@example.test/db",
        }],
      },
    });

    const response = await GET(request());

    expect(response.headers.get("Cache-Control")).toBe(
      "private, no-store, max-age=0",
    );
    expect(await response.json()).toMatchObject({
      partial: true,
      unavailable: ["The event schedule is taking longer than expected to load."],
      issues: [{
        code: "event_archive_timeout",
        message: "The event schedule is taking longer than expected to load.",
      }],
    });
  });

  it("keeps an unexpected loader error out of the public response", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.loadTodayEventSnapshot.mockRejectedValue(
      new Error("postgres://user:secret@example.test/db"),
    );

    const response = await GET(request());
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(
      "private, no-store, max-age=0",
    );
    expect(text).not.toContain("secret");
    expect(JSON.parse(text)).toMatchObject({
      partial: true,
      issues: [{ code: "event_archive_unavailable" }],
      unavailable: ["The event schedule is temporarily unavailable."],
    });
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls[0]?.[1])).not.toContain("secret");
  });

  it("keeps an explicit recovery read out of every shared cache", async () => {
    const response = await GET(request(true));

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
    expect(mocks.loadTodayEventSnapshot).not.toHaveBeenCalled();
  });

  it("rate-limits repeated explicit refreshes before archive work", async () => {
    mocks.isRateLimited.mockResolvedValue(true);

    const response = await GET(request(true));

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(await response.json()).toEqual({ error: "rate-limited" });
    expect(mocks.loadTodayEventSnapshot).not.toHaveBeenCalled();
  });

  it("returns one scoped card with the matinee and evening links across UTC midnight", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T15:00Z"));
    const shared = {
      title: "Concert fixture", description: "Declared ticket fixture.", timezone: "America/New_York",
      venue_name: "Theatre fixture", venue_place_slug: "theatre-fixture", address: "Frederick, MD", municipality: "frederick",
      geom: { lng: -77.4, lat: 39.4 }, category: "theater", audience: [], is_free: false,
      source: "manual", is_verified: true, confidence: "curated", source_url: "https://example.test/shows/theatre",
      ticket_url: "https://example.test/shows/theatre", last_verified_at: "2026-12-19T14:00Z",
    };
    mocks.loadTodayEventSnapshot.mockResolvedValue({
      publicEvents: [
        { ...shared, slug: "evening", starts_at: "2026-12-20T00:30Z", ends_at: "2026-12-20T02:30Z", ticket_status: "check_tickets" },
        { ...shared, slug: "matinee", starts_at: "2026-12-19T19:00Z", ends_at: "2026-12-19T21:00Z", ticket_status: "sold_out" },
        { ...shared, slug: "elsewhere", municipality: "brunswick", starts_at: "2026-12-19T18:00Z", ends_at: "2026-12-19T20:00Z" },
      ],
      sourceHealth: { degraded: false, unavailable: [] },
    });
    const response = await GET(new Request("https://frederickradius.app/api/today/events?in=frederick"));
    const { events } = await response.json();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ slug: "matinee", showtimes: [
      { slug: "matinee", time: "2:00 PM", ticket_status: "sold_out" },
      { slug: "evening", time: "7:30 PM", ticket_status: "check_tickets" },
    ] });
    expect(mocks.loadTodayEventSnapshot).toHaveBeenCalledTimes(1);
  });

  it("filters the selected town before capping the shortlist and keeps the response cache scoped by URL", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-18T18:00:00Z"));
  try {
    const base = {
      description: "A synthetic scoped calendar record.", starts_at: "2026-10-18T23:00:00Z", ends_at: "2026-10-19T01:00:00Z",
      timezone: "America/New_York", venue_name: "Community theatre", address: "Frederick County, MD",
      geom: { lng: -77.4, lat: 39.4 }, category: "arts", audience: [], is_free: true,
      source: "manual", is_verified: true, confidence: "curated", source_url: "https://example.test/calendar",
      last_verified_at: "2026-10-18T17:00:00Z",
    };
    mocks.loadTodayEventSnapshot.mockResolvedValue({
      publicEvents: [
        ...Array.from({ length: 5 }, (_, index) => ({ ...base, slug: `county-${index}`, title: `County concert ${index}`, municipality: "frederick" })),
        { ...base, slug: "brunswick-show", title: "Community theatre performance", municipality: "brunswick" },
      ], sourceHealth: { degraded: false, unavailable: [] },
    });
    const response = await GET(new Request("https://frederickradius.app/api/today/events?in=brunswick"));
    expect((await response.json()).events.map((event: { slug: string }) => event.slug)).toEqual(["brunswick-show"]);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=300");
    expect(mocks.isRateLimited).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});
});
