import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SavedRef } from "@/hooks/useSaved";
import DashboardPlanView from "./DashboardPlanView";

const device = vi.hoisted(() => ({ saved: [] as SavedRef[] }));
vi.mock("@/hooks/useSaved", () => ({ useSavedList: () => device.saved }));
vi.mock("@/hooks/useSavedOutings", () => ({ useSavedOutings: () => ({ status: "ready", outings: [] }) }));
vi.mock("@/hooks/useFollows", () => ({ useFollowedSlugs: () => ({ slugs: new Set(), loading: false }) }));
vi.mock("./DayPreview", () => ({ useDayPreview: () => ({ now: new Date("2026-12-12T21:00:00Z") }) }));
vi.mock("./DashboardPicksMedia", () => ({
  useDashboardOrigin: () => ({ returnTo: "/today?in=brunswick#day-plan" }),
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
