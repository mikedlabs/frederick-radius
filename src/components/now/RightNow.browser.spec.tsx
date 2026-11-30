// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaceCardData } from "@/lib/loaders/places";
import RightNow from "./RightNow";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: () => ({ state: { status: "idle" }, request: vi.fn() }),
}));
vi.mock("@/hooks/useSaved", () => ({ useSavedList: () => [] }));
vi.mock("@/hooks/useBeenHere", () => ({ useBeenList: () => [] }));
vi.mock("@/components/place/PlaceCard", () => ({
  default: ({ place }: { place: PlaceCardData }) =>
    createElement("div", { "data-place-row": place.slug }, place.name),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makePlace(
  slug: string,
  name: string,
  category: string,
  open_status: PlaceCardData["open_status"],
  municipality = "frederick",
): PlaceCardData {
  return {
    slug,
    name,
    category,
    municipality,
    city: municipality === "frederick" ? "Frederick" : "Brunswick",
    address: "100 N Market St",
    geom: { lng: -77.4105, lat: 39.4143 },
    tags: [],
    open_status,
    google_rating: 4.7,
    google_rating_count: 120,
  } as unknown as PlaceCardData;
}

describe("RightNow Confirmed open honesty", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.history.replaceState(null, "", "/nearby");
  });

  it("shows an honest empty state on Coffee when Confirmed open is enabled and zero places have confirmed hours", async () => {
    const coffeePlaces = [
      makePlace("cafe-one", "Cafe One", "coffee", { state: "unknown" }),
      makePlace("cafe-two", "Cafe Two", "coffee", { state: "unknown" }),
      makePlace("cafe-three", "Cafe Three", "coffee", { state: "unknown" }),
    ];
    window.history.replaceState(null, "", "/nearby?c=coffee");
    await act(async () => {
      root.render(createElement(RightNow, { places: coffeePlaces, initialScope: "county" }));
    });

    const chip = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (btn) => btn.textContent?.trim() === "Confirmed open",
    );
    expect(chip).toBeDefined();
    expect(container.querySelectorAll("[data-place-row]")).toHaveLength(3);

    await act(async () => { chip!.click(); });
    expect(new URLSearchParams(window.location.search).get("open")).toBe("1");
    await act(async () => {
      root.render(createElement(RightNow, { places: coffeePlaces, initialScope: "county" }));
    });

    expect(container.querySelectorAll("[data-place-row]")).toHaveLength(0);
    expect(container.querySelector("[data-nearby-empty-state]")).not.toBeNull();
    expect(container.textContent).toContain("No confirmed open hours right now");
    expect(container.textContent).toContain("None of the 3 coffee listings have confirmed open hours right now.");
    expect(container.textContent).not.toContain("best matches are shown instead");

    const showAll = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (btn) => btn.textContent?.includes("Show all 3 matches"),
    );
    expect(showAll).toBeDefined();
    await act(async () => { showAll!.click(); });
    expect(new URLSearchParams(window.location.search).get("open")).toBeNull();
    await act(async () => {
      root.render(createElement(RightNow, { places: coffeePlaces, initialScope: "county" }));
    });

    expect(container.querySelectorAll("[data-place-row]")).toHaveLength(3);
  });

  it("shows only confirmed-open rows when 1 of 3 bars is confirmed open, without mixing in unconfirmed places", async () => {
    const bars = [
      makePlace("open-bar", "Open Bar", "bar", { state: "open", closesAt: "23:00", closingSoon: false }),
      makePlace("unknown-bar-1", "Unknown Bar 1", "bar", { state: "unknown" }),
      makePlace("unknown-bar-2", "Unknown Bar 2", "bar", { state: "unknown" }),
    ];
    window.history.replaceState(null, "", "/nearby?c=drinks&facet=bar&open=1");
    await act(async () => {
      root.render(createElement(RightNow, { places: bars, initialScope: "county" }));
    });

    const rows = [...container.querySelectorAll("[data-place-row]")].map((el) => el.getAttribute("data-place-row"));
    expect(rows).toEqual(["open-bar"]);
    expect(container.querySelector("[data-nearby-open-thin]")?.textContent).toContain(
      "Only 1 place in the county has confirmed open hours right now.",
    );
    expect(container.querySelector("[data-nearby-open-thin]")?.textContent).toContain("Show all 3 matches");
  });
});
