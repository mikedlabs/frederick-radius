import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import EventPosterCard, { eventPosterPhotoSrc, posterVisualForEvent } from "@/components/event/EventPosterCard";
import { eventCardVisual } from "@/components/event/eventVisuals";
import EventCard from "@/components/event/EventCard";
import { ShowtimeCard } from "@/components/event/ShowtimeCard";
import { CREDITED_LOCAL_PLACE_PHOTOS } from "@/data/credited-local-place-photos";
import TonightHeadline from "@/components/today/TonightHeadline";

function event(overrides: Partial<EventWithMeta> = {}): EventWithMeta {
  return {
    slug: "summer-concert",
    title: "Summer concert",
    description: "",
    starts_at: "2026-07-28T22:00:00.000Z",
    ends_at: "2026-07-29T00:00:00.000Z",
    timezone: "America/New_York",
    venue_name: "Baker Park",
    address: "121 N Bentz St, Frederick, MD",
    geom: { lng: -77.417, lat: 39.417 },
    municipality: "frederick",
    category: "music",
    audience: [],
    is_free: false,
    source: "manual",
    is_verified: true,
    geo_confidence: "venue_match",
    category_name: "Music",
    municipality_name: "Frederick",
    last_verified_at: "2026-07-28T12:00:00.000Z",
    ...overrides,
  } as EventWithMeta;
}

afterEach(() => {
  vi.useRealTimers();
});

/** The markup after the event link closes. A picture credit belongs here:
 * inside the row, above its hairline, and never inside the event action. */
function afterEventLink(html: string, slug = "summer-concert"): string {
  const linkStart = html.indexOf(`href="/events/${slug}"`);
  expect(linkStart).toBeGreaterThan(-1);
  const linkEnd = html.indexOf("</a>", linkStart);
  expect(linkEnd).toBeGreaterThan(linkStart);
  return html.slice(linkEnd);
}

function insideRow(html: string, marker: string): boolean {
  const index = html.indexOf(marker);
  return index > -1 && index < html.indexOf("</article>");
}

