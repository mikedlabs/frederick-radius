// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { OfferSchedule, OfferUntil } from "./OfferSchedule";

describe("live offer windows", () => {
  it("retires counts with the first row, then the final row on page restore", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      const start = Date.now();
      await act(async () => root.render(
        <OfferSchedule checkedAt={start} deadlines={[start + 500, start + 1400]} fallback="Check with the venue">
          <OfferUntil expiresAt={start + 500}>2 available now</OfferUntil>
          <OfferUntil expiresAt={start + 500}>First</OfferUntil>
          <OfferUntil expiresAt={start + 1400}>Second</OfferUntil>
        </OfferSchedule>,
      ));
      expect(container.textContent).toContain("2 available now");
      await act(async () => { vi.advanceTimersByTime(500); });
      expect(container.textContent).toBe("Second");
      vi.setSystemTime(start + 1500);
      await act(async () => { window.dispatchEvent(new Event("pageshow")); });
      expect(container.textContent).toBe("Check with the venue");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
