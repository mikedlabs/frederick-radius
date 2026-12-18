import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TodaysDeal } from "@/lib/loaders/todaysDeals";
import TodaysDealsStack from "./TodaysDealsStack";

function deal(photo?: string): TodaysDeal {
  return {
    slug: "test-special",
    name: "Test Restaurant",
    category: "restaurant",
    photo,
    offer: "$5 special",
    headline: "$5 special",
    verified: "Verified",
    verifiedCurrent: true,
    last_verified: "2026-07-25",
    source_url: "https://example.com/deals",
    confidence: "high",
  };
}

function render(photo?: string): string {
  return renderToStaticMarkup(
    createElement(TodaysDealsStack, {
      deals: [deal(photo)],
      weekday: "Sunday",
      now: new Date("2026-07-26T16:00:00.000Z"),
    }),
  );
}

describe("TodaysDealsStack footer denominator", () => {
  const tue6pm = new Date("2026-07-14T18:00:00-04:00");
  const timedDeal = (slug: string, hours?: string): TodaysDeal => ({
    ...deal(),
    slug,
    name: `Venue ${slug}`,
    last_verified: "2026-07-13",
    venueOpenAt: tue6pm.toISOString(),
    venueOpenUntil: tue6pm.getTime() + 60 * 60_000,
    hours,
  });

  it("counts only specials still actionable today, never the ones already over", () => {
    const html = renderToStaticMarkup(
      createElement(TodaysDealsStack, {
        deals: [
          timedDeal("live", "5–9 PM"),
          timedDeal("later", "8–10 PM"),
          timedDeal("all-day", "All day"),
          timedDeal("soft", "6 PM"),
          timedDeal("over-1", "11 AM–2 PM"),
          timedDeal("over-2", "7–10 AM"),
        ],
        weekday: "Tuesday",
        now: tue6pm,
      }),
    );

    // 4 actionable (live/later/all-day/soft), 2 already over. The footer
    // must agree with the band's split counts, not restate the raw total.
    expect(html).toContain("Available now");
    expect(html).not.toContain("/places/over-");
    expect(html).toContain("Find food nearby");
    expect(html).not.toContain("6 specials");
  });

  it("links to the actual food search when every special is visible", () => {
    const html = renderToStaticMarkup(
      createElement(TodaysDealsStack, {
        deals: [timedDeal("live", "5–9 PM"), timedDeal("later", "8–10 PM")],
        weekday: "Tuesday",
        now: tue6pm,
      }),
    );

    expect(html).toContain("Find food nearby");
    expect(html).not.toContain("See all 2");
  });

  it("keeps the Today briefing to two specials", () => {
    const html = renderToStaticMarkup(
      createElement(TodaysDealsStack, {
        deals: [
          timedDeal("first", "5–9 PM"),
          timedDeal("second", "5–9 PM"),
          timedDeal("third", "5–9 PM"),
        ],
        weekday: "Tuesday",
        now: tue6pm,
        embedded: true,
      }),
    );

    expect(html).toContain("/places/first");
    expect(html).toContain("/places/second");
    expect(html).not.toContain("/places/third");
    expect(html).toContain("Find food nearby");
  });
});

describe("TodaysDealsStack business media", () => {
  it("keeps an unreviewed venue photo off a current special without hiding its action or facts", () => {
    const html = render("/api/place-photo?name=test-special");

    expect(html).toContain('data-place-media="fallback"');
    expect(html).toContain('data-place-slug="test-special"');
    expect(html).not.toContain("/api/place-photo?name=test-special");
    expect(html).not.toContain("<img");
    expect(html).toContain("/places/test-special");
    expect(html).toContain("$5 special");
  });

  it("keeps a category fallback when the venue has no approved photo", () => {
    const html = render();

    expect(html).toContain('data-place-media="fallback"');
    expect(html).not.toContain("<img");
  });
});

describe("TodaysDealsStack source evidence", () => {
  it("shows the source per special and omits expired or unverified offers", () => {
    const html = renderToStaticMarkup(createElement(TodaysDealsStack, {
      deals: [deal(), { ...deal(), slug: "old", last_verified: "2026-06-01" },
        { ...deal(), slug: "bare", verifiedCurrent: undefined }],
      weekday: "Sunday",
      now: new Date("2026-07-26T16:00:00.000Z"),
    }));
    expect(html).toContain("example.com");
    expect(html).toContain("/places/test-special");
    expect(html).not.toMatch(/\/places\/(old|bare)|lucide-badge-check/);
  });
});
