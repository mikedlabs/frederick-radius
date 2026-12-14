// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import { groupShowtimes } from "@/lib/events/showtimes";
import EventCard from "./EventCard";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Declared fixtures, not a claim about a scheduled production.
const DURING = "2026-11-25T15:00:00.000Z";
const BEFORE = "2026-09-01T15:00:00.000Z";

function fixture(overrides: Partial<EventWithMeta> = {}): EventWithMeta {
  return {
    slug: "open-abstract-studio", title: "Open Abstract Studio", description: "Declared range fixture.",
    starts_at: "2026-09-08T16:00:00.000Z", ends_at: "2026-12-09T04:59:59.000Z", timezone: "America/New_York",
    venue_name: "Delaplaine Arts Center", address: "40 S Carroll St, Frederick, MD", geom: { lng: -77.41, lat: 39.41 },
    municipality: "frederick", municipality_name: "Frederick", category: "galleries", category_name: "Galleries",
    audience: [], is_free: true, source: "manual", source_id: "open-abstract-studio",
    source_url: "https://example.test/open-abstract-studio", license: "Declared test fixture", is_verified: false,
    confidence: "curated", first_seen_at: "2026-09-01T12:00:00.000Z", last_verified_at: "2026-11-20T12:00:00.000Z",
    geo_confidence: "exact_address", ...overrides,
  };
}

function card(props: Partial<ComponentProps<typeof EventCard>> & { event?: EventWithMeta } = {}) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(createElement(EventCard, {
    event: fixture(), variant: "glance", nowISO: DURING, ...props,
  }));
  return host;
}

describe("showtime labels on short rows", () => {
  it("keeps grouped showtimes under the section heading and honors an explicit row level", () => {
    const [event] = groupShowtimes([
      fixture({ slug: "early", starts_at: "2026-11-25T19:00:00Z", ends_at: "2026-11-25T20:00:00Z" }),
      fixture({ slug: "late", starts_at: "2026-11-26T00:30:00Z", ends_at: "2026-11-26T01:30:00Z" }),
    ]);
    for (const variant of ["glance", "discovery", "tile", "compact", "utility", "schedule"] as const) {
      expect(card({ event, variant }).querySelector("[data-showtime-card] h3")?.textContent).toBe(event.title);
    }
    expect(card({ event, variant: "row", headingLevel: 2 }).querySelector("h2")?.textContent).toBe(event.title);
  });
  it.each(["compact", "utility"] as const)("keeps availability separate from lifecycle in %s", variant => {
    const event = fixture({ is_free: true, ticket_status: "sold_out" });
    const row = card({ event, variant });
    expect(row.querySelector("[data-sold-out]")?.textContent).toBe("Sold out");
    expect(row.textContent).not.toContain("Free");
    const cancelled = card({ event: { ...event, status: "cancelled" }, variant });
    expect(cancelled.querySelector("[data-sold-out]")).toBeNull();
    expect(cancelled.textContent).toMatch(/cancelled/i);
  });
});

describe("clear event listing facts", () => {
  it.each(["schedule", "glance", "discovery"] as const)("keeps restrictions and access, not the program blurb on %s", variant => {
    const row = card({ variant, event: fixture({
      title: "An afternoon at the studio (School Show)",
      description: "Explore an afternoon of music and painting. Ages 12 and older only. ASL interpreted. Live captions.",
    }) });
    expect(row.querySelector("h3")?.textContent).toBe("An afternoon at the studio (School Show)");
    expect(row.textContent).not.toContain("Explore an afternoon");
    expect(row.querySelector("[data-event-attendance-note]")?.textContent).toBe("Ages 12 and older only.");
    expect(row.textContent).toContain("ASL interpreted · Captions");
  });

  it("displays the ticket instruction alongside a quoted price only on the matching start", () => {
    const shared = { is_free: false, price_text: "$12", ticket_url: "https://example.test/shows/concert" };
    const [event] = groupShowtimes([
      fixture({ ...shared, slug: "first", ticket_status: "sold_out", starts_at: "2026-11-25T19:00:00Z", ends_at: "2026-11-25T20:00:00Z" }),
      fixture({ ...shared, slug: "second", ticket_status: "check_tickets", starts_at: "2026-11-26T00:30:00Z", ends_at: "2026-11-26T01:30:00Z" }),
    ]);
    const host = card({ event, variant: "schedule", saveControl: true });
    const [early, late] = host.querySelectorAll("[data-showtime]");
    expect(early.querySelector("a [data-press-face] [data-sold-out]")?.textContent).toBe("Sold out");
    expect(early.textContent).not.toMatch(/Check tickets|\$12/);
    expect(late.querySelector("a [data-press-face]")?.textContent).toContain("Check tickets");
    expect(late.querySelector("a [data-press-face]")?.textContent).toContain("$12");
    expect(late.querySelector("[data-sold-out]")).toBeNull();
    expect(late.querySelector('[data-save-ref="event:second"]')?.closest("a")).toBeNull();
    expect(late.querySelector('a[href="/events/second"] time')?.textContent).toBe("7:30 PM");
  });
});

