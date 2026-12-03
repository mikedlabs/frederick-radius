"use client";

import { canonicalRoutePathname } from "@/lib/canonical-pathname";
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type { EventWithMeta } from "@/lib/loaders/events";
import LazySheetFallback from "@/components/ui/LazySheetFallback";
import { browseReturnFromLocation, withBrowseReturnTo } from "@/lib/browse-return";
import { fetchEventSheetLookup } from "@/lib/event-sheet-lookup";
import { navigateAfterHistoryLayer } from "@/hooks/useReversibleHistoryLayer";

type EventSheetComponent = typeof import("./EventSheet").default;
let eventSheetRequest: Promise<{ default: EventSheetComponent }> | null = null;
let loadedEventSheet: EventSheetComponent | null = null;
const eventSheetListeners = new Set<() => void>();

function loadEventSheet() {
  eventSheetRequest ??= import("./EventSheet").then(
    (loaded) => {
      loadedEventSheet = loaded.default;
      for (const listener of eventSheetListeners) listener();
      return loaded;
    },
    (error: unknown) => {
      eventSheetRequest = null;
      LazyEventSheet = lazy(loadEventSheet);
      throw error;
    },
  );
  return eventSheetRequest;
}

let LazyEventSheet = lazy(loadEventSheet);
const subscribeEventSheet = (listener: () => void) => {
  eventSheetListeners.add(listener);
  return () => {
    eventSheetListeners.delete(listener);
  };
};
const readEventSheet = () => loadedEventSheet;
const readNoEventSheet = () => null;
let eventLayerSequence = 0;

function preloadEventSheet() {
  if (loadedEventSheet) return;
  void loadEventSheet().catch(() => {
    // Keep lazy recovery on demand when speculative loading fails.
  });
}

function browserSavesData(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return Boolean(connection?.saveData);
}

function isEventSheetWarmRoute(rawPathname: string): boolean {
  const pathname = canonicalRoutePathname(rawPathname);
  return pathname === "/events"
    || pathname === "/today"
    || pathname === "/my-radius"
    || pathname === "/live-music"
    || pathname === "/today/weekend";
}

function RenderedEventSheet(props: ComponentProps<EventSheetComponent>) {
  const Loaded = useSyncExternalStore(
    subscribeEventSheet,
    readEventSheet,
    readNoEventSheet,
  );
  // eslint-disable-next-line react-hooks/static-components -- module-level chunk export keeps stable component identity
  if (Loaded) return <Loaded {...props} />;
  return <LazyEventSheet {...props} />;
}

const EVENT_LOOKUP_CACHE_AGE_MS = 60_000;
const EVENT_LOOKUP_CACHE_LIMIT = 20;

/**
 * EventSheetProvider — the event half of the shared sheet system
 * (app-like pass, phase 2), mirroring PlaceSheetProvider: mounted once
 * in the app layout, any surface opens an event's essentials in place
 * via openEventSheet(event) instead of paying a page navigation per
 * "maybe". The full /events/[slug] page remains the canonical URL —
 * sheets never replace pages, they front-run them.
 *
 * Two open paths:
 *  - openEventSheet(event): the surface already holds the object
 *    (the events board) — instant.
 *  - openEventSheetBySlug(slug): lean surfaces (/today, /live-music)
 *    keep the corpus out of their client payload, so the sheet opens
 *    on a skeleton and fetches the one tapped event. If the fetch
 *    can't deliver, the tap falls back to the navigation it replaced —
 *    a slower answer, never a lost one.
 */
type Ctx = {
  openEventSheet: (e: EventWithMeta) => void;
  openEventSheetBySlug: (slug: string) => void;
  prefetchEventSheet?: (slug?: string) => void;
  closeEventSheet: () => void;
};

const EventSheetContext = createContext<Ctx | null>(null);

