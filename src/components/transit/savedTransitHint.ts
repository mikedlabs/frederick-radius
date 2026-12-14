import { SAVED_TRANSIT_BUSES_KEY, SAVED_TRANSIT_STOPS_KEY } from "./transitRiderModel";

// This is a loading hint only. Only the stores may validate records, match
// served stops or report counts. Preserve memory-only saves after a failed write.
let wroteThisVisit = false;
const listeners = new Set<() => void>();

export function signalTransitWrite() {
  if (wroteThisVisit) return;
  wroteThisVisit = true;
  for (const notify of listeners) notify();
}

export function mayHaveTransit() {
  if (wroteThisVisit) return true;
  try {
    return [SAVED_TRANSIT_STOPS_KEY, SAVED_TRANSIT_BUSES_KEY].some(key => {
      const raw = window.localStorage.getItem(key);
      return Boolean(raw && raw !== "[]");
    });
  } catch {
    return false;
  }
}

export function watchTransitHint(notify: () => void) {
  function storage({ key }: StorageEvent) {
    if (!key || key === SAVED_TRANSIT_STOPS_KEY || key === SAVED_TRANSIT_BUSES_KEY) notify();
  }
  listeners.add(notify);
  window.addEventListener("storage", storage);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", storage);
  };
}
