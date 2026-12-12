// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import { eventIdentity } from "@/lib/events/browsePayload";
import { LinkedEventsMap } from "./LinkedEventsMap";
import { readLinkedEventMap } from "./linkedEventLocation";
import type { EventsMapProps } from "./EventsMapInner";

vi.mock("./EventsMap", () => ({
  default: ({ events, selectedId, onSelect }: EventsMapProps) =>
    <div data-pins>{events.map(pin =>
      <button type="button" key={pin.id} aria-pressed={selectedId === pin.id}
        onClick={() => onSelect(pin.id)}>{pin.ordinal}</button>)}</div>,
}));

const nowISO = "2026-12-11T17:00:00.000Z";
const matinee: EventWithMeta = {
  title: "Winter concert", slug: "winter-concert", source_id: "matinee",
  starts_at: "2026-12-11T20:00:00.000Z", ends_at: "2026-12-11T21:00:00.000Z",
  timezone: "America/New_York", municipality: "frederick", municipality_name: "Frederick",
  venue_name: "Weinberg Center", venue_place_slug: "weinberg-center-for-the-arts-frederick", address: "20 W Patrick St",
  geom: { lng: -77.412, lat: 39.414 }, geo_confidence: "venue_match", category: "music",
  category_name: "Music", source: "manual", description: "Declared test fixture.", audience: [],
  source_url: "https://example.test/concert", license: "Fixture", is_verified: false,
  confidence: "curated", first_seen_at: nowISO, last_verified_at: nowISO, is_free: true,
};
const evening = { ...matinee, starts_at: "2026-12-12T00:00:00.000Z", ends_at: "2026-12-12T01:00:00.000Z" };
const origin = "/events?in=frederick&d=2026-12-11#events-map";

function Board({ events }: { events: EventWithMeta[] }) {
  const [id, select] = useState<string | null>(null);
  return <LinkedEventsMap events={events} selectedId={id} onSelect={select} nowISO={nowISO} returnTo={origin} />;
}

let host: HTMLDivElement;
let root: Root;
const render = (events: EventWithMeta[]) => act(() => root.render(<Board events={events} />));
const choose = (selector: string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click());
const selected = () => host.querySelector("article")!;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the linked event selection", () => {
  it("links both directions and keeps a later performance distinct through a detail return", () => {
    render([matinee, evening]);
    expect(selected().textContent).toContain("3:00 PM");
    choose("[data-pins] button:last-child");
    expect(selected().textContent).toContain("7:00 PM");
    expect(host.querySelector("li:last-child button")?.getAttribute("aria-pressed")).toBe("true");
    const detail = new URL(selected().querySelector("a")!.href);
    const back = new URL(detail.searchParams.get("returnTo")!, detail.origin);
    expect(back.search).toBe("?in=frederick&d=2026-12-11");
    expect(readLinkedEventMap(back.hash)?.selectedId).toBe(eventIdentity(evening));
    choose("article button");
    expect(selected().textContent).toContain("3:00 PM");
    choose("li:last-child button");
    expect(document.activeElement).toBe(selected().querySelector("a"));
    expect(host.querySelector("[data-pins] [aria-pressed=true]")?.textContent).toBe("2");
    choose('[aria-label="Next event"]');
    expect(selected().textContent).toContain("3:00 PM");
    choose('[aria-label="Previous event"]');
    expect(selected().textContent).toContain("7:00 PM");
    render([matinee]);
    expect(selected().textContent).toContain("3:00 PM");
  });

  it("keeps online, multi-site, centroid and invalid locations usable without fake pins", () => {
    const list: EventWithMeta[] = [
      { ...matinee, slug: "online", attendance_mode: "online" },
      { ...matinee, slug: "tour", venue_name: "Multiple venues" },
      { ...matinee, slug: "centroid", geo_confidence: "exact_address", geom: { lat: 39.4137, lng: -77.4109 } },
      { ...matinee, slug: "unknown", geo_confidence: "unknown" },
      { ...matinee, slug: "away", geom: { lat: 0, lng: 0 } },
    ];
    render([...list, evening]);
    expect(host.querySelectorAll("li")).toHaveLength(6);
    expect(host.querySelector("[data-pins]")?.textContent).toBe("6");
    choose("li button");
    expect(host.querySelector("[data-pins] [aria-pressed=true]")).toBeNull();
    expect(selected().textContent).toContain("No confirmed map location");
    render(list);
    expect(host.querySelector("[data-event-map-frame]")).toBeNull();
    expect(host.querySelectorAll("li")).toHaveLength(5);
    expect(selected().querySelector("a")!.pathname).toBe("/events/online");
  });

  it("shows a reviewed venue once in the agenda and carries its credit into the selected card", () => {
    const church = { ...matinee, slug: "recital", venue_name: "Evangelical Lutheran Church",
      venue_place_slug: "evangelical-lutheran-church", geom: { lng: -77.409, lat: 39.4154 } };
    render([church, matinee, evening, { ...evening, slug: "webinar", attendance_mode: "online" }]);
    expect(selected().querySelector("img")?.getAttribute("src")).toContain("016.jpg");
    expect(host.querySelectorAll("[data-agenda-venue]")).toHaveLength(1);
    expect(host.querySelector("[data-agenda-venue]")?.textContent).toContain("Bohemian Baltimore");
    expect(host.querySelector("li button a")).toBeNull();
    choose("li:nth-child(2) button");
    expect(selected().textContent).toContain("Bohemian Baltimore");
    expect(host.querySelectorAll("[data-agenda-venue]")).toHaveLength(1);
    const image = host.querySelector("[data-agenda-venue] img")!;
    act(() => { image.dispatchEvent(new Event("error")); });
    expect(host.querySelector("[data-agenda-venue]")).toBeNull();
    expect(host.querySelectorAll("li button")).toHaveLength(4);
  });

  it("keeps the venue preview beside the selected show until its artwork falls back to that photo", () => {
    render([
      { ...matinee, source: "ticketmaster", source_url: "https://www.ticketmaster.com/event/01020304",
        hero_image: "https://s1.ticketm.net/dam/a/example.jpg" },
      { ...evening, slug: "another", venue_place_slug: undefined },
    ]);
    const art = selected().querySelector('[data-event-map-image="artwork"] img')!;
    expect(art).toBeTruthy();
    const preview = host.querySelector("li:first-child [data-agenda-venue]");
    expect(preview?.querySelector("img")).toBeTruthy();
    expect(preview?.textContent).toContain("Bohemian Baltimore");
    act(() => { art.dispatchEvent(new Event("error")); });
    expect(selected().querySelector('[data-event-map-image="photo"] img')).toBeTruthy();
    expect(host.querySelector("[data-agenda-venue]")).toBeNull();
    expect(selected().textContent).toContain("Bohemian Baltimore");
  });

  it("shows a credited venue photo, drops its credit on failure and preserves the facts", () => {
    const noPhoto = { ...matinee, slug: "another", venue_place_slug: undefined };
    render([noPhoto, evening]);
    const image = selected().querySelector("img")!;
    expect(image).toBeTruthy();
    expect(selected().querySelector("[data-event-photo-credit]")?.textContent).toMatch(/Venue.*Weinberg/);
    act(() => { image.dispatchEvent(new Event("error")); });
    expect(selected().querySelector("[data-event-photo-credit]")).toBeNull();
    expect(host.querySelector("[data-agenda-venue]")).toBeNull();
    expect(selected().textContent).toContain("7:00 PM");
    expect(selected().querySelector("a")!.pathname).toBe("/events/winter-concert");
  });
});
