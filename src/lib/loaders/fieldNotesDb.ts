/**
 * fieldNotesDb — owner-authored field notes + deals from the `field_notes`
 * table, edited via /admin/field-notes.
 *
 * These are read ALONGSIDE the committed src/data/field-notes.json (the JSON is
 * the seed/fallback; DB rows add to it — the places-overrides precedence
 * spirit). Server-only, fail-soft: no DATABASE_URL degrades to zero DB notes so
 * every surface still stands on the committed JSON. Cached per request.
 */
import "server-only";
import { isCurrentOffer, venueOfferWindow } from "@/lib/offer-confidence";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { getSql } from "@/lib/db/client";
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { fieldNoteCheck, fieldNotesFor, placesWithFieldHappyHour } from "@/lib/loaders/fieldNotes";
import {
  checkRank,
  distillOffer,
  extractHours,
  EASTERN_WEEKDAY,
  todaysDeals,
  type TodaysDeal,
} from "@/lib/loaders/todaysDeals";
import { withDeadlineFallback } from "@/lib/promise-deadline";

// Owner-authored DB notes enrich the committed deal set, but they must never
// hold the Today stream open while a database connection is cold or unhealthy.
// The JSON deals remain a complete fail-soft baseline.
const PUBLIC_FIELD_NOTES_DEADLINE_MS = 1_200;

// The deadline above ends only the page's wait. Next keeps the request open
// until the read itself ends, so a read stuck on a dead connection held /today
// for the platform's full 300 seconds. This limit ends the read.
export const FIELD_NOTES_QUERY_LIMIT_MS = 5_000;

export type DbFieldNote = {
  id: string;
  place_slug: string;
  kind: string; // 'deal' | 'parking' | 'insider' | 'happy_hour'
  text: string;
  day_of_week: string | null;
  hours: string | null;
  source_url: string | null;
  confidence: string;
  last_verified: string | null; // YYYY-MM-DD
  expires_at: string | null; // YYYY-MM-DD
  updated_at: string;
};

async function queryDbFieldNotes(): Promise<DbFieldNote[]> {
  const sql = getSql();
  if (!sql) return [];
  const query = sql<DbFieldNote[]>`
    select id, place_slug, kind, text, day_of_week, hours, source_url, confidence,
           to_char(last_verified, 'YYYY-MM-DD') as last_verified,
           to_char(expires_at, 'YYYY-MM-DD')   as expires_at,
           updated_at
    from field_notes
    order by updated_at desc
  `;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      query.cancel();
      // Reject, so the cache keeps the last good notes instead of an empty list.
      reject(new Error("field notes read timed out"));
    }, FIELD_NOTES_QUERY_LIMIT_MS);
  });
  try {
    return await Promise.race([query, limit]);
  } finally {
    clearTimeout(timer);
  }
}

const getCachedDbFieldNotes = unstable_cache(
  queryDbFieldNotes,
  ["db-field-notes-v1"],
  { revalidate: 300, tags: ["field-notes"] },
);

/** Every DB field note, newest first. Cached per request and across requests for 5 min. */
export const getDbFieldNotes = cache(async (): Promise<DbFieldNote[]> => {
  if (!getSql()) return [];
  try {
    return await getCachedDbFieldNotes();
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("incrementalCache missing")
    ) {
      try {
        return await queryDbFieldNotes();
      } catch {
        return [];
      }
    }
    return [];
  }
});

/** Today's date in Eastern time, as YYYY-MM-DD (for expiry comparison). */
function easternIso(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
}

/**
 * DB deals that apply TODAY, shaped as TodaysDeal so they slot into the same
 * deck as the JSON deals. A deal shows when it hasn't expired and either names
 * today's weekday or names no day (every-day standing special).
 */
export async function getDbDealsToday(now: Date, limit = 12): Promise<TodaysDeal[]> {
  const notes = await withDeadlineFallback(
    getDbFieldNotes(),
    PUBLIC_FIELD_NOTES_DEADLINE_MS,
    [],
  );
  if (notes.length === 0) return [];
  const todayName = EASTERN_WEEKDAY(now).toLowerCase(); // "tuesday"
  const todayIso = easternIso(now);
  const nowMs = now.getTime();
  const out: TodaysDeal[] = [];
  const parkingBySlug = new Map<string, string>();
  const insiderBySlug = new Map<string, string>();
  for (const n of notes) {
    if (n.expires_at && n.expires_at < todayIso) continue;
    if (n.kind === "parking" && !parkingBySlug.has(n.place_slug)) {
      parkingBySlug.set(n.place_slug, n.text.trim());
    } else if (n.kind === "insider" && !insiderBySlug.has(n.place_slug)) {
      insiderBySlug.set(n.place_slug, n.text.trim());
    }
  }
  for (const n of notes) {
    if (n.kind !== "deal") continue;
    if (n.expires_at && n.expires_at < todayIso) continue;
    if (n.day_of_week && n.day_of_week.toLowerCase() !== todayName) continue;
    const place = clientPlaceBySlug(n.place_slug, now);
    if (!place) continue; // unknown/removed place — never surface
    const town = place.municipality ? MUNICIPALITY_BY_SLUG[place.municipality]?.name : undefined;
    const fn = fieldNotesFor(n.place_slug);
    const offer = n.text.trim();
    const evidence = {
      source_url: n.source_url ?? undefined,
      last_verified: n.last_verified ?? undefined,
      confidence: (n.confidence || "").toLowerCase(),
    };
    const current = Boolean(offer) && isCurrentOffer(evidence, now);
    const distilled = distillOffer(offer);
    // The owner's row is judged by its own recorded date, like a JSON row. A
    // row with no date says it was owner-added and is not a current check.
    const check = n.last_verified ? fieldNoteCheck(n.last_verified, nowMs) : null;
    out.push({
      slug: n.place_slug,
      name: place.name,
      town,
      downtown: place.municipality === "frederick",
      category: place.category,
      photo: place.google_photo_url,
      offer,
      headline: distilled.headline,
      terms: distilled.terms,
      hours: n.hours ?? extractHours(offer),
      park: parkingBySlug.get(n.place_slug) ?? fn?.parking?.text,
      tip: insiderBySlug.get(n.place_slug) ?? fn?.insider?.[0]?.text,
      ...evidence,
      verified: !n.last_verified ? "Owner-added" : check?.current && !current ? null : check?.label ?? null,
      verifiedCurrent: current,
      ...(current ? venueOfferWindow(place, now) : null),
    });
  }
  return out.slice(0, limit);
}

