import type { OutingStopOption, SwappableOutingCatalog } from "./swappable-outings";

export type OutingSelection = { outingId: string; slugs: string[] };

export function outingSelection(outingId: string, stops: OutingStopOption[]): OutingSelection {
  return { outingId, slugs: stops.map(stop => stop.slug) };
}

/** Legacy saves embedded whole listings including hours. Read only their identities.
 * A missing stop must never silently turn into a different stop on someone's route. */
export function readOutingSelection(raw: string | null): OutingSelection | null {
  if (!raw || raw.length > 32768) return null;
  try {
    const value = JSON.parse(raw);
    const slugs = value?.slugs ?? (Array.isArray(value?.stops)
      ? value.stops.map((stop: unknown) => stop && typeof stop === "object" && "slug" in stop ? stop.slug : null)
      : null);
    if (typeof value?.outingId !== "string" || !Array.isArray(slugs) || !slugs.length ||
      !slugs.every(slug => typeof slug === "string" && slug.length > 0) ||
      new Set(slugs).size !== slugs.length) return null;
    return { outingId: value.outingId, slugs };
  } catch {
    return null;
  }
}

export function resolveOutingSelection(selection: OutingSelection | null, catalog: SwappableOutingCatalog) {
  if (!selection) return null;
  const outing = catalog.outings.find(item => item.id === selection.outingId);
  if (!outing || selection.slugs.length !== outing.stops.length) return null;
  const stops: OutingStopOption[] = [];
  for (const [index, original] of outing.stops.entries()) {
    const slug = selection.slugs[index];
    const stop = original.slug === slug ? original : (
      catalog.alternativesByKey[`${outing.municipality}:${original.family}`]?.find(place => place.slug === slug)
      ?? catalog.alternativesByKey[`county:${original.family}`]?.find(place => place.slug === slug)
    );
    if (!stop || stop.family !== original.family) return null;
    stops.push(stop);
  }
  return { outing, stops: stops.every((stop, i) => stop === outing.stops[i]) ? null : stops };
}
