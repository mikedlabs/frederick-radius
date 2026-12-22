import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { JOJOS_WINE_SPECIAL } from "@/data/jojos-wine-special";
import { allUpcoming } from "@/lib/loaders/events";
import { publicPlaces } from "@/lib/loaders/places";
import { socialMetadata } from "@/lib/seo/social-metadata";
import { encodeSpec } from "@/lib/plan/plan-token";
import { metadata as weekendMeta } from "@/app/(app)/today/weekend/page";
import { metadata as eventsMeta } from "@/app/(app)/events/(list)/page";
import { metadata as calendarMeta } from "@/app/(app)/events/(list)/calendar/page";
import { metadata as mapMeta } from "@/app/(app)/map/page";
import { metadata as askMeta } from "@/app/(app)/ask/page";
import { generateMetadata as planMeta } from "@/app/(app)/plan/page";
import { metadata as openNowMeta } from "@/app/(app)/open-now/page";
import { metadata as placesMeta } from "@/app/(app)/places/page";
import { metadata as parkingMeta } from "@/app/(app)/parking/page";
import { metadata as pulseMeta } from "@/app/(app)/pulse/page";
import { metadata as transitMeta } from "@/app/(app)/transit/page";
import { metadata as parksMeta } from "@/app/(app)/parks/page";
import { metadata as contactsMeta } from "@/app/(app)/contacts/page";
import { metadata as accessMeta } from "@/app/(app)/access/page";
import { metadata as emergencyMeta } from "@/app/(app)/emergency/page";
import { metadata as aboutMeta } from "@/app/(app)/about/page";
import { metadata as trustMeta } from "@/app/(app)/trust/page";
import { metadata as compassMeta } from "@/app/(app)/compass/page";
import { metadata as installMeta } from "@/app/(app)/install/page";
import { metadata as privacyMeta } from "@/app/(app)/privacy/page";
import { metadata as termsMeta } from "@/app/(app)/terms/page";
import { metadata as adminFieldNotesMeta } from "@/app/admin/field-notes/page";
import { generateMetadata as todayMeta } from "@/app/(app)/today/page";
import { generateMetadata as downtownMeta } from "@/app/(app)/today/two-hours-downtown/page";
import { generateMetadata as nearbyMeta } from "@/app/(app)/nearby/page";
import { generateMetadata as muniMeta } from "@/app/(app)/m/[municipality]/page";
import { generateMetadata as catMeta } from "@/app/(app)/category/[slug]/page";
import { generateMetadata as placeMeta } from "@/app/(app)/places/[slug]/page";
import { generateMetadata as eventMeta } from "@/app/(app)/events/[slug]/page";

function firstImageUrl(images: unknown): string | undefined {
  if (!images) return undefined;
  const first = Array.isArray(images) ? images[0] : images;
  if (typeof first === "string") return first;
  if (first instanceof URL) return first.toString();
  if (first && typeof first === "object" && "url" in first) {
    const url = (first as { url?: unknown }).url;
    return typeof url === "string" ? url : url instanceof URL ? url.toString() : undefined;
  }
  return undefined;
}

describe("robots.txt social card crawlability", () => {
  it("allows /api/og under User-Agent: * while keeping /api/ and AI training bots disallowed", () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
    const wildcard = rules.find((rule) => rule.userAgent === "*");
    expect(wildcard).toBeDefined();
    expect(wildcard?.allow).toEqual(expect.arrayContaining(["/", "/api/og"]));
    expect(wildcard?.disallow).toEqual(expect.arrayContaining(["/api/", "/admin/"]));

    const gptBot = rules.find((rule) => rule.userAgent === "GPTBot");
    expect(gptBot?.disallow).toEqual(["/"]);
  });
});

