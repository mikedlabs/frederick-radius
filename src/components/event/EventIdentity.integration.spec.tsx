// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import { buildHorizonBounds } from "@/lib/eventHorizon";
import { prepareEventsForBrowse } from "@/lib/events/browsePayload";
import { eventPinFromEvent } from "@/lib/map/eventPin";
import { MapEventPeek } from "@/components/map/MapEntityPeek";
import EventCard from "./EventCard";
import { EventCreditLine } from "./EventEvidence";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Declared source fixture, not a claim about a scheduled production. Real
// payload reducers and renderers remain connected across a JSON boundary.
const NOW = new Date("2030-04-18T16:00:00.000Z");
const BOUNDS = buildHorizonBounds(NOW);
const CARD_VARIANTS = ["utility", "compact", "glance", "row", "tile", "feature"] as const;
const DISPLAY_TITLE = "Other Voices Theatre: Live Theatre Production";

function sourceEvent(overrides: Partial<EventWithMeta> = {}): EventWithMeta {
  return {
    slug: "identity-theatre-fixture",
    title: "Live Theatre Production",
    presenter: "Other Voices Theatre",
    description: "Declared event identity fixture.",
    starts_at: "2030-04-18T22:00:00.000Z",
    ends_at: "2030-04-19T00:00:00.000Z",
    timezone: "America/New_York",
    venue_name: "Baker Park",
    address: "121 N Bentz St, Frederick, MD",
    geom: { lng: -77.4201, lat: 39.4143 },
    municipality: "frederick",
    category: "community",
    audience: [],
    is_free: true,
    source: "city-frederick",
    source_id: "identity-theatre-fixture",
    source_url: "https://www.cityoffrederickmd.gov/calendar",
    license: "Declared test fixture",
    is_verified: true,
    confidence: "verified",
    first_seen_at: "2030-04-17T12:00:00.000Z",
    last_verified_at: "2030-04-18T14:00:00.000Z",
    geo_confidence: "exact_address",
    category_name: "Community",
    municipality_name: "Frederick",
    ...overrides,
  };
}

function browseEvent(source: EventWithMeta): EventWithMeta {
  const payload = JSON.parse(JSON.stringify(prepareEventsForBrowse([source], BOUNDS))) as EventWithMeta[];
  expect(payload).toHaveLength(1);
  return payload[0];
}

function cardRoot(event: EventWithMeta, variant: typeof CARD_VARIANTS[number]) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(createElement(EventCard, {
    event, variant, nowISO: NOW.toISOString(), priorityImage: false,
  }));
  return container;
}

