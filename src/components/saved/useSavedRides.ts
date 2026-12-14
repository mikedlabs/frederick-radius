"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { mayHaveTransit, watchTransitHint } from "../transit/savedTransitHint";
import type { SavedTransitBus, SavedTransitStop } from "../transit/transitRiderModel";

type RideStores = typeof import("./savedRideStores");
const noSubscription = () => () => {};
const noStops: SavedTransitStop[] = [];
const noBuses: SavedTransitBus[] = [];
const emptyStops = () => noStops;
const emptyBuses = () => noBuses;

export function useSavedRides() {
  const [stores, setStores] = useState<RideStores | null>(null);
  const [failed, setFailed] = useState(false);
  const needed = useSyncExternalStore(stores ? noSubscription : watchTransitHint, mayHaveTransit, () => false);
  useEffect(() => {
    if (!needed || stores) return;
    let active = true;
    import("./savedRideStores").then(
      rides => { if (active) setStores(rides); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [needed, stores]);

  const stops = useSyncExternalStore(stores?.stops.subscribe ?? noSubscription, stores?.stops.read ?? emptyStops, emptyStops);
  const buses = useSyncExternalStore(stores?.buses.subscribe ?? noSubscription, stores?.buses.read ?? emptyBuses, emptyBuses);
  return { stores, stops, buses, pending: needed && !stores && !failed, unavailable: needed && !stores && failed };
}
