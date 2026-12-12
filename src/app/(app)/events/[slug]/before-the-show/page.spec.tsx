// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventWithMeta } from "@/lib/loaders/events";
import type { BeforeShowOption } from "@/lib/plan/before-show";
import type { PlanQuery } from "./timing-query";

const mocks = vi.hoisted(() => ({ resolve: vi.fn(), build: vi.fn(), getNotice: vi.fn() }));
vi.mock("@/lib/loaders/eventResolver", () => ({
  resolveEventPageBySlug: mocks.resolve,
  isOperationalEventResolutionError: (error: Error) => error.message === "connection lost",
}));
vi.mock("@/lib/plan/before-show", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/plan/before-show")>(), buildBeforeShowPlan: mocks.build,
}));
vi.mock("@/lib/events/notices", () => ({ noticeForEvent: mocks.getNotice }));
vi.mock("@/components/place/ShareButton", () => ({ default: ({ url }: { url: string }) => <a data-share href={url}>Share</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("not-found"); },
  redirect: (url: string) => { throw new Error(`redirect ${url}`); },
}));
import Page from "./page";
import { eventBeforeShowLink } from "@/lib/events/detail-destinations";

const observed = "2026-12-11T12:00:00Z";
const event: EventWithMeta = {
  slug: "evening-concert", title: "Evening concert", venue_name: "Weinberg Center for the Arts",
  venue_place_slug: "weinberg-center-for-the-arts-frederick", address: "20 W Patrick St",
  starts_at: "2026-12-12T01:00:00Z", ends_at: "2026-12-12T03:00:00Z", timezone: "America/New_York",
  geom: { lat: 39.4139, lng: -77.4125 }, municipality: "frederick", category: "music", description: "",
  audience: [], is_free: false, source: "manual", source_url: "https://example.org/evening-concert",
  source_id: "concert", license: "Publisher", confidence: "partner", first_seen_at: observed, last_verified_at: observed,
  is_verified: true, category_name: "Music", municipality_name: "Frederick", placement: "venue", geo_confidence: "venue_match",
};
const meal: BeforeShowOption = {
  slug: "brewers-alley-frederick", name: "Brewer’s Alley", address: "124 N Market St",
  mealStartsAt: "2026-12-11T23:40:00Z", departBy: "2026-12-12T00:40:00Z", arriveAt: "2026-12-12T00:45:00Z",
  travel: { minutes: 5, meters: 300, mode: "walk" }, hoursObservedAt: observed, hoursValidUntil: "2026-12-18T12:00:00Z",
  hoursSourceUrl: "https://example.org/merchant-hours",
};
async function render(query: PlanQuery = {}, slug = event.slug) {
  const view = await Page({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) });
  return new DOMParser().parseFromString(renderToStaticMarkup(view), "text/html");
}
beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(observed);
  mocks.resolve.mockResolvedValue({ kind: "live", event });
  mocks.build.mockReturnValue({ status: "ready", options: [meal], targetArrivalAt: meal.arriveAt, reason: null });
});
afterEach(() => vi.useRealTimers());

