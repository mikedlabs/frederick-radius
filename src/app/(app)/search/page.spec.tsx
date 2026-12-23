import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SearchHit, QualifiedSearchMeta } from "@/lib/search";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  eventSnapshot: vi.fn(),
  meta: {} as Partial<QualifiedSearchMeta>,
}));

vi.mock("@/lib/search", async (original) => ({ ...await original<typeof import("@/lib/search")>(),
  qualifiedSearch: (...args: unknown[]) => ({ hits: mocks.search(...args), meta: { qualifiers: {}, ...mocks.meta } }), isEventSearchIntent: () => false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/loaders/todayEventSnapshot", () => ({ loadEventArchiveSnapshot: (...args: unknown[]) => mocks.eventSnapshot(...args), EVENT_BROWSE_SNAPSHOT_TIMEOUT_MS: 2500 }));
vi.mock("@/components/search/SearchBrowsePosition", () => ({ default: () => null }));
vi.mock("@/components/search/SearchRefinements", () => ({ default: () => <div data-search-area /> }));
vi.mock("@/lib/search/answer", () => ({ primaryAnswerFor: () => undefined }));
vi.mock("@/components/search/SearchInput", () => ({
  default: () => <div data-search-input />,
}));

import SearchPage from "./page";

function paidPlaceHit(index: number): SearchHit {
  const hit = {
    type: "place" as const,
    score: 100 - index,
    place: {
      slug: `paid-place-${index}`,
      name: `Paid place ${index}`,
      category: "restaurant",
      address: `${index} Market Street`,
      city: "Frederick",
      municipality: "frederick",
      short_blurb: "A deterministic submitted-search fixture.",
      state: "MD" as const,
      postal_code: "21701",
      geom: { lng: -77.41, lat: 39.41 },
      is_verified: false,
      feature_score: 0,
      source: "manual" as const,
      updated_at: "2026-10-16",
      source_id: `component-workshop:paid-place-${index}`,
      source_url: null,
      license: "Demonstration fixture",
      confidence: "curated" as const,
      first_seen_at: "2026-10-16T10:00:00Z",
      last_verified_at: "2026-10-16T10:00:00Z",
      open_status: { state: "unknown" as const },
      google_photo_url:
        `/api/place-photo?name=${encodeURIComponent(`places/test/photos/photo-${index}`)}&w=800&slug=paid-place-${index}`,
      // Every submitted image is bound to its own original provider record.
      // These are deterministic fixtures, not an exception to publication policy.
      google_photo_policy_passed: true,
      google_photo_attribution: {
        photo_name: `places/test/photos/photo-${index}`,
        google_maps_uri: `https://www.google.com/maps/place/test/data=!3m1!1e3?photoid=photo-${index}`,
        authors: [{ display_name: `Fixture contributor ${index}` }],
      },
    },
  };
  return hit;
}

describe("submitted search photo budget", () => {
  beforeEach(() => {
    mocks.search.mockReset().mockReturnValue([]);
    mocks.meta = {};
    mocks.eventSnapshot.mockReset().mockResolvedValue({ publicEvents: [], sourceHealth: { degraded: false } });
  });

  it("renders no more than four paid photos across the visible and collapsed results", async () => {
    mocks.search.mockReturnValue(
      Array.from({ length: 20 }, (_, index) => paidPlaceHit(index + 1)),
    );

    const page = await SearchPage({
      searchParams: Promise.resolve({ q: "restaurants" }),
    });
    const html = renderToStaticMarkup(page);

    // Three compact native images plus one selected visible-byte lead are the
    // same four eligible slots; the offscreen lead has not fetched bytes yet.
    expect((html.match(/data-search-place-visual="google"/g) ?? [])).toHaveLength(4);
    expect((html.match(/<img\b/g) ?? [])).toHaveLength(3);
    expect(html).toContain('data-search-place-photo-bytes="idle"');
    expect(html).toContain("photo-4");
    expect(html).not.toContain("photo-5");
    expect(html).not.toContain("photo-20");
  });

  it("uses one photo-led exact place with native details/map links retaining the search origin", async () => {
    const hit = paidPlaceHit(1);
    if (hit.type !== "place") throw new Error("Expected place fixture");
    hit.place = { ...hit.place, slug: "schifferstadt-architectural-museum-frederick", name: "Schifferstadt Architectural Museum",
      google_photo_url: undefined, google_photo_attribution: undefined };
    mocks.search.mockReturnValue([hit]);
    const html = renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q: "Schifferstadt", in: "frederick", kind: "place" }) }));
    expect((html.match(/data-search-place-lead/g) ?? [])).toHaveLength(1);
    expect(html).toContain("%2Fhistory-photos%2Fschifferstadt.jpg");
    expect(html).toContain('aria-label="View place: Schifferstadt Architectural Museum"');
    expect(html).toContain('aria-label="Map: Schifferstadt Architectural Museum"');
    expect(html).toContain("returnTo=%2Fsearch%3Fq%3DSchifferstadt%26in%3Dfrederick%26kind%3Dplace");
    expect(html).toContain("in=frederick");
    expect(html).toContain("Hours not confirmed");
  });

  it("does not promote a photographic place above the actual first ranked tool", async () => {
    const hit = paidPlaceHit(1);
    if (hit.type !== "place") throw new Error("Expected place fixture");
    hit.place = { ...hit.place, slug: "schifferstadt-architectural-museum-frederick", name: "Schifferstadt Architectural Museum",
      google_photo_url: undefined, google_photo_attribution: undefined };
    mocks.search.mockReturnValue([{ type: "page", score: 200, page: { title: "Official service first", href: "/contacts", blurb: "Actual first ranked fixture" } }, hit]);
    const html = renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q: "Schifferstadt" }) }));
    expect(html).not.toContain("data-search-place-lead");
    expect(html.indexOf("Official service first")).toBeLessThan(html.indexOf("Schifferstadt Architectural Museum"));
  });

  it("loads the event archive for an exact title without event trigger words", async () => {
    const eventPool = [{ slug: "radius-investor-showcase", title: "Radius Investor Showcase" }];
    mocks.eventSnapshot.mockResolvedValue({ publicEvents: eventPool, sourceHealth: { degraded: false } });
    await SearchPage({ searchParams: Promise.resolve({ q: "Radius Investor Showcase" }) });
    expect(mocks.eventSnapshot).toHaveBeenCalledOnce();
    // The shared envelope, not a database read per search.
    expect(mocks.eventSnapshot).toHaveBeenCalledWith(expect.any(Date), { timeoutMs: 2500, cache: true });
    expect(mocks.search).toHaveBeenCalledWith("Radius Investor Showcase", 80, eventPool, expect.objectContaining({ resultKind: "all" }));
  });

  it("answers a complete civic task without waiting for a stalled event archive", async () => {
    mocks.eventSnapshot.mockImplementation(() => new Promise(() => {}));
    mocks.search.mockReturnValue([paidPlaceHit(1)]);

    const html = renderToStaticMarkup(await SearchPage({
      searchParams: Promise.resolve({ q: "report a pothole", in: "brunswick" }),
    }));

    expect(mocks.eventSnapshot).not.toHaveBeenCalled();
    expect(mocks.search).toHaveBeenCalledWith("report a pothole", 80, [],
      expect.objectContaining({ municipality: "brunswick", resultKind: "all" }));
    expect(html).toContain("https://www.frederickcountymd.gov/8235/FCG-FixIT");
    expect(html).toContain("Official county and city answers");
    expect(html).not.toContain("Paid place 1");
    expect(html).not.toContain("The current event schedule is unavailable");
  }, 1_000);

  it("keeps mixed retrieval for a weak civic overlap", async () => {
    mocks.search.mockReturnValue([paidPlaceHit(1)]);
    const html = renderToStaticMarkup(await SearchPage({
      searchParams: Promise.resolve({ q: "water park" }),
    }));
    expect(mocks.eventSnapshot).toHaveBeenCalledOnce();
    expect(html).toContain("Paid place 1");
    expect(html).not.toContain("Official county and city answers");
  });

  it("preserves an explicit event retrieval even for a civic-shaped query", async () => {
    await SearchPage({ searchParams: Promise.resolve({ q: "report a pothole", kind: "event" }) });
    expect(mocks.eventSnapshot).toHaveBeenCalledOnce();
    expect(mocks.search).toHaveBeenCalledWith("report a pothole", 80, [],
      expect.objectContaining({ resultKind: "event" }));
  });

  it("passes an explicit Events selection into retrieval", async () => {
    await SearchPage({ searchParams: Promise.resolve({ q: "coffee", kind: "event" }) });
    expect(mocks.eventSnapshot).toHaveBeenCalledOnce();
    expect(mocks.search).toHaveBeenCalledWith("coffee", 80, [], expect.objectContaining({ resultKind: "event" }));
  });

  it.each(["place", "page"])("does not load event data for %s-only retrieval", async (kind) => {
    await SearchPage({ searchParams: Promise.resolve({ q: "coffee", kind }) });
    expect(mocks.eventSnapshot).not.toHaveBeenCalled();
    expect(mocks.search).toHaveBeenCalledWith("coffee", 80, undefined, expect.objectContaining({ resultKind: kind }));
  });

  it.each(["all", "event"])("retains verified partial events and the town/query in %s search", async (kind) => {
    const eventPool = [{ slug: "verified-event" }];
    mocks.eventSnapshot.mockResolvedValue({ publicEvents: eventPool, sourceHealth: {
      degraded: true, issues: [{ code: "event_archive_validation" }],
    } });
    const html = renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q: "showcase", in: "brunswick", kind }) }));
    expect(mocks.search).toHaveBeenCalledWith("showcase", 80, eventPool, expect.objectContaining({ municipality: "brunswick", resultKind: kind }));
    expect(html).toContain('data-search-event-coverage="partial"');
    expect(html).toContain("Some events could not be verified");
    expect(html).toContain('href="/events?in=brunswick"');
    expect(html).toContain("q=showcase&amp;in=brunswick");
    expect(html).not.toContain("There are no matches");
    expect(html).not.toContain("The current event schedule could not be checked");
  });

  it.each(["event_archive_timeout", "event_archive_stale"])("withholds %s fallback events without losing place matches", async (code) => {
    mocks.eventSnapshot.mockResolvedValue({ publicEvents: [{ slug: "fallback-seed" }], sourceHealth: { degraded: true, issues: [{ code }] } });
    mocks.search.mockReturnValue([paidPlaceHit(1)]);
    const html = renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q: "showcase", in: "brunswick" }) }));
    expect(mocks.search).toHaveBeenCalledWith("showcase", 80, [], expect.objectContaining({ municipality: "brunswick" }));
    expect(html).toContain('data-search-event-coverage="unavailable"');
    expect(html).toContain("Paid place 1");
    expect(html).toContain('href="/events?in=brunswick"');
  });

  it("keeps rejected reads on the search page without turning missing events into zero matches", async () => {
    mocks.eventSnapshot.mockRejectedValue(new Error("private database failure"));
    const html = renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q: "showcase", kind: "event" }) }));
    expect(mocks.search).toHaveBeenCalledWith("showcase", 80, [], expect.objectContaining({ resultKind: "event" }));
    expect(html).toContain('href="/events?in=county"');
    expect(html).toContain("The current event schedule could not be checked");
    expect(html).not.toContain("There are no matches");
    expect(html).not.toContain("private database failure");
  });

  it("links to the same dates and town from an unavailable next-weekend search", async () => {
    mocks.meta = { eventWindow: { label: "Next weekend", date: null, freeOnly: true, weekendLens: "weekend-2026-11-13" } };
    mocks.eventSnapshot.mockResolvedValue({ publicEvents: [], sourceHealth: { degraded: true, issues: [{ code: "event_archive_timeout" }] } });
    const html = renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q: "free events next weekend", in: "brunswick", kind: "event" }) }));
    expect(html).toContain("See next weekend’s events");
    expect(html).toContain('href="/events?in=brunswick&amp;lens=weekend-2026-11-13&amp;free=1"');
    expect(html).not.toContain("when=weekend");
  });
});

