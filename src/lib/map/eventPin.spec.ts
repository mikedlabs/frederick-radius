import { describe, expect, it } from "vitest";
import { eventPinFromEvent } from "./eventPin";

const NOW = new Date("2026-08-10T19:00:00.000Z");

function event(over: Record<string, unknown> = {}) {
  return {
    slug: "alive-at-five",
    title: "Alive @ Five",
    starts_at: "2026-08-13T21:00:00.000Z",
    ends_at: "2026-08-13T23:00:00.000Z",
    municipality: "frederick",
    venue_name: "Carroll Creek Amphitheater",
    venue_place_slug: "carroll-creek-outdoor-amphitheater",
    geom: { lng: -77.4105, lat: 39.4143 },
    category: "music",
    source: "dfp",
    source_url: "https://downtownfrederick.org/aliveatfive/",
    confidence: "verified",
    last_verified_at: "2026-08-10T14:05:00-04:00",
    is_verified: false,
    organizer: "Downtown Frederick Partnership",
    ...over,
  } as Parameters<typeof eventPinFromEvent>[0];
}

describe("eventPinFromEvent", () => {
  it("keeps the real publisher evidence in the compact map pin", () => {
    const pin = eventPinFromEvent(event(), NOW);

    expect(pin).toMatchObject({
      municipality: "frederick",
      source_label: "Downtown Frederick Partnership",
      source_url: "https://downtownfrederick.org/aliveatfive/",
      source_confidence: "verified",
      source_verified: true,
      verified_at: "2026-08-10T18:05:00.000Z",
      verification_expires_at: "2026-08-17T18:05:00.000Z",
    });
    expect(pin).not.toHaveProperty("description");
    expect(pin).not.toHaveProperty("license");
    expect(pin).not.toHaveProperty("source_id");
  });

  it("keeps source presenter identity separate from the canonical map title", () => {
    const source = event({ title: "Live Theatre Production", presenter: "Other Voices Theatre" });
    const pin = JSON.parse(JSON.stringify(eventPinFromEvent(source, NOW)));

    expect(pin).toMatchObject({ title: "Live Theatre Production", presenter: "Other Voices Theatre" });
    expect(source.title).toBe("Live Theatre Production");
    expect(source.presenter).toBe("Other Voices Theatre");
    expect(pin).not.toHaveProperty("description");
  });

  it.each([undefined, "", "   ", 42])("omits unusable optional presenter metadata (%s)", (presenter) => {
    const pin = eventPinFromEvent(event({ presenter }), NOW);
    expect(pin).not.toHaveProperty("presenter");
    expect(pin.title).toBe("Alive @ Five");
  });

  it("does not turn an unreviewed or malformed source into verified evidence", () => {
    const pin = eventPinFromEvent(event({
      source: "eventbrite",
      source_url: "javascript:alert(1)",
      confidence: "scraped",
      last_verified_at: "not-a-date",
    }), NOW);

    expect(pin).toMatchObject({
      source_label: "Eventbrite",
      source_confidence: "scraped",
      source_verified: false,
    });
    expect(pin).not.toHaveProperty("source_url");
    expect(pin).not.toHaveProperty("verified_at");
    expect(pin).not.toHaveProperty("verification_expires_at");
  });

  it("does not verify a near-term event after its 24-hour source window", () => {
    const pin = eventPinFromEvent(event({
      starts_at: "2026-08-11T21:00:00.000Z",
      last_verified_at: "2026-08-09T18:00:00.000Z",
    }), NOW);

    expect(pin).toMatchObject({
      source_verified: false,
      verified_at: "2026-08-09T18:00:00.000Z",
      verification_expires_at: "2026-08-10T18:00:00.000Z",
    });
  });

  it("keeps a missing verification date unknown instead of current", () => {
    const pin = eventPinFromEvent(event({ last_verified_at: null }), NOW);

    expect(pin.source_verified).toBe(false);
    expect(pin).not.toHaveProperty("verified_at");
    expect(pin).not.toHaveProperty("verification_expires_at");
  });

  it.each([
    "2026-08-10T19:00:00.001Z", "2026-08-10T19:06:00.000Z",
    "2026-08-10", "2026-08-10T16:00:00", "2026-06-31T14:00:00Z",
  ])("rejects a future or invalid source observation (%s)", (last_verified_at) => {
    const pin = eventPinFromEvent(event({ last_verified_at }), NOW);

    expect(pin.source_verified).toBe(false);
    expect(pin).not.toHaveProperty("verified_at");
    expect(pin).not.toHaveProperty("verification_expires_at");
  });

  it("requires a public source record even when the check is fresh", () => {
    const pin = eventPinFromEvent(event({ source_url: null }), NOW);

    expect(pin.source_verified).toBe(false);
    expect(pin).not.toHaveProperty("source_url");
  });

  it("keeps the all-day flag needed by the map's live-time guard", () => {
    const pin = eventPinFromEvent(event({ is_all_day: true }), NOW);

    expect(pin.is_all_day).toBe(true);
  });
});
