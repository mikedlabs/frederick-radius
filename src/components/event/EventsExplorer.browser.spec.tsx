// @vitest-environment jsdom
import { act, StrictMode, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EventsExplorer from "./EventsExplorer";
import { SCHEDULE_PREVIEW_SIZE, firstScheduleRows } from "./scheduleOrder";
import type { EventWithMeta } from "@/lib/loaders/events";
import { eventIdentity, summarizeEventsForBrowse } from "@/lib/events/browsePayload";
import { linkedEventReturnTo, readLinkedEventMap } from "./linkedEventLocation";
import { EVENTS_BROWSE_TIMEOUT_MS } from "@/lib/events/fetchBrowse";
import { HISTORY_LAYER_URL_RESTORED } from "@/hooks/useReversibleHistoryLayer";
import { cancelPrimaryTabResume, preparePrimaryTabResume, rememberPrimaryTab } from "@/lib/primary-tab-session";

const recommendationContext = vi.hoisted(() => ({
  origin: null as { lat: number; lng: number } | null,
  featured: new Set<string>(),
  actualDisplay: false,
}));
vi.mock("@/lib/events/featured", () => ({
  featuredEventSlugs: () => recommendationContext.featured,
}));

// Keep the real explorer, filtering, request deadline and reconciliation.
// Map providers and other presentation-only dependencies are not needed here.
vi.mock("@/hooks/useGeolocation", () => ({
  GEOLOCATION_CHANGE_EVENT: "fr:geolocation-change",
  readCachedPosition: () => recommendationContext.origin,
  useGeolocation: () => ({ state: { status: "idle" }, request: vi.fn() }),
}));
vi.mock("./EventSheetBoundary", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("./EventCard", () => ({ default: ({ event, variant }: { event: EventWithMeta; variant?: string }) =>
  <a href={"/events/" + event.slug} data-test-card-variant={variant ?? "default"} data-test-card-start={event.starts_at}>{event.title}</a> }));
vi.mock("./EventAgenda", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./EventAgenda")>();
  const ActualAgenda = actual.default;
  return { ...actual, default: (props: ComponentProps<typeof ActualAgenda>) => recommendationContext.actualDisplay
    ? <ActualAgenda {...props} />
    : <div data-test-agenda-events={JSON.stringify(props.events.map((row) => [row.slug, row.starts_at, row.ends_at]))} /> };
});
vi.mock("./EventsMap", () => ({ default: ({ events, onSelect }: ComponentProps<typeof import("./EventsMap").default>) =>
  <div role="group" aria-label="Test map pins">{events.map(pin => (
    <button key={pin.id} type="button" data-test-pin={pin.id} onClick={() => onSelect?.(pin.id)}>{pin.title}</button>
  ))}</div> }));
vi.mock("./EventsBoardDock", async (importOriginal) => {
  const ActualDock = (await importOriginal<typeof import("./EventsBoardDock")>()).default;
  return { default: (props: ComponentProps<typeof ActualDock>) => {
    if (recommendationContext.actualDisplay) return <ActualDock {...props} />;
    const { filters, applyFilters, filteredCount, countComplete, view, setView, setSort } = props;
    const { q, town, lens, cat } = filters;
    return <div data-test-dock data-view={view} data-town={town ?? "county"} data-time={lens} data-category={cat ?? "all"} data-count={filteredCount} data-complete={String(countComplete)}>
      <input aria-label="Filter the events shown" value={q} onChange={(event) => applyFilters({ ...filters, q: event.currentTarget.value }, false)} />
      <button type="button" onClick={() => setView("calendar")}>Calendar test view</button>
      <button type="button" onClick={() => setSort("time")}>Soonest test sort</button>
    </div>;
  } };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const nowISO = "2026-10-12T14:00:00.000Z";
const fixtureClock = () => Date.parse(nowISO);
const bounds = { now: Date.parse(nowISO), next24: Date.parse("2026-10-13T04:00:00.000Z"), weekendStart: Date.parse("2026-10-16T21:00:00.000Z"), weekendEnd: Date.parse("2026-10-19T04:00:00.000Z"), live: new Set<string>() };
type SourceHealth = ComponentProps<typeof EventsExplorer>["sourceHealth"];
const healthy: SourceHealth = { degraded: false, unavailable: [] };
const degraded: SourceHealth = { degraded: true, unavailable: ["promoted-archive"] };
function listedEvent(slug = "recovered-concert", municipality = "thurmont", title = "Recovered concert"): EventWithMeta {
  return {
    slug, title, description: "A local event.", starts_at: "2026-10-12T18:00:00.000Z", ends_at: "2026-10-12T20:00:00.000Z",
    timezone: "America/New_York", venue_name: "Test venue", address: "1 Main Street", geom: { lng: -77.41, lat: 39.41 },
    municipality, category: "music", audience: [], is_free: true, source: "manual", is_verified: true, source_id: slug,
    source_url: "https://example.com/events", license: "test", confidence: "curated", first_seen_at: nowISO, last_verified_at: nowISO,
    geo_confidence: "venue_match", category_name: "Music", municipality_name: municipality === "thurmont" ? "Thurmont" : "Frederick",
  };
}
function props(events: EventWithMeta[] = [], health = degraded, total = events.length): ComponentProps<typeof EventsExplorer> {
  return {
    events, liveSlugs: [], categories: [{ slug: "music", name: "Music" }], towns: [{ slug: "thurmont", name: "Thurmont" }, { slug: "frederick", name: "Frederick" }],
    summary: { ...summarizeEventsForBrowse(events, bounds), totalCount: total }, sourceHealth: health, nowISO, clock: fixtureClock,
    next24ISO: new Date(bounds.next24).toISOString(), weekendStartISO: new Date(bounds.weekendStart).toISOString(), weekendEndISO: new Date(bounds.weekendEnd).toISOString(),
  };
}
const payload = (events = [listedEvent()], sourceHealth = healthy) => Response.json({ events, sourceHealth, liveSlugs: [], generatedAt: nowISO });

let root: Root;
let host: HTMLDivElement;
let request: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(() => {
  recommendationContext.origin = null;
  recommendationContext.featured.clear();
  recommendationContext.actualDisplay = false;
  window.localStorage.clear();
  window.sessionStorage.clear();
  cancelPrimaryTabResume();
  document.cookie = "fr_scope=; path=/; max-age=0";
  window.history.replaceState(null, "", "/events");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  request = vi.fn<typeof fetch>(async () => payload()); vi.stubGlobal("fetch", request);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  document.cookie = "fr_scope=; path=/; max-age=0";
  vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers();
});
async function render(options = props(), strict = false) {
  await act(async () => root.render(strict ? <StrictMode><EventsExplorer {...options} /></StrictMode> : <EventsExplorer {...options} />));
}
const eventLinks = () => [...host.querySelectorAll<HTMLAnchorElement>('a[href^="/events/"]')].map((link) => link.getAttribute("href"));

describe("Events primary-tab continuity", () => {
  it("reconciles the committed filter URL after an earlier pop read queued old filters", async () => {
    window.history.replaceState(null, "", "/events?in=thurmont&lens=today&free=true");
    await render(props([listedEvent(), { ...listedEvent("paid-concert"), is_free: false }], healthy));
    expect(eventLinks()).toEqual(["/events/recovered-concert"]);
    await act(async () => {
      window.history.replaceState(null, "", "/events?in=thurmont&lens=today");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(eventLinks()).toContain("/events/paid-concert");
    await act(async () => {
      window.history.replaceState(null, "", "/events?in=thurmont&lens=today&free=true");
      window.dispatchEvent(new Event(HISTORY_LAYER_URL_RESTORED));
    });
    expect(eventLinks()).toEqual(["/events/recovered-concert"]);
    expect(window.location.search).toContain("free=true");
  });
  it.each([false, true])("resumes private search/view after a filter-only URL change, with direct links independent (StrictMode %s)", async strict => {
    window.history.replaceState(null, "", "/events?in=thurmont&lens=today");
    const options = props([listedEvent(), listedEvent("needle-concert", "thurmont", "Needle concert")], healthy);
    await render(options, strict);
    const input = host.querySelector("input")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setValue.call(input, "needle"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => [...host.querySelectorAll("button")].find(node => node.textContent === "Calendar test view")!.click());
    await act(async () => [...host.querySelectorAll("button")].find(node => node.textContent === "Soonest test sort")!.click());
    const href = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    expect(new URLSearchParams(window.location.search).get("sort")).toBe("time");
    rememberPrimaryTab(href, 215);
    await act(async () => root.unmount());
    window.history.replaceState(null, "", "/map");
    expect(preparePrimaryTabResume("/events")?.href).toBe(href);
    window.history.replaceState(null, "", href);
    root = createRoot(host);
    await render(options, strict);
    expect(host.querySelector<HTMLInputElement>("input")?.value).toBe("needle");
    expect(host.querySelector("[data-test-dock]")?.getAttribute("data-view")).toBe("calendar");
    expect(eventLinks()).not.toContain("/events/recovered-concert");
    expect(window.location.search).not.toContain("needle");
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain("needle");

    await act(async () => root.unmount());
    cancelPrimaryTabResume();
    window.history.replaceState(null, "", "/events?in=frederick");
    root = createRoot(host);
    await render(options, strict);
    expect(host.querySelector<HTMLInputElement>("input")?.value).toBe("");
    expect(host.querySelector("[data-test-dock]")?.getAttribute("data-view")).toBe("list");
    expect(host.querySelector("[data-test-dock]")?.getAttribute("data-town")).toBe("frederick");
  });
});

describe("Linked Events map navigation", () => {
  const current = () => window.location.pathname + window.location.search + window.location.hash;
  const selection = () => host.querySelector("[data-selected-occurrence]")?.getAttribute("data-selected-occurrence");
  const detail = () => host.querySelector<HTMLAnchorElement>("[data-selected-occurrence] a")!;

  it("preserves the actual next weekend, free admission and area through the list, map and Back", async () => {
    recommendationContext.actualDisplay = true;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    window.history.replaceState(null, "", "/events?in=thurmont&lens=next-weekend&free=1");
    const show = { ...listedEvent("weekend-show"), starts_at: "2026-10-23T21:00:00Z", ends_at: "2026-10-23T23:00:00Z" };
    const board = "/events?in=thurmont&lens=weekend-2026-10-23&free=true";
    await render(props([
      show, { ...show, slug: "paid", is_free: false }, { ...show, slug: "other-town", municipality: "frederick" },
      { ...show, slug: "this-weekend", starts_at: "2026-10-17T17:00:00Z", ends_at: "2026-10-17T18:00:00Z" },
      { ...show, slug: "sunday", starts_at: "2026-10-25T20:00:00Z", ends_at: "2026-10-25T21:00:00Z" },
    ], healthy));
    expect(current()).toBe(board);
    expect(host.querySelector(".eb-title")?.textContent).toBe("Oct 23–25");
    expect(eventLinks()).toEqual(["/events/weekend-show", "/events/sunday"]);
    const toggle = host.querySelector<HTMLButtonElement>("[data-events-map-toggle]")!;
    await act(async () => toggle.click());
    expect(current()).toBe(board + "#events-map");
    expect(host.querySelectorAll("[data-test-pin]")).toHaveLength(2);
    await act(async () => host.querySelector<HTMLButtonElement>(`[data-test-pin="${eventIdentity(show)}"]`)!.click());
    expect(new URL(detail().href).searchParams.get("returnTo")).toBe(linkedEventReturnTo(board, eventIdentity(show)));
    await act(async () => {
      window.history.replaceState(null, "", board);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(current()).toBe(board);
    expect(eventLinks()).toEqual(["/events/weekend-show", "/events/sunday"]);
  });

  it("enters and leaves the map in one tap while keeping the scoped board and its Today return", async () => {
    recommendationContext.actualDisplay = true;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const board = "/events?returnTo=%2Ftoday&in=thurmont&free=true";
    window.history.replaceState(null, "", board + "&q=private-term&unknown=unused");
    const first = listedEvent("morning-show"), second = listedEvent("evening-show");
    await render(props([first, second, listedEvent("other-town", "frederick")], healthy));
    const toggle = host.querySelector<HTMLButtonElement>("[data-events-map-toggle]")!;
    expect(toggle.closest("details")).toBeNull();
    expect(toggle.getAttribute("aria-label")).toBe("Show events on map");
    await act(async () => toggle.click());
    expect(current()).toBe(board + "#events-map");
    expect(detail().href).not.toMatch(/private-term|unknown|unused/);
    expect(toggle.getAttribute("aria-label")).toBe("Show event list");
    expect(host.querySelector("[data-events-overview], [data-events-primary-lead]")).toBeNull();
    expect(host.querySelectorAll("[data-test-pin]")).toHaveLength(2);
    await act(async () => host.querySelector<HTMLButtonElement>(`[data-test-pin="${eventIdentity(second)}"]`)!.click());
    expect(selection()).toBe(eventIdentity(second));
    const selectedUrl = new URL(detail().href);
    expect(selectedUrl.pathname).toBe("/events/evening-show");
    expect(selectedUrl.searchParams.get("returnTo")).toBe(linkedEventReturnTo(board, eventIdentity(second)));
    expect(selectedUrl.searchParams.get("returnTo")).toBe(current());
    await act(async () => toggle.click());
    expect(current()).toBe(board);
    expect(host.querySelector("[data-linked-events]")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps the selected performance across a Saved tab visit without overriding a shared map link", async () => {
    const first = listedEvent("repeat-show");
    const later = { ...first, starts_at: "2026-10-12T23:00:00.000Z", ends_at: "2026-10-13T01:00:00.000Z" };
    const options = props([first, later], healthy);
    const board = "/events?in=thurmont";
    window.history.replaceState(null, "", board + "#events-map");
    await render(options);
    await act(async () => host.querySelector<HTMLButtonElement>('[data-test-pin="' + eventIdentity(later) + '"]')!.click());
    const chosen = linkedEventReturnTo(board, eventIdentity(later));
    expect(current()).toBe(chosen);
    rememberPrimaryTab(current(), 215);
    await act(async () => root.unmount());
    window.history.replaceState(null, "", "/my-radius");
    const resume = preparePrimaryTabResume("/events")!;
    expect(resume.href).toBe(board);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("repeat-show");

    window.history.replaceState(null, "", resume.href);
    root = createRoot(host);
    await render(options, true);
    expect(selection()).toBe(eventIdentity(later));
    expect(current()).toBe(chosen);
    expect(new URL(detail().href).searchParams.get("returnTo")).toBe(chosen);

    await act(async () => root.unmount());
    window.history.replaceState(null, "", linkedEventReturnTo(board, eventIdentity(first)));
    root = createRoot(host);
    await render(options);
    expect(selection()).toBe(eventIdentity(first));
    expect(request).not.toHaveBeenCalled();
  });

  it("recovers the exact later occurrence from a single continuation and restores different selections on Back", async () => {
    const first = listedEvent("repeat-show");
    const later = { ...first, starts_at: "2026-10-13T18:00:00.000Z", ends_at: "2026-10-13T20:00:00.000Z" };
    const board = "/events?in=thurmont";
    const deep = linkedEventReturnTo(board, eventIdentity(later));
    window.history.replaceState(null, "", deep);
    let fulfill!: (r: Response) => void;
    request.mockImplementationOnce(() => new Promise<Response>(resolve => { fulfill = resolve; }));
    await render(props([first], healthy, 2));
    expect(current()).toBe(deep);
    expect(host.textContent).not.toContain("no longer in these results");
    await act(async () => fulfill(payload([first, later])));
    expect(selection()).toBe(eventIdentity(later));
    expect(new URL(detail().href).searchParams.get("returnTo")).toBe(deep);
    await act(async () => {
      window.history.replaceState(null, "", linkedEventReturnTo(board, eventIdentity(first)));
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(selection()).toBe(eventIdentity(first));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("keeps search private on a detail round trip and starts a fresh visit without it", async () => {
    const needle = listedEvent("featured-concert", "thurmont", "Needle performance");
    const options = props([listedEvent(), needle], healthy);
    const board = "/events?in=thurmont";
    window.history.replaceState(null, "", board + "#events-map");
    await render(options);
    const input = host.querySelector<HTMLInputElement>("input")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setValue.call(input, "needle"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    const href = detail().href;
    const returnTo = new URL(href).searchParams.get("returnTo")!;
    // Suppress jsdom navigation after the real capture handlers run.
    detail().addEventListener("click", event => event.preventDefault(), { once: true });
    await act(async () => detail().click());
    expect(current()).toBe(returnTo);
    expect(returnTo).toBe(linkedEventReturnTo(board, eventIdentity(needle)));
    await act(async () => root.unmount());
    window.history.replaceState(null, "", new URL(href).pathname + new URL(href).search);
    window.history.replaceState(null, "", returnTo);
    root = createRoot(host);
    await render(options);
    expect(host.querySelector<HTMLInputElement>("input")?.value).toBe("needle");
    expect(selection()).toBe(eventIdentity(needle));
    expect(href + JSON.stringify(window.history.state) + JSON.stringify({ ...sessionStorage })).not.toContain("needle");
    await act(async () => root.unmount());
    root = createRoot(host);
    await render(options);
    expect(host.querySelector<HTMLInputElement>("input")?.value).toBe("");
    expect(selection()).toBe(eventIdentity(needle));
  });

  it("identifies a missing occurrence after complete coverage and clears it when the visitor chooses another result", async () => {
    const archived = listedEvent("past-show"), other = listedEvent();
    const direct = linkedEventReturnTo("/events?in=thurmont", eventIdentity(archived));
    window.history.replaceState(null, "", direct);
    await render(props([other], healthy));
    expect(host.textContent).toContain("The linked event is no longer in these results. Other events are shown below.");
    expect(current()).toBe(direct);
    await act(async () => host.querySelector<HTMLButtonElement>("[data-test-pin]")!.click());
    expect(host.textContent).not.toContain("no longer in these results");
    expect(current()).toBe(linkedEventReturnTo("/events?in=thurmont", eventIdentity(other)));
    expect(request).not.toHaveBeenCalled();
  });

  it("accepts only an occurrence in the map fragment, including offset timestamps", () => {
    const id = "a-show@@2026-12-12T19:00:00-05:00";
    expect(readLinkedEventMap(new URL(linkedEventReturnTo("/events#main-content", id), "https://example.test").hash)).toEqual({ selectedId: id });
    for (const hash of ["#events-map=%", "#events-map=private%20search", "#events-map=a-show%40%40invalid"]) {
      expect(readLinkedEventMap(hash)).toEqual({ selectedId: null });
    }
    expect(readLinkedEventMap("#main-content")).toBeNull();
  });
});

// These mounted regressions must recover without clicking a filter or retry.
describe("Events passive empty-snapshot recovery", () => {
  it.each([false, true])("recovers an empty degraded board once with ordinary browse (StrictMode %s)", async (strict) => {
    await render(props(), strict);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("/api/events/browse", expect.objectContaining({ headers: { Accept: "application/json" }, signal: expect.any(AbortSignal) }));
    expect(request.mock.calls[0][1]).not.toHaveProperty("cache", "no-store");
    expect(eventLinks()).toContain("/events/recovered-concert");
    expect(host.querySelector('[data-events-complete="true"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Why these results are partial");
    await render(props(), strict);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("accepts a healthy empty runtime answer without an automatic retry", async () => {
    request.mockResolvedValue(payload([])); await render();
    expect(host.textContent).toContain("No upcoming events are listed");
    expect(host.querySelector('[data-events-complete="true"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Why these results are partial");
    await render(); expect(request).toHaveBeenCalledTimes(1);
  });
  it("does not request a healthy empty calendar", async () => {
    await render(props([], healthy));
    expect(host.textContent).toContain("No upcoming events are listed"); expect(request).not.toHaveBeenCalled();
  });
  it("keeps a healthy compact preview without an extra request", async () => {
    await render(props([listedEvent()], healthy, 100));
    expect(eventLinks()).toContain("/events/recovered-concert"); expect(request).not.toHaveBeenCalled();
  });
  it("keeps known degraded partial rows without a passive fan-out", async () => {
    await render(props([listedEvent()], degraded, 100));
    expect(eventLinks()).toContain("/events/recovered-concert");
    expect(host.textContent).toContain("Why these results are partial"); expect(request).not.toHaveBeenCalled();
  });
  it.each(["event_archive_unavailable", "event_archive_timeout"] as const)(
    "passively recovers once when SSR served curated fallback rows after %s",
    async (code) => {
      const archiveFallback = {
        degraded: true,
        unavailable: ["The event schedule is temporarily unavailable."],
        issues: [{ code, message: "The event schedule is temporarily unavailable." }],
      };
      const seed = listedEvent("seed-curated-event", "frederick", "Curated seed");
      await render(props([seed], archiveFallback, 1));
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        "/api/events/browse",
        expect.objectContaining({ headers: { Accept: "application/json" } }),
      );
      expect(eventLinks()).toContain("/events/recovered-concert");
      expect(host.querySelector('[data-events-complete="true"]')).not.toBeNull();
    },
  );
  it("keeps a degraded runtime response qualified and makes no automatic retry", async () => {
    request.mockResolvedValue(payload([listedEvent()], degraded)); await render();
    expect(eventLinks()).toContain("/events/recovered-concert");
    expect(host.querySelector('[data-events-complete="false"]')).not.toBeNull();
    expect(host.textContent).toContain("Why these results are partial");
    await render(); expect(request).toHaveBeenCalledTimes(1);
  });
  it.each(["transport", "malformed"])("keeps a failed %s read partial and leaves explicit Retry usable", async (failure) => {
    if (failure === "transport") request.mockRejectedValueOnce(new Error("Offline"));
    else request.mockResolvedValueOnce(Response.json({ events: null, sourceHealth: healthy }));
    await render();
    expect(host.querySelector('[data-events-complete="false"]')).not.toBeNull();
    expect(host.textContent).toContain("Event schedule unavailable");
    expect(host.textContent).not.toContain("Why these results are partial");
    const retry = [...host.querySelectorAll("button")].find((button) => button.textContent === "Retry")!;
    expect(retry).toBeDefined(); expect(retry.disabled).toBe(false);
    await render(); expect(request).toHaveBeenCalledTimes(1);
    await act(async () => retry.click());
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1][0]).toBe("/api/events/browse?refresh=1");
    expect(eventLinks()).toContain("/events/recovered-concert");
  });
  it("gives an empty archive timeout truthful recovery and official calendars, then replaces it after an explicit retry", async () => {
    const archiveTimeout = {
      degraded: true,
      unavailable: ["The event schedule is taking longer than expected to load."],
      issues: [{ code: "event_archive_timeout", message: "The event schedule is taking longer than expected to load." }],
    };
    request.mockResolvedValueOnce(payload([], archiveTimeout));
    await render(props([], archiveTimeout));
    expect(request).toHaveBeenCalledTimes(1);
    expect(eventLinks()).toEqual([]);
    expect(host.textContent).toContain("Event schedule unavailable");
    expect(host.textContent).not.toContain("No upcoming events are listed");
    expect(host.textContent).not.toContain("kept the last available events");
    expect(host.textContent).not.toContain("Some live calendars did not answer");
    const official = [...host.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')];
    expect(official.map((link) => link.href)).toEqual([
      "https://www.frederickcountymd.gov/calendar.aspx",
      "https://www.celebratefrederick.com/events/",
    ]);
    for (const link of official) {
      expect(link.relList.contains("noopener")).toBe(true);
      expect(link.relList.contains("noreferrer")).toBe(true);
    }
    const retry = [...host.querySelectorAll("button")].find((button) => button.textContent === "Check the calendar again")!;
    expect(retry).toBeDefined();
    await act(async () => retry.click());
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1][0]).toBe("/api/events/browse?refresh=1");
    expect(eventLinks()).toContain("/events/recovered-concert");
    expect(host.textContent).not.toContain("Event schedule unavailable");
    expect(host.querySelector('a[href="https://www.frederickcountymd.gov/calendar.aspx"]')).toBeNull();
  });
  it("keeps known events after an empty timeout response without blaming publisher calendars", async () => {
    const archiveTimeout = {
      degraded: true,
      unavailable: ["The event schedule is taking longer than expected to load."],
      issues: [{ code: "event_archive_timeout", message: "The event schedule is taking longer than expected to load." }],
    };
    request.mockResolvedValueOnce(payload([], archiveTimeout));
    await render(props([listedEvent()], degraded, 100));
    expect(request).not.toHaveBeenCalled();
    const retry = [...host.querySelectorAll("button")].find((button) => button.textContent === "Check again")!;
    await act(async () => retry.click());
    expect(request).toHaveBeenCalledTimes(1);
    expect(eventLinks()).toContain("/events/recovered-concert");
    expect(host.querySelector('[data-events-complete="false"]')).not.toBeNull();
    expect(host.textContent).toContain("The saved event schedule is incomplete.");
    expect(host.textContent).not.toContain("Event schedule unavailable");
    expect(host.textContent).not.toContain("Some live calendars did not answer");
    expect(host.querySelector('a[href="https://www.frederickcountymd.gov/calendar.aspx"]')).toBeNull();
  });
  it("keeps filtered-out partial rows distinct from an unavailable archive", async () => {
    window.history.replaceState(null, "", "/events?in=frederick");
    request.mockResolvedValue(payload([listedEvent()], degraded));
    await render(props([listedEvent()], degraded, 100));
    expect(host.querySelector("[data-test-dock]")?.getAttribute("data-town")).toBe("frederick");
    expect(eventLinks()).toEqual([]);
    expect(host.textContent).toContain("No matches in the events loaded so far");
    expect(host.textContent).not.toContain("Event schedule unavailable");
    expect(host.querySelector('a[href="https://www.frederickcountymd.gov/calendar.aspx"]')).toBeNull();
  });
  it("restores deep-link town/time/category before the deduplicated request and preserves them on recovery", async () => {
    window.history.replaceState(null, "", "/events?in=thurmont&lens=today&cats=music&free=1");
    request.mockImplementation(async () => {
      const dock = host.querySelector("[data-test-dock]")!;
      expect(host.querySelector('[data-events-interaction-ready="true"]')).not.toBeNull();
      expect(dock.getAttribute("data-town")).toBe("thurmont"); expect(dock.getAttribute("data-time")).toBe("today"); expect(dock.getAttribute("data-category")).toBe("music");
      return payload([listedEvent(), listedEvent("other-town", "frederick", "Wrong town")]);
    });
    await render(); expect(request).toHaveBeenCalledTimes(1);
    expect(eventLinks()).toContain("/events/recovered-concert"); expect(eventLinks()).not.toContain("/events/other-town");
    expect(new URLSearchParams(window.location.search).get("in")).toBe("thurmont");
    expect(new URLSearchParams(window.location.search).get("lens")).toBe("today");
    expect(new URLSearchParams(window.location.search).get("cats")).toBe("music");
    expect(new URLSearchParams(window.location.search).get("free")).toBe("true");
  });
  it("preserves a query typed during the pending read, input focus and scroll", async () => {
    let resolve!: (response: Response) => void;
    request.mockImplementation(() => new Promise((complete) => { resolve = complete; }));
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    await render();
    const input = host.querySelector("input")!; input.focus();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => { setValue.call(input, "needle"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => resolve(payload([listedEvent(), listedEvent("needle-concert", "thurmont", "Needle concert")])));
    expect(input.value).toBe("needle"); expect(document.activeElement).toBe(input); expect(scroll).not.toHaveBeenCalled();
    expect(eventLinks()).toContain("/events/needle-concert"); expect(eventLinks()).not.toContain("/events/recovered-concert"); expect(request).toHaveBeenCalledTimes(1);
  });
  it("releases a hung passive read at the existing deadline without retrying", async () => {
    vi.useFakeTimers(); request.mockImplementation(() => new Promise(() => {}));
    await render(); expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(EVENTS_BROWSE_TIMEOUT_MS); });
    expect(request.mock.calls[0][1]!.signal!.aborted).toBe(true);
    expect(host.textContent).toContain("Event schedule unavailable");
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    await render(); expect(request).toHaveBeenCalledTimes(1);
  });
});

describe("The default dated schedule", () => {
  it.each([0, 1, SCHEDULE_PREVIEW_SIZE])(
    "recovers one incomplete dated preview after expiry with %i valid rows left",
    async (remaining) => {
      let instant = bounds.now;
      const first = listedEvent("afternoon");
      const later = Array.from({ length: remaining + 1 }, (_, index) => ({
        ...listedEvent("tonight-" + index),
        starts_at: new Date(Date.parse("2026-10-12T22:00:00Z") + index * 60_000).toISOString(),
        ends_at: "2026-10-13T01:00:00Z",
      }));
      const preview = [first, ...later.slice(0, remaining)];
      request.mockImplementation(async () => payload(later));
      await render({ ...props(preview, healthy, preview.length + 1), clock: () => instant }, true);
      expect(request).not.toHaveBeenCalled();
      instant = Date.parse("2026-10-12T20:05:00Z");
      await act(async () => document.dispatchEvent(new Event("visibilitychange")));
      expect(eventLinks()).not.toContain("/events/afternoon");
      const reads = remaining === SCHEDULE_PREVIEW_SIZE ? 0 : 1;
      expect(request).toHaveBeenCalledTimes(reads);
      if (reads) {
        expect(eventLinks()).toContain("/events/tonight-" + remaining);
        expect(request.mock.calls[0][0]).toBe("/api/events/browse");
        expect(request.mock.calls[0][1]?.cache).not.toBe("no-store");
      }
      await act(async () => window.dispatchEvent(new Event("pageshow")));
      expect(request).toHaveBeenCalledTimes(reads);
    },
  );

  it("uses the cached continuation once if an already stale first page fails to recover", async () => {
    const expired = listedEvent("ended");
    request.mockRejectedValue(new Error("offline"));
    await render({ ...props([expired], healthy, 2), clock: () => Date.parse("2026-10-12T21:00:00Z") }, true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    await act(async () => window.dispatchEvent(new Event("pageshow")));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("does not passively promote degraded rows on expiry", async () => {
    let instant = Date.parse("2026-10-12T19:00:00Z");
    const row = listedEvent("afternoon");
    await render({ ...props([row], degraded, 2), clock: () => instant });
    expect(eventLinks()).toContain("/events/afternoon");
    expect(request).not.toHaveBeenCalled();
    instant = Date.parse("2026-10-12T20:05:00Z");
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(eventLinks()).not.toContain("/events/afternoon");
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps the first page in chronological order across Eastern days and excludes expired sessions", async () => {
    recommendationContext.actualDisplay = true;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const late = { ...listedEvent("late"), starts_at: "2026-10-13T00:00:00Z", ends_at: "2026-10-13T02:00:00Z" };
    const early = { ...listedEvent("early"), starts_at: "2026-10-12T22:30:00Z", ends_at: "2026-10-13T00:30:00Z" };
    const next = { ...listedEvent("next"), starts_at: "2026-10-13T17:00:00Z", ends_at: "2026-10-13T19:00:00Z" };
    const expired = { ...listedEvent("old"), starts_at: "2026-10-12T10:00:00Z", ends_at: "2026-10-12T11:00:00Z" };
    await render(props([next, late, expired, early], healthy));
    expect(host.querySelector("[data-events-panorama] img")?.getAttribute("alt")).toBe("");
    expect(host.querySelector("[data-events-overview]")).toBeNull();
    expect([...host.querySelectorAll("[data-events-day] h2")].map(h => h.textContent)).toEqual(["Tonight · Oct 12", "Tomorrow · Oct 13"]);
    expect(eventLinks()).toEqual(["/events/early", "/events/late", "/events/next"]);
    expect(host.querySelectorAll('[data-test-card-variant="schedule"]')).toHaveLength(3);
    expect(new URLSearchParams(window.location.search).get("sort")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("includes the earliest dated starts even when the ranking preview omitted them, then expands once", async () => {
    const rows = Array.from({ length: SCHEDULE_PREVIEW_SIZE + 2 }, (_, index) => ({
      ...listedEvent("show-" + index),
      starts_at: new Date(Date.parse("2026-10-12T18:00:00Z") + index * 60_000).toISOString(),
    }));
    const preview = firstScheduleRows([...rows].reverse(), bounds.now);
    expect(preview).toEqual(rows.slice(0, SCHEDULE_PREVIEW_SIZE));
    request.mockImplementation(async () => payload(rows));
    await render(props(preview, healthy, rows.length));
    expect(request).not.toHaveBeenCalled();
    expect(eventLinks()).toHaveLength(SCHEDULE_PREVIEW_SIZE);
    const more = host.querySelector<HTMLButtonElement>("[data-events-schedule] button")!;
    await act(async () => more.click());
    expect(request).toHaveBeenCalledTimes(1);
    expect(eventLinks()).toHaveLength(rows.length);
    await act(async () => more.click());
    expect(eventLinks()).toHaveLength(SCHEDULE_PREVIEW_SIZE);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("opens a shared weekend link with the matching heading and no extra order parameter", async () => {
    recommendationContext.actualDisplay = true;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    window.history.replaceState(null, "", "/events?in=frederick&when=weekend");
    const weekend = { ...listedEvent("weekend", "frederick"), starts_at: "2026-10-17T14:00:00Z", ends_at: "2026-10-17T16:00:00Z" };
    await render(props([listedEvent(), weekend], healthy));
    expect(host.querySelector(".eb-title")?.textContent).toBe("This weekend");
    expect(eventLinks()).toEqual(["/events/weekend"]);
    expect(new URLSearchParams(window.location.search).get("sort")).toBeNull();
  });
});

describe("Recommended attendance promotion through the mounted explorer", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/events?sort=recommended");
  });
  const weak = () => ({ ...listedEvent("off-campus-offer", "frederick", "Film festival tickets"),
    venue_name: "Off Campus", starts_at: "2026-10-12T17:00:00.000Z", ends_at: "2026-10-12T19:00:00.000Z" });
  const named = () => ({ ...listedEvent("named-concert", "frederick", "Concert"),
    venue_name: "Community Hall", starts_at: "2026-10-12T23:00:00.000Z", ends_at: "2026-10-13T01:00:00.000Z", geo_confidence: "area" as const });
  const leadLinks = () => [...host.querySelectorAll<HTMLAnchorElement>('[data-events-overview-pick="lead"] [data-decision-action="open"], [data-test-card-variant="feature"]')].map((link) => link.getAttribute("href"));

  it("promotes a named later event while keeping the earlier ambiguous listing once", async () => {
    const rows = [weak(), named()], before = JSON.stringify(rows);
    recommendationContext.featured.add("off-campus-offer");
    await render(props(rows, healthy));
    expect(leadLinks()).toEqual(["/events/named-concert"]);
    expect(eventLinks().filter((href) => href === "/events/off-campus-offer")).toHaveLength(1);
    expect(eventLinks().filter((href) => href === "/events/named-concert")).toHaveLength(1);
    expect(host.querySelector("[data-test-dock]")?.getAttribute("data-count")).toBe("2");
    expect(JSON.stringify(rows)).toBe(before);
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps all ambiguous rows without a poster or a false empty-calendar message", async () => {
    const generic = { ...weak(), slug: "town-only-offer", title: "Published town listing", venue_name: "Frederick" };
    await render(props([weak(), generic], healthy));
    expect(leadLinks()).toEqual([]);
    expect(host.querySelector("[data-events-primary-lead]")).toBeNull();
    expect(eventLinks()).toEqual(expect.arrayContaining(["/events/off-campus-offer", "/events/town-only-offer"]));
    expect(host.querySelector("[data-test-dock]")?.getAttribute("data-count")).toBe("2");
    expect(host.textContent).not.toContain("No upcoming events are listed");
    expect(request).not.toHaveBeenCalled();
  });

  it("replaces a preview's Tonight pick when the completed town schedule moves it to Saturday", async () => {
    window.history.replaceState(null, "", "/events?in=frederick&sort=recommended");
    let finish!: (response: Response) => void;
    request.mockImplementation(() => new Promise<Response>(resolve => { finish = resolve; }));
    const preview = named();
    const corrected = { ...preview, starts_at: "2026-10-17T23:00:00.000Z", ends_at: "2026-10-18T01:00:00.000Z" };
    await render(props([preview], degraded, 2));
    const link = () => host.querySelector('a[href="/events/named-concert"]');
    expect(link()?.closest("[data-events-window]")?.getAttribute("data-events-window")).toBe("tonight");
    await act(async () => finish(payload([corrected])));
    expect(link()?.closest("[data-events-window]")?.getAttribute("data-events-window")).toBe("weekend");
    expect(host.querySelector('[data-events-window="tonight"] [data-decision-id]')).toBeNull();
    expect(eventLinks().filter(href => href === "/events/named-concert")).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("removes an ended Tonight pick when a visitor returns after Eastern midnight", async () => {
    let instant = Date.parse(nowISO);
    const tomorrow = { ...named(), slug: "tuesday-night", title: "Tuesday concert",
      starts_at: "2026-10-13T23:00:00.000Z", ends_at: "2026-10-14T01:00:00.000Z" };
    await render({ ...props([named(), tomorrow], healthy), clock: () => instant });
    const tonight = () => host.querySelector('[data-events-window="tonight"] [data-decision-action="open"]')?.getAttribute("href");
    expect(tonight()).toBe("/events/named-concert");
    instant = Date.parse("2026-10-13T04:10:00.000Z");
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(tonight()).toBe("/events/tuesday-night");
    expect(host.querySelector('[data-events-overview] a[href="/events/named-concert"]')).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([["complete", healthy], ["partial", degraded]] as const)(
    "recovers the county preview's next Tonight pick once from a %s calendar",
    async (_label, recoveredHealth) => {
      let instant = Date.parse(nowISO);
      const preview = named();
      const later = { ...preview, slug: "late-concert", starts_at: "2026-10-13T02:00:00.000Z", ends_at: "2026-10-13T03:00:00.000Z" };
      request.mockImplementation(async () => payload([later], recoveredHealth));
      await render({ ...props([preview], healthy, 2), initialHighlightWindows: { tonight: true, weekend: false }, clock: () => instant });
      const pick = () => host.querySelector('[data-events-window="tonight"] [data-decision-action="open"]')?.getAttribute("href");
      expect(pick()).toBe("/events/named-concert");
      expect(request).not.toHaveBeenCalled();

      // Monday at 9:05 pm Eastern: the preview is spent, but the unseen 10 pm show remains.
      instant = Date.parse("2026-10-13T01:05:00.000Z");
      await act(async () => document.dispatchEvent(new Event("visibilitychange")));
      expect(pick()).toBe("/events/late-concert");
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.calls[0][0]).toBe("/api/events/browse");
      expect(request.mock.calls[0][1]?.cache).not.toBe("no-store");
      expect(host.querySelector("[data-events-complete]")?.getAttribute("data-events-complete")).toBe(String(!recoveredHealth.degraded));

      instant = Date.parse("2026-10-13T03:05:00.000Z");
      await act(async () => document.dispatchEvent(new Event("visibilitychange")));
      expect(pick()).toBeUndefined();
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it("applies eligibility before featured and consented Near Me rank without discarding rows", async () => {
    window.history.replaceState(null, "", "/events?in=nearme");
    recommendationContext.origin = { lat: 39.414, lng: -77.41 };
    recommendationContext.featured.add("off-campus-offer");
    const far = { ...named(), slug: "far-concert", venue_name: "Far Hall", geom: { lat: 39.6, lng: -77.4 }, geo_confidence: "venue_match" as const };
    const near = { ...named(), slug: "near-concert", venue_name: "Near Hall", geom: { lat: 39.4141, lng: -77.4101 }, geo_confidence: "venue_match" as const };
    await render(props([weak(), far, near], healthy));
    expect(leadLinks()).toEqual(["/events/near-concert"]);
    expect(eventLinks()).toEqual(expect.arrayContaining(["/events/off-campus-offer", "/events/far-concert", "/events/near-concert"]));
    expect(request).not.toHaveBeenCalled();
  });

  it("labels the weekend pick separately while keeping an ambiguous Today listing in the ordinary board", async () => {
    const weekend = { ...named(), slug: "weekend-concert",
      starts_at: "2026-10-16T23:00:00.000Z", ends_at: "2026-10-17T01:00:00.000Z" };
    await render(props([weak(), weekend], healthy));
    expect(leadLinks()).toEqual(["/events/weekend-concert"]);
    expect(host.querySelector("[data-events-primary-lead]")).toBeNull();
    expect(eventLinks().filter((href) => href === "/events/off-campus-offer")).toHaveLength(1);
    expect(eventLinks().filter((href) => href === "/events/weekend-concert")).toHaveLength(1);
    expect(host.querySelector('[data-events-window="tonight"]')).toBeNull();
    expect(host.querySelector('[data-events-overview] a[href="/events/off-campus-offer"]')).toBeNull();
    const weekendPick = host.querySelector('a[href="/events/weekend-concert"]');
    expect(weekendPick?.closest("[data-events-window]")?.getAttribute("data-events-window")).toBe("weekend");
    const ordinary = host.querySelector('a[href="/events/off-campus-offer"]');
    expect(ordinary?.closest("section")?.querySelector(".section-heading h2")?.textContent).toBe("Today1");
    expect(host.querySelector("[data-test-dock]")?.getAttribute("data-count")).toBe("2");
    expect(request).not.toHaveBeenCalled();
  });

  it("previews the full draft, leaves the URL, results and town unchanged on cancellation, and applies choices together", async () => {
    recommendationContext.actualDisplay = true;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("scrollTo", vi.fn());
    const paid = { ...listedEvent("paid-concert", "frederick"), is_free: false };
    await render(props([listedEvent(), paid], healthy));
    const trigger = host.querySelector<HTMLButtonElement>(".eb-filter-trigger")!;
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const button = (name: string) => Array.from(dialog.querySelectorAll("button")).find((node) => node.textContent?.trim() === name)!;
    const click = (node: HTMLButtonElement) => act(async () => node.click());
    const url = window.location.href;
    for (const apply of [false, true]) {
      await click(trigger);
      await click(button("Free"));
      expect(button("Show 1 event")).toBeDefined();
      await click(button("Where"));
      await click(button("Thurmont"));
      expect(window.location.href).toBe(url);
      expect(eventLinks()).toContain("/events/paid-concert");
      expect(trigger.textContent).not.toContain("Thurmont");

      await act(async () => {
        const popped = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
        if (apply) button("Show 1 event").click();
        else host.querySelector<HTMLElement>(".eb-scrim")!.click();
        await popped;
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(document.activeElement).toBe(trigger);
      if (!apply) {
        expect(window.location.href).toBe(url);
        expect(trigger.textContent).not.toContain("Thurmont");
      }
    }
    expect(eventLinks()).toEqual(["/events/recovered-concert"]);
    expect(new URL(window.location.href).searchParams.get("in")).toBe("thurmont");
    expect(new URL(window.location.href).searchParams.get("free")).toBe("true");
    expect(request).not.toHaveBeenCalled();
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  });

  it("offers Show results without a numeric promise for incomplete calendar coverage", async () => {
    recommendationContext.actualDisplay = true;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("scrollTo", vi.fn());
    await render(props([listedEvent()], degraded));
    await act(async () => host.querySelector<HTMLButtonElement>(".eb-filter-trigger")!.click());
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Show results");
    expect(dialog.textContent).not.toMatch(/Show \d+ events?/);
    expect(request).not.toHaveBeenCalled();
    await act(async () => {
      const popped = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
      (Array.from(dialog.querySelectorAll("button")).find((node) => node.textContent?.trim() === "Cancel"))!.click();
      await popped;
    });
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  });

  it("goes directly from Recommended to the real Agenda view and back without losing dated listings or the usable lead", async () => {
    // Only this case uses the real display controls and Agenda renderer. The
    // other regressions retain their presentation-only mocks. Reduced motion
    // supplies the missing jsdom capability, without stubbing dates or rank.
    recommendationContext.actualDisplay = true;
    recommendationContext.featured.add("off-campus-offer");
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
    const nextDay = { ...named(), slug: "next-day-concert", title: "Next-day concert",
      starts_at: "2026-10-13T22:00:00.000Z", ends_at: "2026-10-14T00:00:00.000Z" };
    // Unsorted input and a featured early ambiguous row distinguish real
    // Agenda chronology from the Recommended order supplied to that view.
    const rows = [nextDay, named(), weak()], before = JSON.stringify(rows);
    await render(props(rows, healthy));
    expect(leadLinks()).toEqual(["/events/named-concert"]);
    expect(host.querySelector('[data-events-complete="true"]')).not.toBeNull();
    expect(host.querySelector(".eb-countline")?.textContent).toBe("3 event listings · 1 town");
    // The count is announced, not printed above the first event.
    expect(host.querySelector(".eb-countline")?.classList.contains("sr-only")).toBe(true);
    expect(host.querySelector("[data-events-partial]")).toBeNull();

    // The actual dock has mobile and desktop control copies. Open the native
    // mobile disclosure and scope both choices to it, never a hidden sibling.
    const display = host.querySelector<HTMLDetailsElement>("details.eb-display-options")!;
    const summary = display.querySelector("summary")!;
    const order = () => display.querySelector('button[aria-label="Order: Recommended"]');
    expect(summary.getAttribute("aria-label")).toBe("Change event display. List view, Recommended order.");
    expect(order()).not.toBeNull();
    expect(display.open).toBe(false);
    await act(async () => summary.click());
    expect(display.open).toBe(true);
    const agenda = display.querySelector<HTMLButtonElement>('button[aria-label="Agenda view"]')!;
    expect(agenda.getAttribute("aria-pressed")).toBe("false");
    await act(async () => agenda.click());
    expect(display.open).toBe(false);
    expect(agenda.getAttribute("aria-pressed")).toBe("true");
    expect(summary.getAttribute("aria-label")).toBe("Change event display. Agenda view, Recommended order.");
    expect(order()).not.toBeNull();
    expect(new URLSearchParams(window.location.search).get("sort")).toBe("recommended");
    expect(leadLinks()).toEqual([]);
    expect(eventLinks()).toEqual(["/events/off-campus-offer", "/events/named-concert", "/events/next-day-concert"]);

    const agendaLinks = [...host.querySelectorAll<HTMLAnchorElement>('a[href^="/events/"]')];
    expect(agendaLinks.map((link) => link.querySelector("span")?.textContent)).toEqual(["1:00pm", "7:00pm", "6:00pm"]);
    expect(agendaLinks.map((link) => link.closest("section")?.querySelector("h3")?.textContent)).toEqual([
      "Mon · Oct 12", "Mon · Oct 12", "Tue · Oct 13",
    ]);
    expect(agendaLinks.map((link) => link.textContent)).toEqual([
      expect.stringContaining("Film festival tickets"), expect.stringContaining("Concert"), expect.stringContaining("Next-day concert"),
    ]);
    expect(host.querySelector(".eb-countline")?.textContent).toBe("3 event listings · 1 town");

    await act(async () => summary.click());
    expect(display.open).toBe(true);
    const list = display.querySelector<HTMLButtonElement>('button[aria-label="List view"]')!;
    await act(async () => list.click());
    expect(display.open).toBe(false);
    expect(list.getAttribute("aria-pressed")).toBe("true");
    expect(summary.getAttribute("aria-label")).toBe("Change event display. List view, Recommended order.");
    expect(order()).not.toBeNull();
    expect(new URLSearchParams(window.location.search).get("sort")).toBe("recommended");
    expect(leadLinks()).toEqual(["/events/named-concert"]);
    for (const row of rows) {
      const links = host.querySelectorAll<HTMLAnchorElement>(`a[href="/events/${row.slug}"]`);
      expect(links).toHaveLength(1);
      if (row.slug === "named-concert") {
        const timing = links[0].closest("article")?.querySelector("[data-event-row-when]")?.textContent;
        expect(timing).toMatch(/7:00\s*PM/i);
        expect(timing).toMatch(/Oct\s*12/i);
      } else {
        expect(links[0].getAttribute("data-test-card-start")).toBe(row.starts_at);
      }
    }
    expect(host.querySelector(".eb-countline")?.textContent).toBe("3 event listings · 1 town");
    expect(JSON.stringify(rows)).toBe(before);
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps Soonest chronology and every dated row in Calendar", async () => {
    const rows = [weak(), named()];
    await render(props(rows, healthy));
    const soonest = [...host.querySelectorAll("button")].find((button) => button.textContent === "Soonest test sort")!;
    await act(async () => soonest.click());
    expect(leadLinks()).toEqual([]);
    expect(eventLinks()).toEqual(["/events/off-campus-offer", "/events/named-concert"]);
    const calendar = [...host.querySelectorAll("button")].find((button) => button.textContent === "Calendar test view")!;
    await act(async () => calendar.click());
    const supplied = JSON.parse(host.querySelector("[data-test-agenda-events]")!.getAttribute("data-test-agenda-events")!);
    expect(supplied).toEqual(rows.map((row) => [row.slug, row.starts_at, row.ends_at]));
    expect(request).not.toHaveBeenCalled();
  });
});

describe("A chosen sort re-ranks the list directly", () => {
  it("drops filtered rows in the same commit as a When chip tap, with no entrance or exit state", async () => {
    // The real dock supplies the Order menu and the When chips. Motion is
    // allowed, so a reintroduced exit animation would keep stale rows mounted.
    recommendationContext.actualDisplay = true;
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const later = (slug: string, title: string) => ({ ...listedEvent(slug, "frederick", title),
      starts_at: "2026-10-14T18:00:00.000Z", ends_at: "2026-10-14T20:00:00.000Z" });
    const rows = [listedEvent("zebra-walk", "frederick", "Zebra walk"), later("apple-fest", "Apple fest"),
      listedEvent("mango-night", "frederick", "Mango night"), later("birch-talk", "Birch talk")];
    await render(props(rows, healthy));
    expect(host.querySelector("[data-events-sorted-list]")).toBeNull();

    const display = host.querySelector<HTMLDetailsElement>("details.eb-display-options")!;
    await act(async () => display.querySelector("summary")!.click());
    await act(async () => display.querySelector<HTMLButtonElement>('button[aria-label="Order: Soonest"]')!.click());
    const order = display.querySelector('[role="group"][aria-label="Order"]')!;
    await act(async () => [...order.querySelectorAll("button")].find((choice) => choice.textContent?.startsWith("A→Z"))!.click());
    expect(new URLSearchParams(window.location.search).get("sort")).toBe("az");

    const sorted = () => host.querySelector<HTMLUListElement>('ul[data-events-sorted-list="az"]')!;
    const hrefs = () => [...sorted().querySelectorAll<HTMLAnchorElement>('a[href^="/events/"]')].map((link) => link.getAttribute("href"));
    expect(hrefs()).toEqual(["/events/apple-fest", "/events/birch-talk", "/events/mango-night", "/events/zebra-walk"]);
    expect(sorted().children).toHaveLength(4);

    const today = [...host.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="When"] button')]
      .find((chip) => chip.textContent === "Today")!;
    // The chip acknowledges the tap at once and re-slices on the next frame.
    await act(async () => {
      today.click();
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
    });
    expect(today.getAttribute("aria-pressed")).toBe("true");
    expect(new URLSearchParams(window.location.search).get("lens")).toBe("today");
    expect(hrefs()).toEqual(["/events/mango-night", "/events/zebra-walk"]);
    expect(sorted().children).toHaveLength(2);
    for (const node of [sorted(), ...sorted().children]) {
      expect(node.getAttribute("style")).toBeNull();
    }
    expect(request).not.toHaveBeenCalled();
  });

  it("server-renders the first schedule row visible, without a hidden entrance state", async () => {
    const options = props([{ ...listedEvent("named-concert", "frederick", "Concert"), venue_name: "Community Hall" }], healthy);
    // The server markup is what a visitor sees before hydration.
    const markup = renderToString(<EventsExplorer {...options} />);
    const server = document.createElement("main");
    server.innerHTML = markup;
    const anchor = server.querySelector<HTMLAnchorElement>("a[data-events-preview-link]")!;
    expect(anchor.getAttribute("href")).toBe("/events/named-concert");
    expect(anchor.closest("[hidden],[inert],[aria-busy=true]")).toBeNull();
    expect(server.querySelectorAll("[data-events-preview-count]")).toHaveLength(1);
    expect(server.querySelector("[data-events-personalized-view], [data-test-dock]")).toBeNull();
    expect(server.textContent).not.toMatch(/restoring|loading|checking/i);
    expect(markup).not.toMatch(/opacity:\s*0|translateY|scale\(/);

    await render(options);
    expect(host.querySelector("[data-events-restore-preview], [data-events-preview-count]")).toBeNull();
    const lead = host.querySelector<HTMLAnchorElement>(
      '[data-test-card-variant="schedule"]',
    )!;
    expect(lead.getAttribute("href")).toBe("/events/named-concert");
    for (let node: HTMLElement | null = lead; node && node !== host; node = node.parentElement) {
      expect(node.style.opacity).toBe("");
      expect(node.style.transform).toBe("");
    }
  });
});
