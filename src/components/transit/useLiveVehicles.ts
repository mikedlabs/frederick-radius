"use client";

import { useSyncExternalStore } from "react";
import { findCurrentTransitVehicle, TRANSIT_VEHICLE_POSITION_FRESH_MS } from "@/lib/transit-focus";
import { isInsideFrederickCounty } from "@/lib/geo";
import { countyServiceCancelled } from "@/lib/transit-service-calendar";

/**
 * useLiveVehicles — ONE poller for /api/transit/vehicles, however many
 * components are watching.
 *
 * The live-bus reveal on /pulse stacks three consumers of the same feed
 * (pearls board, arrivals board, map markers). Before this hook, each ran
 * its own 15 s setInterval — identical requests, tripled. This is a
 * module-level store behind useSyncExternalStore: the first subscriber
 * starts the poll loop, the last one leaving stops it, and every consumer
 * re-renders off the same snapshot, including the map overlay.
 *
 * Failure posture matches the boards it replaced: a failed poll keeps the
 * last known vehicles (stale beats blank briefly), and `loaded` only flips
 * true after a successful response — so "no buses" is only ever shown when
 * the feed really said zero.
 *
 * BUT the last snapshot is only trustworthy for so long. When the feed stops
 * answering, the poller keeps serving the frozen vehicles indefinitely, and a
 * consumer counting a stuck fix down to "due" would manufacture certainty the
 * feed no longer supports. So the snapshot also carries `stale`, flipped true
 * once the last success is older than STALE_MS and re-evaluated on every poll
 * tick (so it updates even while the data itself is frozen). Consumers read it
 * to swap live countdowns for an honest "feed delayed" note.
 */

export type LiveNextStop = { id: string; name: string; lat: number; lng: number; etaEpoch?: number };
export type LiveVehicle = {
  vehicleId: string;
  routeId?: string;
  tripId?: string;
  lat: number;
  lng: number;
  bearing?: number;
  timestamp?: number;
  /** Resolved server-side (join to TripUpdates + the static stop table). */
  nextStop?: LiveNextStop;
};

export type LiveVehiclesSnap = {
  vehicles: LiveVehicle[];
  /** True once the feed has answered at least once this session. */
  loaded: boolean;
  /** Whether the provider answered the most recent request. */
  available: boolean;
  /** `degraded` means positions are live but arrival predictions are not. */
  status: "loading" | "ok" | "degraded" | "unavailable";
  /** Whether the TripUpdates feed needed for arrival estimates answered. */
  predictionsAvailable: boolean;
  /** Provider-generated GTFS-realtime timestamp, Unix seconds. */
  feedTimestamp?: number;
  /** Epoch ms of the provider snapshot (Radius receive time only as fallback). */
  fetchedAt: number;
  /** True when the last success is older than STALE_MS — the snapshot has gone
   *  quiet and consumers should stop presenting it as current. */
  stale: boolean;
};

const POLL_MS = 15_000;
// Two missed polls plus slack: past this, the frozen snapshot is no longer
// "live" and its countdowns must not keep ticking toward "due".
const STALE_MS = TRANSIT_VEHICLE_POSITION_FRESH_MS;

const EMPTY: LiveVehiclesSnap = {
  vehicles: [],
  loaded: false,
  available: false,
  status: "loading",
  predictionsAvailable: false,
  fetchedAt: 0,
  stale: false,
};
let snap: LiveVehiclesSnap = EMPTY;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let inFlight = false;
let activeRequest: AbortController | null = null;

function emit() {
  for (const l of listeners) l();
}

/** Re-evaluate staleness against the wall clock and publish only if it flipped.
 *  Runs on every poll tick so `stale` updates even while the data is frozen
 *  (a failing feed never produces a fresh snapshot on its own). */
function refreshStaleness() {
  if (!snap.loaded) return;
  if (snap.vehicles.length && countyServiceCancelled(Date.now())) {
    snap = { ...snap, vehicles: [] };
    emit();
  }
  const nextStale =
    (!snap.available && snap.vehicles.length > 0) ||
    (snap.fetchedAt > 0 && Math.abs(Date.now() - snap.fetchedAt) > STALE_MS);
  if (nextStale !== snap.stale) {
    snap = { ...snap, stale: nextStale };
    emit();
  }
}

