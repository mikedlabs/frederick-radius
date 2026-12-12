import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { socialMetadata } from "@/lib/seo/social-metadata";
import { metadata as weekendMeta } from "@/app/(app)/today/weekend/page";
import { metadata as eventsMeta } from "@/app/(app)/events/(list)/page";
import { metadata as calendarMeta } from "@/app/(app)/events/(list)/calendar/page";
import { metadata as mapMeta } from "@/app/(app)/map/page";
import { metadata as askMeta } from "@/app/(app)/ask/page";
import { metadata as planMeta } from "@/app/(app)/plan/page";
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

describe("robots.txt social card crawlability", () => {
  it("allows /api/og under User-Agent: * while keeping /api/ disallowed", () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
    const wildcard = rules.find((rule) => rule.userAgent === "*");
    expect(wildcard).toBeDefined();
    expect(wildcard?.allow).toEqual(expect.arrayContaining(["/", "/api/og"]));
    expect(wildcard?.disallow).toEqual(expect.arrayContaining(["/api/", "/admin/"]));
    expect(rules.some((rule) => rule.userAgent === "GPTBot")).toBe(true);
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
  it("keeps OpenGraph and Twitter fields aligned via socialMetadata", () => {
    const standard = socialMetadata({
      title: "Sample title",
      description: "Sample description.",
      url: "/sample",
    });
    expect(standard.openGraph).toMatchObject({
      title: "Sample title",
      description: "Sample description.",
      url: "/sample",
      siteName: "Frederick Radius",
      locale: "en_US",
    });
    expect(standard.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Sample title",
      description: "Sample description.",
      images: ["/api/og"],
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

  const STATIC_ROUTES = [
    ["/today/weekend", weekendMeta],
    ["/events", eventsMeta],
    ["/events/calendar", calendarMeta],
    ["/map", mapMeta],
    ["/ask", askMeta],
    ["/plan", planMeta],
    ["/open-now", openNowMeta],
    ["/places", placesMeta],
    ["/parking", parkingMeta],
    ["/pulse", pulseMeta],
    ["/transit", transitMeta],
    ["/parks", parksMeta],
    ["/contacts", contactsMeta],
    ["/access", accessMeta],
    ["/emergency", emergencyMeta],
    ["/about", aboutMeta],
    ["/trust", trustMeta],
    ["/compass", compassMeta],
    ["/install", installMeta],
    ["/privacy", privacyMeta],
    ["/terms", termsMeta],
  ] as const;

  it.each(STATIC_ROUTES)("synchronizes OpenGraph and Twitter metadata for %s", (route, meta) => {
    expect(meta.alternates?.canonical).toBe(route);
    expect(meta.openGraph?.title).toBeTruthy();
    expect(meta.openGraph?.description).toBeTruthy();
    expect(meta.twitter?.title).toBe(meta.openGraph?.title);
    expect(meta.twitter?.description).toBe(meta.openGraph?.description);
  });

  it("synchronizes dynamic route OpenGraph and Twitter metadata", async () => {
    const dynamicResults = await Promise.all([
      todayMeta(),
      downtownMeta({ searchParams: Promise.resolve({}) }),
      nearbyMeta({ searchParams: Promise.resolve({ c: "coffee" }) }),
      muniMeta({ params: Promise.resolve({ municipality: "brunswick" }) }),
      catMeta({ params: Promise.resolve({ slug: "coffee" }) }),
    ]);
    for (const meta of dynamicResults) {
      expect(meta.openGraph?.title).toBeTruthy();
      expect(meta.twitter?.title).toBe(meta.openGraph?.title);
      expect(meta.twitter?.description).toBe(meta.openGraph?.description);
      expect(meta.twitter?.images).toBeDefined();
    }
  });

  it("keeps /admin/field-notes out of search indexes", () => {
    expect(adminFieldNotesMeta.robots).toEqual({ index: false, follow: false });
  });
});
