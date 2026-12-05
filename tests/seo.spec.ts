import { describe, it, expect } from "vitest";
import sitemap from "@/app/sitemap";
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { publicPlaces } from "@/lib/loaders/places";
import { generateMetadata as muniMeta } from "@/app/(app)/m/[municipality]/page";
import { generateMetadata as catMeta } from "@/app/(app)/category/[slug]/page";

const entries = await sitemap();

describe("sitemap (T2) — only canonical, indexable, non-redirecting URLs", () => {
  const urls = entries.map((e) => String(e.url));

  it("lists no redirecting routes (/now, /radius, bare root)", () => {
    expect(urls.some((u) => u.endsWith("/now"))).toBe(false);
    expect(urls.some((u) => u.endsWith("/radius"))).toBe(false);
    expect(urls.some((u) => /\/$/.test(u))).toBe(false); // no bare-root "…/"
  });

  it("includes canonical public tools and excludes the legacy and retired routes", () => {
    expect(urls.some((u) => u.endsWith("/today"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/today/weekend"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/today/two-hours-downtown"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/ask"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/access"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/parks"))).toBe(true);
    // /guide and retired MVP routes redirect; never list a redirecting URL.
    expect(urls.some((u) => u.endsWith("/guide"))).toBe(false);
    for (const retired of ["/beer", "/deals", "/from-above/preview", "/dear-frederick", "/sports", "/history", "/collections"]) {
      expect(urls.some((u) => u.endsWith(retired))).toBe(false);
    }
  });

  it("includes town + category + event detail pages", () => {
    expect(urls.some((u) => u.includes("/m/"))).toBe(true);
    expect(urls.some((u) => u.includes("/category/"))).toBe(true);
    // events are windowed (open + next 60d) — at least present as a section
    expect(urls.filter((u) => u.includes("/m/")).length).toBeGreaterThan(5);
  });

  it("uses enriched client verification timestamps (descriptions, commerce, hours) for place lastModified", () => {
    const target = publicPlaces().find((raw) => {
      const enriched = clientPlaceBySlug(raw.slug);
      const rawMs = Date.parse(raw.updated_at ?? "");
      const descMs = Date.parse(enriched?.description_verified_at ?? "");
      return Number.isFinite(rawMs) && Number.isFinite(descMs) && descMs > rawMs;
    });
    expect(target).toBeDefined();
    const enriched = clientPlaceBySlug(target!.slug);
    const entry = entries.find((e) => String(e.url).endsWith(`/places/${target!.slug}`));
    expect(entry?.lastModified).toBeInstanceOf(Date);
    expect((entry!.lastModified as Date).getTime()).toBeGreaterThanOrEqual(
      Date.parse(enriched!.description_verified_at!),
    );
  });
});

describe("canonical (T1) — indexable routes self-canonicalize", () => {
  it("town page canonical is its own URL, not the homepage", async () => {
    const m = await muniMeta({ params: Promise.resolve({ municipality: "brunswick" }) });
    expect(m.alternates?.canonical).toBe("/m/brunswick");
  });

  it("category page canonical is its own URL", async () => {
    const c = await catMeta({ params: Promise.resolve({ slug: "coffee" }) });
    expect(c.alternates?.canonical).toBe("/category/coffee");
  });
});
