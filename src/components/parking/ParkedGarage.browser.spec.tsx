// @vitest-environment jsdom
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PARKING_GARAGES } from "@/data/parking-garages";
import { PARKED_GARAGE_KEY as KEY } from "@/hooks/useParkedGarage";
import GettingThere from "@/components/event/GettingThere";
import ParkedGarage, { ParkHere } from "./ParkedGarage";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const now = Date.parse("2026-12-14T20:15:00Z");
const twelveHours = 12 * 3_600_000;
const [garage, other] = PARKING_GARAGES;
const point = { lat: 39.4141261, lng: -77.4116974 };
const marker = { garageId: garage.slug, expiresAt: now + twelveHours };

describe("the parked garage on this device", () => {
  let root: Root, host: HTMLDivElement;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn());
    localStorage.clear();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    vi.useRealTimers();
  });
  async function tap(name: string) {
    const button = Array.from(host.querySelectorAll("button")).find(item => item.textContent === name);
    expect(button).toBeTruthy();
    await act(async () => button!.click());
  }
  function walk(name: string) {
    const a = Array.from(host.querySelectorAll("a")).find(link => link.textContent?.trim() === name)!;
    return new URL(a.href).searchParams;
  }
  it("keeps the server button disabled until the first tap can save the garage", async () => {
    await act(async () => root.unmount());
    const control = <ParkHere slug={garage.slug} />;
    host.innerHTML = renderToString(control);
    const button = host.querySelector("button")!;
    expect(button.disabled).toBe(true);
    button.click();
    expect(localStorage.getItem(KEY)).toBeNull();

    await act(async () => { root = hydrateRoot(host, control); });
    expect(host.querySelector("button")).toBe(button);
    expect(button.disabled).toBe(false);
    await tap("I parked here");
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(marker);
    expect(host.querySelector("[data-parked-garage]")).not.toBeNull();
  });

  it("saves only on confirmation, independently expires the venue, and offers the return after navigation", async () => {
    const travel = {
      garage: { ...garage, geom: garage.geom!, distance: "500 ft", rates: "Test rate" },
      point, note: null, rail: null, bus: null, endLabel: null, walkUntil: now + 60_000,
    };
    await act(async () => root.render(<GettingThere travel={travel} />));
    expect(localStorage.getItem(KEY)).toBeNull();
    await tap("I parked here");
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(marker);
    expect(localStorage.length).toBe(1);
    const there = walk("Walk to venue");
    expect(there.get("origin")).toBe(`${garage.geom!.lat},${garage.geom!.lng}`);
    expect(there.get("destination")).toBe(`${point.lat},${point.lng}`);
    expect(there.get("travelmode")).toBe("walking");
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(host.textContent).not.toContain("Walk to venue");
    expect(host.textContent).toContain("Walk back");
    await act(async () => root.render(<ParkedGarage />));
    expect(host.textContent).toContain(garage.name);
    const back = walk("Walk back");
    expect(back.has("origin")).toBe(false);
    expect(back.get("destination")).toBe(there.get("origin"));
    expect(back.get("travelmode")).toBe("walking");
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(twelveHours - 60_000); });
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(host.textContent).toBe("");
  });
  it("restores the exact prior expiry on Undo, without letting an older Undo replace a new choice", async () => {
    localStorage.setItem(KEY, JSON.stringify(marker));
    await act(async () => root.render(<><ParkedGarage /><ParkHere slug={other.slug} /></>));
    await tap("Clear");
    expect(localStorage.getItem(KEY)).toBeNull();
    const undoClear = toast.mock.calls[0][1].action.onClick;
    await act(async () => { vi.advanceTimersByTime(2_000); undoClear(); });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(marker);
    await tap("I parked here");
    const undoSave = toast.success.mock.calls[0][1].action.onClick;
    await act(async () => { undoClear(); });
    expect(JSON.parse(localStorage.getItem(KEY)!).garageId).toBe(other.slug);
    await act(async () => { undoSave(); });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(marker);
  });
  it("synchronizes another tab and a return from a suspended page", async () => {
    await act(async () => root.render(<ParkedGarage />));
    localStorage.setItem(KEY, JSON.stringify(marker));
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: KEY })); });
    expect(host.textContent).toContain(garage.name);
    vi.setSystemTime(marker.expiresAt);
    await act(async () => { window.dispatchEvent(new Event("pageshow")); });
    expect(host.textContent).toBe("");
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it.each([
    "{", JSON.stringify({ ...marker, garageId: "unknown" }),
    JSON.stringify({ ...marker, expiresAt: now }), JSON.stringify({ ...marker, expiresAt: marker.expiresAt + 1 }),
    JSON.stringify({ ...marker, event: "private" }),
  ])("declines stale or invalid data %s", async raw => {
    localStorage.setItem(KEY, raw);
    await act(async () => root.render(<><ParkedGarage /><ParkHere slug="unknown" /></>));
    expect(host.textContent).toBe("");
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it("reports unavailable device storage without claiming a save", async () => {
    await act(async () => root.render(<ParkHere slug={garage.slug} />));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    await tap("I parked here");
    expect(toast.error).toHaveBeenCalledOnce();
    expect(toast.success).not.toHaveBeenCalled();
    expect(host.textContent).toBe("I parked here");
  });
});
