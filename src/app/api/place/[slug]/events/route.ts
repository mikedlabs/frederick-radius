import { NextResponse } from "next/server";
import { eventsAtVenue } from "@/data/events";
import { eventDateBlock } from "@/lib/loaders/events";
import { loadTodayEventSnapshot } from "@/lib/loaders/todayEventSnapshot";

/**
 * Upcoming events happening AT a given venue, for the place sheet's
 * "Upcoming here" section. Reads the canonical durable event snapshot
 * (Ticketmaster, venues, FCPL, CivicEngage, and curated entries) and merges
 * static fallback rows, deduped by slug.
 *
 *   GET /api/place/<slug>/events  →  { events: [{ slug, title, weekday, day, month, time }] }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const nowDate = new Date();
  const now = nowDate.getTime();
  const snapshot = await loadTodayEventSnapshot(nowDate).catch(() => null);
  const bySlug = new Map<string, ReturnType<typeof eventsAtVenue>[number]>();
  for (const e of snapshot?.publicEvents ?? []) {
    if (e.venue_place_slug === slug) bySlug.set(e.slug, e);
  }
  for (const e of eventsAtVenue(slug)) {
    if (!bySlug.has(e.slug)) bySlug.set(e.slug, e);
  }
  const events = [...bySlug.values()]
    .filter((e) => {
      // Upcoming, plus anything that started within the last 3h (still on).
      const t = Date.parse(e.starts_at);
      return Number.isFinite(t) && t >= now - 3 * 3_600_000;
    })
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, 6)
    .map((e) => {
      const d = eventDateBlock(e);
      return { slug: e.slug, title: e.title, weekday: d.weekday, day: d.day, month: d.month, time: d.time };
    });
  return NextResponse.json({ events }, { headers: { "Cache-Control": "private, no-store" } });
}