function markUnavailable() {
  snap = {
    ...snap,
    loaded: true,
    available: false,
    status: "unavailable",
    predictionsAvailable: false,
    stale: snap.vehicles.length > 0,
  };
  emit();
}

async function load() {
  if (inFlight) return;
  inFlight = true;
  const controller = new AbortController();
  activeRequest = controller;
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const r = await fetch("/api/transit/vehicles", { cache: "no-store", signal: controller.signal });
    if (activeRequest !== controller) return;
    if (!r.ok) {
      markUnavailable();
      return;
    }
    const d = (await r.json()) as {
      vehicles?: LiveVehicle[];
      status?: "ok" | "degraded" | "unavailable";
      available?: boolean;
      feedTimestamp?: number;
      feeds?: { tripUpdates?: { available?: boolean } };
    };
    if (activeRequest !== controller || controller.signal.aborted) return;
    if (Array.isArray(d.vehicles)) {
      const available = d.available !== false && d.status !== "unavailable";
      if (!available) {
        markUnavailable();
        return;
      }
      const status = d.status === "degraded" ? "degraded" : "ok";
      const providerTime =
        typeof d.feedTimestamp === "number" && d.feedTimestamp > 0
          ? d.feedTimestamp * 1000
          : Date.now();
      const stale = Math.abs(Date.now() - providerTime) > STALE_MS;
      snap = {
        vehicles: countyServiceCancelled(Date.now()) ? [] : d.vehicles,
        loaded: true,
        available: true,
        status,
        predictionsAvailable:
          d.feeds?.tripUpdates?.available ?? status !== "degraded",
        feedTimestamp:
          typeof d.feedTimestamp === "number" ? d.feedTimestamp : undefined,
        fetchedAt: providerTime,
        stale,
      };
      emit();
    } else {
      markUnavailable();
    }
  } catch {
    if (activeRequest === controller) markUnavailable();
  } finally {
    clearTimeout(timeout);
    if (activeRequest === controller) {
      activeRequest = null;
      inFlight = false;
    }
    // A failed/short-circuited poll leaves fetchedAt untouched; recheck age so
    // the feed can go stale without a successful response to trigger it.
    refreshStaleness();
  }
}

function stopPolling() {
  activeRequest?.abort();
  activeRequest = null;
  inFlight = false;
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

function startPolling() {
  if (
    timer ||
    (typeof document !== "undefined" &&
      document.visibilityState === "hidden")
  ) {
    return;
  }
  void load();
  timer = setInterval(() => void load(), POLL_MS);
}

function onVisibilityChange() {
  if (document.visibilityState === "hidden") {
    stopPolling();
    return;
  }
  if (listeners.size > 0) {
    refreshStaleness();
    if (timer) void load();
    else startPolling();
  }
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  if (listeners.size === 1) {
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    startPolling();
  }
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) {
      stopPolling();
      snap = EMPTY;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    }
  };
}

const getSnapshot = () => snap;
// SSR/first paint: nothing yet — markers and boards render after hydration.
const getServerSnapshot = () => EMPTY;

export function useLiveVehicles(): LiveVehiclesSnap {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Position markers require an actual agency clock. A healthy HTTP response
 * alone cannot date a bus, and mixed-age fixes cannot inherit a fresh header. */
export function currentTransitVehicles(snapshot: LiveVehiclesSnap, nowMs: number): LiveVehicle[] {
  const { loaded, available, status, stale, vehicles, feedTimestamp } = snapshot;
  if (!loaded || !available || (status !== "ok" && status !== "degraded")
    || stale || !Number.isFinite(nowMs) || nowMs <= 0 || countyServiceCancelled(nowMs)) return [];
  if (feedTimestamp != null && (!Number.isFinite(feedTimestamp)
    || Math.abs(nowMs - feedTimestamp * 1000) > STALE_MS)) return [];
  return vehicles.filter((bus) => bus && typeof bus.vehicleId === "string"
    && (feedTimestamp != null || bus.timestamp != null)
    && isInsideFrederickCounty(bus.lat, bus.lng)
    && findCurrentTransitVehicle({
      vehicles: [bus], vehicleId: bus.vehicleId, feedCurrent: true, nowMs,
    }));
}