describe("EventPosterCard visual trust", () => {
  it("asks the place-photo proxy for a detectable failure signal", () => {
    const src = new URL(
      eventPosterPhotoSrc("/api/place-photo?name=Baker+Park&w=800"),
      "https://frederickradius.local",
    );

    expect(src.searchParams.get("fallback")).toBe("signal");
    expect(src.searchParams.get("w")).toBe("800");
    expect(eventPosterPhotoSrc("https://s1.ticketm.net/dam/a/event.jpg"))
      .toBe("https://s1.ticketm.net/dam/a/event.jpg");
  });

  it("falls back to honest category artwork for an unattributed place photo", () => {
    const html = renderToStaticMarkup(
      createElement(EventPosterCard, {
        event: event({
          slug: "raw-place-photo",
          source: "ticketmaster", source_url: "https://www.ticketmaster.com/event/1A234",
          hero_image: "/api/place-photo?name=unattributed",
        }),
      }),
    );

    expect(html).toContain('data-event-poster="category"');
    expect(html).toContain('data-event-fallback="date-category"');
    expect(html).toContain(">28<");
    expect(html).toContain(">JUL<");
    expect(html).not.toContain("/api/place-photo");
  });

  it("keeps approved publisher artwork intact and the event facts outside the image", () => {
    const html = renderToStaticMarkup(
      createElement(EventPosterCard, {
        event: event({
          source: "ticketmaster", source_url: "https://www.ticketmaster.com/event/1A234",
          hero_image: "https://s1.ticketm.net/dam/a/approved-event.jpg",
        }),
      }),
    );

    expect(html).toContain('data-event-poster="artwork"');
    expect(html).toContain('data-event-artwork-frame="poster"');
    expect(html).toContain('class="object-contain object-left"');
    expect(html).toContain('aspect-[16/10] bg-transparent');
    expect(html).not.toContain('class="object-contain p-3"');
    expect(html).not.toContain("ken-burns");
    expect(html).not.toContain("object-cover");
    const artworkEnd = html.indexOf("</figure>");
    const titleStart = html.indexOf('href="/events/summer-concert"');
    expect(titleStart).toBeGreaterThan(artworkEnd);
    expect(html.slice(titleStart)).toContain("Summer concert");
    expect(html.slice(titleStart)).toContain("Baker Park");
    expect(afterEventLink(html)).toContain("data-event-photo-credit");
    expect(insideRow(html, "data-event-photo-credit")).toBe(true);
    expect(html).toContain("Event image · Ticketmaster");
    expect(html).toContain('alt=""');
    expect(html).not.toContain("data-event-fallback");
  });

  it("does not allow an explicit visual to relabel unclassified art as a photograph", () => {
    const publisher = event({ source: "ticketmaster", source_url: "https://www.ticketmaster.com/event/1A234", hero_image: "https://s1.ticketm.net/dam/a/approved-event.jpg" });
    const approved = eventCardVisual(publisher)!;
    expect(posterVisualForEvent(publisher, approved)).toEqual(approved);
    expect(posterVisualForEvent(publisher, { ...approved, presentation: "photo" })).toBeNull();
  });

  it("keeps photograph-led titles, time, venue and published prices outside the crop", () => {
    const html = renderToStaticMarkup(createElement(EventPosterCard, {
      event: event({ venue_place_slug: "baker-park-frederick", price_text: "$12 admission" }),
    }));
    expect(html).toContain('data-event-poster="photo"');
    const photoEnd = html.indexOf("</figure>");
    const facts = html.slice(photoEnd);
    expect(facts).toContain("Summer concert");
    expect(facts).toContain("Baker Park");
    expect(facts).toContain("$12 admission");
    expect(html).not.toContain("absolute inset-x-0 bottom-0 p-4");
    expect(html).not.toContain("line-clamp");
    // The lead is the page's one standout row: the coral time block follows
    // the picture, and the facts never sit on the photograph.
    expect(html).toContain('data-event-row="lead"');
    expect(html.indexOf("data-event-row-when")).toBeGreaterThan(photoEnd);
    expect(html).not.toContain("ken-burns");
  });

  it("gives only the hero lead the coral time block and keeps a shelf poster plain", () => {
    const hero = renderToStaticMarkup(createElement(EventPosterCard, { event: event() }));
    const shelf = renderToStaticMarkup(createElement(EventPosterCard, { event: event(), layout: "shelf" }));
    const row = renderToStaticMarkup(createElement(EventCard, { event: event({ hero_image: undefined }), variant: "glance" }));
    expect(hero).toContain('data-event-row="lead"');
    expect(shelf).toContain('data-event-row="row"');
    expect(row).toContain('data-event-row="row"');
    expect(row).not.toContain('data-event-row="lead"');
  });

  it("splits the lead clock from its meridiem and keeps word labels whole", () => {
    const clock = renderToStaticMarkup(createElement(EventPosterCard, { event: event({ hero_image: undefined }) }));
    expect(clock).toContain('data-clock="clock"');
    expect(clock).toMatch(/>6:00<\/span><span[^>]*>PM</);
    const allDay = renderToStaticMarkup(createElement(EventPosterCard, { event: event({ hero_image: undefined, is_all_day: true }) }));
    expect(allDay).toContain('data-clock="label"');
    expect(allDay).toContain(">All day<");
  });

  it("keeps the complete archival venue credit outside the event action", () => {
    const row = event({ venue_place_slug: "brewers-alley-frederick" });
    const visual = eventCardVisual(row)!;
    const metadata = CREDITED_LOCAL_PLACE_PHOTOS["brewers-alley-frederick"];
    const html = renderToStaticMarkup(createElement(EventPosterCard, { event: row }));
    const credit = afterEventLink(html);
    expect(insideRow(html, "data-event-photo-credit")).toBe(true);
    expect(html).toContain("brewers-alley-2004.jpg");
    expect(credit).toContain("photographed in 2004");
    expect(credit).toContain(metadata.image.creator);
    expect(credit).toContain(metadata.image.source_url);
    expect(credit).toContain(metadata.image.license.label);
    expect(credit).toContain(metadata.image.license.url);
    expect(credit).toContain(metadata.provenance.original_source_url);
    expect(credit).toContain("<span data-photo-credit-year=\"true\">2004</span>");
    expect(credit).not.toContain("data-photo-credit-edited");
    expect(credit).not.toContain(metadata.image.modifications.replace(/'/g, "&#x27;").replace(/"/g, "&quot;"));
    expect(credit).not.toContain("Original file unchanged");
    expect(posterVisualForEvent(row, { ...visual, licensedCredit: undefined })).toBeNull();
  });

  it("renders a credited venue image with its author and direct Google Maps source", () => {
    const html = renderToStaticMarkup(
      createElement(EventPosterCard, {
        event: event({
          hero_image: "/api/place-photo?name=credited",
          hero_image_attribution: {
            kind: "venue",
            venue_name: "Baker Park",
            provider: "google_maps",
            source_uri: "https://www.google.com/maps/place/example-photo",
            authors: [
              {
                display_name: "Local photographer",
                uri: "https://maps.google.com/maps/contrib/123",
              },
            ],
          },
        }),
      }),
    );

    expect(html).toContain('data-event-poster="photo"');
    expect(html).toContain("data-event-photo-credit");
    expect(html).toContain("fallback=signal");
    expect(html).toContain("Local photographer");
    expect(html).toContain("Google Maps");
    expect(html).toContain("https://www.google.com/maps/place/example-photo");
    expect(afterEventLink(html)).toContain("data-event-photo-credit");
    expect(afterEventLink(html)).toContain("Local photographer");
    expect(insideRow(html, "data-event-photo-credit")).toBe(true);
    expect(html).not.toContain("bg-black/55");
  });

  it("gives a photo-less EventCard feature a compact date-led layout", () => {
    const html = renderToStaticMarkup(
      createElement(EventCard, {
        event: event({ hero_image: undefined }),
        variant: "feature",
      }),
    );

    expect(html).toContain('data-event-poster="category"');
    expect(html).toContain('data-event-fallback="date-category"');
  });

  it("does not render an unattributed place photo in a glance card", () => {
    const html = renderToStaticMarkup(
      createElement(EventCard, {
        event: event({
          source: "manual",
          hero_image: "/api/place-photo?name=unattributed",
        }),
        variant: "glance",
      }),
    );

    expect(html).not.toContain("/api/place-photo");
    expect(html).not.toContain("<figcaption");
  });

  it("renders a lazy, source-captioned glance thumbnail from an approved provider", () => {
    const html = renderToStaticMarkup(
      createElement(EventCard, {
        event: event({
          source: "ticketmaster", source_url: "https://www.ticketmaster.com/event/1A234",
          hero_image: "https://s1.ticketm.net/dam/a/glance-event.jpg",
        }),
        variant: "glance",
      }),
    );

    expect(html).toContain("Event image · Ticketmaster");
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt=""');
    // The compact credit is rem-sized so it grows with enlarged text.
    expect(html).toContain("text-[0.6875rem]");
    expect(html).not.toContain("text-[9px]");
    // Unclassified publisher art stays whole (object-fit: contain). The
    // artwork thumbnail is marked so its frame drops the gray ground and the
    // page white surrounds the poster instead of letterbox bands.
    expect(html).toContain('data-event-row-thumb="artwork"');
    expect(html).toContain('data-event-media="artwork"');
    expect(html).toContain('class="object-contain"');
    expect(html).not.toContain("object-cover");
    expect(html).not.toContain("group-hover:scale-105");
  });

  it("renders full Google venue credit outside the glance card event link", () => {
    const html = renderToStaticMarkup(
      createElement(EventCard, {
        event: event({
          hero_image: "/api/place-photo?name=credited-glance",
          hero_image_attribution: {
            kind: "venue",
            venue_name: "Baker Park",
            provider: "google_maps",
            source_uri: "https://www.google.com/maps/place/example-photo",
            flag_content_uri: "https://www.google.com/local/imagery/report/",
            authors: [
              {
                display_name: "Local photographer",
                uri: "https://maps.google.com/maps/contrib/123",
              },
            ],
          },
        }),
        variant: "glance",
      }),
    );

    const eventLinkStart = html.indexOf('href="/events/summer-concert"');
    const eventLinkEnd = html.indexOf("</a>", eventLinkStart);
    expect(eventLinkStart).toBeGreaterThan(-1);
    expect(eventLinkEnd).toBeGreaterThan(eventLinkStart);
    expect(html.slice(eventLinkStart, eventLinkEnd)).not.toContain(
      "Local photographer",
    );
    expect(html.slice(eventLinkEnd)).toContain("Local photographer");
    expect(html.slice(eventLinkEnd)).toContain("Google Maps");
    expect(html.slice(eventLinkEnd)).toContain("Report photo");
  });

  it("keeps a photo-less shelf useful without reserving a giant image ratio", () => {
    const html = renderToStaticMarkup(
      createElement(EventPosterCard, {
        event: event(),
        layout: "shelf",
      }),
    );

    expect(html).not.toContain("min-h-[270px]");
    expect(html).not.toContain("min-h-[230px]");
    expect(html).not.toContain("lg:aspect-[4/3]");
  });

  it("refuses an unsupported live prop and explains a started event's unknown end", () => {
    const html = renderToStaticMarkup(
      createElement(EventCard, {
        event: event({
          starts_at: "2026-07-30T09:15:00-04:00",
          ends_at: "2026-07-30T23:59:00-04:00",
        }),
        variant: "glance",
        live: true,
        nowISO: "2026-07-30T11:31:00-04:00",
      }),
    );

    expect(html).toContain("Started at 9:15 AM · end time unavailable");
    expect(html).not.toContain("live-dot");
    expect(html).not.toContain(">Now<");
  });

  it("rechecks a stale live prop against now and lifecycle status", () => {
    const futureHtml = renderToStaticMarkup(
      createElement(EventCard, {
        event: event({
          starts_at: "2026-07-30T18:00:00-04:00",
          ends_at: "2026-07-30T20:00:00-04:00",
        }),
        variant: "glance",
        live: true,
        nowISO: "2026-07-30T17:00:00-04:00",
      }),
    );
    const cancelledHtml = renderToStaticMarkup(
      createElement(EventCard, {
        event: event({
          starts_at: "2026-07-30T18:00:00-04:00",
          ends_at: "2026-07-30T20:00:00-04:00",
          status: "cancelled",
        }),
        variant: "glance",
        live: true,
        nowISO: "2026-07-30T19:00:00-04:00",
      }),
    );

    expect(futureHtml).not.toContain("live-dot");
    expect(futureHtml).not.toContain(">Now<");
    expect(cancelledHtml).not.toContain("live-dot");
    expect(cancelledHtml).not.toContain(">Now<");
    expect(cancelledHtml).toContain("Cancelled");
  });

  it("uses the injected card clock for reason chips in tile and poster layouts", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-15T12:00:00.000Z"));
    const startsSoon = event({
      starts_at: "2026-07-30T19:00:00-04:00",
      ends_at: "2026-07-30T21:00:00-04:00",
    });
    const nowISO = "2026-07-30T18:00:00-04:00";

    const tileHtml = renderToStaticMarkup(
      createElement(EventCard, {
        event: startsSoon,
        variant: "tile",
        nowISO,
      }),
    );
    const posterHtml = renderToStaticMarkup(
      createElement(EventPosterCard, {
        event: startsSoon,
        nowISO,
      }),
    );

    expect(tileHtml).toContain("Starting soon");
    expect(posterHtml).toContain("Starting soon");
  });
});


describe("owned venue rendering without Google activation", () => {
  const venueSlug = "frederick-fairgrounds-home-of-the-great-frederick-fair-frederick";
  function fairgroundsEvent() {
    return event({ slug: "owned-fairgrounds-layout-fixture", title: "Owned venue layout fixture",
      venue_name: "Frederick Fairgrounds", venue_place_slug: venueSlug,
      hero_image: "/api/place-photo?name=supplied-eligible-fixture&w=800",
      hero_image_attribution: { kind: "venue", venue_name: "Frederick Fairgrounds", provider: "google_maps",
        source_uri: "https://www.google.com/maps/place/supplied-eligible-fixture",
        authors: [{ display_name: "Unused supplied photographer" }] } });
  }

  it("sizes a lazy group by its actual column and keeps a lead eligible for preload", () => {
    const fixture = fairgroundsEvent();
    const render = (priorityImage: boolean) => renderToStaticMarkup(createElement(ShowtimeCard, {
      title: fixture.title, venue: fixture.venue_name, surface: "events", save: false,
      visual: eventCardVisual(fixture), priorityImage,
      showtimes: [
        { slug: "early", starts_at: fixture.starts_at, time: "6 PM", ticket_status: "sold_out" },
        { slug: "late", starts_at: "2026-07-29T00:00:00.000Z", time: "8 PM" },
      ],
    }));
    const lazy = render(false);
    expect(lazy).toMatch(/<img [^>]*sizes="auto, [^"]+22rem"/);
    expect(lazy).toMatch(/<img [^>]*loading="lazy"/);
    expect(lazy).toContain('data-showtime="early" data-sold="true"');
    expect(lazy).not.toContain('data-showtime="late" data-sold');
    const lead = render(true);
    expect(lead).toContain("<img ");
    expect(lead).not.toMatch(/<img [^>]*loading="lazy"/);
    expect(lead).not.toContain('sizes="auto,');
  });

  it.each(["poster", "glance", "headline"] as const)("renders owned framing and facts without a paid image URL on %s", surface => {
    const row = fairgroundsEvent();
    const node = surface === "poster" ? createElement(EventPosterCard, { event: row })
      : surface === "glance" ? createElement(EventCard, { event: row, variant: "glance" })
        : createElement(TonightHeadline, { event: row, now: new Date("2026-07-28T12:00:00-04:00"), embedded: true });
    const html = renderToStaticMarkup(node);
    expect(html).toContain("fairgrounds-night-mike-d-1920.jpg");
    expect(html).toContain("object-position:right");
    expect(html).toContain("Venue · Frederick Fairgrounds during The Great Frederick Fair");
    expect(html).toContain("Owned venue layout fixture");
    expect(html).toContain("/events/owned-fairgrounds-layout-fixture");
    expect(html).not.toContain("/api/place-photo");
    expect(html).not.toContain("Unused supplied photographer");
    expect(html).not.toContain("Event image ·");
  });

  it("rejects an explicit crop override rather than changing the approved Fairgrounds framing", () => {
    const row = fairgroundsEvent(), approved = eventCardVisual(row)!;
    expect(posterVisualForEvent(row, approved)).toEqual(approved);
    expect(posterVisualForEvent(row, { ...approved, objectPosition: "center" })).toBeNull();
  });
});

describe("plain event rows", () => {
  it("frames publisher artwork thumbnails on a transparent ground", () => {
    const css = readFileSync("src/components/event/EventRow.module.css", "utf8");
    expect(css).toMatch(/\.thumb\[data-event-row-thumb="artwork"\]\s*\{\s*background: transparent;/);
  });

  it("keeps a photo-less row's media slot with an unboxed category glyph", () => {
    const html = renderToStaticMarkup(createElement(EventCard, {
      event: event({ hero_image: undefined }),
      variant: "glance",
    }));
    expect(html).toContain('data-event-media="none"');
    expect(html).toMatch(/<span aria-hidden="true" data-event-row-glyph/);
    const css = readFileSync("src/components/event/EventRow.module.css", "utf8");
    const start = css.indexOf(".glyph {");
    const glyph = css.slice(start, css.indexOf("}", start));
    expect(glyph).toContain("color: var(--app-ink-3)");
    expect(glyph).not.toMatch(/background|border|radius/);
    // The lead keeps its coral block and never reserves the slot.
    const lead = renderToStaticMarkup(createElement(EventPosterCard, { event: event({ hero_image: undefined }) }));
    expect(lead).not.toContain("data-event-row-glyph");
  });

  it("nests the lead under its group heading when it sits inside a group", () => {
    const beforeRail = renderToStaticMarkup(createElement(EventCard, { event: event({ hero_image: undefined }), variant: "feature" }));
    const inGroup = renderToStaticMarkup(createElement(EventCard, { event: event({ hero_image: undefined }), variant: "feature", headingLevel: 3 }));
    expect(beforeRail).toMatch(/<h2[^>]*><a[^>]*href="\/events\/summer-concert"/);
    expect(inGroup).toMatch(/<h3[^>]*><a[^>]*href="\/events\/summer-concert"/);
    expect(inGroup).not.toContain("<h2");
  });

  it("renders the legacy tile and row variants as flat rows", () => {
    for (const variant of ["tile", "row"] as const) {
      const html = renderToStaticMarkup(createElement(EventCard, { event: event({ hero_image: undefined }), variant }));
      expect(html).toContain('data-event-row="row"');
      expect(html).not.toMatch(/shadow|tactile|rounded-\[var\(--app-radius-lg\)\]/);
    }
  });
});
