import { describe, expect, it } from "vitest";
import { buildIcs, buildIcsFeed } from "@/lib/ics";
import { eventCalendarInput, type CalendarEvent } from "./calendar";

const concert: CalendarEvent = {
  slug: "evening", title: "Evening show", starts_at: "2026-12-20T00:30Z", ends_at: "2026-12-20T02:30Z",
};
const input = (patch: Partial<CalendarEvent>) => eventCalendarInput({ ...concert, ...patch }, "https://example.org");

describe("calendar timing matches the listing", () => {
  it.each([
    { published_time: "start" as const },
    { source: "county" },
    { ends_at: "2026-12-20T04:59Z" },
    { ends_at: concert.starts_at },
  ])("does not invent a finish for %o", patch => {
    const row = input(patch);
    for (const file of [buildIcs(row), buildIcsFeed("Shows", [row])]) {
      expect(file).toContain("DTSTART:20261220T003000Z");
      expect(file).not.toContain("DTEND");
      expect(file).toContain("URL:https://example.org/events/evening");
    }
  });

  it("keeps an explicitly published duration on a feed with legacy estimates", () => {
    expect(buildIcs(input({ source: "county", published_time: "range" }))).toContain("DTEND:20261220T023000Z");
  });

  it.each([
    { starts_at: "2026-12-19T17:00Z", ends_at: "2026-12-20T04:59Z" },
    { published_time: "date" as const },
    { starts_at: "2026-12-19" },
  ])("uses a free date reminder for an unconfirmed clock %o", patch => {
    const file = buildIcs(input(patch));
    expect(file).toContain("SUMMARY:Evening show (Time not listed)");
    expect(file).toContain("TRANSP:TRANSPARENT");
    expect(file).toContain("DTSTART;VALUE=DATE:20261219");
    expect(file).toContain("DTEND;VALUE=DATE:20261220");
    expect(file).not.toContain("DTSTART:");
  });

  it("keeps the full span of a multi-day all-day event", () => {
    const file = buildIcs(input({ is_all_day: true, starts_at: "2026-12-19T05:00Z", ends_at: "2026-12-21T05:00Z" }));
    expect(file).toContain("DTEND;VALUE=DATE:20261221");
    expect(file).not.toMatch(/Time not listed|TRANSP:TRANSPARENT/);
  });
});
