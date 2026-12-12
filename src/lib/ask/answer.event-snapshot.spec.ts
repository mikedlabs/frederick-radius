import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
const mocks = vi.hoisted(() => ({ snapshot: vi.fn(), assemble: vi.fn(), previewGate: vi.fn(), interpret: vi.fn() }));
vi.mock("@/lib/loaders/todayEventSnapshot", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/loaders/todayEventSnapshot")>(), loadEventArchiveSnapshot: mocks.snapshot,
}));
vi.mock("./before-show-astra", () => ({ isBeforeShowAstraPreviewRequest: mocks.previewGate, interpretBeforeShowAstra: mocks.interpret }));
vi.mock("@/lib/loaders/unifiedEvents", () => ({ assembleUnifiedEvents: mocks.assemble }));
import { askFrederick } from "./answer";
import { withAskResponsePresentation } from "./presentation";
import { FREDERICK_CENTER } from "@/lib/geo";
const event: EventWithMeta = {
  slug: "quasar-community-concert", title: "Quasarion", description: "A free concert tonight.",
  starts_at: "2026-07-31T22:00:00.000Z", ends_at: "2026-08-01T00:00:00.000Z",
  timezone: "America/New_York", venue_name: "Baker Park", address: "121 N Bentz St, Frederick, MD",
  geom: FREDERICK_CENTER, municipality: "frederick", category: "music", audience: [],
  is_free: true, source: "city-frederick", source_id: "archive-community-concert-1", is_verified: true,
  confidence: "verified", source_url: "https://www.cityoffrederickmd.gov/calendar", license: "official-public-source", first_seen_at: "2026-07-30T12:00:00Z",
  last_verified_at: "2026-07-31T14:00:00Z", geo_confidence: "exact_address",
  category_name: "Live music", municipality_name: "Frederick" };
