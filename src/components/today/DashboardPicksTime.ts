import type { EventCardVisual } from "@/components/event/eventVisuals";
import { MUNICIPALITY_BY_SLUG } from "@/data/municipalities";
import { isEventLiveNow } from "@/lib/eventWhenLabel";
import { getTownPhoto } from "@/lib/integrations/wikimedia";
import type { PlaceCardPhotoPlan } from "@/lib/place-card-photo";
import { scopeTownSlug, type Scope } from "@/lib/scope";
import { LOCAL_DISCOVERY_IDENTITIES, localDiscoveryPlace, localDiscoveryPlaces } from "@/lib/today/discovery-places";
import { easternDayKey, easternParts } from "@/lib/tz";

export type DashboardEvent = {
  slug: string; title: string; venue: string; municipality: string; time: string;
  starts_at: string; ends_at: string | null; visual: EventCardVisual | null; inBrief: boolean;
};

export type DashboardPick =
  | { type: "event"; slug: string; title: string; subtitle: string; event: DashboardEvent }
  | { type: "place" | "town"; slug: string; title: string; subtitle: string; photoPlan: PlaceCardPhotoPlan };

export function availableEvents(events: DashboardEvent[], now: Date, selected: Date) {
  // Scrubbing back must never revive an expired event. Unknown end times
  // cannot imply something will still be happening at the preview clock.
  const at = now > selected ? now : selected;
  const day = easternDayKey(now);
  return events.filter(event => {
    const start = new Date(event.starts_at);
    return Number.isFinite(start.getTime()) && easternDayKey(start) === day
      && (start >= at || isEventLiveNow(event, at));
  });
}

function destinations(scope: Scope, selected: Date): DashboardPick[] {
  const town = scopeTownSlug(scope);
  if (town) {
    const photo = getTownPhoto(town);
    if (!photo?.localSrc || !/^\/(?:images\/towns|place-photos)\//.test(photo.localSrc)) return [];
    const src = photo.localSrc;
    return [{
      type: "town", slug: town, title: MUNICIPALITY_BY_SLUG[town].name, subtitle: "Town guide",
      photoPlan: { key: src, sources: [{ kind: "curated", photo, src, alt: photo.alt, objectPosition: photo.objectPosition }] },
    }];
  }
  if (scope !== "county") return [];
  // The two county leads already appear in the local discovery section.
  // Rotate the remaining scenic identities without implying operating hours.
  const pool = LOCAL_DISCOVERY_IDENTITIES.filter(place => !place.countyLead);
  const { day, hour } = easternParts(selected);
  const offset = (day + (hour >= 17 ? 2 : hour >= 12 ? 1 : 0)) % pool.length;
  return [...pool.slice(offset), ...pool.slice(0, offset)].flatMap<DashboardPick>(place => {
    const local = localDiscoveryPlace(place.slug);
    return local ? [{
      type: "place", slug: local.slug, title: local.shortName ?? local.name,
      subtitle: local.town, photoPlan: local.photoPlan,
    }] : [];
  });
}

export function dashboardStarter(starters: string[], picks: DashboardPick[], scope: Scope) {
  if (scope === "nearme") return;
  const used = new Set(picks.map(pick => pick.slug));
  localDiscoveryPlaces(scope).forEach(lead => used.add(lead.slug));
  const town = scopeTownSlug(scope);
  return starters.map(localDiscoveryPlace).find(candidate =>
    candidate && !used.has(candidate.slug) && (!town || town === candidate.municipality));
}

export function dashboardPicks(events: DashboardEvent[], now: Date, selected: Date, scope: Scope): DashboardPick[] {
  const town = scopeTownSlug(scope);
  const options = availableEvents(events, now, selected)
    .filter(event => !town || event.municipality === town);
  const places = destinations(scope, selected);
  // Prefer a different event from the separate four-item program below
  // when two equally timed choices exist. Real start time always comes first.
  options.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)
    || Number(a.inBrief) - Number(b.inBrief));
  const seen = new Set<string>();
  const distinctPlace = (place: DashboardPick) =>
    "photoPlan" in place && place.photoPlan.sources.every(source => !seen.has(source.src));
  const picks: DashboardPick[] = [];
  for (const event of options) {
    if (!event.visual || seen.has(event.visual.src)) continue;
    seen.add(event.visual.src);
    picks.push({ type: "event", slug: event.slug, title: event.title, subtitle: event.venue, event });
    if (picks.length === 3 || (picks.length === 2 && places.some(distinctPlace))) break;
  }
  const otherPlaces = places.filter(distinctPlace);
  if (otherPlaces.length) picks.splice(picks.length ? 1 : 0, 0, otherPlaces[0]);
  return [...picks, ...otherPlaces.slice(1)].slice(0, 3);
}
