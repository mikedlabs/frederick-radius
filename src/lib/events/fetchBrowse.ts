import { createAbortDeadline } from "@/lib/promise-deadline";

/** Bound both the response and its body so recovery cannot spin indefinitely. */
export const EVENTS_BROWSE_TIMEOUT_MS = 15_000;
/** Short in-memory reuse window for repeated Events tab visits in the same session. */
export const EVENTS_BROWSE_CACHE_TTL_MS = 120_000;

type BrowseCacheEntry = {
  payload?: unknown;
  cachedAt: number;
  inFlight?: Promise<unknown>;
};

// Keyed by the active fetch implementation so one browser session reuses fresh
// browse payloads across tab switches while isolated test mocks never collide.
const browseCacheByFetch = new WeakMap<typeof fetch, BrowseCacheEntry>();

function currentFetch(): typeof fetch | null {
  return typeof globalThis.fetch === "function" ? globalThis.fetch : null;
}

function browserSavesData(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return Boolean(connection?.saveData);
}

export function readCachedEventsBrowse(nowMs: number = Date.now()): unknown | null {
  const fn = currentFetch();
  if (!fn) return null;
  const entry = browseCacheByFetch.get(fn);
  if (!entry || entry.payload === undefined) return null;
  const age = nowMs - entry.cachedAt;
  if (age < 0 || age > EVENTS_BROWSE_CACHE_TTL_MS) return null;
  return entry.payload;
}

export function cacheEventsBrowse(payload: unknown, nowMs: number = Date.now()): void {
  const fn = currentFetch();
  if (!fn) return;
  const previous = browseCacheByFetch.get(fn);
  browseCacheByFetch.set(fn, {
    payload,
    cachedAt: nowMs,
    inFlight: previous?.inFlight,
  });
}

export function readInFlightEventsBrowse(): Promise<unknown> | null {
  const fn = currentFetch();
  if (!fn) return null;
  return browseCacheByFetch.get(fn)?.inFlight ?? null;
}

/** Speculatively warm /api/events/browse when the visitor reaches for the Events tab. */
export function warmEventsBrowse(url = "/api/events/browse"): void {
  if (browserSavesData()) return;
  const fn = currentFetch();
  if (!fn) return;
  if (readCachedEventsBrowse() !== null) return;
  const existing = browseCacheByFetch.get(fn);
  if (existing?.inFlight) return;
  const request = fetchEventsBrowse({ url, init: {} })
    .then((payload) => {
      cacheEventsBrowse(payload);
      return payload;
    })
    .catch(() => null)
    .finally(() => {
      const current = browseCacheByFetch.get(fn);
      if (current?.inFlight === request) {
        browseCacheByFetch.set(fn, {
          payload: current.payload,
          cachedAt: current.cachedAt,
        });
      }
    });
  browseCacheByFetch.set(fn, {
    payload: existing?.payload,
    cachedAt: existing?.cachedAt ?? 0,
    inFlight: request,
  });
}

export async function fetchEventsBrowse(
  request: { url: string; init: RequestInit },
  timeoutMs = EVENTS_BROWSE_TIMEOUT_MS,
): Promise<unknown> {
  const callerSignal = request.init.signal;
  const deadline = createAbortDeadline(timeoutMs, callerSignal ?? undefined);
  let onAbort: () => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    onAbort = () => reject(callerSignal?.aborted
      ? callerSignal.reason ?? new DOMException("Events request cancelled", "AbortError")
      : new Error("Events request timed out"));
    if (deadline.signal.aborted) onAbort();
    else deadline.signal.addEventListener("abort", onAbort, { once: true });
  });

  try {
    return await Promise.race([
      deadline.signal.aborted ? interrupted :
        fetch(request.url, { ...request.init, signal: deadline.signal })
          .then((response) => {
            if (!response.ok) {
              throw new Error(`Events request failed (${response.status})`);
            }
            return response.json();
          }),
      interrupted,
    ]);
  } finally {
    deadline.signal.removeEventListener("abort", onAbort);
    deadline.dispose();
  }
}