describe("an emergency", () => {
  beforeEach(() => {
    const hit = paidPlaceHit(1);
    if (hit.type !== "place") throw new Error("Expected place fixture");
    const open_status = { state: "open", closesAt: "20:30", closingSoon: false } as const;
    mocks.search.mockReset().mockReturnValue([{ ...hit, place: { ...hit.place, open_status } }]);
    mocks.meta = {};
    mocks.eventSnapshot.mockReset().mockResolvedValue({ publicEvents: [], sourceHealth: { degraded: false } });
  });
  const render = async (q: string) =>
    renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q, in: "brunswick" }) }));

  it.each([
    ["i want to die", ["988", "3016622255"]],
    ["my husband hits me", ["3016628800", "911"]],
    ["i smell gas", ["911"]],
    ["my baby is not breathing", ["911"]],
    ["my dog ate chocolate", ["3012008185", "3016622273"]],
  ])("puts the number to call above the list for %j", async (query, numbers) => {
    const html = await render(query);
    expect([...html.matchAll(/href="tel:(\d+)"/g)].slice(0, numbers.length).map(([, number]) => number)).toEqual(numbers);
    expect(html.indexOf(`href="tel:${numbers[0]}"`)).toBeLessThan(html.indexOf('href="/emergency"'));
  });

  it.each(["i want to die", "my husband hits me", "i smell gas", "my dog ate chocolate"])("lists no business for %j and waits for no event", async (query) => {
    expect(await render(query)).not.toContain("Paid place 1");
    expect(mocks.eventSnapshot).not.toHaveBeenCalled();
  });

  it("answers with the emergency rooms of the whole county, and with no car care shop for a cut hand", async () => {
    expect(await render("my baby is not breathing")).toContain("Paid place 1");
    expect(mocks.search).toHaveBeenCalledWith("emergency room", 80, [], expect.objectContaining({ municipality: null }));
    expect(await render("my son cut his hand")).not.toContain("Paid place 1");
    expect(mocks.search).toHaveBeenLastCalledWith("urgent care", 80, [], expect.objectContaining({ municipality: null }));
  });
});
