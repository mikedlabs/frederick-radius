import { describe, expect, it, vi } from "vitest";
import { EVENT_BY_SLUG } from "@/data/events";
import { publicPlaceBySlug } from "@/lib/loaders/places";
import { outingCardUrl, publicStopKeys } from "./outing-card";
import { eventCardData, outingCardData, visitorPhoto } from "./visitor-card";

const concert = EVENT_BY_SLUG["baker-park-summer-concert-2026-06-07"];
const park = publicPlaceBySlug("baker-park-frederick")!;
const noEvent = async () => undefined;
const params = (url: string) => new URL(url, "https://frederickradius.app").searchParams;
describe("event and outing cards", () => {
  it("includes the selected date, each venue name once, and exceptions only for this performance", () => {
    const base = eventCardData(concert);
    expect(base.photo?.src).toBe("/images/places/baker-park-detail.jpg");
    expect(base.detail).toBe(concert.venue_name);
    expect(base.label).toContain("Jun 7, 2026");
    const sold = { ...concert, ticket_status: "sold_out" as const };
    expect(eventCardData(sold).label).toMatch(/^Sold out/);
    expect(eventCardData({ ...sold, status: "cancelled" }).label).toMatch(/^Cancelled/);
    expect(base.label).not.toContain("Sold out");
  });
  it("uses only the named place's approved photo, independent of publisher artwork", async () => {
    for (const candidate of [
      { ...concert, attendance_mode: "online" as const },
      { ...concert, venue_name: "Various venues" },
      { ...concert, venue_place_slug: undefined, hero_image: "https://example.org/photo" },
      { ...concert, venue_place_slug: "visitation-hotel" },
      { ...concert, venue_place_slug: "trinity-chapel" },
      { ...concert, venue_place_slug: "weinberg-center-for-the-arts-frederick" },
    ]) expect(eventCardData(candidate).photo).toBeUndefined();
    expect(await visitorPhoto({ src: "/images/places/../secrets.jpg", label: "test", position: "center" }, false)).toBeNull();
    expect(await visitorPhoto({ src: "/images/places/missing.jpg", label: "test", position: "center" }, true)).toBeNull();
  });
  it("limits the image URL to the ordered public references and preserves no private fields", async () => {
    const stop = { place: park, at: "2026-09-20T18:15Z", start_near: { lat: 39.4, lng: -77.42 }, why: "private note" };
    const url = outingCardUrl([stop, { event: concert }])!;
    expect(url).toBe("/api/og?type=outing&stop=p.baker-park-frederick&stop=e." + concert.slug);
    const lookup = vi.fn(async () => concert);
    const data = await outingCardData(params(url), lookup);
    expect(data?.stops).toEqual([park.name, concert.title]);
    expect(lookup).toHaveBeenCalledExactlyOnceWith(concert.slug);
    expect(JSON.stringify(data)).not.toMatch(/private note|18:15|39\.4/);
    expect(outingCardUrl([])).toBeUndefined();
  });
  it("limits the midway photo to the curated Fair listing", async () => {
    const fair = EVENT_BY_SLUG["great-frederick-fair-2026"];
    const photo = eventCardData(fair).photo;
    expect(photo?.src).toBe("/images/fair/fairgrounds-night-mike-d-1920.jpg");
    expect((await visitorPhoto(photo, false))?.caption).toBe(fair.venue_name);
    const stop = new URLSearchParams("stop=e." + fair.slug);
    expect((await outingCardData(stop, async () => fair))?.photo).toEqual(photo);
    expect(eventCardData({
      ...fair, title: "Other fairgrounds show", slug: "other-show",
      venue_place_slug: "frederick-fairgrounds-home-of-the-great-frederick-fair-frederick",
    }).photo).toBeUndefined();
  });
  it.each(["Private rental", "City Council Meeting", "Cancelled concert"])("blocks non-public stops such as %s", async title => {
    const stop = new URLSearchParams("stop=e." + concert.slug);
    expect(await outingCardData(stop, async () => ({ ...concert, title }))).toBeNull();
  });
  it("declines duplicate, excessive, missing or mismatched references", async () => {
    const fake = new URLSearchParams();
    for (let i = 0; i < 9; i++) fake.append("stop", "p.place-" + i);
    expect(publicStopKeys(fake)).toBeNull();
    for (const value of ["stop=e.a&stop=e.b", "stop=p.a&stop=p.a", "stop=p.constructor", "stop=p.../x", "stop=e.", "stop=x.y"]) {
      expect(publicStopKeys(new URLSearchParams(value))).toBeNull();
    }
    expect(await outingCardData(new URLSearchParams("stop=p.unknown-place"), noEvent)).toBeNull();
    expect(await outingCardData(new URLSearchParams("stop=e.wrong"), async () => concert)).toBeNull();
  });
});
