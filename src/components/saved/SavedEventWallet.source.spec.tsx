// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Event } from "@/data/events";
import type { TicketStatus } from "@/lib/events/ticket-status";
import SavedEventWallet from "./SavedEventWallet";

const NOW = new Date("2026-07-08T20:00:00Z");

function event(overrides: Partial<Event> = {}): Event & { confidence: "verified" } {
  return {
    slug: "weinberg-show",
    title: "Sample Show",
    description: "A show.",
    starts_at: "2026-07-08T23:00:00Z",
    ends_at: "2026-07-09T01:00:00Z",
    timezone: "America/New_York",
    venue_name: "Weinberg Center for the Arts",
    address: "20 W Patrick St, Frederick, MD",
    geom: { lng: -77.41, lat: 39.41 },
    municipality: "frederick",
    category: "arts",
    audience: ["all"],
    is_free: false,
    price_text: "$28",
    source: "weinberg",
    confidence: "verified",
    source_url: "https://weinbergcenter.org/events/sample-show",
    is_verified: false,
    last_verified_at: "2026-07-08T18:00:00Z",
    ...overrides,
  };
}

function markup(events: Event[]) {
  return renderToStaticMarkup(createElement(SavedEventWallet, {
    events,
    now: NOW,
    startRaised: true,
  }));
}

