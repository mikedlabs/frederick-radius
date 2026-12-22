import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FROSTY_FRIDAY, TENTH_WARD_CONCERT } from "@/data/thanksgiving-events";
import * as notices from "@/lib/events/notices";
import { weekendGuide } from "@/lib/today/local-outing-guides";
import type { EventWithMeta } from "@/lib/loaders/events";

const mocks = vi.hoisted(() => ({
  getSql: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({
  getSql: mocks.getSql,
}));

import {
  EVENT_BROWSE_SNAPSHOT_TIMEOUT_MS,
  loadEventArchiveSnapshot,
  loadHolidayGuideStatus,
  hydrateTodayEventSnapshot,
  loadTodayEventSnapshot,
  TODAY_EVENT_SNAPSHOT_MAX_AGE_MS,
  TODAY_EVENT_SNAPSHOT_TIMEOUT_MS,
} from "./todayEventSnapshot";

const NOW = new Date("2026-07-31T16:00:00.000Z");

function event(overrides: Partial<EventWithMeta> = {}): EventWithMeta {
  return {
    slug: "archive-event-2026-07-31",
    title: "Archive event",
    description: "A current event from the durable archive.",
    starts_at: "2026-07-31T22:00:00.000Z",
    ends_at: "2026-08-01T00:00:00.000Z",
    timezone: "America/New_York",
    venue_name: "Baker Park",
    address: "121 N Bentz St, Frederick, MD 21701",
    geom: { lng: -77.4201, lat: 39.4143 },
    municipality: "frederick",
    category: "community",
    audience: [],
    is_free: true,
    source: "city-frederick",
    is_verified: true,
    source_id: "archive-event-1",
    source_url: "https://www.cityoffrederickmd.gov/calendar",
    license: "official-public-source",
    first_seen_at: "2026-07-30T12:00:00.000Z",
    last_verified_at: "2026-07-31T14:00:00.000Z",
    confidence: "verified",
    geo_confidence: "exact_address",
    category_name: "Community",
    municipality_name: "Frederick",
    ...overrides,
  };
}

function envelope(overrides: Record<string, unknown> = {}) {
  return {
    candidates: [
      {
        canonical_slug: "archive-event-2026-07-31",
        snapshot: event(),
      },
    ],
    archive_status: "ok",
    archive_finished_at: "2026-07-31T15:00:00.000Z",
    archive_records_failed: 0,
    ...overrides,
  };
}

describe("Today durable event snapshot", () => {
  it("keeps the FCPL maintenance hold out of discovery when reading an existing snapshot", () => {
    const candidates = [
      ["maintenance", "Copy of Hold for Hvac Project"],
      ["workshop", "Home HVAC Workshop"],
    ].map(([slug, title]) => ({
      canonical_slug: slug,
      snapshot: event({
        slug, title, source: "fcpl", source_id: slug,
        source_url: "https://frederick.librarycalendar.com/event/" + slug,
        venue_name: "Edward F. Fry Memorial Library at Point of Rocks, Small Room (PoR)",
      }),
    }));
    const result = hydrateTodayEventSnapshot(envelope({ candidates }), NOW);
    expect(result.publicEvents.some((row) => row.slug === "maintenance")).toBe(false);
    expect(result.publicEvents.some((row) => row.slug === "workshop")).toBe(true);
    expect(result.sourceHealth.degraded).toBe(false);
  });

  it("reconciles themed-title duplicates already stored in the archive", () => {
    const titles = ["The Comedy Pigs at MET Comedy Night",
      "Bacon to School! “The Comedy Pigs” at MET Comedy Night"];
    const result = hydrateTodayEventSnapshot(envelope({
      candidates: titles.map((title, index) => ({
        canonical_slug: `comedy-${index}`,
        snapshot: event({ slug: `comedy-${index}`, title,
          venue_name: "Maryland Ensemble Theatre" }),
      })),
    }), NOW);
    expect(result.publicEvents.filter((row) => row.slug.startsWith("comedy-"))).toHaveLength(1);
    expect(result.sourceHealth.degraded).toBe(false);
  });

  it("backfills verified branch street addresses for room-suffixed FCPL library events without false-matching hyphenated venues", () => {
    const result = hydrateTodayEventSnapshot(envelope({
      candidates: [
        {
          canonical_slug: "middletown-storytime",
          snapshot: event({
            slug: "middletown-storytime",
            title: "Storytime",
            venue_name: "Middletown Public Library, Community Room (MID)",
            venue_place_slug: "unresolvable-legacy-slug",
            address: "",
          }),
        },
        {
          canonical_slug: "middletown-annex",
          snapshot: event({
            slug: "middletown-annex",
            title: "Annex talk",
            venue_name: "Middletown Public Library-Annex",
            venue_place_slug: undefined,
            address: "",
          }),
        },
      ],
    }), NOW);
    const hydrated = result.publicEvents.find((row) => row.slug === "middletown-storytime");
    expect(hydrated?.venue_place_slug).toBe("middletown-public-library-middletown");
    expect(hydrated?.address).toContain("31 E Green St");
    expect(hydrated?.address).not.toMatch(/21769.*21769/);

    const annex = result.publicEvents.find((row) => row.slug === "middletown-annex");
    expect(annex?.venue_place_slug).toBeUndefined();
    expect(annex?.address).toBe("");
  });

  it("resolves Maryland Ensemble Theatre stage prefixes and source-scoped Mount St. Mary's campus buildings without mis-matching off-campus venues", () => {
    const result = hydrateTodayEventSnapshot(envelope({
      candidates: [
        {
          canonical_slug: "met-mainstage",
          snapshot: event({
            slug: "met-mainstage",
            title: "MainStage Show",
            source: "maryland-ensemble",
            venue_name: "The Robin Drummond MainStage at Maryland Ensemble Theatre",
            venue_place_slug: undefined,
            address: "",
          }),
        },
        {
          canonical_slug: "met-stage-2",
          snapshot: event({
            slug: "met-stage-2",
            title: "Stage 2 Show",
            source: "maryland-ensemble",
            venue_name: "The Frank Greene Space (Stage 2) @ Maryland Ensemble Theatre",
            venue_place_slug: undefined,
            address: "",
          }),
        },
        {
          canonical_slug: "met-no-space-at",
          snapshot: event({
            slug: "met-no-space-at",
            title: "Key Stage Show",
            source: "maryland-ensemble",
            venue_name: "Key Stage @Maryland Ensemble Theatre",
            venue_place_slug: undefined,
            address: "",
          }),
        },
        {
          canonical_slug: "msm-mcgowan",
          snapshot: event({
            slug: "msm-mcgowan",
            title: "Campus Lecture",
            source: "mount-st-marys",
            venue_name: "McGowan 116",
            venue_place_slug: undefined,
            address: "",
          }),
        },
        {
          canonical_slug: "msm-offcampus-pa",
          snapshot: event({
            slug: "msm-offcampus-pa",
            title: "Indoor Rock Climbing",
            source: "mount-st-marys",
            venue_name: "Warehouse Rocks-Abbottstown, PA",
            venue_place_slug: undefined,
            address: "",
          }),
        },
        {
          canonical_slug: "county-generic-studio",
          snapshot: event({
            slug: "county-generic-studio",
            title: "County Fitness",
            source: "county",
            venue_name: "Group Exercise Studio",
            venue_place_slug: undefined,
            address: "",
          }),
        },
      ],
    }), NOW);

    const mainstage = result.publicEvents.find((row) => row.slug === "met-mainstage");
    expect(mainstage?.venue_place_slug).toBe("maryland-ensemble-theatre");
    expect(mainstage?.address).toContain("31 W Patrick St");

    const stage2 = result.publicEvents.find((row) => row.slug === "met-stage-2");
    expect(stage2?.venue_place_slug).toBe("maryland-ensemble-theatre");
    expect(stage2?.address).toContain("31 W Patrick St");

    const noSpaceAt = result.publicEvents.find((row) => row.slug === "met-no-space-at");
    expect(noSpaceAt?.venue_place_slug).toBe("maryland-ensemble-theatre");
    expect(noSpaceAt?.address).toContain("31 W Patrick St");

    const mcgowan = result.publicEvents.find((row) => row.slug === "msm-mcgowan");
    expect(mcgowan?.venue_place_slug).toBe("mount-st-marys-university-emmitsburg");
    expect(mcgowan?.address).toContain("16300 Old Emmitsburg Rd");

    const pa = result.publicEvents.find((row) => row.slug === "msm-offcampus-pa");
    expect(pa).toBeDefined();
    expect(pa?.venue_place_slug).toBeUndefined();
    expect(pa?.address).toBe("");

    const countyStudio = result.publicEvents.find((row) => row.slug === "county-generic-studio");
    expect(countyStudio).toBeDefined();
    expect(countyStudio?.venue_place_slug).toBeUndefined();
    expect(countyStudio?.address).toBe("");
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("checks both Friday morning and evening occurrences outside the scheduled-only board", async () => {
    const now = new Date("2026-11-27T13:30:00Z");
    const sql = vi.fn().mockResolvedValue([
      { url: FROSTY_FRIDAY.url, recent: false, withdrawn: true, slugs: [FROSTY_FRIDAY.slug] },
      { url: TENTH_WARD_CONCERT.url, recent: true, withdrawn: false, slugs: [TENTH_WARD_CONCERT.slug] },
    ]);
    mocks.getSql.mockReturnValue(sql);
    const status = await loadHolidayGuideStatus(now);
    const [strings, ...args] = sql.mock.calls[0];
    expect(args).toEqual(expect.arrayContaining([FROSTY_FRIDAY.startsAt, TENTH_WARD_CONCERT.startsAt, TENTH_WARD_CONCERT.syndicatedUrl]));
    expect(strings.join(" ")).toContain("c.event_status in ('cancelled','postponed')");
    expect(strings.join(" ")).toContain("t.reason = 'cancelled'");
    const guide = weekendGuide(now, [], status);
    expect(guide.stops.map(stop => stop.title)).toEqual([TENTH_WARD_CONCERT.title]);
    expect(guide.stops[0].statusNote).toBeUndefined();
  });

  it("keeps an explicit notice during an archive outage and identifies remaining picks as manually checked", async () => {
    const now = new Date("2026-11-24T16:00:00Z");
    const ownerNotice = vi.spyOn(notices, "activeEventNotices").mockReturnValue([{
      slug: "updated-festival-slug", status: "postponed", headline: "Festival postponed",
      source_url: FROSTY_FRIDAY.url, expires: "2026-11-27",
    }]);
    try {
      mocks.getSql.mockReturnValue(vi.fn().mockRejectedValue(new Error("unavailable")));
      const status = await loadHolidayGuideStatus(now);
      const guide = weekendGuide(now, [], status);
      expect(guide.stops.map(stop => stop.title)).toEqual([TENTH_WARD_CONCERT.title]);
      expect(guide.stops[0].statusNote).toContain("Schedule checked Nov 24");
    } finally {
      ownerNotice.mockRestore();
    }
  });

  it("does not query expired guide picks", async () => {
    expect(await loadHolidayGuideStatus(new Date(TENTH_WARD_CONCERT.endsAt))).toEqual({});
    expect(mocks.getSql).not.toHaveBeenCalled();
  });

  it("hydrates a current archive without degrading its trust signal", () => {
    const result = hydrateTodayEventSnapshot(envelope(), NOW);

    expect(result.publicEvents).toContainEqual(
      expect.objectContaining({
        slug: "archive-event-2026-07-31",
        title: "Archive event",
      }),
    );
    expect(result.sourceHealth).toEqual({
      degraded: false,
      unavailable: [],
      issues: [],
    });
  });

  it("serves a fresh partial archive at full trust, and still flags stale or failed runs", () => {
    // "Partial" is the collector's steady state: it aggregates ~28 upstream
    // sources and marks itself partial when ANY of them hiccups — 830
    // consecutive runs never once reported "ok". The old expectation here
    // enshrined the outage: a fresh archive holding hundreds of real events
    // was branded degraded over a handful of failed records, and downstream
    // surfaces preferred ten curated seeds to the real calendar. A fresh,
    // successfully WRITTEN archive is trustworthy; collection gaps are
    // per-source news, not a reason to reject the rows that made it in.
    const partial = hydrateTodayEventSnapshot(
      envelope({ archive_status: "partial", archive_records_failed: 3 }),
      NOW,
    );
    const stale = hydrateTodayEventSnapshot(
      envelope({
        archive_finished_at: new Date(
          NOW.getTime() - TODAY_EVENT_SNAPSHOT_MAX_AGE_MS - 1,
        ).toISOString(),
      }),
      NOW,
    );
    const failed = hydrateTodayEventSnapshot(
      envelope({ archive_status: "error" }),
      NOW,
    );
    // A rejected read is not a slow read. The loader used to call every
    // failure "read timeout", so when production stopped serving live events
    // the only thing any surface could say was that the read was slow. It was
    // not: /api/health had `SELECT 1` on the same connection at 3ms. The
    // The Postgres error sentence is still needed in server logs, but it must
    // not become public API copy.
    // A null status is the reader being locked OUT of `ingest_runs`, not the
    // collector failing. RLS denial returns zero rows rather than an error, so
    // these two states arrive looking identical and used to share a label —
    // which pointed the 2026-08-18 diagnosis at a collector that was writing
    // fine. They must never be merged again (issue #1581).
    const unreadable = hydrateTodayEventSnapshot(
      envelope({ archive_status: null }),
      NOW,
    );

    expect(partial.publicEvents.some((row) => row.slug === "archive-event-2026-07-31")).toBe(true);
    expect(partial.sourceHealth).toEqual({
      degraded: false,
      unavailable: [],
      issues: [],
    });
    expect(stale.sourceHealth).toEqual({
      degraded: true,
      unavailable: ["The event schedule has not been refreshed recently."],
      issues: [{
        code: "event_archive_stale",
        message: "The event schedule has not been refreshed recently.",
      }],
    });
    expect(unreadable.sourceHealth).toEqual({
      degraded: true,
      unavailable: ["The event schedule's freshness could not be confirmed."],
      issues: [{
        code: "event_archive_status_unavailable",
        message: "The event schedule's freshness could not be confirmed.",
      }],
    });
    expect(failed.sourceHealth).toEqual({
      degraded: true,
      unavailable: ["The latest event schedule refresh did not finish."],
      issues: [{
        code: "event_archive_refresh_failed",
        message: "The latest event schedule refresh did not finish.",
      }],
    });
  });

  it("withholds malformed snapshots and reports validation degradation", () => {
    const result = hydrateTodayEventSnapshot(
      envelope({
        candidates: [
          {
            canonical_slug: "bad-event",
            snapshot: { ...event(), geom: { lng: 900, lat: 39.4 } },
          },
        ],
      }),
      NOW,
    );

    expect(result.publicEvents.some((row) => row.slug === "bad-event")).toBe(false);
    expect(result.sourceHealth).toMatchObject({
      unavailable: ["Some event records could not be verified."],
      issues: [{ code: "event_archive_validation" }],
    });
  });

  it("bypasses an already initialized connection during promoted builds", async () => {
    const sql = vi.fn();
    mocks.getSql.mockReturnValue(sql);
    vi.stubEnv("RADIUS_DATA_MODE", "promoted");
    try {
      const result = await loadEventArchiveSnapshot(NOW);
      expect(mocks.getSql).not.toHaveBeenCalled();
      expect(sql).not.toHaveBeenCalled();
      expect(result.publicEvents.length).toBeGreaterThan(0);
      expect(result.sourceHealth.issues[0].code).toBe("event_archive_unavailable");
    } finally { vi.unstubAllEnvs(); }
  });

  it("cancels a slow database read and returns curated fail-soft data", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const never = Object.assign(new Promise<never>(() => undefined), {
      cancel,
    });
    mocks.getSql.mockReturnValue(vi.fn(() => never));

    const pending = loadTodayEventSnapshot(NOW);
    await vi.advanceTimersByTimeAsync(TODAY_EVENT_SNAPSHOT_TIMEOUT_MS + 1);
    const result = await pending;

    expect(cancel).toHaveBeenCalledOnce();
    // The reason is part of the contract: a timeout must be tellable apart
    // from a genuinely unusable archive, or a cold-start latency problem
    // masquerades as a data outage (which is exactly what happened).
    expect(result.sourceHealth).toEqual({
      degraded: true,
      unavailable: ["The event schedule is taking longer than expected to load."],
      issues: [{
        code: "event_archive_timeout",
        message: "The event schedule is taking longer than expected to load.",
      }],
    });
  });

  it("does not let the Today route start the live provider fan-out", () => {
    const page = readFileSync(
      new URL("../../app/(app)/today/page.tsx", import.meta.url),
      "utf8",
    );
    const endpoint = readFileSync(
      new URL("../../app/api/today/events/route.ts", import.meta.url),
      "utf8",
    );

    expect(page).toContain("loadTodayEventSnapshot(now)");
    expect(page).not.toMatch(/assembleUnifiedEvents\s*\(/);
    expect(endpoint).toContain("loadTodayEventSnapshot(now)");
    expect(endpoint).not.toMatch(/assembleUnifiedEvents\s*\(/);
  });

  // Next reads this setting only as a literal in each page's own file.
  it.each(["page.tsx", "county/page.tsx"])("stops a stuck Today refresh after 30 seconds in %s", (file) => {
    const page = readFileSync(new URL(`../../app/(app)/today/${file}`, import.meta.url), "utf8");

    expect(page).toMatch(/^export const maxDuration = 30;$/m);
  });

  it("keeps the Events board and its continuation on the durable archive", () => {
    const page = readFileSync(
      new URL("../../app/(app)/events/(list)/page.tsx", import.meta.url),
      "utf8",
    );
    const endpoint = readFileSync(
      new URL("../../app/api/events/browse/route.ts", import.meta.url),
      "utf8",
    );

    expect(page).toContain("loadEventArchiveSnapshot(now, { cache: true })");
    expect(page).not.toMatch(/assembleUnifiedEvents\s*\(/);
    expect(endpoint).toContain("loadEventArchiveSnapshot(now, { cache: !bypassCache })");
    expect(endpoint).not.toMatch(/assembleUnifiedEvents\s*\(/);
  });

  it("uses a wider but still bounded archive read for event discovery", async () => {
    let strings: readonly string[] = [];
    let values: readonly unknown[] = [];
    mocks.getSql.mockReturnValue((
      parts: TemplateStringsArray,
      ...parameters: unknown[]
    ) => {
      strings = [...parts];
      values = parameters;
      return Promise.resolve([envelope()]);
    });

    const result = await loadEventArchiveSnapshot(NOW);

    expect(result.publicEvents.some((row) => row.slug === "archive-event-2026-07-31")).toBe(true);
    expect(strings.join(" ")).toContain("limit");
    expect(values).toContain(1_500);
  });

  it("reads a selected calendar window while judging freshness against the current clock", async () => {
    const values: unknown[] = [];
    mocks.getSql.mockReturnValue((_parts: TemplateStringsArray, ...parameters: unknown[]) => {
      values.push(...parameters);
      return Promise.resolve([envelope()]);
    });
    const result = await loadEventArchiveSnapshot(NOW, {
      windowStart: new Date("2026-08-25T04:00:00Z"), horizonDays: 44,
    });
    expect(values).toContain("2026-08-25T04:00:00.000Z");
    expect(values).toContain("2026-10-08T04:00:00.000Z");
    expect(result.sourceHealth.degraded).toBe(false);
    expect(result.publicEvents.find(row => row.slug === "archive-event-2026-07-31")?.last_verified_at)
      .toBe("2026-07-31T14:00:00.000Z");
  });

  it("lets a cold archive connection finish without collapsing discovery to curated rows", async () => {
    vi.useFakeTimers();
    mocks.getSql.mockReturnValue(vi.fn(() => new Promise((resolve) => {
      // This deliberately resolves after the old hidden 1.5 second clamp.
      // Discovery advertises a 2.5 second budget, so a 2 second cold pooled
      // connection must still return the archive rather than curated seeds.
      setTimeout(() => resolve([envelope()]), 2_000);
    })));

    let settled = false;
    const pending = loadEventArchiveSnapshot(NOW).then((result) => {
      settled = true;
      return result;
    });
    await vi.advanceTimersByTimeAsync(1_501);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(499);
    const result = await pending;

    expect(EVENT_BROWSE_SNAPSHOT_TIMEOUT_MS).toBeGreaterThan(2_000);
    expect(result.publicEvents).toContainEqual(
      expect.objectContaining({
        slug: "archive-event-2026-07-31",
        title: "Archive event",
      }),
    );
    expect(result.sourceHealth).toEqual({
      degraded: false,
      unavailable: [],
      issues: [],
    });
  });

  it("keeps both public event endpoints on runtime rendering", () => {
    const todayEndpoint = readFileSync(
      new URL("../../app/api/today/events/route.ts", import.meta.url),
      "utf8",
    );
    const browseEndpoint = readFileSync(
      new URL("../../app/api/events/browse/route.ts", import.meta.url),
      "utf8",
    );

    expect(todayEndpoint).toContain('export const dynamic = "force-dynamic"');
    expect(browseEndpoint).toContain('export const dynamic = "force-dynamic"');
  });
});

describe("archive read failures stay diagnostic without becoming public copy", () => {
  afterEach(() => {
    mocks.getSql.mockReset();
    vi.restoreAllMocks();
  });

  function rejectingSql(error: unknown) {
    const sql = () => {
      const pending: Promise<never> & { cancel?: () => void } =
        Promise.reject(error);
      pending.cancel = () => undefined;
      return pending;
    };
    return sql as unknown as ReturnType<typeof mocks.getSql>;
  }

  it("logs a rejected Postgres read server-side and returns a stable public reason", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.getSql.mockReturnValue(
      rejectingSql(new Error("permission denied for table event_canonical_records")),
    );

    const result = await loadEventArchiveSnapshot(NOW);

    expect(result.sourceHealth.degraded).toBe(true);
    expect(result.sourceHealth).toEqual({
      degraded: true,
      unavailable: ["The event schedule is temporarily unavailable."],
      issues: [{
        code: "event_archive_unavailable",
        message: "The event schedule is temporarily unavailable.",
      }],
    });
    expect(JSON.stringify(result)).not.toContain("permission denied");
    expect(log).toHaveBeenCalledWith(
      "[events] Archive read rejected.",
      expect.objectContaining({
        message: "permission denied for table event_canonical_records",
      }),
    );
  });

  it("bounds the server diagnostic and never exposes arbitrary error text", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const privateText = `postgres://user:secret@example.test/database\n${"x".repeat(800)}`;
    mocks.getSql.mockReturnValue(
      rejectingSql(new Error(privateText)),
    );

    const result = await loadEventArchiveSnapshot(NOW);
    const diagnostic = log.mock.calls[0]?.[1] as { message?: string };

    expect(JSON.stringify(result)).not.toContain("secret");
    expect(result.sourceHealth.issues[0]?.code).toBe("event_archive_unavailable");
    expect(diagnostic.message).not.toContain("\n");
    expect(diagnostic.message).not.toContain("user:secret");
    expect(diagnostic.message).not.toContain("secret");
    expect(diagnostic.message).toContain("postgres://[redacted]@example.test/database");
    expect(diagnostic.message?.length).toBeLessThanOrEqual(500);
  });

  it("still reports a genuine absence of database as its own reason", async () => {
    mocks.getSql.mockReturnValue(null);

    const result = await loadEventArchiveSnapshot(NOW);

    expect(result.sourceHealth).toEqual({
      degraded: true,
      unavailable: ["The event schedule is temporarily unavailable."],
      issues: [{
        code: "event_archive_unavailable",
        message: "The event schedule is temporarily unavailable.",
      }],
    });
  });
});

// ── No Date may cross the wire as a query parameter ──────────────────
//
// Production answered every archive read with:
//
//   The "string" argument must be of type string or an instance of Buffer
//   or ArrayBuffer. Received an instance of Date
//
// The driver could not serialise the parameter. /today and /events served
// compiled curated seeds from 2026-08-19 while the archive held 2,185
// records, 1,170 of them upcoming and 65 of them that day.
//
// It never reproduced locally or in CI, because both use a direct connection
// where postgres-js infers the parameter type and applies its Date
// serialiser. Production connects through the pooler, where client.ts must
// set `prepare: false`, so the inference never happens.
//
// A unit test cannot see that difference. What it CAN do is refuse to let a
// Date reach the driver at all, which is the property that actually matters.
describe("archive query parameters", () => {
  afterEach(() => {
    mocks.getSql.mockReset();
  });

  it("sends timestamps as ISO text, never as Date objects", async () => {
    const params: unknown[] = [];
    const sql = (_strings: TemplateStringsArray, ...values: unknown[]) => {
      params.push(...values);
      const pending: Promise<never[]> & { cancel?: () => void } =
        Promise.resolve([]);
      pending.cancel = () => undefined;
      return pending;
    };
    mocks.getSql.mockReturnValue(sql as unknown as ReturnType<typeof mocks.getSql>);

    await loadEventArchiveSnapshot(NOW);

    expect(params.length).toBeGreaterThan(0);
    const dates = params.filter((value) => value instanceof Date);
    expect(
      dates,
      `these parameters are Date objects and the pooled driver cannot serialise them: ${JSON.stringify(dates)}`,
    ).toEqual([]);

    // And the bounds are recognisable ISO text rather than some other string.
    const isoish = params.filter(
      (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value),
    );
    expect(isoish.length).toBeGreaterThanOrEqual(2);
  });
});
