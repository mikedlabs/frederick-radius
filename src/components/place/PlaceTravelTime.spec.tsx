// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PlaceTravelTime from "./PlaceTravelTime";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const now = Date.parse("2026-12-14T19:00:00Z");
const origin = { lat: 39.416321, lng: -77.413872, expiresAt: now + 60_000 };
const venue = { lat: 39.4141261, lng: -77.4116974 };
const response = (value: unknown) => ({ ok: true, json: async () => value });

describe("place travel estimates", () => {
  const request = vi.fn<(url: string, init: RequestInit) => Promise<ReturnType<typeof response>>>();
  let host: HTMLDivElement, root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.stubGlobal("fetch", request.mockReset());
    host = document.createElement("div");
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  async function render(from = origin, to = venue) {
    await act(async () => root.render(<PlaceTravelTime origin={from} destination={to} />));
  }
  const tap = () => act(async () => host.querySelector("button")!.click());

  it("uses a single explicit POST with a coarse origin and a public destination", async () => {
    request.mockResolvedValueOnce(response({ walkMin: 35, driveMin: 5 }));
    await render();
    expect(request).not.toHaveBeenCalled();
    await tap();
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("/api/travel-time");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ fromLat: 39.416, fromLng: -77.414, lat: 39.41413, lng: -77.4117 });
    expect(host.textContent).toContain("Walk · about 35 min");
    expect(host.textContent).toContain("Drive · about 5 min");
  });

  it.each([
    [{ walkMin: 36 }, "Walk · about 36 min"],
    [{ walkMin: 498, driveMin: -1 }, "Walk · about 8 hr 18 min"],
    [{ walkMin: 36, driveMin: 10 }, "Drive · about 10 min"],
    [{ walkMin: 0 }, "Walk · under 1 min"],
    [{ walkMin: 56, driveMin: 0 }, "Drive · under 1 min"],
    [{ walkMin: "1", driveMin: 4 }, "Drive · about 4 min"],
    [{ walkMin: NaN, driveMin: Infinity }, "Try travel time again"],
    [{ walkMin: 0.5, driveMin: -4 }, "Try travel time again"],
    [null, "Try travel time again"],
  ] as const)("formats only useful legs for %j", async (value, expected) => {
    request.mockResolvedValueOnce(response(value));
    await render();
    await tap();
    expect(host.textContent).toBe(expected);
  });

  it("discards the previous pin’s request and clears results for a new fix", async () => {
    let resolve!: (value: ReturnType<typeof response>) => void;
    request.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    await render();
    await tap();
    expect(host.querySelector("button")?.disabled).toBe(true);
    const other = { ...venue, lat: 39.415 };
    await render(origin, other);
    expect(request.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(host.textContent).toBe("Check walk and drive time");
    request.mockResolvedValueOnce(response({ driveMin: 8 }));
    await tap();
    await act(async () => resolve(response({ walkMin: 99 })));
    expect(host.textContent).toBe("Drive · about 8 min");
    await render({ ...origin, expiresAt: origin.expiresAt + 1 }, other);
    expect(host.textContent).toBe("Check walk and drive time");
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("times out once and allows a manual retry, then cancels it on dismissal", async () => {
    request.mockImplementation(() => new Promise(() => {}));
    await render();
    await tap();
    await act(async () => { vi.advanceTimersByTime(7_500); });
    expect(request.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(host.textContent).toBe("Try travel time again");
    expect(request).toHaveBeenCalledTimes(1);
    await tap();
    await act(async () => root.render(null));
    expect(request.mock.calls[1][1].signal?.aborted).toBe(true);
  });

  it("neither sends an expired fix nor shows a result returned after expiry", async () => {
    await render({ ...origin, expiresAt: now });
    expect(host.textContent).toBe("");
    await render(origin);
    request.mockImplementationOnce(async () => {
      vi.setSystemTime(origin.expiresAt);
      return response({ walkMin: 12 });
    });
    await tap();
    expect(host.textContent).toBe("");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
