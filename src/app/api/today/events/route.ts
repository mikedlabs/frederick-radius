import { nextEasternMidnight } from "@/lib/today/tomorrow";
import { NextResponse } from "next/server";
import {
  logEventArchiveFailure,
  loadTodayEventSnapshot,
  publicEventArchiveSourceHealth,
} from "@/lib/loaders/todayEventSnapshot";
import { allUpcoming } from "@/lib/loaders/events";
import { selectTodayEvents, selectTomorrowEvent } from "@/lib/today-events";
import { eventCardVisual, parseRecoveryEventVisual } from "@/components/event/eventVisuals";
import { parseScope, scopeTownSlug } from "@/lib/scope";
import { isRateLimited, isSameOriginRequest } from "@/lib/origin-check";

// The event archive is a runtime database source. Prerendering this handler
// during an application build makes getSql() intentionally unavailable and
// can bake the tiny curated fallback into the public endpoint.
export const dynamic = "force-dynamic";

const DEGRADED_CACHE = "private, no-store, max-age=0";
// A stale response must not turn an event that starts today into a
// "Tomorrow" pick. Budget both fresh and stale time from the end of the read.
function healthyCache(day: Date) {
  const seconds = Math.floor((nextEasternMidnight(day).getTime() - Date.now()) / 1000) - 1;
  if (seconds < 1) return DEGRADED_CACHE;
  const fresh = Math.min(300, seconds);
  const stale = Math.min(900, seconds - fresh);
  return `public, s-maxage=${fresh}, stale-while-revalidate=${stale}`;
}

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

export async function GET(request: Request) {
  const bypassCache = new URL(request.url).searchParams.get("refresh") === "1";
  if (bypassCache) {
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
  const snapshot = await loadTodayEventSnapshot(now).catch((error: unknown) => {
    // Diagnostics stay in the server log. The response below is rebuilt from
    // an allowlisted reason code and never serializes this Error object.
    logEventArchiveFailure("Today archive loader failed", error);
    return null;
  });
  const selectionTime = new Date();
  const town = scopeTownSlug(parseScope(new URL(request.url).searchParams.get("in")));
  const pool = (snapshot?.publicEvents ?? allUpcoming(selectionTime)).filter((event) => !town || event.municipality === town);
  const events = selectTodayEvents(pool, selectionTime, 3,
    (event) => parseRecoveryEventVisual(eventCardVisual(event, { venuePhotos: "free-reviewed" })),
    "cards",
  );
  const sourceHealth = publicEventArchiveSourceHealth(snapshot?.sourceHealth);
  const degraded = sourceHealth.degraded;

  return NextResponse.json(
    {
      events,
      tomorrow: selectTomorrowEvent(pool, selectionTime, events),
      partial: degraded,
      // Stable public codes keep a timeout distinguishable from stale data
      // without leaking an arbitrary database or driver message.
      issues: sourceHealth.issues,
      unavailable: sourceHealth.unavailable,
    },
    {
      headers: {
        // A healthy snapshot is safe to share briefly. A fallback is not: one
        // cold read must never teach the CDN that Frederick has no events.
        "Cache-Control": degraded || bypassCache ? DEGRADED_CACHE : healthyCache(selectionTime),
      },
    },
  );
}
