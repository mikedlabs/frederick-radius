import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import EventsOverview from "./EventsOverview";

function makeEvent(slug: string, title: string, starts_at: string, ends_at: string): EventWithMeta {
  return {
    slug,
    title,
    description: "",
    starts_at,
    ends_at,
    timezone: "America/New_York",
    venue_name: "Test Venue",
    address: "10 Main St",
    municipality: "frederick",
    municipality_name: "Frederick",
    geom: { lng: -77.41, lat: 39.41 },
    geo_confidence: "venue_match",
    category: "music",
    category_name: "Music",
    audience: [],
    is_free: true,
    source: "manual",
    source_id: slug,
    source_url: "https://example.org/event",
    license: "test",
    confidence: "curated",
    is_verified: true,
    first_seen_at: "2026-11-29T12:00:00.000Z",
    last_verified_at: "2026-11-29T12:00:00.000Z",
  };
}

describe("EventsOverview window labels and empty suppression", () => {
  it("labels rolled-over Sunday evening highlights as Coming up next and Next weekend without broken filter links", () => {
    const mon = makeEvent("mon-jazz", "Monday Jazz", "2026-11-30T19:00:00-05:00", "2026-11-30T21:00:00-05:00");
    const sat = makeEvent("sat-tour", "Candlelight House Tour", "2026-12-05T17:00:00-05:00", "2026-12-05T21:00:00-05:00");
    const html = renderToStaticMarkup(createElement(EventsOverview, {
      tonight: [mon],
      weekend: [sat],
      tonightWindow: "upcoming",
      weekendWindow: "next",
      coverage: "complete",
      nowISO: "2026-11-29T19:30:00-05:00",
      onSelectWindow: () => {},
    }));

    expect(html).toContain("Coming up next");
    expect(html).toContain("Next weekend");
    expect(html).toContain("Monday Jazz");
    expect(html).toContain("Candlelight House Tour");
    expect(html).not.toContain("No upcoming picks");
    expect(html).not.toContain("See all events tonight");
    expect(html).not.toContain("See all events this weekend");
    expect(html).toContain("See all events next weekend");
  });

  it("omits empty windows under complete coverage while retaining partial coverage status notes", () => {
    const sat = makeEvent("sat-tour", "Candlelight House Tour", "2026-12-05T17:00:00-05:00", "2026-12-05T21:00:00-05:00");
    const completeHtml = renderToStaticMarkup(createElement(EventsOverview, {
      tonight: [],
      weekend: [sat],
      coverage: "complete",
      nowISO: "2026-11-30T10:00:00-05:00",
    }));
    expect(completeHtml).toContain("This weekend");
    expect(completeHtml).not.toContain("No upcoming picks for tonight.");

    const emptyCompleteHtml = renderToStaticMarkup(createElement(EventsOverview, {
      tonight: [],
      weekend: [],
      coverage: "complete",
      nowISO: "2026-11-30T10:00:00-05:00",
    }));
    expect(emptyCompleteHtml).toBe("");

    const partialHtml = renderToStaticMarkup(createElement(EventsOverview, {
      tonight: [],
      weekend: [],
      coverage: "partial",
      nowISO: "2026-11-30T10:00:00-05:00",
    }));
    expect(partialHtml).toContain("No picks for tonight in the available listings.");
    expect(partialHtml).toContain("No picks for this weekend in the available listings.");
  });
});