describe("sitemap completeness", () => {
  it("includes /plan and /trust as canonical public routes", async () => {
    const entries = await sitemap();
    const urls = entries.map((entry) => String(entry.url));
    expect(urls.some((u) => u.endsWith("/plan"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/trust"))).toBe(true);
  });
});

describe("synchronized OpenGraph and Twitter Card metadata", () => {
  it("keeps OpenGraph and Twitter fields aligned via socialMetadata, including imageAlt", () => {
    const standard = socialMetadata({
      title: "Sample title",
      description: "Sample description.",
      url: "/sample",
      image: "/api/og?type=sample",
      imageAlt: "Sample share card",
    });
    expect(standard.openGraph).toMatchObject({
      title: "Sample title",
      description: "Sample description.",
      url: "/sample",
      siteName: "Frederick Radius",
      locale: "en_US",
      images: [{ url: "/api/og?type=sample", width: 1200, height: 630, alt: "Sample share card" }],
    });
    expect(standard.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Sample title",
      description: "Sample description.",
      images: [{ url: "/api/og?type=sample", alt: "Sample share card" }],
    });

    const fileConvention = socialMetadata({
      title: "Map",
      description: "Interactive county map.",
      url: "/map",
      image: null,
    });
    expect(fileConvention.openGraph?.images).toBeUndefined();
    expect(fileConvention.twitter?.images).toBeUndefined();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses public stops, never the plan token or preferences, in outing images", async () => {
    // A plan leaves out stops whose recorded hours do not cover the visit, so
    // on the real clock this failed whenever CI ran after about 4 p.m.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-22T11:00:00-05:00"));
    const token = encodeSpec({
      v: 1, i: { audience: "date", duration_hours: 4, vibe: "outdoors", parking_priority: true },
      s: [{ p: "baker-park-frederick" }, { p: "carroll-creek-linear-park-frederick" }],
    });
    const meta = await planMeta({ searchParams: Promise.resolve({ p: token }) });
    const image = "/api/og?type=outing&stop=p.baker-park-frederick&stop=p.carroll-creek-linear-park-frederick";
    expect(meta.openGraph?.url).toBe("/plan");
    expect(firstImageUrl(meta.openGraph?.images)).toBe(image);
    expect(firstImageUrl(meta.twitter?.images)).toBe(image);
    expect(JSON.stringify(meta)).not.toContain(token);
    const unknown = await planMeta({ searchParams: Promise.resolve({ p: "bad-token" }) });
    expect(firstImageUrl(unknown.openGraph?.images)).toBe("/api/og");
  });

  const STATIC_ROUTES = [
    ["/today/weekend", weekendMeta, true],
    ["/events", eventsMeta, true],
    ["/events/calendar", calendarMeta, true],
    ["/map", mapMeta, false],
    ["/ask", askMeta, true],
    ["/plan", planMeta({ searchParams: Promise.resolve({}) }), true],
    ["/open-now", openNowMeta, true],
    ["/places", placesMeta, true],
    ["/parking", parkingMeta, true],
    ["/pulse", pulseMeta, true],
    ["/transit", transitMeta, true],
    ["/parks", parksMeta, true],
    ["/contacts", contactsMeta, true],
    ["/access", accessMeta, true],
    ["/emergency", emergencyMeta, true],
    ["/about", aboutMeta, true],
    ["/trust", trustMeta, true],
    ["/compass", compassMeta, true],
    ["/install", installMeta, true],
    ["/privacy", privacyMeta, true],
    ["/terms", termsMeta, true],
  ] as const;

  it.each(STATIC_ROUTES)("synchronizes full OpenGraph and Twitter metadata for %s", async (route, candidate, expectsExplicitImage) => {
    const meta = await candidate;
    expect(meta.alternates?.canonical).toBe(route);
    expect(meta.openGraph).toMatchObject({
      url: route,
      siteName: "Frederick Radius",
      locale: "en_US",
    });
    expect(meta.openGraph?.title).toBeTruthy();
    expect(meta.openGraph?.description).toBeTruthy();
    expect(meta.twitter?.title).toBe(meta.openGraph?.title);
    expect(meta.twitter?.description).toBe(meta.openGraph?.description);

    const ogImg = firstImageUrl(meta.openGraph?.images);
    const twImg = firstImageUrl(meta.twitter?.images);
    if (expectsExplicitImage) {
      expect(ogImg).toBe("/api/og");
      expect(twImg).toBe(ogImg);
    } else {
      expect(ogImg).toBeUndefined();
      expect(twImg).toBeUndefined();
    }
  });

  it("synchronizes dynamic route OpenGraph and Twitter metadata across places, events, towns, categories, and Today", async () => {
    const samplePlace = publicPlaces()[0];
    const sampleEvent = allUpcoming(new Date("2026-01-01T00:00:00Z")).find(
      (candidate) => candidate.slug !== JOJOS_WINE_SPECIAL.slug,
    );
    expect(samplePlace).toBeDefined();
    expect(sampleEvent).toBeDefined();

    const cases = [
      { route: "/today", meta: await todayMeta(), expectedImgPrefix: "/api/og?type=almanac&day=" },
      { route: "/today/two-hours-downtown", meta: await downtownMeta({ searchParams: Promise.resolve({}) }), expectedImgPrefix: "/api/og" },
      { route: "/nearby?c=coffee", meta: await nearbyMeta({ searchParams: Promise.resolve({ c: "coffee" }) }), expectedImgPrefix: "/api/og" },
      { route: "/m/brunswick", meta: await muniMeta({ params: Promise.resolve({ municipality: "brunswick" }) }), expectedImgPrefix: "/api/og?type=municipality&slug=brunswick" },
      { route: "/category/coffee", meta: await catMeta({ params: Promise.resolve({ slug: "coffee" }) }), expectedImgPrefix: "/api/og?type=category&slug=coffee" },
      { route: `/places/${samplePlace.slug}`, meta: await placeMeta({ params: Promise.resolve({ slug: samplePlace.slug }) }), expectedImgPrefix: `/api/og?type=place&slug=${samplePlace.slug}` },
      { route: `/events/${sampleEvent!.slug}`, meta: await eventMeta({ params: Promise.resolve({ slug: sampleEvent!.slug }) }), expectedImgPrefix: `/api/og?type=event&slug=${sampleEvent!.slug}` },
    ];

    for (const { route, meta, expectedImgPrefix } of cases) {
      expect(meta.alternates?.canonical).toBe(route);
      expect(meta.openGraph).toMatchObject({
        url: route,
        siteName: "Frederick Radius",
        locale: "en_US",
      });
      expect(meta.openGraph?.title).toBeTruthy();
      expect(meta.openGraph?.description).toBeTruthy();
      expect(meta.twitter?.title).toBe(meta.openGraph?.title);
      expect(meta.twitter?.description).toBe(meta.openGraph?.description);

      const ogImg = firstImageUrl(meta.openGraph?.images);
      const twImg = firstImageUrl(meta.twitter?.images);
      expect(ogImg?.startsWith(expectedImgPrefix)).toBe(true);
      expect(twImg).toBe(ogImg);
    }

    // Verify /today carries matching image alt text onto Twitter cards.
    const todayTwImages = cases[0].meta.twitter?.images;
    const todayTwFirst = Array.isArray(todayTwImages) ? todayTwImages[0] : todayTwImages;
    expect(todayTwFirst).toMatchObject({ alt: expect.stringContaining("Frederick County almanac") });

    // Verify unresolved event slugs keep conservative noindex while emitting synced social metadata.
    const unresolvedEventMeta = await eventMeta({ params: Promise.resolve({ slug: "nonexistent-event-slug-2026" }) });
    expect(unresolvedEventMeta.robots).toEqual({ index: false, follow: false });
    expect(unresolvedEventMeta.openGraph?.title).toBe("Event in Frederick County");
    expect(unresolvedEventMeta.twitter?.title).toBe(unresolvedEventMeta.openGraph?.title);
    expect(unresolvedEventMeta.twitter?.description).toBe(unresolvedEventMeta.openGraph?.description);
    expect(firstImageUrl(unresolvedEventMeta.twitter?.images)).toBe("/api/og");
  });

  it("keeps /admin/field-notes out of search indexes", () => {
    expect(adminFieldNotesMeta.robots).toEqual({ index: false, follow: false });
  });
});
