import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ArrivalPlan } from "@/lib/plan/arrival";
import type { SavedRef } from "@/hooks/useSaved";
import { Suspense } from "react";
import DashboardPlan from "./DashboardPlan";
import DashboardPlanView from "./DashboardPlanView";
import type { DashboardEvent } from "./DashboardPicksTime";
import { TodayEventsRecoveryView } from "./TodayEventsRecovery";
import { CoverLink } from "./TodayCover";
import { readLinkedEventMap } from "@/components/event/linkedEventLocation";

vi.mock("./DayScenes", () => ({ DayPhoto: () => null }));
const device = vi.hoisted(() => ({ saved: [] as SavedRef[], waiting: false, plan: null as ArrivalPlan | null }));
vi.mock("@/hooks/useArrivalPlan", () => ({ useArrivalPlan: () => ({ plan: device.plan, status: "ready" }) }));
vi.mock("@/hooks/useSaved", () => ({ useSavedList: () => device.saved }));
vi.mock("@/hooks/useSavedOutings", () => ({ useSavedOutings: () => ({ status: "ready", outings: [] }) }));
vi.mock("@/hooks/useFollows", () => ({ useFollowedSlugs: () => ({ slugs: new Set(), loading: false }) }));
vi.mock("./DayPreview", () => ({ useDayPreview: () => ({ now: new Date("2026-12-12T21:00:00Z") }) }));
vi.mock("./DashboardPicksMedia", () => ({
  useDashboardOrigin: () => {
    if (device.waiting) throw new Promise<never>(() => {});
    return { returnTo: "/today?in=brunswick#day-plan" };
  },
  useDashboardPhoto: () => ({ media: null, credit: null }),
}));

describe("My plan on Today", () => {
  it("keeps unsaved homes quiet and offers the Saved page when no exact start is confirmed", () => {
    const render = () => renderToStaticMarkup(
      <DashboardPlanView initialScope="town:brunswick" events={[]} savedTimes={[]} />,
    );
    device.saved = [];
    expect(render()).toBe("");
    device.saved = [{ type: "event", id: "unresolved-show", saved_at: "2026-12-12T20:00:00Z" }];
    const html = render();
    expect(html).toContain('href="/my-radius"');
    expect(html).toContain("See saved events");
    expect(html).not.toContain("<ol");
    expect(html).not.toContain("unresolved-show");
    expect(html).not.toContain("Up next");
  });
});

const show: DashboardEvent = {
  slug: "downtown-evening", starts_at: "2026-12-13T00:30:00Z", ends_at: "2026-12-13T02:00:00Z",
  time: "7:30 PM", title: "Evening show", municipality: "frederick", venue: "Theatre",
  visual: null, ticket_status: "sold_out", parkingSlug: "test-garage",
  walk: { name: "Theatre", point: { lat: 39.41, lng: -77.41 }, until: Date.parse("2026-12-13T02:00:00Z") },
};

it("renders the public agenda even when the personal plan is waiting for the browser URL", async () => {
  const eventsPromise = Promise.resolve({
    publicEvents: [], unified: [], sourceHealth: { degraded: false, unavailable: [], issues: [] },
  });
  const plan = await DashboardPlan({
    initialScope: "county", now: new Date("2026-12-12T21:00:00Z"), eventsPromise,
    children: <TodayEventsRecoveryView response={null} />,
  });
  device.waiting = true;
  try {
    const html = renderToStaticMarkup(<Suspense fallback={null}>{plan}</Suspense>);
    expect(html.match(/data-today-event-recovery="true"/g)).toHaveLength(1);
    expect(html).toContain("All events on the calendar");
    expect(html).not.toContain("My plan");
  } finally {
    device.waiting = false;
  }
});