describe("dated schedule rows", () => {
  const concert = fixture({ slug: "evening-concert", starts_at: "2026-11-25T23:00:00.000Z", ends_at: "2026-11-26T01:00:00.000Z" });

  it("keeps one date-aware link, venue and separate bookmark with no repeated artwork or leading label", () => {
    const row = card({ event: concert, variant: "schedule", showDate: false, saveControl: true });
    expect(row.querySelectorAll("a")).toHaveLength(1);
    expect(row.querySelector("a")?.getAttribute("href")).toBe("/events/evening-concert");
    expect(row.querySelector("[data-event-card-venue]")?.textContent).toContain("Delaplaine Arts Center");
    expect(row.querySelector("[data-event-row-when]")?.textContent).toMatch(/6:00\s*PM/);
    const end = row.querySelector("[data-event-row-when] [data-event-card-time]")!;
    expect(end.textContent).toBe("Until 8:00 PM");
    expect(end.className).not.toBe("sr-only");
    expect(row.querySelector("[data-event-card-venue]")?.textContent).toBe("Delaplaine Arts Center · Frederick · Free");
    expect(row.querySelector("[data-event-row-action] [data-save-ref]")?.getAttribute("data-save-ref")).toBe("event:evening-concert");
    expect(row.querySelector("img, [data-event-row-glyph], [data-event-what-happens], a button")).toBeNull();
  });

  it("keeps admission next to the venue and omits only the matching selected town", () => {
    const paid = { ...concert, is_free: false, price_text: "$12" };
    const venue = (event: EventWithMeta, selectedTown: string) => card({ event, selectedTown, variant: "schedule" })
      .querySelector("[data-event-card-venue]")?.textContent;
    expect(venue(paid, "frederick")).toBe("Delaplaine Arts Center · $12");
    expect(venue(paid, "brunswick")).toBe("Delaplaine Arts Center · Frederick · $12");
    expect(venue({ ...paid, price_text: undefined }, "frederick")).toBe("Delaplaine Arts Center");
  });

  it("keeps a next-day end visibly qualified in the time column", () => {
    const overnight = { ...concert, starts_at: "2026-11-26T04:00:00.000Z", ends_at: "2026-11-26T06:00:00.000Z" };
    const row = card({ event: overnight, variant: "schedule" });
    expect(row.querySelector("[data-event-row-when] [data-event-card-time]")?.textContent).toBe("Until Thu 1:00 AM");
  });

  it("keeps status and uncertain end times visible", () => {
    const row = card({ event: { ...concert, status: "cancelled", ends_at: concert.starts_at }, variant: "schedule" });
    expect(row.textContent).toMatch(/cancelled/i);
    expect(row.querySelector("[data-event-card-time]")?.textContent).toMatch(/end time not listed/i);
    expect(row.querySelector("[data-event-card-time]")?.className).not.toBe("sr-only");
  });
});

describe("a date-range listing in its run", () => {
  // Site audit, November 25, 2026: "Open Abstract Studio" read "through Dec 8"
  // over a "TUE SEP 8" date plate at the top of Coming up.
  it.each(["glance", "discovery", "tile", "row", "schedule"] as const)("prints the closing date without the first-day plate on the %s row", (variant) => {
    const host = card({ variant });
    const when = host.querySelector("[data-event-row-when]")!;
    expect(when.textContent).toContain("through Dec 8");
    expect(when.textContent).not.toMatch(/Tue|SEP/);
    // The first day stays available to screen readers, named as a start.
    const label = when.querySelector("[data-event-row-date-label]")!;
    expect(label.textContent).toBe("Started Sep 8");
    expect(label.className).toBe("sr-only");
  });

  it("prints the closing date without the first-day plate on the feature lead", () => {
    // The Coming up lead is EventPosterCard, which applies the same rule.
    const when = card({ variant: "feature" }).querySelector("[data-event-row-when]")!;
    expect(when.textContent).toContain("through Dec 8");
    expect(when.textContent).not.toMatch(/Tue|SEP/);
    const label = when.querySelector("[data-event-row-date-label]")!;
    expect(label.textContent).toBe("Started Sep 8");
    expect(label.className).toBe("sr-only");
    // Before the run opens, and with no page clock, the lead keeps its first day.
    for (const nowISO of [BEFORE, undefined]) {
      const upcoming = card({ variant: "feature", nowISO }).querySelector("[data-event-row-when]")!;
      expect(upcoming.textContent).toMatch(/Tue\s+SEP\s+8/);
      expect(upcoming.querySelector("[data-event-row-date-label]")).toBeNull();
    }
  });

  it("does not let a caller's showDate bring the first-day plate back", () => {
    expect(card({ showDate: true }).querySelector("[data-event-row-when]")!.textContent).not.toMatch(/Tue|SEP/);
  });

  it("keeps the opening day on a range that has not opened, because that day is a real date", () => {
    const when = card({ nowISO: BEFORE }).querySelector("[data-event-row-when]")!;
    expect(when.textContent).toContain("through Dec 8");
    expect(when.textContent).toMatch(/Tue\s+SEP\s+8/);
    expect(when.querySelector("[data-event-row-date-label]")).toBeNull();
  });

  it("keeps the date on an ordinary timed event", () => {
    const concert = fixture({ slug: "evening-concert", starts_at: "2026-11-25T23:00:00.000Z", ends_at: "2026-11-26T01:00:00.000Z" });
    const when = card({ event: concert }).querySelector("[data-event-row-when]")!;
    expect(when.textContent).toMatch(/Wed\s+NOV\s+25/);
    expect(when.querySelector("[data-event-row-date-label]")).toBeNull();
  });

  it("drops the first day from the utility line", () => {
    expect(card({ variant: "utility" }).textContent).toContain("through Dec 8");
    expect(card({ variant: "utility" }).textContent).not.toMatch(/Tue|SEP/);
    expect(card({ variant: "utility", nowISO: BEFORE }).textContent).toContain("Tue SEP 8 · through Dec 8");
  });

  it("anchors the compact date pill on the closing date and says so", () => {
    const running = card({ variant: "compact" }).querySelector("article > div")!;
    expect([...running.children].map(node => node.textContent)).toEqual(["DEC", "8", "Ends"]);
    const upcoming = card({ variant: "compact", nowISO: BEFORE }).querySelector("article > div")!;
    expect([...upcoming.children].map(node => node.textContent)).toEqual(["SEP", "8", "Tue"]);
  });

  it("keeps the published start when the card has no page clock", () => {
    const when = card({ nowISO: undefined }).querySelector("[data-event-row-when]")!;
    expect(when.textContent).toMatch(/Tue\s+SEP\s+8/);
  });
});

