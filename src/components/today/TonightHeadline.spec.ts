import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import TonightHeadline from "./TonightHeadline";

function event(overrides: Partial<EventWithMeta> = {}): EventWithMeta {
  return {
    slug: "summer-concert",
    title: "Summer concert",
    description: "",
    starts_at: "2026-07-26T23:00:00.000Z",
    ends_at: "2026-07-27T01:00:00.000Z",
    timezone: "America/New_York",
    venue_name: "Test venue",
    address: "Frederick, MD",
    geom: { lng: -77.4105, lat: 39.4143 },
    municipality: "frederick",
    category: "music",
    audience: [],
    is_free: false,
    source: "manual",
    is_verified: true,
    geo_confidence: "venue_match",
    category_name: "Music",
    municipality_name: "Frederick",
    last_verified_at: "2026-07-23T12:00:00.000Z",
    ...overrides,
  } as EventWithMeta;
}

const now = new Date("2026-07-26T16:00:00.000Z");

describe("TonightHeadline", () => {
  it("keeps the publisher and check beside a Keys ticket action", () => {
    const game = event({
      title: "Frederick Keys vs. Brooklyn Cyclones", source: "frederick-keys",
      venue_name: "Nymeo Field at Harry Grove Stadium", last_verified_at: "2026-07-26T14:00:00Z",
    });
    const html = renderToStaticMarkup(createElement(TonightHeadline, { event: game, now, embedded: true }));
    expect(html).toContain("Get tickets");
    expect(html).toContain("data-event-credit");
    expect(html).toContain(">Frederick Keys</span>");
    expect(html).toContain("Event checked 2h ago");
  });

  it("keeps a publisher-supplied presenter visible with the unchanged production title", () => {
    const row = event({ title: "Live Theatre Production", presenter: "Other Voices Theatre" });
    const html = renderToStaticMarkup(createElement(TonightHeadline, { event: row, now, embedded: true }));
    expect(html).toContain("Other Voices Theatre: Live Theatre Production");
    expect(html).toContain('href="/events/summer-concert"');
    expect(row.title).toBe("Live Theatre Production");
  });
  it("prints the same town label the program rows print for city events", () => {
    const html = renderToStaticMarkup(
      createElement(TonightHeadline, {
        event: event({ venue_name: "Sky Stage" }),
        now,
      }),
    );

    // A City-of-Frederick municipality value does not prove an event is
    // downtown. The headline must use the same honest eventTown label as the
    // program rows instead of adding a neighborhood claim.
    expect(html).toContain("Sky Stage · Frederick");
    expect(html).not.toContain("Downtown Frederick");
  });

  it("keeps a long title readable and untruncated on narrow screens", () => {
    const longTitle =
      "Frederick County Community Orchestra Summer Concert Along Carroll Creek";
    const html = renderToStaticMarkup(
      createElement(TonightHeadline, {
        event: event({ title: longTitle }),
        now,
      }),
    );

    expect(html).toContain(longTitle);
    expect(html).toContain("font-extrabold");
    expect(html).not.toContain("font-editorial");
    expect(html).toContain("text-[clamp(1.875rem,9vw,2.75rem)]");
    expect(html).toContain("break-words");
    expect(html).toContain("min-w-0");
    expect(html).not.toContain("truncate");
    expect(html).not.toContain("line-clamp");
  });

  it("uses a quiet event affordance instead of promoting an unapproved image", () => {
    const html = renderToStaticMarkup(
      createElement(TonightHeadline, {
        event: event({
          hero_image: "https://example.test/unattributed-event.jpg",
        }),
        now,
      }),
    );

    expect(html).toContain(
      'aria-labelledby="today-headliner-summer-concert-title"',
    );
    expect(html).toContain(
      'aria-describedby="today-headliner-summer-concert-detail"',
    );
    expect(html).toContain(">View event<");
    expect(html).not.toContain("<figure");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("unattributed-event.jpg");
  });

  it("keeps approved publisher artwork intact with its source outside the event link", () => {
    const html = renderToStaticMarkup(
      createElement(TonightHeadline, {
        event: event({
          source: "ticketmaster", source_url: "https://www.ticketmaster.com/event/1A234",
          hero_image: "https://s1.ticketm.net/dam/a/approved-poster.jpg",
          title: "Live Theatre Production",
          presenter: "Other Voices Theatre",
        }),
        now,
      }),
    );

    expect(html).toContain("<img");
    expect(html).toContain("approved-poster.jpg");
    expect(html).toContain("data-event-artwork");
    expect(html).toContain("object-contain");
    expect(html).not.toContain("object-cover");
    expect(html).not.toContain("ken-burns");
    expect(html).not.toContain("aspect-[16/9]");
    expect(html).toContain("Other Voices Theatre: Live Theatre Production");
    expect(html).toContain("Test venue · Frederick");
    expect(html).toContain("Event image · Ticketmaster");
    expect(html.match(/Event image · Ticketmaster/g)).toHaveLength(1);
    expect(html.indexOf("</a>")).toBeLessThan(html.indexOf("Event image · Ticketmaster"));
    expect(html).toContain('href="https://www.ticketmaster.com/event/1A234"');
    expect(html).not.toContain("<figcaption");
    expect(html).not.toContain(">View event<");
  });

  it("keeps the full venue-photo credit outside the event link", () => {
    const html = renderToStaticMarkup(
      createElement(TonightHeadline, {
        event: event({
          hero_image: "/api/place-photo?name=places%2Fvenue-photo",
          hero_image_attribution: {
            kind: "venue",
            venue_name: "Test venue",
            provider: "google_maps",
            source_uri: "https://maps.google.com/?cid=123",
            flag_content_uri: "https://support.google.com/legal/troubleshooter/1114905",
            authors: [
              {
                display_name: "Test photographer",
                uri: "https://maps.google.com/contrib/123",
              },
            ],
          },
        }),
        now,
      }),
    );

    expect(html).toContain("Venue · Test venue");
    expect(html).toContain("Test photographer");
    expect(html).toContain("Report photo");
    expect(html.indexOf("</a>")).toBeLessThan(html.indexOf("Venue · Test venue"));
    expect(html).toContain('src="/api/place-photo?name=places%2Fvenue-photo&amp;fallback=signal"');
    expect(html).not.toContain("/_next/image");
  });

  it("uses the one-shot editorial photo treatment while keeping link motion optional", () => {
    const imageHtml = renderToStaticMarkup(
      createElement(TonightHeadline, {
        event: event({
          venue_place_slug: "carroll-creek-linear-park-frederick",
        }),
        now,
      }),
    );
    const noImageHtml = renderToStaticMarkup(
      createElement(TonightHeadline, {
        event: event(),
        now,
      }),
    );

    expect(imageHtml).toContain("ken-burns object-cover");
    expect(imageHtml).toContain("aspect-[16/9]");
    expect(imageHtml).toContain("Venue · Carroll Creek Linear Park");
    expect(imageHtml).not.toContain("data-event-artwork");
    expect(noImageHtml).toContain(
      "motion-safe:group-hover:translate-x-0.5",
    );
    expect(imageHtml).not.toContain("group-hover:scale");
    expect(noImageHtml).not.toMatch(/(?<!motion-safe:)group-hover:translate/);
  });

  it("uses nested semantics and lazy art inside the event program", () => {
    const html = renderToStaticMarkup(
      createElement(TonightHeadline, {
        event: event({
          source: "ticketmaster", source_url: "https://www.ticketmaster.com/event/1A234",
          hero_image: "https://s1.ticketm.net/dam/a/approved-event.jpg",
        }),
        now,
        embedded: true,
      }),
    );

    expect(html).toContain("<h3");
    expect(html).not.toContain("<h2");
    expect(html).toContain('loading="lazy"');
    expect(html).not.toContain('rel="preload"');
  });
});
