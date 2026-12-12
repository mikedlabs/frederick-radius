// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Amenity } from "@/lib/loaders/amenities";

const mockUseGeolocation = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/useGeolocation", () => ({
  useGeolocation: mockUseGeolocation,
}));

import NearbyEssentials from "./NearbyEssentials";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const points: Amenity[] = [
  {
    id: "trash-near",
    kind: "trash",
    name: "Carroll Creek trash can",
    municipality: "frederick",
    lat: 39.4144,
    lng: -77.4106,
  },
  {
    id: "water-near",
    kind: "water",
    name: "Baker Park fountain",
    municipality: "frederick",
    lat: 39.415,
    lng: -77.415,
  },
];

beforeEach(() => {
  mockUseGeolocation.mockReset();
  mockUseGeolocation.mockReturnValue({
    state: { status: "idle" },
    requestHighAccuracy: vi.fn(),
  });
});

describe("NearbyEssentials URL hydration", () => {
  it("hydrates ?need=trash on mount, updates on popstate ?need=water, and keeps a tapped need when popstate has no param", async () => {
    window.history.replaceState(null, "", "/amenities?need=trash");
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    vi.useFakeTimers();
    try {
      await act(async () => {
        root.render(<NearbyEssentials points={points} />);
      });
      await act(async () => {
        vi.runAllTimers();
      });

      const button = (label: string) =>
        [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label));

      expect(button("Trash")?.getAttribute("aria-pressed")).toBe("true");

      await act(async () => {
        window.history.replaceState(null, "", "/amenities?need=water");
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(button("Water")?.getAttribute("aria-pressed")).toBe("true");
      expect(button("Trash")?.getAttribute("aria-pressed")).toBe("false");

      await act(async () => {
        window.history.replaceState(null, "", "/amenities");
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(button("Water")?.getAttribute("aria-pressed")).toBe("true");
    } finally {
      vi.useRealTimers();
      await act(async () => {
        root.unmount();
      });
      container.remove();
      window.history.replaceState(null, "", "/amenities");
    }
  });
});
