import type { MetadataRoute } from "next";
import { JOJOS_WINE_SPECIAL } from "@/data/jojos-wine-special";
import { publicPlaces } from "@/lib/loaders/places";
import { clientPlaceBySlug } from "@/lib/loaders/places-client";
import { allUpcoming } from "@/lib/loaders/events";
import { venueEventsAsCards } from "@/lib/loaders/venueEvents";
import { upcomingArchivedEventRoutes } from "@/lib/events/event-identity";
import { MUNICIPALITIES } from "@/data/municipalities";
import { CATEGORIES, categoryRouteOverride, isAmenityCategory } from "@/data/categories";

const BASE = process.env.NEXT_PUBLIC_BASE_URL ?? "https://frederickradius.app";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  // Only canonical, indexable, 200-status URLs (T2). The root "/" 308s to
  // /today (the answer surface is now the home entry), and /now + /radius +
  // /guide 308-redirect; listing a redirect in the sitemap is a bug, so
  // it stays out. /today is priority 1 and /ask is the canonical decision tool.
  const top: MetadataRoute.Sitemap = [
    { url: `${BASE}/today`, lastModified: now, changeFrequency: "hourly", priority: 1 },
    { url: `${BASE}/today/weekend`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${BASE}/today/two-hours-downtown`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${BASE}/ask`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${BASE}/plan`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${BASE}/map`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${BASE}/compass`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${BASE}/events`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${BASE}/open-now`, lastModified: now, changeFrequency: "hourly", priority: 0.8 },
    { url: `${BASE}/about`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${BASE}/trust`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    // Public content surfaces with self-canonicals: the directory index and
    // county-reference pages for amenities, contacts, and communication access.
    { url: `${BASE}/places`, lastModified: now, changeFrequency: "daily", priority: 0.7 },
    { url: `${BASE}/amenities`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${BASE}/parks`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${BASE}/parking`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${BASE}/transit`, lastModified: now, changeFrequency: "daily", priority: 0.6 },
    { url: `${BASE}/towns`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/install`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/contacts`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/access`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/pulse`, lastModified: now, changeFrequency: "hourly", priority: 0.75 },
    // Dropped: "/now" (308→/today), "/radius" (308→
    // /map?mode=radius) — never list a redirect. /trails remains noindex;
    // /my-radius is user-state; /submit, /settings, /business carry robots:{index:false}.
  ];
  const places = publicPlaces().map((p) => {
    const enriched = clientPlaceBySlug(p.slug, now);
    const commerceTimestamps = (enriched?.commerce_links ?? []).map(
      (link) => link.last_verified_at,
    );
    const timestamps = [
      p.updated_at,
      p.hours_updated_at,
      p.last_verified_at,
      enriched?.updated_at,
      enriched?.hours_updated_at,
      enriched?.last_verified_at,
      enriched?.description_verified_at,
      ...commerceTimestamps,
    ]
      .filter((value): value is string => Boolean(value))
      .map((value) => Date.parse(value))
      .filter(Number.isFinite);
    const latestMs = timestamps.length > 0 ? Math.max(...timestamps) : Date.parse(p.updated_at);
    return {
      url: `${BASE}/places/${p.slug}`,
      lastModified: new Date(Number.isFinite(latestMs) ? latestMs : now.getTime()),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    };
  });
  // Event window (T2): only current/upcoming within ~60 days, so the
  // sitemap doesn't bloat with expired events. lastModified = the event's
  // own start, not a single build timestamp.
  const nowMs = +now;
  const WINDOW_MS = 60 * 864e5;
  const fallbackEvents = [...allUpcoming(now), ...venueEventsAsCards(now)];
  const archivedEvents = await upcomingArchivedEventRoutes({
    now,
    horizonDays: 60,
    timeoutMs: 700,
  });
  const eventRoutes = new Map<
    string,
    { slug: string; startsAt: string; lastModified: string }
  >();
  for (const event of fallbackEvents) {
    const t = Date.parse(event.starts_at);
    if (!Number.isFinite(t) || t < nowMs - 864e5 || t > nowMs + WINDOW_MS) continue;
    eventRoutes.set(event.slug, {
      slug: event.slug,
      startsAt: event.starts_at,
      lastModified: event.last_verified_at ?? event.starts_at,
    });
  }
  for (const event of archivedEvents) {
    eventRoutes.set(event.slug, {
      slug: event.slug,
      startsAt: event.startsAt,
      lastModified: event.lastModifiedAt,
    });
  }
  // Its historical event URL now explains a weekly venue special and is noindex.
  eventRoutes.delete(JOJOS_WINE_SPECIAL.slug);
  const events = [...eventRoutes.values()].map((event) => ({
    url: `${BASE}/events/${event.slug}`,
    lastModified: new Date(event.lastModified),
    changeFrequency: "daily" as const,
    priority: 0.7,
  }));
  const munis = MUNICIPALITIES.map((m) => ({
    url: `${BASE}/m/${m.slug}`,
    lastModified: now,
    changeFrequency: "weekly" as const,
    priority: 0.85,
  }));
  const cats = CATEGORIES
    // Cross-surface categories redirect to their real answer (events, map,
    // food-truck roster, etc.), so never list those redirects as pages.
    .filter((c) => !categoryRouteOverride(c.slug))
    // Amenity categories (restrooms, Wi-Fi, benches…) redirect to /amenities and
    // hold zero places; utility categories (voting) are seasonal/empty. Neither
    // is a browsable directory, so keep both out of the index (audit DQ-016).
    .filter((c) => !isAmenityCategory(c.slug) && c.kind !== "utility")
    .map((c) => ({
      url: `${BASE}/category/${c.slug}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    }));
  return [...top, ...munis, ...cats, ...places, ...events];
}