describe("Save on Events board rows", () => {
  const SAVE = '[data-save-ref="event:open-abstract-studio"]';

  it.each(["glance", "discovery", "tile"] as const)("puts Save at the trailing edge of the %s row, outside the event link", (variant) => {
    const host = card({ variant, saveControl: true });
    const save = host.querySelector<HTMLButtonElement>(SAVE)!;
    expect(save).not.toBeNull();
    // The static HTML holds an inert placeholder until the device store is
    // read, and it never claims the saved state is unavailable.
    expect(save.outerHTML).not.toMatch(/unavailable|itinerary/i);
    expect(save.getAttribute("aria-hidden")).toBe("true");
    expect(save.getAttribute("tabindex")).toBe("-1");
    expect(save.getAttribute("data-save-appearance")).toBe("plain");
    // A 44px target of its own, never inside the row's link.
    expect(save.classList.contains("tap-44")).toBe(true);
    expect(save.closest("a")).toBeNull();
    const slot = save.closest("[data-event-row-action]")!;
    expect(slot.getAttribute("data-event-row-action")).toBe("trailing");
    // A direct child of the row, after the facts in reading and tab order.
    const article = host.querySelector("article")!;
    expect(slot.parentElement).toBe(article);
    const body = article.querySelector("[data-event-card-heading]")!;
    expect(body.contains(slot)).toBe(false);
    expect(body.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(article.querySelectorAll('a[data-decision-action="open"]')).toHaveLength(1);
  });

  it("names the mounted row Save after the event, and Saved once it is saved", async () => {
    localStorage.setItem("fr:saved:v1", "[]");
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(EventCard, { event: fixture(), variant: "glance", nowISO: DURING, saveControl: true })));
      const save = host.querySelector<HTMLButtonElement>(SAVE)!;
      expect(save.getAttribute("aria-label")).toBe("Save Open Abstract Studio");
      expect(save.getAttribute("title")).toBe("Save");
      expect(save.getAttribute("aria-pressed")).toBe("false");
      expect(save.hasAttribute("aria-hidden")).toBe(false);
      expect(save.disabled).toBe(false);
      await act(async () => {
        localStorage.setItem("fr:saved:v1", JSON.stringify([{ type: "event", id: "open-abstract-studio", saved_at: "2026-11-25T15:00:00.000Z" }]));
        window.dispatchEvent(new StorageEvent("storage", { key: "fr:saved:v1", storageArea: localStorage }));
      });
      expect(save.getAttribute("aria-label")).toBe("Saved Open Abstract Studio");
      expect(save.getAttribute("aria-pressed")).toBe("true");
    } finally {
      await act(async () => root.unmount());
      host.remove();
      localStorage.clear();
    }
  });

  it("leaves every row without Save unless the surface asks for it", () => {
    for (const variant of ["glance", "discovery", "tile", "compact", "utility"] as const) {
      expect(card({ variant }).querySelector("[data-save-ref]")).toBeNull();
    }
  });

  it("keeps the dense compact and utility rows without Save", () => {
    for (const variant of ["compact", "utility"] as const) {
      expect(card({ variant, saveControl: true }).querySelector("[data-save-ref]")).toBeNull();
    }
  });

  it("keeps the itinerary row's Save under its facts", () => {
    const host = card({ variant: "row" });
    const save = host.querySelector(SAVE)!;
    expect(save.getAttribute("data-save-appearance")).toBe("boxed");
    expect(host.querySelector("[data-event-row-action]")).toBeNull();
    expect(host.querySelector("[data-event-card-heading]")!.contains(save)).toBe(true);
  });
});
