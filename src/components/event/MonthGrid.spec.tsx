// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import MonthGrid from "./MonthGrid";
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NOW = Date.parse("2026-11-02T15:00:00Z");
describe("calendar coverage copy", () => {
  it("does not guess a selected day when the server clock is unavailable", () => {
    const html = renderToStaticMarkup(<MonthGrid month="2026-11" nowMs={Number.NaN} byDay={{}} total={0} />);
    expect(html).not.toContain('aria-current="date"');
    expect(html).not.toContain("No events are scheduled for this day.");
  });

  it("states no events are scheduled when the calendar read is healthy and empty", () => {
    const html = renderToStaticMarkup(<MonthGrid month="2026-11" nowMs={NOW} byDay={{}} total={0} />);
    expect(html).toContain("No events are scheduled for this day.");
    expect(html).not.toContain("listings available");
  });
  it("describes unavailable listings when an empty calendar read is degraded", () => {
    const html = renderToStaticMarkup(<MonthGrid month="2026-11" nowMs={NOW} byDay={{}} total={0} degraded />);
    expect(html).toContain("No listings are available for this day.");
    expect(html).toContain("listings available");
    expect(html).not.toContain("No events are scheduled");
  });

  it("renders native day destinations and a selected-day panel before JavaScript", () => {
    const html = renderToStaticMarkup(<MonthGrid month="2030-02" initialDay="2030-02-01" byDay={{}} total={0} degraded />);
    const host = document.createElement("div");
    host.innerHTML = html;
    const day = host.querySelector('[aria-label="0 events on 2030-02-01"]');
    expect(day?.tagName).toBe("A");
    expect(day?.getAttribute("href")).toBe("/events/calendar?m=2030-02&d=2030-02-01");
    expect(day?.getAttribute("aria-current")).toBe("date");
    expect(host.textContent).toContain("No listings are available for this day.");
    expect(host.querySelector('a[aria-label="Next month"]')?.className).toContain("h-11 w-11");
    expect(host.querySelector('a[aria-label="Previous month"]')?.className).toContain("h-11 w-11");
  });

  it("shows one selected-day card with two native links and marks only the sold-out time", () => {
    const host = document.createElement("div");
    const title = "Stage Company: Winter Lights (School Show)";
    const day = "2026-11-02";
    const startUtc = "2026-11-02T19:00:00Z";
    host.innerHTML = renderToStaticMarkup(
      <MonthGrid month="2026-11" initialDay={day} total={1} nowMs={NOW} byDay={{ [day]: [{
        sourceLabel: "Official venue page", checkedAt: "2026-11-02T10:00:00.000Z",
        id: "winter-matinee", title, venue: "New Spire Arts · Frederick", startUtc, allDay: false,
        municipality: "Frederick", category: "Theater", href: "/events/winter-matinee", source: "archive",
        showtimes: [
          { slug: "winter-matinee", starts_at: startUtc, time: "2:00 PM", ticket_status: "sold_out" },
          { slug: "winter-evening", starts_at: "2026-11-03T00:30:00Z", time: "7:30 PM", ticket_status: "check_tickets" },
        ],
      }] }} />,
    );
    expect(host.querySelector('[aria-current="date"]')?.getAttribute("aria-label")).toBe("1 event on 2026-11-02");
    expect(host.querySelectorAll("section > ul > li")).toHaveLength(1);
    const card = host.querySelector("[data-showtime-card]");
    expect(card?.querySelector("header h3")?.textContent).toBe(title);
    expect(card?.querySelector("[data-source-chip]")?.textContent).toBe("Official venue page");
    expect(card?.querySelector("[data-freshness-chip]")?.textContent).toBe("Event checked 5h ago");
    expect(card?.querySelector("header")?.textContent).toContain("New Spire Arts · Frederick");
    const links = Array.from(host.querySelectorAll("section a"));
    expect(links.map(link => [link.getAttribute("href"), link.querySelector("time")?.textContent])).toEqual([
      ["/events/winter-matinee", "2:00 PM"], ["/events/winter-evening", "7:30 PM"],
    ]);
    expect(links[0].querySelector("[data-sold-out]")?.textContent).toBe("Sold out");
    expect(links[1].textContent).not.toContain("Sold out");
  });

  it("follows changed server selection props instead of retaining a previous client day", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const render = (day: string | null) => act(async () => root.render(<MonthGrid month="2030-02" initialDay={day} byDay={{}} total={0} degraded />));
    try {
      await render("2030-02-01");
      expect(host.querySelector('[aria-current="date"]')?.getAttribute("href")).toBe("/events/calendar?m=2030-02&d=2030-02-01");
      await render("2030-02-02");
      expect(host.querySelector('[aria-current="date"]')?.getAttribute("href")).toBe("/events/calendar?m=2030-02&d=2030-02-02");
      // Back to the unselected future-month URL must remove the old panel.
      await render(null);
      expect(host.querySelector('[aria-current="date"]')).toBeNull();
      expect(host.textContent).not.toContain("No listings are available for this day.");
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
