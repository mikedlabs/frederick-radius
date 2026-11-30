import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadEventArchiveSnapshot: vi.fn(),
  isPromotedDataBuild: vi.fn(),
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
}));
vi.mock("@/lib/loaders/events", () => ({
  allUpcoming: () => [],
}));
vi.mock("@/lib/events/classify", () => ({
  isPublicEvent: () => true,
}));
vi.mock("@/lib/loaders/todayEventSnapshot", () => ({
  loadEventArchiveSnapshot: mocks.loadEventArchiveSnapshot,
}));
vi.mock("@/lib/loaders/venueEvents", () => ({
  venueEventsAsCards: () => [],
}));
vi.mock("@/lib/guided/town-event-window", () => ({
  isInNextSevenDayTownWindow: () => true,
}));
vi.mock("@/lib/data-release-mode", () => ({
  isPromotedDataBuild: mocks.isPromotedDataBuild,
}));

import { buildNextSevenDayPublicEventCounts } from "./town-event-counts";

describe("town event counts release boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadEventArchiveSnapshot.mockResolvedValue({ publicEvents: [] });
  });

  it("uses only promoted inputs during a release build", async () => {
    mocks.isPromotedDataBuild.mockReturnValue(true);

    await expect(buildNextSevenDayPublicEventCounts()).resolves.toEqual({});
    expect(mocks.loadEventArchiveSnapshot).not.toHaveBeenCalled();
  });

  it("reads the bounded durable event archive at runtime instead of live iCal fan-out", async () => {
    mocks.isPromotedDataBuild.mockReturnValue(false);

    await expect(buildNextSevenDayPublicEventCounts()).resolves.toEqual({});
    expect(mocks.loadEventArchiveSnapshot).toHaveBeenCalledWith(expect.any(Date), {
      cache: true,
      horizonDays: 10,
    });
  });
});
