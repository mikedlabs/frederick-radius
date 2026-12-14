"use client";

import { useSyncExternalStore } from "react";
import { PARKING_GARAGES } from "@/data/parking-garages";
import { notifyError, notifyRemoved, notifySaved } from "@/lib/feedback/notify";

export const PARKED_GARAGE_KEY = "fr:parked-garage:v1";
const LIFETIME = 12 * 60 * 60_000;
const toastItem = { type: "place", id: "parking:current" } as const;

export function cityGarage(id: unknown) {
  const garage = PARKING_GARAGES.find(item => item.slug === id);
  return garage?.geom ? { ...garage, geom: garage.geom } : null;
}

type Parking = { garage: NonNullable<ReturnType<typeof cityGarage>>; expiresAt: number };
function parse(raw: string | null, now: number): Parking | null {
  if (!raw) return null;
  try {
    const row = JSON.parse(raw);
    if (!row || typeof row !== "object" || Object.keys(row).length !== 2 ||
      !Number.isSafeInteger(row.expiresAt) || row.expiresAt <= now || row.expiresAt > now + LIFETIME) return null;
    const garage = cityGarage(row.garageId);
    return garage && { garage, expiresAt: row.expiresAt };
  } catch {
    return null;
  }
}

// One snapshot and expiry timer across the open sheet, Today, Saved and
// the five directory rows. Storage events cover other tabs, pageshow covers Back.
let current: Parking | null = null;
let timer: number | undefined;
const listeners = new Set<() => void>();
function refresh() {
  const now = Date.now();
  let next: Parking | null = null;
  try {
    const raw = localStorage.getItem(PARKED_GARAGE_KEY);
    next = parse(raw, now);
    if (raw !== null && !next && localStorage.getItem(PARKED_GARAGE_KEY) === raw) {
      localStorage.removeItem(PARKED_GARAGE_KEY);
    }
  } catch {
    // Private browsing or a storage policy can block reads. Never guess a garage.
  }
  window.clearTimeout(timer);
  if (next) timer = window.setTimeout(refresh, next.expiresAt - now);
  if (next?.garage.slug === current?.garage.slug && next?.expiresAt === current?.expiresAt) return;
  current = next;
  listeners.forEach(listener => listener());
}
function onStorage(event: StorageEvent) {
  if (event.key === null || event.key === PARKED_GARAGE_KEY) refresh();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", refresh);
    document.removeEventListener("visibilitychange", refresh);
    window.clearTimeout(timer);
    current = null;
  };
}

export function useParkedGarage() {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

function commit(before: Parking | null, after: Parking | null) {
  const now = Date.now();
  try {
    const stored = parse(localStorage.getItem(PARKED_GARAGE_KEY), now);
    // A delayed Undo must not overwrite a later choice or renew an expired stay.
    if (stored?.garage.slug !== before?.garage.slug || stored?.expiresAt !== before?.expiresAt ||
      (after && after.expiresAt <= now)) {
      notifyError({ title: "Parking changed or expired. Check the current garage." });
      return false;
    }
    const raw = after ? JSON.stringify({ garageId: after.garage.slug, expiresAt: after.expiresAt }) : null;
    if (raw) localStorage.setItem(PARKED_GARAGE_KEY, raw);
    else localStorage.removeItem(PARKED_GARAGE_KEY);
    if (localStorage.getItem(PARKED_GARAGE_KEY) !== raw) throw new Error("Parking readback failed");
    return true;
  } catch {
    notifyError({ title: "Couldn’t confirm the parking change on this device." });
    return false;
  } finally {
    refresh();
  }
}

export function changeParking(id: string | null) {
  const garage = cityGarage(id);
  const before = current;
  if (id !== null && !garage || before?.garage.slug === id) return;
  const after = garage ? { garage, expiresAt: Date.now() + LIFETIME } : null;
  if (!commit(before, after)) return;
  const onUndo = () => { commit(after, before); };
  if (garage) {
    notifySaved({
      label: garage.name, title: `Parked at ${garage.name}`, item: toastItem, onUndo,
      description: "Find the walk back in Today and Saved for 12 hours on this device.",
    });
  } else if (before) {
    notifyRemoved({ label: before.garage.name, title: "Parking cleared", item: toastItem, onUndo });
  }
}
