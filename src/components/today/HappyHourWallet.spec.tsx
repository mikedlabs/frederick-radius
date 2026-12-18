// Static fixture images only; this test never requests image bytes.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as appearance from "@/lib/today/place-photo-appearance";
import type { MergedFieldHappyHour } from "@/lib/loaders/fieldNotesDb";
import HappyHourWallet from "./HappyHourWallet";
import TodaysHappyHours from "./TodaysHappyHours";

// Synthetic schedules and place rows isolate the real server component and
// appearance policy. None of these deals or approvals is published evidence.
const fixture = vi.hoisted(() => ({
  notes: [] as MergedFieldHappyHour[],
  places: {} as Record<string, {
    slug: string; name: string; category: string; municipality: string; google_photo_url?: string;
    google_rating?: number; hours_verified: boolean; hours_updated_at: string;
    hours: { mon: { open: string; close: string }[]; tue: { open: string; close: string }[] };
  }>,
}));
vi.mock("@/lib/loaders/fieldNotesDb", () => ({ getMergedHappyHours: async () => fixture.notes }));
vi.mock("@/lib/loaders/places-client", () => ({ clientPlaceBySlug: (slug: string) => fixture.places[slug] ?? null }));
vi.mock("next/image", () => ({ default: ({ src, alt = "" }: { src: string; alt?: string }) => createElement("img", { src, alt }) }));

const now = new Date("2026-10-26T20:00:00.000Z"); // Monday, 4pm New York.
const proxy = "/api/place-photo?name=places%2Foffline-happy%2Fphotos%2Fone&w=800";
const approvedInline = "/images/offline-reviewed-happy-hour.jpg";
function addPlace(slug = "offline-taproom", photo = proxy, schedule = "Daily 3-6 PM") {
  fixture.notes.push({ slug, happy_hour: { schedule, details: "$2 off fixture drinks",
    last_verified: "2026-10-26", confidence: "high", source_url: "https://example.com/menu" } });
  fixture.places[slug] = { slug, name: `Fixture ${slug}`, category: "brewery", municipality: "frederick", google_photo_url: photo, google_rating: 4.5,
    hours_verified: true, hours_updated_at: "2026-10-26T10:00:00Z",
    hours: { mon: [{ open: "12:00", close: "20:00" }], tue: [{ open: "12:00", close: "20:00" }] } };
}
function render(asOf = now) { return renderToStaticMarkup(createElement(HappyHourWallet, { now: asOf, entries: fixture.notes })); }
function fixtureApproval(slug: string, src: string, validUntil = "2026-10-27") {
  const original = appearance.hasTodayPhotoAppearanceReview;
  const reviews: readonly appearance.TodayPhotoAppearanceReview[] = [{ slug, src, appearance: "current", reviewedOn: "2026-10-26", validUntil,
    evidence: "Offline HappyHourWallet approval fixture, not merchant appearance evidence." }];
  vi.spyOn(appearance, "hasTodayPhotoAppearanceReview").mockImplementation((selectedSlug, selectedSrc, _reviews, asOf) =>
    original(selectedSlug, selectedSrc, reviews, asOf));
}