const context = { origin: FREDERICK_CENTER, contextLabel: "Frederick", municipality: "frederick" };
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-07-31T20:00:00Z"));
  vi.stubEnv("ASK_AI_RUNTIME_ENABLED", "0");
  mocks.snapshot.mockResolvedValue({ publicEvents: [event], sourceHealth: { degraded: false, unavailable: [], issues: [] } });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected external request")));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("ordinary Ask durable calendar integration", () => {
  it("opens dinner planning only for a matching, eligible performance", async () => {
    const performance = { ...event, source_url: "https://www.cityoffrederickmd.gov/events/quasarion", published_time: "time" };
    mocks.snapshot.mockResolvedValue({ publicEvents: [performance], sourceHealth: { degraded: false, unavailable: [], issues: [] } });
    const result = await askFrederick("Where can we get dinner before Quasarion tonight?", context);
    expect(result.actions).toContainEqual({ kind: "open", label: "Compare dinner options", href: `/events/${event.slug}/before-the-show` });
    expect(result.sources.some(source => source.slug === event.slug)).toBe(true);
    expect(result.usedModel).toBe(false);
    expect(mocks.snapshot).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("carries requested meal, margin and delay into the comparison", async () => {
    const performance = { ...event, source_url: "https://www.cityoffrederickmd.gov/events/quasarion" };
    mocks.snapshot.mockResolvedValue({ publicEvents: [performance], sourceHealth: { degraded: false, unavailable: [], issues: [] } });
    const result = await askFrederick("Dinner before Quasarion tonight, a 45-minute meal, arrive 20 minutes early and start 10 minutes later", context);
    expect(result.actions?.[0].href).toBe(`/events/${event.slug}/before-the-show?meal=45&margin=20&delay=10`);
    expect(result.usedModel).toBe(false);
  });

  it("does not promise that timing evidence satisfies an extra dining request", async () => {
    const performance = { ...event, source_url: "https://www.cityoffrederickmd.gov/events/quasarion" };
    mocks.snapshot.mockResolvedValue({ publicEvents: [performance], sourceHealth: { degraded: false, unavailable: [], issues: [] } });
    const result = await askFrederick("Dinner before Quasarion tonight with outdoor seating", context);
    expect(result.sources.map(source => source.slug)).toEqual([event.slug]);
    expect(result.answer).toContain("confirm any other requirements");
  });

  it("resolves a ticket-holder’s question even when the title starts with Play", async () => {
    const performance = { ...event, title: "The Play That Goes Wrong", source_url: "https://www.cityoffrederickmd.gov/events/quasarion" };
    mocks.snapshot.mockResolvedValue({ publicEvents: [performance], sourceHealth: { degraded: false, unavailable: [], issues: [] } });
    const result = await askFrederick("We have tickets to The Play That Goes Wrong tonight. Can we fit dinner in first?", context);
    expect(result.actions?.[0].href).toBe(`/events/${event.slug}/before-the-show`);
    expect(result.usedModel).toBe(false);
  });

  it("uses the optional interpreter for wording the direct parser missed and keeps calculations local", async () => {
    const performance = { ...event, source_url: "https://www.cityoffrederickmd.gov/events/quasarion" };
    mocks.snapshot.mockResolvedValue({ publicEvents: [performance], sourceHealth: { degraded: false, unavailable: [], issues: [] } });
    mocks.previewGate.mockReturnValueOnce(true);
    mocks.interpret.mockResolvedValueOnce({ event: performance, inputs: { mealMinutes: 40, arrivalBufferMinutes: 10 } });
    const result = await askFrederick("Could we squeeze a 40-minute dinner in ahead of Quasarion and reach the venue 10 minutes early?", context);
    expect(result.usedModel).toBe(true);
    expect(result.actions?.[0].href).toBe(`/events/${event.slug}/before-the-show?meal=40&margin=10`);
    expect(mocks.interpret).toHaveBeenCalledOnce();
  });

  it("recovers from an unavailable interpreter without cascading into another provider", async () => {
    const performance = { ...event, source_url: "https://www.cityoffrederickmd.gov/events/quasarion" };
    mocks.snapshot.mockResolvedValue({ publicEvents: [performance], sourceHealth: { degraded: false, unavailable: [], issues: [] } });
    mocks.previewGate.mockReturnValueOnce(true);
    mocks.interpret.mockResolvedValueOnce(null);
    const result = await askFrederick("Could we squeeze dinner in ahead of Quasarion?", context);
    expect(result.usedModel).toBe(false);
    expect(result.sources.map(row => row.slug)).toEqual([event.slug]);
    expect(result.actions?.[0].href).toBe(`/events/${event.slug}/before-the-show`);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("offers distinct showtimes when the same title has two performances", async () => {
    const first = { ...event, source_url: "https://www.cityoffrederickmd.gov/events/quasarion" };
    const second = { ...first, slug: "quasar-late", starts_at: "2026-08-01T00:00:00Z", ends_at: "2026-08-01T02:00:00Z" };
    mocks.snapshot.mockResolvedValue({ publicEvents: [first, second], sourceHealth: { degraded: false, unavailable: [], issues: [] } });
    const result = await askFrederick("Dinner before Quasarion tonight", context);
    expect(result.answer).toContain("Which performance");
    expect(result.actions?.map(action => action.href)).toEqual([first, second].map(show => `/events/${show.slug}/before-the-show`));
    expect(new Set(result.actions?.map(action => action.label)).size).toBe(2);
  });

  it("keeps a missing or cancelled named show out of dinner results and carries partial calendar coverage", async () => {
    mocks.snapshot.mockResolvedValue({ publicEvents: [{ ...event, status: "cancelled" }], sourceHealth: { degraded: true, unavailable: [], issues: [] } });
    const result = await askFrederick("Dinner before Quasarion tonight", context);
    expect(result.sources).toEqual([]);
    expect(result.answer).toContain("could not fully verify");
    expect(result.actions).toContainEqual(expect.objectContaining({ href: "/events?in=frederick" }));
  });

  it("grounds a normal event answer in the archive without assembling publishers", async () => {
    const result = await askFrederick("What concerts are happening tonight?", context);
    expect(result.sources).toContainEqual(expect.objectContaining({ slug: event.slug }));
    expect(mocks.snapshot).toHaveBeenCalledWith(new Date("2026-07-31T20:00:00Z"), { timeoutMs: 1500 });
    expect(mocks.assemble).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it("uses the same durable calendar to identify a named event for parking", async () => {
    const result = await askFrederick("Where should I park for Quasarion?", context);
    expect(mocks.snapshot).toHaveBeenCalledOnce();
    expect(result.answer).toContain("Quasarion");
    expect(result.actions).toContainEqual(expect.objectContaining({ href: `/events/${event.slug}` }));
    expect(mocks.assemble).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });
  it("keeps a degraded named-event parking recovery in its explicit town instead of the selected town", async () => {
    mocks.snapshot.mockResolvedValue({ publicEvents: [{ ...event, municipality: "brunswick", municipality_name: "Brunswick",
      geom: { lng: -77.627, lat: 39.314 } }],
    sourceHealth: { degraded: true, unavailable: [], issues: [{ code: "event_archive_unavailable" }] } });
    const result = await askFrederick("Where should I park for Quasarion in Brunswick?", context);
    expect(result.answer).toContain("Quasarion is outside the downtown Frederick garage area");
    expect(result.sources).toEqual([]);
    expect(result.actions).toContainEqual(expect.objectContaining({ href: `/events/${event.slug}` }));
    expect(result.actions).toContainEqual(expect.objectContaining({ href: "/events?in=brunswick" }));
    expect(result.actions).not.toContainEqual(expect.objectContaining({ href: "/events?in=frederick" }));
    expect(mocks.snapshot).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
  });
  it("retains an explicit town in degraded parking recovery when the named event is unmatched", async () => {
    mocks.snapshot.mockResolvedValue({ publicEvents: [],
      sourceHealth: { degraded: true, unavailable: [], issues: [{ code: "event_archive_unavailable" }] } });
    const result = await askFrederick("Where should I park for Quasarion in Brunswick?", context);
    expect(result.answer).toContain("I couldn't identify");
    expect(result.sources).toEqual([]);
    expect(result.actions).toContainEqual(expect.objectContaining({ href: "/events?in=brunswick" }));
    expect(result.actions).not.toContainEqual(expect.objectContaining({ href: "/events?in=frederick" }));
    expect(mocks.snapshot).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
  });
  it("uses a matched event's town for degraded parking recovery without an explicit or selected town", async () => {
    mocks.snapshot.mockResolvedValue({ publicEvents: [{ ...event, title: "Zqvflux", municipality: "brunswick", municipality_name: "Brunswick",
      geom: { lng: -77.627, lat: 39.314 } }],
    sourceHealth: { degraded: true, unavailable: [], issues: [{ code: "event_archive_unavailable" }] } });
    const result = await askFrederick("Where should I park for Zqvflux?", { ...context, municipality: undefined });
    expect(result.actions).toContainEqual(expect.objectContaining({ href: `/events/${event.slug}` }));
    expect(result.actions).toContainEqual(expect.objectContaining({ href: "/events?in=brunswick" }));
    expect(mocks.snapshot).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
  });
  it("does not choose a nearest garage from an approximate event coordinate", async () => {
    mocks.snapshot.mockResolvedValue({ publicEvents: [{ ...event, geo_confidence: "area" }],
      sourceHealth: { degraded: false, unavailable: [], issues: [] } });
    const result = await askFrederick("Where should I park for Quasarion?", context);
    expect(mocks.snapshot).toHaveBeenCalledOnce();
    expect(result.answer).toContain("exact venue location is not verified");
    expect(result.sources).toEqual([]);
    expect(result.actions).toContainEqual(expect.objectContaining({ href: "/parking" }));
    expect(fetch).not.toHaveBeenCalled();
  });
  it("qualifies partial empty coverage in the always-visible presentation without claiming no events exist", async () => {
    mocks.snapshot.mockResolvedValue({ publicEvents: [], sourceHealth: { degraded: true,
      unavailable: ["secret diagnostic"], issues: [{ code: "event_archive_unavailable" }] } });
    const result = withAskResponsePresentation(await askFrederick("What concerts are happening tonight?", context), "Concerts tonight");
    expect(result.presentation?.summary).toBe("I could not fully verify the event calendar.");
    expect(result.answer).not.toMatch(/no events|nothing happening|secret diagnostic/i);
    expect(result.actions?.some(action => action.kind === "open" && action.href.startsWith("/events"))).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(["Coffee right now", "Report a pothole"])("does not read the event archive for %s", async query => {
    await askFrederick(query, context);
    expect(mocks.snapshot).not.toHaveBeenCalled(); expect(mocks.assemble).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
