import { NextResponse } from "next/server";
import {
  logEventArchiveFailure,
  loadEventArchiveSnapshot,
  publicEventArchiveSourceHealth,
} from "@/lib/loaders/todayEventSnapshot";
import { buildHorizonBounds } from "@/lib/eventHorizon";
import { prepareEventsForBrowse } from "@/lib/events/browsePayload";
import { isConfirmedLiveEvent } from "@/lib/events/decision-verification";
import { isPublicEvent } from "@/lib/events/classify";
import { allUpcoming } from "@/lib/loaders/events";
import { isRateLimited, isSameOriginRequest } from "@/lib/origin-check";

// This endpoint must read the runtime archive. Static generation runs with no
// promoted-data database and can otherwise publish the curated fallback as if
// it were the complete event board.
export const dynamic = "force-dynamic";

const HEALTHY_CACHE = "public, s-maxage=300, stale-while-revalidate=900";
const DEGRADED_CACHE = "private, no-store, max-age=0";
const REFRESH_RATE_LIMIT = 6;
const REFRESH_RATE_WINDOW_SECONDS = 60;

function refreshError(error: string, status: number) {
  return NextResponse.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": DEGRADED_CACHE,
        ...(status === 429
          ? { "Retry-After": String(REFRESH_RATE_WINDOW_SECONDS) }
          : {}),
      },
    },
  );
}

/**
 * Deferred continuation for the /events board.
 *
 * The static page ships only its server-rendered horizon previews. A person
 * asks for this complete compact collection by filtering, expanding, sorting,
 * searching, or changing view. The underlying unified feed and this response
 * share the page's five-minute cache horizon.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const bypassCache = url.searchParams.get("refresh") === "1";
  const rawDays = url.searchParams.get("days");
  const windowDays =
    rawDays && /^\d+$/.test(rawDays)
      ? Math.min(365, Math.max(1, Number(rawDays)))
      : null;
  if (bypassCache) {
    // The normal endpoint is public and edge-cached. Only the explicit
    // recovery read bypasses that protection, so guard that button-shaped
    // escape hatch before it can start another archive load.
    if (!isSameOriginRequest(request)) {
      return refreshError("forbidden-origin", 403);
    }
    if (
      await isRateLimited(
        request,
        "events-explicit-refresh",
        REFRESH_RATE_LIMIT,
        REFRESH_RATE_WINDOW_SECONDS,
      )
    ) {
      return refreshError("rate-limited", 429);
    }
  }

  const now = new Date();
  const snapshot = await loadEventArchiveSnapshot(now, { cache: !bypassCache }).catch((error: unknown) => {
    // Keep the board usable and the diagnostic server-side. Public health is
    // reconstructed from stable allowlisted codes below.
    logEventArchiveFailure("Browse archive loader failed", error);
    return null;
  });
  const publicEvents =
    snapshot?.publicEvents ?? allUpcoming(now).filter(isPublicEvent);
  const sourceHealth = publicEventArchiveSourceHealth(snapshot?.sourceHealth);
  const liveSlugs = publicEvents
    .filter((event) => isConfirmedLiveEvent(event, now))
    .map((event) => event.slug);
  const bounds = buildHorizonBounds(now, new Set(liveSlugs));
  const prepared = prepareEventsForBrowse(publicEvents, bounds);
  const cutoffMs = windowDays !== null ? now.getTime() + windowDays * 86_400_000 : null;
  const windowed =
    cutoffMs !== null
      ? prepared.filter((event) => {
          const startMs = Date.parse(event.starts_at);
          return !Number.isFinite(startMs) || startMs <= cutoffMs;
        })
      : prepared;
  // Keep multi-month ongoing classes and seasonal exhibits after near-term
  // scheduled events in the API response payload (EventsExplorer applies its
  // own board sort on the client, while direct API/window callers read this order).
  const LONG_RUNNING_MS = 14 * 86_400_000;
  const startedBeforeTodayCutoff = bounds.now - 86_400_000;
  const isLongRunningOngoing = (event: (typeof windowed)[number]) => {
    const startMs = Date.parse(event.starts_at);
    const endMs = event.ends_at ? Date.parse(event.ends_at) : NaN;
    return (
      Number.isFinite(startMs) &&
      Number.isFinite(endMs) &&
      startMs < startedBeforeTodayCutoff &&
      endMs - startMs > LONG_RUNNING_MS
    );
  };
  const events = [
    ...windowed.filter((event) => !isLongRunningOngoing(event)),
    ...windowed.filter(isLongRunningOngoing),
  ];

  return NextResponse.json(
    { events, liveSlugs, generatedAt: now.toISOString(), sourceHealth },
    {
      headers: {
        // Keep normal reads inexpensive, but never preserve a degraded
        // archive answer. Explicit refreshes also remain private so the
        // recovery check cannot create another stale shared response.
        "Cache-Control": sourceHealth.degraded || bypassCache
          ? DEGRADED_CACHE
          : HEALTHY_CACHE,
      },
    },
  );
}