const CONF_RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };

/**
 * Merge the committed-JSON deals with the DB deals into one deck: dedupe by
 * slug (a DB deal for a place WINS over its JSON deal, which is how the owner
 * corrects or overrides), then re-apply the canonical sort (a current source
 * check first, then downtown, confidence and name) and clamp to `limit`. This
 * is the order Today renders, so the freshness key must live here and not
 * only in todaysDeals().
 */
export function mergeTodaysDeals(
  jsonDeals: TodaysDeal[],
  dbDeals: TodaysDeal[],
  limit: number,
): TodaysDeal[] {
  const bySlug = new Map<string, TodaysDeal>();
  for (const d of jsonDeals) bySlug.set(d.slug, d);
  // Owner rows arrive newest first. Superseded checks cannot revive a held correction.
  for (const d of [...dbDeals].reverse()) bySlug.set(d.slug, d);
  return [...bySlug.values()]
    .sort(
      (a, b) =>
        checkRank(b) - checkRank(a) ||
        Number(Boolean(b.downtown)) - Number(Boolean(a.downtown)) ||
        (CONF_RANK[b.confidence] ?? 0) - (CONF_RANK[a.confidence] ?? 0) ||
        a.name.localeCompare(b.name),
    )
    .slice(0, limit);
}

/**
 * The canonical merged set for every surface that describes today's deals.
 * React caches it per request, so the band tally and the rendered deal stack
 * share the same JSON + owner-authored DB rows without repeating the query.
 */
export const getMergedTodaysDeals = cache(
  async (now: Date, limit = Number.MAX_SAFE_INTEGER): Promise<TodaysDeal[]> => {
    const jsonDeals = todaysDeals(now, Number.MAX_SAFE_INTEGER);
    const dbDeals = await getDbDealsToday(now, Number.MAX_SAFE_INTEGER);
    return mergeTodaysDeals(jsonDeals, dbDeals, Number.MAX_SAFE_INTEGER)
      .filter(row => row.verifiedCurrent && isCurrentOffer(row, now)).slice(0, limit);
  },
);

export type MergedFieldHappyHour = {
  slug: string;
  happy_hour: {
    schedule: string;
    confidence?: string;
    details?: string;
    last_verified?: string;
    source_url?: string;
  };
};

/**
 * Merge committed JSON happy hours with owner-authored `kind = 'happy_hour'`
 * rows in Postgres `field_notes` (DB wins by slug). Fails soft when DB is unset.
 */
export const getMergedHappyHours = cache(
  async (now: Date): Promise<MergedFieldHappyHour[]> => {
    const bySlug = new Map<string, MergedFieldHappyHour>();
    for (const item of placesWithFieldHappyHour()) {
      bySlug.set(item.slug, {
        slug: item.slug,
        happy_hour: {
          schedule: item.happy_hour.schedule,
          confidence: item.happy_hour.confidence,
          details: item.happy_hour.details,
          last_verified: item.happy_hour.last_verified,
          source_url: item.happy_hour.source_url,
        },
      });
    }
    const notes = await withDeadlineFallback(
      getDbFieldNotes(),
      PUBLIC_FIELD_NOTES_DEADLINE_MS,
      [],
    );
    const todayIso = easternIso(now);
    for (const n of [...notes].reverse()) {
      if (n.kind !== "happy_hour") continue;
      if (n.expires_at && n.expires_at < todayIso) continue;
      const schedule = [n.day_of_week, n.hours].filter(Boolean).join(" ").trim();
      if (!schedule) {
        bySlug.delete(n.place_slug);
        continue;
      }
      bySlug.set(n.place_slug, {
        slug: n.place_slug,
        happy_hour: {
          schedule,
          confidence: n.confidence?.toLowerCase(),
          details: n.text.trim() || undefined,
          last_verified: n.last_verified ?? undefined,
          source_url: n.source_url ?? undefined,
        },
      });
    }
    return [...bySlug.values()].filter(entry => isCurrentOffer(entry.happy_hour, now));
  },
);
