// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import WlrRoadReady, { type WlrConceptLocation } from "./WlrRoadReady";

it("retires an open WLR claim at the source deadline and on history restore", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const start = Date.parse("2026-12-18T16:00:00Z");
  vi.setSystemTime(start);
  const location: WlrConceptLocation = {
    slug: "sample", name: "Sample wash", address: "Frederick", service: "wash", blurb: "",
    website: "https://example.com", phone: "301-555-0100", geom: { lng: -77.4, lat: 39.4 },
    hours: { fri: [{ open: "08:00", close: "18:00" }] },
    hoursVerified: true, hoursCheckedAt: "2026-12-11T16:00:00Z",
  };
  try {
    await act(async () => root.render(<WlrRoadReady locations={[location]} />));
    expect(host.textContent).toContain("Open until 6pm");
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(host.textContent).toContain("Hours not confirmed");
    const fresh = { ...location, hoursCheckedAt: "2026-12-18T15:00:00Z" };
    await act(async () => root.render(<WlrRoadReady locations={[fresh]} />));
    expect(host.textContent).toContain("Open until 6pm");
    vi.setSystemTime(new Date("2026-12-18T23:15:00Z"));
    await act(async () => { window.dispatchEvent(new Event("pageshow")); });
    expect(host.textContent).not.toContain("Open until");
    expect(host.textContent).toContain("Closed");
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
