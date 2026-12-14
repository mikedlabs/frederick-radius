import { describe, expect, it } from "vitest";
import { eventShareText, type EventShareInput } from "./share-text";

const show: EventShareInput = {
  title: "Irish Christmas in America",
  venue_name: "New Spire Arts",
  starts_at: "2026-12-19T14:00-05:00",
  ends_at: "2026-12-19T14:00-05:00",
};

describe("eventShareText", () => {
  it("distinguishes the selected performance even after UTC midnight", () => {
    expect(eventShareText({ ...show, ticket_status: "sold_out" })).toBe(
      "Irish Christmas in America · Sat, Dec 19, 2026 · 2:00 PM ET · New Spire Arts · Sold out",
    );
    expect(eventShareText({
      ...show, starts_at: "2026-12-20T00:30Z", ends_at: "2026-12-20T02:30Z", ticket_status: "check_tickets",
    })).toBe("Irish Christmas in America · Sat, Dec 19, 2026 · 7:30 PM ET · New Spire Arts · Check tickets");
  });

  it.each(["cancelled", "postponed"] as const)("leads with %s instead of ticket advice", status => {
    const text = eventShareText({ ...show, status, ticket_status: "sold_out" });
    expect(text.startsWith(status === "cancelled" ? "Cancelled · " : "Postponed · ")).toBe(true);
    expect(text).not.toContain("Sold out");
  });

  it("preserves presenter and school restrictions without sharing private state or assuming availability", () => {
    const selected = {
      ...show, title: "Winter Lights (School Show)", presenter: "Stage Company",
      notes: "private", returnTo: "/radius", geom: { lat: 39.414, lng: -77.411 }, ticket_url: "https://tickets.example/",
    };
    expect(eventShareText(selected)).toBe("Stage Company: Winter Lights (School Show) · Sat, Dec 19, 2026 · 2:00 PM ET · New Spire Arts");
  });

  it("uses the online attendance label and Eastern summer clock", () => {
    expect(eventShareText({
      ...show, attendance_mode: "online", starts_at: "2026-07-10T00:00Z", ends_at: "2026-07-10T01:00Z",
    })).toBe("Irish Christmas in America · Thu, Jul 9, 2026 · 8:00 PM ET · Online");
  });

  it("omits placeholder clocks and preserves civil dates", () => {
    const noon = { ...show, starts_at: "2026-12-19T17:00Z", ends_at: "2026-12-20T04:59Z" };
    for (const row of [
      noon, { ...noon, source: "county", ends_at: "2026-12-19T19:00Z" },
      { ...show, published_time: "date" as const }, { ...show, starts_at: "2026-12-19" },
    ]) {
      expect(eventShareText(row)).toBe("Irish Christmas in America · Sat, Dec 19, 2026 · New Spire Arts");
    }
  });

  it("preserves a confirmed start even if the feed carries a long visibility window", () => {
    const listing = { ...show, ends_at: "2026-12-23T00:30Z" };
    expect(eventShareText({ ...listing, published_time: "start" })).toBe(
      "Irish Christmas in America · Sat, Dec 19, 2026 · 2:00 PM ET · New Spire Arts",
    );
    expect(eventShareText({ ...listing, published_time: "date" })).toBe(
      "Irish Christmas in America · Sat, Dec 19, 2026 · New Spire Arts",
    );
  });

  it("keeps inclusive dates of all-day and long listings without inventing a start time", () => {
    const range = { ...show, starts_at: "2026-12-19T05:00Z", ends_at: "2026-12-21T05:00Z" };
    expect(eventShareText({ ...range, is_all_day: true })).toContain("Sat, Dec 19, 2026 – Sun, Dec 20, 2026");
    expect(eventShareText(range)).toContain("Sat, Dec 19, 2026 – Mon, Dec 21, 2026");
  });

  it.each(["invalid", "2026-12-19T19:00"])("does not guess a date or local time for %s", starts_at => {
    expect(eventShareText({ ...show, starts_at })).toBe("Irish Christmas in America · New Spire Arts");
  });
});