export function EventSheetProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [event, setEvent] = useState<EventWithMeta | null>(null);
  const [pendingSlug, setPendingSlug] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const historyLayerIdRef = useRef("");
  const openPathRef = useRef(pathname);
  const router = useRouter();
  // Monotonic request id: a stale fetch resolving after a newer open
  // (or after close) must never repopulate the sheet.
  const reqRef = useRef(0);
  const returnToRef = useRef<string | null>(null);
  const lookupAbortRef = useRef<AbortController | null>(null);
  const lookupCacheRef = useRef(new Map<string, { event: EventWithMeta; at: number }>());
  const inFlightPrefetchRef = useRef(new Map<string, Promise<EventWithMeta | null>>());
  const abortLookup = useCallback(() => {
    lookupAbortRef.current?.abort();
    lookupAbortRef.current = null;
  }, []);
  const captureOrigin = useCallback(() => {
    const current = typeof window === "undefined" ? null : new URL(window.location.href);
    openPathRef.current = current?.pathname ?? pathname;
    returnToRef.current = current ? browseReturnFromLocation(current) : null;
  }, [pathname]);

  useEffect(() => () => {
    reqRef.current++;
    abortLookup();
  }, [abortLookup]);

  useEffect(() => {
    if (readEventSheet() || !isEventSheetWarmRoute(pathname) || browserSavesData()) return;
    if ("requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(preloadEventSheet, { timeout: 1_500 });
      return () => window.cancelIdleCallback(idleId);
    }
  }, [pathname]);

  const prefetchEventSheet = useCallback((slug?: string) => {
    preloadEventSheet();
    const normalizedSlug = slug?.trim();
    if (!normalizedSlug || browserSavesData()) return;
    const cached = lookupCacheRef.current.get(normalizedSlug);
    if (cached && Date.now() - cached.at >= 0 && Date.now() - cached.at < EVENT_LOOKUP_CACHE_AGE_MS) {
      return;
    }
    if (inFlightPrefetchRef.current.has(normalizedSlug)) return;
    const prefetchController = new AbortController();
    const request = fetchEventSheetLookup(normalizedSlug, prefetchController.signal)
      .then((resolved) => {
        if (resolved) {
          lookupCacheRef.current.set(normalizedSlug, { event: resolved, at: Date.now() });
          if (lookupCacheRef.current.size > EVENT_LOOKUP_CACHE_LIMIT) {
            lookupCacheRef.current.delete(lookupCacheRef.current.keys().next().value!);
          }
          return resolved;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        if (inFlightPrefetchRef.current.get(normalizedSlug) === request) {
          inFlightPrefetchRef.current.delete(normalizedSlug);
        }
      });
    inFlightPrefetchRef.current.set(normalizedSlug, request);
  }, []);

  const openEventSheet = useCallback((e: EventWithMeta) => {
    openerRef.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    historyLayerIdRef.current = `event-sheet:${Date.now()}:${++eventLayerSequence}`;
    reqRef.current++;
    abortLookup();
    captureOrigin();
    setPendingSlug(null);
    setEvent(e);
  }, [abortLookup, captureOrigin]);

  const openEventSheetBySlug = useCallback(
    (slug: string) => {
      const normalizedSlug = slug.trim();
      if (!normalizedSlug) return;
      openerRef.current =
        typeof document !== "undefined" && document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      historyLayerIdRef.current = `event-sheet:${Date.now()}:${++eventLayerSequence}`;
      captureOrigin();
      const req = ++reqRef.current;
      abortLookup();
      const cached = lookupCacheRef.current.get(normalizedSlug);
      if (cached && Date.now() - cached.at >= 0 && Date.now() - cached.at < EVENT_LOOKUP_CACHE_AGE_MS) {
        setEvent(cached.event);
        setPendingSlug(null);
        return;
      }
      lookupCacheRef.current.delete(normalizedSlug);
      const controller = new AbortController();
      lookupAbortRef.current = controller;
      const historyLayerId = historyLayerIdRef.current;
      const returnTo = returnToRef.current;
      setEvent(null);
      setPendingSlug(normalizedSlug);
      const goToCanonicalPage = () => {
        if (reqRef.current !== req) return;
        reqRef.current++;
        abortLookup();
        setEvent(null);
        setPendingSlug(null);
        navigateAfterHistoryLayer(historyLayerId, () => {
          router.push(withBrowseReturnTo(`/events/${encodeURIComponent(normalizedSlug)}`, returnTo));
        });
      };
      const existingPrefetch = inFlightPrefetchRef.current.get(normalizedSlug);
      const lookupPromise = existingPrefetch
        ? existingPrefetch.then((resolved) => {
            if (resolved) return resolved;
            return controller.signal.aborted
              ? null
              : fetchEventSheetLookup(normalizedSlug, controller.signal);
          })
        : fetchEventSheetLookup(normalizedSlug, controller.signal);

      lookupPromise
        .then((resolved) => {
          if (reqRef.current !== req) return;
          if (!resolved) {
            goToCanonicalPage();
            return;
          }
          lookupCacheRef.current.set(normalizedSlug, { event: resolved, at: Date.now() });
          if (lookupCacheRef.current.size > EVENT_LOOKUP_CACHE_LIMIT) {
            lookupCacheRef.current.delete(lookupCacheRef.current.keys().next().value!);
          }
          setEvent(resolved);
          setPendingSlug(null);
        })
        .catch(goToCanonicalPage)
        .finally(() => {
          if (lookupAbortRef.current === controller) lookupAbortRef.current = null;
        });
    },
    [abortLookup, captureOrigin, router],
  );

  const closeEventSheet = useCallback(() => {
    reqRef.current++;
    abortLookup();
    setEvent(null);
    setPendingSlug(null);
  }, [abortLookup]);

  const openFullEventPage = useCallback(() => {
    const slug = pendingSlug ?? event?.slug;
    if (!slug) return;
    const historyLayerId = historyLayerIdRef.current;
    const returnTo = returnToRef.current;
    closeEventSheet();
    navigateAfterHistoryLayer(historyLayerId, () => {
      router.push(withBrowseReturnTo(`/events/${encodeURIComponent(slug)}`, returnTo));
    });
  }, [closeEventSheet, event, pendingSlug, router]);

  // The app layout persists across routes. Cancel both the sheet and any
  // in-flight summary request when navigation leaves the surface that opened
  // it, including while the lazy sheet bundle is still pending.
  useEffect(() => {
    if ((!event && !pendingSlug) || pathname === openPathRef.current) return;
    closeEventSheet();
  }, [closeEventSheet, event, pathname, pendingSlug]);

  return (
    <EventSheetContext.Provider value={{ openEventSheet, openEventSheetBySlug, prefetchEventSheet, closeEventSheet }}>
      {children}
      {event || pendingSlug ? (
        <Suspense
          fallback={(
            <LazySheetFallback
              label="Loading event details"
              fullPageLabel="Event details in Radius"
              onClose={closeEventSheet}
              onOpenFullPage={openFullEventPage}
              returnFocusRef={openerRef}
              historyLayerId={historyLayerIdRef.current}
            />
          )}
        >
          <RenderedEventSheet
            event={event}
            pending={pendingSlug !== null}
            onClose={closeEventSheet}
            onOpenFullPage={openFullEventPage}
            returnFocusRef={openerRef}
            historyLayerId={historyLayerIdRef.current}
          />
        </Suspense>
      ) : null}
    </EventSheetContext.Provider>
  );
}

export function useEventSheet(): Ctx {
  const ctx = useContext(EventSheetContext);
  if (!ctx) {
    // Graceful no-op outside the provider (e.g. a surface rendered in
    // isolation) — same contract as usePlaceSheet.
    return {
      openEventSheet: () => {},
      openEventSheetBySlug: () => {},
      prefetchEventSheet: () => {},
      closeEventSheet: () => {},
    };
  }
  return ctx;
}