describe("saved event wallet source note", () => {
  it("shows the publisher and a provider-named listing link", () => {
    const html = markup([event()]);
    expect(html).toContain("data-event-listing-note");
    expect(html).toContain("This listing comes from Weinberg Center for the Arts.");
    // The check time comes from the shared FreshnessChip, which renders only
    // after hydration, so the server markup never carries a stale age.
    expect(html).not.toContain("checked at source");
    expect(html).toContain('href="https://weinbergcenter.org/events/sample-show"');
    // The label names the provider. An aggregator's page is not "official".
    expect(html).toContain("Event listing on weinbergcenter.org");
    expect(html).not.toContain("Official event page");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("omits the note when the saved row has no source", () => {
    const html = markup([event({ source: undefined, source_url: "javascript:alert(1)", last_verified_at: undefined })]);
    expect(html).not.toContain("data-event-listing-note");
    expect(html).not.toContain("data-event-source-link");
    expect(html).not.toContain("javascript:");
  });

  it("leaves out the link for a raw feed address, as the event page does", () => {
    const html = markup([event({ source_url: "https://weinbergcenter.org/events/feed.ics" })]);
    expect(html).toContain("This listing comes from Weinberg Center for the Arts.");
    expect(html).not.toContain("data-event-source-link");
  });

  it("never links a javascript: source URL", () => {
    const html = markup([event({ source_url: "javascript:alert(1)" })]);
    expect(html).toContain("This listing comes from Weinberg Center for the Arts.");
    expect(html).not.toContain("data-event-source-link");
    expect(html).not.toContain("javascript:");
  });
});

describe("saved performances", () => {
  function deck(events: (Event & { ticket_status?: TicketStatus })[], openSlug?: string) {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(<SavedEventWallet events={events} now={NOW} openSlug={openSlug} />);
    return host;
  }

  it("keeps the clock, label, and ticket destination specific to each saved showtime", () => {
    const url = "https://example.test/tickets/one-show";
    const matinee = { ...event({ slug: "matinee", ticket_url: url }), ticket_status: "sold_out" as const };
    const evening = {
      ...event({ slug: "evening", ticket_url: url, starts_at: "2026-07-09T01:30:00Z", ends_at: "2026-07-09T02:30:00Z" }),
      ticket_status: "check_tickets" as const,
    };
    const closed = deck([matinee, evening]);
    const [first, second] = closed.querySelectorAll(".sw-face");
    expect(first.textContent).toContain("Wed JUL 8");
    expect(first.textContent).toContain("7:00 PM");
    expect(first.querySelector("[data-sold-out]")?.textContent).toBe("Sold out");
    expect(first.querySelector(".is-struck")).toBeNull();
    expect(first.querySelector("a")?.getAttribute("href")).toBe("/events/matinee?returnTo=%2Fmy-radius");
    expect(first.querySelector("button")?.getAttribute("aria-describedby")).toBe("swe-summary-matinee");
    expect(second.textContent).toContain("9:30 PM");
    expect(second.querySelector("[data-sold-out]")).toBeNull();
    expect(first.textContent).not.toContain("Check tickets");
    expect(second.textContent).toContain("Check tickets");
    expect(second.querySelector("a")?.getAttribute("href")).toBe("/events/evening?returnTo=%2Fmy-radius");
    const open = deck([matinee, evening], matinee.slug);
    const stub = open.querySelector("#swe-stub-matinee")!;
    expect(stub.textContent).toContain("Wed, Jul 8 · 7:00 PM");
    expect(stub.querySelector("[data-sold-out]")?.textContent).toBe("Sold out");
    expect(stub.querySelector(".sw-ledger")?.textContent).not.toContain("$28");
    expect(stub.querySelector(`.sw-actions a[href="${url}"]`)?.textContent).toBe("Ticket details");
    expect(open.querySelector("#swe-stub-evening")?.childElementCount).toBe(0);
    expect(closed.querySelectorAll(".sw-actions, [data-event-listing-note]")).toHaveLength(0);
    const later = deck([matinee, evening], evening.slug);
    expect(later.querySelector(`#swe-stub-evening .sw-actions a[href="${url}"]`)?.textContent).toBe("Tickets");
    const badLink = deck([{ ...evening, ticket_url: "javascript:alert(1)" }], evening.slug);
    expect(badLink.innerHTML).not.toContain("javascript:");
  });

  it("requires a ticket observation plus a usable destination before suggesting a ticket check", () => {
    for (const row of [
      event({ ticket_url: "https://example.test/tickets/one-show" }),
      { ...event(), ticket_status: "check_tickets" as const },
      { ...event({ ticket_url: "https://example.test/calendar.ics" }), ticket_status: "check_tickets" as const },
    ]) expect(deck([row]).textContent).not.toContain("Check tickets");
  });

  it("retires ticket and route prompts without claiming a guessed end", () => {
    const source = {
      ...event({ ticket_url: "https://example.test/tickets/show" }),
      ticket_status: "check_tickets" as const, geo_confidence: "venue_match" as const,
    };
    for (const row of [
      { ...source, starts_at: "2026-07-08T17:00:00Z", ends_at: "2026-07-08T19:00:00Z" },
      { ...source, starts_at: "2026-07-08T18:00:00Z", ends_at: NOW.toISOString() },
      { ...source, starts_at: "2026-07-08T14:00:00Z", ends_at: "2026-07-08T14:00:00Z" },
      { ...source, starts_at: "2026-07-08T19:00:00Z", ends_at: "2026-07-08T21:00:00Z", published_time: "start" as const },
    ]) {
      const closed = deck([row]);
      const open = deck([row], row.slug);
      expect(closed.textContent).not.toMatch(/Check tickets|On now|Ended/);
      expect(open.querySelectorAll(".sw-actions a")).toHaveLength(1);
      expect(open.querySelector(".sw-act-primary")?.textContent).toBe("Open event");
      expect(open.querySelector("button[aria-label^='Remove ']")).not.toBeNull();
      if (row.ends_at === row.starts_at || row.published_time === "start") {
        expect(closed.textContent).toContain("End time not listed");
        expect(open.textContent).toContain("End time not listed");
      }
    }
  });

  it("identifies an unrefreshed alias without disabling another saved performance", () => {
    const cached = {
      ...event({ slug: "current-slug", starts_at: "2026-07-08T19:00:00Z", ends_at: "2026-07-08T21:00:00Z",
        ticket_url: "https://example.test/tickets/show" }),
      ticket_status: "check_tickets" as const, geo_confidence: "venue_match" as const,
    };
    const sibling = { ...cached, slug: "another-show" };
    for (const openSlug of [undefined, cached.slug]) {
      const host = document.createElement("div");
      host.innerHTML = renderToStaticMarkup(<SavedEventWallet
        events={[cached, sibling]} now={NOW} openSlug={openSlug}
        savedIds={{ [cached.slug]: "original-slug" }} unresolvedSavedIds={new Set(["original-slug"])}
      />);
      const [first, next] = host.querySelectorAll(".sw-card");
      expect(first.textContent).toContain("Could not refresh");
      expect(first.textContent).toContain("3:00 PM");
      expect(first.textContent).not.toMatch(/Check tickets|Tickets|Directions|On now/);
      expect(first.querySelector(".sw-brand")?.getAttribute("href")).toContain("/events/current-slug");
      expect(next.textContent).not.toContain("Could not refresh");
      expect(next.textContent).toContain("Check tickets");
      expect(next.textContent).toContain("On now");
    }
  });

  it.each(["cancelled", "postponed"] as const)("gives %s precedence over a sold-out or live state", status => {
    const changed = {
      ...event({ status, starts_at: "2026-07-08T19:00:00Z", ends_at: "2026-07-08T21:00:00Z",
        ticket_url: "https://example.test/tickets/one-show" }),
      ticket_status: "sold_out" as const,
    };
    for (const slug of [undefined, changed.slug]) {
      const host = deck([changed], slug);
      expect(host.querySelector(".is-status")?.textContent?.toLowerCase()).toBe(status);
      expect(host.textContent).toContain("3:00 PM");
      expect(host.textContent).not.toMatch(/Sold out|Check tickets|Ticket details|Tickets/);
      expect(host.textContent).not.toContain("On now");
      expect(host.querySelector(".sw-live-card")).toBeNull();
    }
  });

  it("offers directions only to a single confirmed physical destination", () => {
    const physical = { ...event(), geo_confidence: "venue_match" as const };
    const directions = (row: Event) => deck([row], row.slug).querySelector('a[aria-label^="Directions"]');
    expect(directions(physical)?.getAttribute("aria-label")).toBe("Directions to Weinberg Center for the Arts");
    for (const patch of [
      { attendance_mode: "online" }, { geo_confidence: "area" }, { geo_confidence: "unknown" },
      { status: "cancelled" }, { status: "postponed" }, { venue_name: "Multiple venues" },
    ] as const) expect(directions({ ...physical, ...patch })).toBeNull();
  });

  it("shows an honest time or qualifier even with no ticket link", () => {
    const started = { starts_at: "2026-07-08T19:00:00Z", ends_at: "2026-07-08T21:00:00Z" };
    const summary = (patch: Partial<Event>) => deck([event({ ...started, ...patch })]).querySelector(".sw-face")!.textContent;
    expect(summary({ published_time: "range" })).toContain("On now");
    expect(summary({ published_time: "range" })).toContain("3:00 PM");
    expect(summary({ published_time: "start" })).not.toContain("On now");
    expect(summary({ published_time: "date" })).toContain("Time not listed");
    expect(summary({ published_time: "date" })).not.toMatch(/On now|3:00 PM/);
    expect(summary({ is_all_day: true })).toContain("All day");
    expect(summary({ is_all_day: true })).not.toMatch(/On now|3:00 PM/);
  });
});
