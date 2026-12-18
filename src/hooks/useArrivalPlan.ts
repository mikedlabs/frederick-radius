"use client";

import { notifyError, notifyRemoved, notifySaved } from "@/lib/feedback/notify";
import { useSyncExternalStore } from "react";
import { ARRIVAL_KEY, arrivalTiming, parseArrival, type ArrivalPlan } from "@/lib/plan/arrival";

type Snapshot = { plan: ArrivalPlan | null; status: "loading" | "ready" | "unavailable" };
const initial: Snapshot = { plan: null, status: "loading" };
let current = initial;
let timer: number | undefined;
const listeners = new Set<() => void>();

function read(now: number) {
  const raw = window.localStorage.getItem(ARRIVAL_KEY);
  const plan = parseArrival(raw);
  if (raw !== null && !plan) throw new Error("Unreadable arrival plan");
  if (plan && plan.start <= now) {
    if (navigator.locks?.request) void navigator.locks.request(ARRIVAL_KEY, retireExpired).catch(() => {});
    else retireExpired();
    return null;
  }
  return plan;
}

function retireExpired() {
  // Check again under the writer lock. A newer plan may already have replaced it.
  const stored = window.localStorage.getItem(ARRIVAL_KEY);
  const expired = parseArrival(stored);
  if (expired && expired.start <= Date.now() && window.localStorage.getItem(ARRIVAL_KEY) === stored) {
    window.localStorage.removeItem(ARRIVAL_KEY);
  }
}

function refresh() {
  window.clearTimeout(timer);
  const now = Date.now();
  let next: Snapshot;
  try {
    const plan = read(now);
    next = { plan, status: "ready" };
    if (plan) timer = window.setTimeout(refresh, Math.min(2_147_483_647, plan.start - now));
  } catch {
    next = { plan: null, status: "unavailable" };
  }
  if (current.status === next.status && JSON.stringify(current.plan) === JSON.stringify(next.plan)) return;
  current = next;
  listeners.forEach(fn => fn());
}

function onStorage(event: StorageEvent) {
  if (event.key === null || event.key === ARRIVAL_KEY) refresh();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (listeners.size === 1) {
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      window.clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
      current = initial;
    }
  };
}

export function useArrivalPlan() {
  return useSyncExternalStore(subscribe, () => current, () => initial);
}

/** Refuse to replace a different plan than the visitor saw while editing.
 * Recheck inside the cross-tab lock where the browser supports it. */
async function write(previous: ArrivalPlan | null, next: ArrivalPlan | null, deadline?: number, restore = false) {
  function commit() {
    const now = Date.now();
    if (JSON.stringify(read(now)) !== JSON.stringify(previous)) return "Your plan changed. Reopen it to try again.";
    const raw = next ? JSON.stringify(next) : null;
    if (next && (!parseArrival(raw) || next.start <= now || (!restore && (!next.venue || !deadline || !Number.isFinite(deadline) || deadline <= now)))) {
      return "Check the current showtime before planning your visit.";
    }
    if (!restore && next && arrivalTiming(next.start, next).leave < now) return "Choose a shorter trip or check the showtime.";
    if (raw === null) window.localStorage.removeItem(ARRIVAL_KEY);
    else window.localStorage.setItem(ARRIVAL_KEY, raw);
    if (window.localStorage.getItem(ARRIVAL_KEY) !== raw) throw new Error("Write was not confirmed");
    return null;
  }
  try {
    return navigator.locks?.request ? await navigator.locks.request(ARRIVAL_KEY, commit) : commit();
  } catch {
    return "Couldn’t confirm this plan on this device.";
  } finally {
    if (listeners.size) refresh();
  }
}

export async function changeArrival(previous: ArrivalPlan | null, next: ArrivalPlan | null, deadline?: number) {
  const error = await write(previous, next, deadline);
  if (error) return error;
  // Restoring personal intent never extends a source clock. Consumers still
  // need a verified occurrence, and the writer still compares the current plan.
  const onUndo = async () => {
    const problem = await write(next, previous, undefined, true);
    if (problem) notifyError({ title: problem });
  };
  const item = { type: "outing" as const, id: ARRIVAL_KEY };
  if (next) notifySaved({ item, label: "Arrival plan", description: "In Saved on this device.", onUndo });
  else notifyRemoved({ item, label: "Arrival plan", onUndo });
  return null;
}