describe("Today happy-hour appearance eligibility", () => {
  beforeEach(() => {
    fixture.notes = []; fixture.places = {};
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("No source/provider calls in a static wallet test."); }));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("retains live deal facts, venue actions and fallback without an unapproved photo", () => {
    addPlace(); const html = render();
    expect(appearance.TODAY_PHOTO_APPEARANCE_REVIEWS).toEqual([]);
    expect(html).not.toContain("<img"); expect(html).not.toContain("/api/place-photo");
    expect(html).toContain('data-category-family="drinks"'); expect(html).toContain("1 deal available now");
    expect(html).toContain("Fixture offline-taproom"); expect(html).toContain("On now · till 6 PM");
    expect(html).toContain("$2 off fixture drinks"); expect(html).toContain('href="/places/offline-taproom"');
    expect(html).toContain('href="/search?q=happy+hour"'); expect(fetch).not.toHaveBeenCalled();
  });

  it("does not promise an offer past an earlier venue closing or source cutoff", async () => {
    addPlace();
    const hours = fixture.places["offline-taproom"].hours.mon[0];
    hours.close = "17:00";
    expect(render()).toContain("On now · check end time");
    expect(render()).not.toContain("till 6 PM");
    hours.close = "20:00";
    fixture.notes[0].happy_hour.last_verified = "2026-10-19T20:30:00Z";
    const html = renderToStaticMarkup(await TodaysHappyHours({ now }));
    expect(html).toContain("On now · check end time");
    expect(html).not.toContain("till 6 PM");
  });

  it("suppresses expired notes and windows without current venue evidence", () => {
    addPlace();
    const note = fixture.notes[0].happy_hour;
    note.last_verified = "2026-04-12";
    expect(render()).toBe("");
    note.last_verified = "2026-10-26";
    fixture.places["offline-taproom"].hours_verified = false;
    expect(render()).toBe("");
  });

  it("shows evidence per happy hour, then drops expired and unconfirmed offers from both sections", async () => {
    addPlace();
    const section = async () => renderToStaticMarkup(await TodaysHappyHours({ now }));
    const current = await section();
    expect(current).toContain("1 on now.");
    expect(current).toContain("example.com");
    expect(current).toContain("data-freshness-chip");
    fixture.places["offline-taproom"].hours_verified = false;
    expect(await section()).not.toContain("On now");
    const note = fixture.notes[0].happy_hour;
    note.schedule = "Daily 5-6 PM";
    expect(await section()).toContain("1 scheduled later today");
    // Still within the week now, but expires before the offer starts.
    note.last_verified = "2026-10-19T20:15:00Z";
    const quiet = await section();
    expect(quiet).toContain('id="happy-hours"');
    expect(quiet).toContain("Check with the venue");
    expect(quiet).not.toContain("Fixture offline-taproom");
    expect(render()).toBe("");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows only an explicitly approved exact live source inside its review window", () => {
    addPlace(); addPlace("unreviewed-neighbor"); fixtureApproval("offline-taproom", proxy);
    const html = render(); expect((html.match(/<img\b/g) ?? []).length).toBe(1);
    expect(html).toContain('src="/api/place-photo?name=places%2Foffline-happy%2Fphotos%2Fone&amp;w=800"');
    expect(html).toContain("Fixture unreviewed-neighbor"); expect(fetch).not.toHaveBeenCalled();
  });

  it("expires a prior exact live-image approval using the same real schedule instant", () => {
    addPlace(); fixtureApproval("offline-taproom", proxy, "2026-10-26");
    const html = render(new Date("2026-10-27T20:00:00.000Z"));
    expect(html).not.toContain("<img"); expect(html).toContain("1 deal available now");
    expect(html).toContain("$2 off fixture drinks"); expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["offline-taproom", "zoes-chocolate-company"])("keeps next-up %s factual without a supplied or owned-registry escape", slug => {
    addPlace(slug, proxy, "Daily 5-6 PM"); const html = render();
    expect(html).not.toContain("<img"); expect(html).not.toContain("/api/place-photo");
    expect(html).not.toContain("/images/seasons/winter/IMG_2732.jpg");
    expect(html).toContain('data-place-media="fallback"'); expect(html).toContain("Later today");
    expect(html).toContain("Scheduled 5 PM"); expect(html).toContain("$2 off fixture drinks");
    expect(html).toContain(`href="/places/${slug}"`); expect(fetch).not.toHaveBeenCalled();
  });

  it("passes next-up's actual time to the shared exact-source policy and preserves its expiry", () => {
    addPlace("offline-taproom", approvedInline, "Daily 5-6 PM"); fixtureApproval("offline-taproom", approvedInline, "2026-10-26");
    expect(render()).toContain(`src="${approvedInline}"`);
    const expired = render(new Date("2026-10-27T20:00:00.000Z"));
    expect(expired).not.toContain("<img"); expect(expired).toContain("Scheduled 5 PM");
    expect(expired).toContain('href="/places/offline-taproom"'); expect(fetch).not.toHaveBeenCalled();
  });
});
