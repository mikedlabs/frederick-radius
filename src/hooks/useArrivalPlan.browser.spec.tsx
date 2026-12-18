// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notifyError, notifyRemoved, notifySaved } from "@/lib/feedback/notify";
import { installSavedLocks } from "../../tests/helpers/saved-locks";
import { ARRIVAL_KEY, type ArrivalPlan } from "@/lib/plan/arrival";
import { changeArrival, useArrivalPlan } from "./useArrivalPlan";

vi.mock("@/lib/feedback/notify", () => ({ notifyError: vi.fn(), notifyRemoved: vi.fn(), notifySaved: vi.fn() }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const now = Date.parse("2026-12-18T21:00:00Z");
const minute = 60_000;
const plan: ArrivalPlan = {
  slug: "winter-concert", title: "Winter concert", start: now + 180 * minute,
  mode: "walk", minutes: 15, dinner: false, venue: { key: "W".repeat(22), name: "Weinberg Center" },
};
const later = { ...plan, start: plan.start + 120 * minute };
const deadline = now + 60 * minute;

function Snapshot() {
  const state = useArrivalPlan();
  return <output>{JSON.stringify(state)}</output>;
}

describe("browser-local arrival plan", () => {
  let root: Root;
  let host: HTMLDivElement;
  let locks: ReturnType<typeof installSavedLocks>;
  const state = () => JSON.parse(host.textContent!);
  const raw = () => localStorage.getItem(ARRIVAL_KEY);
  const change = (...args: Parameters<typeof changeArrival>) => act(async () => changeArrival(...args));
  const notify = (key: string | null) => act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(now);
    localStorage.clear();
    locks = installSavedLocks();
    host = document.createElement("div");
    root = createRoot(host);
    act(() => root.render(<Snapshot />));
  });

  afterEach(() => {
    act(() => root.unmount());
    locks.restore();
    vi.restoreAllMocks();
    localStorage.clear();
    vi.useRealTimers();
  });

  it("permits removing and restoring a legacy reminder but requires a venue on an ordinary write", async () => {
    const legacy = { ...plan, venue: undefined };
    expect(await change(null, legacy, deadline)).toMatch(/showtime/i);
    localStorage.setItem(ARRIVAL_KEY, JSON.stringify(legacy));
    notify(ARRIVAL_KEY);
    expect(await change(state().plan, null)).toBeNull();
    expect(raw()).toBeNull();
    await act(async () => vi.mocked(notifyRemoved).mock.calls.at(-1)![0].onUndo());
    expect(raw()).toEqual(JSON.stringify(legacy));
    expect(await change(state().plan, plan, deadline)).toBeNull();
    expect(state().plan).toEqual(plan);
  });

  it("saves, replaces and removes just the chosen performance without changing favorites", async () => {
    localStorage.setItem("fr:saved:v1", "untouched");
    expect(state()).toEqual({ status: "ready", plan: null });
    expect(await change(null, plan, deadline)).toBeNull();
    expect(raw()).toBe(JSON.stringify(plan));
    expect(state()).toEqual({ status: "ready", plan });
    expect(await change(plan, later, deadline)).toBeNull();
    expect(state().plan).toEqual(later);
    expect(await change(later, null)).toBeNull();
    expect(raw()).toBeNull();
    expect(state().plan).toBeNull();
    expect(localStorage.getItem("fr:saved:v1")).toBe("untouched");
  });

  it("undoes a replacement or removal only while the expected plan is still current", async () => {
    await change(null, plan, deadline);
    await change(plan, later, deadline);
    await act(async () => vi.mocked(notifySaved).mock.calls.at(-1)![0].onUndo());
    expect(state().plan).toEqual(plan);
    await change(plan, null);
    const undo = vi.mocked(notifyRemoved).mock.calls.at(-1)![0].onUndo;
    await act(async () => undo());
    expect(state().plan).toEqual(plan);
    await change(plan, later, deadline);
    await act(async () => undo());
    expect(state().plan).toEqual(later);
    expect(notifyError).toHaveBeenCalled();
  });

  it("protects another tab's newer showtime even if it arrives while removal waits for a lock", async () => {
    await change(null, plan, deadline);
    const release = locks.hold();
    const removal = changeArrival(plan, null);
    expect(locks.names).toEqual([ARRIVAL_KEY, ARRIVAL_KEY]);
    expect(raw()).toBe(JSON.stringify(plan));
    localStorage.setItem(ARRIVAL_KEY, JSON.stringify(later));
    const result = await act(async () => {
      release();
      return removal;
    });
    expect(result).toMatch(/changed/i);
    expect(raw()).toBe(JSON.stringify(later));
    expect(state().plan).toEqual(later);
  });

  it("rechecks a changed plan before overwriting even without Web Locks", async () => {
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    localStorage.setItem(ARRIVAL_KEY, JSON.stringify(later));
    expect(await change(null, plan, deadline)).toMatch(/changed/i);
    expect(raw()).toBe(JSON.stringify(later));
    expect(state().plan).toEqual(later);
  });

  it("reacts to a cross-tab update and clear, ignoring unrelated storage notifications", () => {
    localStorage.setItem(ARRIVAL_KEY, JSON.stringify(plan));
    notify("fr:saved:v1");
    expect(state().plan).toBeNull();
    notify(ARRIVAL_KEY);
    expect(state().plan).toEqual(plan);
    localStorage.clear();
    notify(null);
    expect(state().plan).toBeNull();
  });

  it("avoids overwriting malformed bytes and recovers on page restoration", async () => {
    localStorage.setItem(ARRIVAL_KEY, "{broken");
    expect(await change(null, plan, deadline)).toMatch(/confirm/i);
    expect(raw()).toBe("{broken");
    expect(state()).toEqual({ status: "unavailable", plan: null });
    localStorage.setItem(ARRIVAL_KEY, JSON.stringify(later));
    act(() => { window.dispatchEvent(new Event("pageshow")); });
    expect(state()).toEqual({ status: "ready", plan: later });
  });

  it("withholds a saved plan while reads are blocked and recovers when visible", async () => {
    await change(null, plan, deadline);
    const reads = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    const writes = vi.spyOn(Storage.prototype, "setItem");
    expect(await change(plan, later, deadline)).toMatch(/confirm/i);
    expect(writes).not.toHaveBeenCalled();
    expect(state()).toEqual({ status: "unavailable", plan: null });
    reads.mockRestore();
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(state()).toEqual({ status: "ready", plan });
  });

  it("does not claim a silently discarded save or removal succeeded", async () => {
    const writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
    expect(await change(null, plan, deadline)).toMatch(/confirm/i);
    expect(state().plan).toBeNull();
    writes.mockRestore();
    await change(null, plan, deadline);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {});
    expect(await change(plan, null)).toMatch(/confirm/i);
    expect(state().plan).toEqual(plan);
    expect(raw()).toBe(JSON.stringify(plan));
  });

  it("rejects missing, non-finite and expired source deadlines before any write", async () => {
    const writes = vi.spyOn(Storage.prototype, "setItem");
    for (const invalid of [undefined, NaN, Infinity, -Infinity, now - 1, now]) {
      expect(await change(null, plan, invalid)).toMatch(/showtime/i);
    }
    expect(writes).not.toHaveBeenCalled();
  });

  it("checks source freshness at lock admission, even when the show is hours away", async () => {
    const release = locks.hold();
    const pending = changeArrival(null, plan, deadline);
    vi.setSystemTime(deadline);
    const result = await act(async () => {
      release();
      return pending;
    });
    expect(result).toMatch(/showtime/i);
    expect(raw()).toBeNull();
    expect(state().plan).toBeNull();
  });

  it("rejects an edit that moves departure into the past while preserving a workable plan", async () => {
    const soon = { ...plan, start: now + 45 * minute };
    expect(await change(null, soon, now + minute)).toBeNull();
    expect(await change(soon, { ...soon, dinner: true }, now + minute)).toBe("Choose a shorter trip or check the showtime.");
    expect(raw()).toBe(JSON.stringify(soon));
    expect(state().plan).toEqual(soon);
  });

  it("expires a distant performance at its exact start even across the browser timer limit", async () => {
    const longWait = 30 * 24 * 60 * minute;
    const distant = { ...plan, start: now + longWait };
    expect(await change(null, distant, deadline)).toBeNull();
    act(() => { vi.advanceTimersByTime(longWait - 1); });
    expect(state().plan).toEqual(distant);
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(state()).toEqual({ status: "ready", plan: null });
    expect(raw()).toBeNull();
  });
});