describe("Returning for a show", () => {
  it("removes misleading travel actions after a move at the same start", () => {
    device.saved = [{ type: "event", id: show.slug, saved_at: "2026-12-12T20:00:00Z" }];
    device.plan = { title: show.title, slug: show.slug, start: Date.parse(show.starts_at), dinner: true, minutes: 20, mode: "drive",
      venue: { key: "W".repeat(22), name: "Old venue" } };
    try {
      const html = renderToStaticMarkup(<DashboardPlanView initialScope="county"
        events={[{ ...show, arrivalVenueKey: "N".repeat(22), verifiedUntil: Date.parse(show.starts_at) }]} savedTimes={[]} />);
      expect(html).toContain("Check time and venue");
      expect(html).not.toMatch(/Leave by|#events-map=|before-the-show|\/parking#/);
    } finally {
      device.plan = null;
      device.saved = [];
    }
  });

  it("keeps the dinner link and drops parking on foot, without implying ticket availability", () => {
    device.saved = [];
    device.plan = { title: "Original", slug: show.slug, start: Date.parse(show.starts_at), dinner: true, minutes: 20, mode: "walk",
      venue: { key: "W".repeat(22), name: show.venue } };
    try {
      const html = renderToStaticMarkup(<DashboardPlanView initialScope="county"
        events={[{ ...show, arrivalVenueKey: "W".repeat(22), verifiedUntil: Date.parse(show.starts_at) }]} savedTimes={[]} />);
      expect(html).toContain("My plan");
      expect(html).toContain("Leave by 5:45 PM");
      expect(html).toContain("Starts 7:30 PM");
      expect(html).toContain("Sold out");
      expect(html).toContain("/events/downtown-evening/before-the-show?");
      expect(html).toContain("#events-map=");
      expect(html).not.toContain("/parking#");
      expect(html).not.toContain("Original");
    } finally {
      device.plan = null;
    }
  });
  it("keeps the next exact time once, links to that map pin and preserves calendar status", () => {
    const later = { ...show, slug: "other", title: "Later show", starts_at: "2026-12-13T02:15:00Z" };
    device.saved = [later, show].map(item => ({ type: "event", id: item.slug, saved_at: "2026-12-12T20:00:00Z" }));
    const html = renderToStaticMarkup(
      <DashboardPlanView initialScope="county" events={[later, show]} savedTimes={[]}>
        <TodayEventsRecoveryView response={{ partial: true, events: [{ ...show, visual: undefined, moment: "Tonight", image: null, free: false }] }} />
      </DashboardPlanView>,
    );
    expect(html.match(/Evening show/g)).toHaveLength(1);
    expect(html).toContain("Sold out");
    expect(html).not.toContain("Later show");
    expect(html).toContain("Saved for today");
    expect(html).not.toContain("Leave by");
    expect(html).toContain("/my-radius");
    expect(html).toContain("All events today");
    expect(html).toContain("Partial");
    expect(html).toContain("/parking#test-garage");
    const hash = html.match(/#events-map=[^"]+/)?.[0] ?? "";
    expect(readLinkedEventMap(hash)?.selectedId).toBe(`${show.slug}@@${show.starts_at}`);
  });

  it("withdraws the trip when verification lapses and still renders the agenda", () => {
    device.saved = [{ type: "event", id: show.slug, saved_at: "2026-12-12T20:00:00Z" }];
    const html = renderToStaticMarkup(
      <DashboardPlanView initialScope="county" events={[{ ...show, verifiedUntil: Date.parse("2026-12-12T20:59:00Z") }]} savedTimes={[]}>
        <TodayEventsRecoveryView response={{ partial: false, events: [] }} />
      </DashboardPlanView>,
    );
    expect(html).toContain("See saved events");
    expect(html).toContain("All events on the calendar");
    expect(html).toContain("Check Evening show in Saved.");
    expect(html).toContain("3:59 PM");
    expect(html).not.toMatch(/#events-map|test-garage|7:30 PM/);
  });
});

it("routes a visitor with a different town to that town instead of promising a Frederick walk", () => {
  const html = renderToStaticMarkup(<CoverLink scope="town:brunswick" returnTo="/today?in=brunswick"
    href="/today/two-hours-downtown" when="Tomorrow" title="Two Hours Downtown" />);
  expect(html).toContain("Explore Brunswick");
  expect(html).toContain("/map?in=brunswick");
  expect(html).not.toContain("Tomorrow");
});