describe("event identity across source, browse payload and map pin boundaries", () => {
  it("keeps an unclocked organizer fallback on hydration when the check is in the future", async () => {
    const view = createElement(EventCreditLine, {
      sourceLabel: "City of Frederick", checkedAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const container = document.createElement("div");
    container.innerHTML = renderToString(view);
    expect(container.textContent).toContain("Check time with organizer");
    const onRecoverableError = vi.fn();
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => { root = hydrateRoot(container, view, { onRecoverableError }); });
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(container.textContent).toContain("Check time with organizer");
      expect(container.querySelector("[data-freshness-chip]")).toBeNull();
    } finally {
      await act(async () => root?.unmount());
    }
  });

  it.each([
    ["2026-11-01T04:00:00Z", "Sat, Oct 31 · All day"],
    ["2026-11-03T05:00:00Z", "Sat, Oct 31 – Mon, Nov 2"],
  ])("shows the included Eastern dates on all-day map pins ending %s", (ends_at, label) => {
    const event = eventPinFromEvent(sourceEvent({
      starts_at: "2026-10-31T04:00:00Z", ends_at, is_all_day: true,
    }), NOW);
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(createElement(MapEventPeek, { event, onClose: () => {}, nowMs: NOW.getTime() }));
    expect(container.querySelector(".map-peek-cat")?.textContent).toBe(label);
  });

  it("names the row's Save after the presenter's display title once mounted", async () => {
    // The static HTML holds an inert placeholder; the name arrives with the
    // device store read.
    const payload = browseEvent(sourceEvent());
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(createElement(EventCard, { event: payload, variant: "row", nowISO: NOW.toISOString(), priorityImage: false })));
      expect(container.querySelector(`[data-save-ref="event:${payload.slug}"]`)?.getAttribute("aria-label")).toBe(`Save ${DISPLAY_TITLE}`);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it.each(CARD_VARIANTS)("keeps presenter identity on the %s browse card", (variant) => {
    const source = sourceEvent();
    const payload = browseEvent(source);
    const container = cardRoot(payload, variant);
    const eventLink = container.querySelector(`a[href="/events/${source.slug}"]`);

    expect(eventLink?.textContent).toContain(DISPLAY_TITLE);
    expect(container.querySelector("[data-event-credit]")?.textContent).toContain("City of Frederick");
    expect(container.querySelector("[data-freshness-chip]")?.getAttribute("datetime")).toBe(source.last_verified_at);
    expect(payload.last_verified_at).toBe(source.last_verified_at);
    expect(payload.title).toBe("Live Theatre Production");
    expect(payload.presenter).toBe("Other Voices Theatre");
    expect(source.title).toBe("Live Theatre Production");
    expect(source.presenter).toBe("Other Voices Theatre");
    if (variant === "row") {
      expect(container.querySelector(`[data-save-ref="event:${source.slug}"]`)).not.toBeNull();
    }
  });

  it.each(["row", "feature"] as const)("rechecks live flags at the %s card boundary", variant => {
    const current = sourceEvent({ starts_at: "2030-04-18T15:30:00Z", ends_at: "2030-04-18T17:30:00Z",
      published_time: "range" });
    const render = (event: EventWithMeta, nowISO?: string) => renderToStaticMarkup(createElement(EventCard,
      { event: browseEvent(event), live: true, variant, nowISO }));
    expect(render(current, NOW.toISOString())).toContain("Happening now");
    expect(render(current)).not.toContain("Happening now");
    expect(render({ ...current, last_verified_at: null }, NOW.toISOString())).not.toContain("Happening now");
    expect(render({ ...current, confidence: "scraped" }, NOW.toISOString())).not.toContain("Happening now");
    expect(render({ ...current, published_time: "start" }, NOW.toISOString())).not.toContain("Happening now");
    for (const last_verified_at of [new Date(NOW.getTime() + 1).toISOString(), "2030-04-18", "2030-04-18T15:30:00"]) {
      const html = render({ ...current, last_verified_at }, NOW.toISOString());
      expect(html).not.toContain("Happening now");
      expect(html).not.toContain("data-freshness-chip");
      expect(html).toContain("Check time with organizer");
    }
  });

  it.each(CARD_VARIANTS)("keeps legacy title-only payloads usable on the %s card", (variant) => {
    const source = sourceEvent({ presenter: undefined });
    const payload = browseEvent(source);
    const container = cardRoot(payload, variant);
    const eventLink = container.querySelector(`a[href="/events/${source.slug}"]`);

    expect(payload).not.toHaveProperty("presenter");
    expect(eventLink?.textContent).toContain(source.title);
    expect(container.textContent).not.toMatch(/Other Voices Theatre|undefined/);
  });

  it("does not repeat a presenter already named in the canonical browse title", () => {
    const source = sourceEvent({ title: DISPLAY_TITLE });
    const container = cardRoot(browseEvent(source), "glance");
    const eventLink = container.querySelector(`a[href="/events/${source.slug}"]`);

    expect(eventLink?.textContent?.match(/Other Voices Theatre/g)).toHaveLength(1);
    expect(source.title).toBe(DISPLAY_TITLE);
  });

  it.each([
    { presenter: "Other Voices Theatre", displayTitle: DISPLAY_TITLE },
    { presenter: undefined, displayTitle: "Live Theatre Production" },
  ])("keeps the map preview and its accessible identity aligned ($displayTitle)", ({ presenter, displayTitle }) => {
    const source = sourceEvent({ presenter });
    const pin = JSON.parse(JSON.stringify(eventPinFromEvent(source, NOW))) as ReturnType<typeof eventPinFromEvent>;
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(createElement(MapEventPeek, { event: pin, onClose: () => {}, nowMs: NOW.getTime() }));

    expect(container.querySelector(".map-peek-name")?.textContent).toBe(displayTitle);
    expect(container.querySelector('[role="region"]')?.getAttribute("aria-label")).toBe(displayTitle);
    expect(container.querySelector("button")?.getAttribute("aria-label")).toBe(`Close ${displayTitle}`);
    expect(container.querySelector(`a[href^="/events/${source.slug}"]`)?.textContent).toBe("Event details");
    expect(container.querySelector(".map-peek-detail")?.textContent).toBe("Baker Park");
    expect(container.querySelector("[data-event-credit]")?.textContent).toContain("City of Frederick");
    expect(container.querySelector("[data-freshness-chip]")?.getAttribute("datetime")).toBe(pin.verified_at);
    expect(pin.title).toBe("Live Theatre Production");
    expect(pin.presenter).toBe(presenter);
    expect(pin.lng).toBe(source.geom.lng);
    expect(pin.lat).toBe(source.geom.lat);
    expect(source.title).toBe("Live Theatre Production");
  });
});