describe("dinner before the event", () => {
  it("renders the exact venue, meal times and restaurant-to-venue route, with portable timing settings", async () => {
    const origin = "/events?lens=weekend#results";
    expect(eventBeforeShowLink(event.slug, origin)).toBe(`/events/${event.slug}/before-the-show?returnTo=${encodeURIComponent(origin)}`);
    const page = await render({ meal: "55", margin: "20", delay: "30", earliestAt: "2026-12-11T14:30:00-05:00", returnTo: origin });
    expect(page.querySelector("h1")?.textContent).toContain(event.title);
    expect(page.querySelector("[data-event-venue-media]")?.textContent).toContain("Weinberg");
    expect(page.querySelector("[data-before-show-option]")?.textContent).toContain("Dine 6:40 PM");
    const placeHref = new URL(page.querySelector("h3 a")!.getAttribute("href")!, "https://example.test");
    expect(placeHref.pathname).toBe(`/places/${meal.slug}`);
    const planHref = new URL(placeHref.searchParams.get("returnTo")!, "https://example.test");
    expect(planHref.pathname).toBe(`/events/${event.slug}/before-the-show`);
    expect(planHref.searchParams.get("meal")).toBe("55");
    expect(planHref.searchParams.get("returnTo")).toBe(origin);
    const route = new URL(page.querySelector("a[aria-label^='Directions from']")!.getAttribute("href")!);
    expect(route.searchParams.get("origin")).toMatch(/^39\./);
    expect(route.searchParams.get("destination")).toMatch(/^39\./);
    expect(route.searchParams.get("destination")).not.toBe(route.searchParams.get("origin"));
    expect(route.searchParams.get("travelmode")).toBe("walking");
    const form = page.querySelector("form")!;
    expect(form.method).toBe("get");
    expect(form.querySelector<HTMLSelectElement>("[name=meal]")?.value).toBe("55");
    expect(form.querySelector<HTMLInputElement>("[name=returnTo]")?.value).toBe(origin);
    const shared = new URL(page.querySelector("[data-share]")!.getAttribute("href")!, "https://example.test");
    expect(Object.fromEntries(shared.searchParams)).toEqual({ meal: "55", margin: "20", delay: "30", earliestAt: "2026-12-11T19:30:00.000Z" });
    expect(page.querySelector("nav a")?.getAttribute("href")).toBe(`/events/${event.slug}?returnTo=${encodeURIComponent(origin)}`);
  });
  it("keeps an honest, usable result when the venue has no photograph and no restaurant fits", async () => {
    mocks.resolve.mockResolvedValue({ kind: "live", event: { ...event, venue_place_slug: undefined } });
    mocks.build.mockReturnValue({ status: "no_fit", options: [], reason: "No verified dinner hours cover this visit." });
    const page = await render({ returnTo: "https://outside.example" });
    expect(page.querySelector("img")).toBeNull();
    expect(page.querySelector("details")?.open).toBe(true);
    expect(page.querySelector("nav a")?.getAttribute("href")).toBe(`/events/${event.slug}`);
    expect(page.querySelector("[name=returnTo]")).toBeNull();
    expect(page.body.textContent).toContain("No verified dinner hours cover this visit.");
    expect(page.querySelector("[data-before-show-option]")).toBeNull();
  });
  it.each([{ meal: ["30", "90"] }, { margin: "900" }, { delay: "-1" }, { earliestAt: "2026-02-30T08:30:00Z" }])(
    "withholds estimates for malformed timing", async query => {
      const page = await render(query);
      expect(page.body.textContent).toContain("Check the timing");
      expect(mocks.build).not.toHaveBeenCalled();
    },
  );
  it("canonicalizes live slugs and carries safe settings and browse context", async () => {
    await expect(render({ meal: "30", returnTo: "/map" }, "old-concert")).rejects.toThrow(
      `redirect /events/${event.slug}/before-the-show?meal=30&margin=15&delay=0&returnTo=%2Fmap`);
  });
  it("returns a cancelled or already-started event to its detail", async () => {
    mocks.getNotice.mockReturnValueOnce({ status: "cancelled" });
    await expect(render()).rejects.toThrow(`redirect /events/${event.slug}`);
    vi.setSystemTime(new Date(event.starts_at));
    await expect(render()).rejects.toThrow(`redirect /events/${event.slug}`);
    expect(mocks.build).not.toHaveBeenCalled();
  });
  it("rejects an invalid slug before lookup and keeps temporary source failures recoverable", async () => {
    await expect(render({}, "constructor")).rejects.toThrow("not-found");
    expect(mocks.resolve).not.toHaveBeenCalled();
    mocks.resolve.mockRejectedValueOnce(new Error("connection lost"));
    const page = await render();
    expect(page.querySelector("[data-event-recovery]")).toBeTruthy();
    expect(mocks.build).not.toHaveBeenCalled();
  });
});
