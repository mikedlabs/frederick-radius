import type { Geometry } from "geojson";
import { formatEventDate, formatEventTime } from "@/lib/format/eventTime";

export const SOVEREIGN_PIN_LAYERS = {
  place: "fr-sovereign-pins",
  event: "fr-sovereign-events",
  landmark: "fr-sovereign-landmarks",
  cluster: "fr-sovereign-clusters",
} as const;

export const TOUCH_PIN_RADIUS = 22;

// Keep grouping at street scale. Individual addresses on Market Street can be
// just a few metres apart even when the camera is already at zoom 15.
export const PLACE_CLUSTER_OPTIONS = {
  cluster: true,
  clusterMaxZoom: 17,
  clusterRadius: 60,
} as const;

export function clusterTapPlan(current: number, expansion: number, maximum: number, count: number) {
  const targetZoom = Math.min(maximum, Math.max(current + 1.6, Number.isFinite(expansion) ? expansion : current));
  // Once zoom can no longer separate these doors, keep every place in the
  // list. Large, lower-zoom clusters still get a short preview.
  // The camera step can reach the limit even if this group splits sooner.
  const atLimit = Number.isFinite(expansion) ? expansion >= maximum : current >= maximum;
  return { targetZoom, leaves: atLimit ? count : Math.min(count, 32), rows: atLimit ? count : 8 };
}

type Coordinates = [number, number];
type Pixel = { x: number; y: number };
type RenderedPin = {
  layer: { id: string };
  geometry: Geometry;
  properties: Record<string, unknown> | null;
};

export type SovereignPin =
  | { kind: "place"; slug: string; name: string; town: string }
  | { kind: "event"; slug: string; startsAt: string; title: string; dateOnly: boolean }
  | { kind: "landmark"; id: string; title: string }
  | { kind: "cluster"; id: number; count: number; coordinates: Coordinates };

function readPin(feature: RenderedPin, coordinates: Coordinates): SovereignPin | null {
  const p = feature.properties;
  if (!p) return null;
  switch (feature.layer.id) {
    case SOVEREIGN_PIN_LAYERS.place:
      if (typeof p.slug !== "string" || !p.slug || typeof p.name !== "string" || !p.name) return null;
      return { kind: "place", slug: p.slug, name: p.name, town: typeof p.municipality === "string" ? p.municipality : "" };
    case SOVEREIGN_PIN_LAYERS.event:
      if (typeof p.slug !== "string" || !p.slug || typeof p.startsAt !== "string" || !Number.isFinite(Date.parse(p.startsAt)) || typeof p.title !== "string" || !p.title) return null;
      return { kind: "event", slug: p.slug, startsAt: p.startsAt, title: p.title, dateOnly: p.dateOnly === true };
    case SOVEREIGN_PIN_LAYERS.landmark:
      if (typeof p.id !== "string" || !p.id || typeof p.title !== "string" || !p.title) return null;
      return { kind: "landmark", id: p.id, title: p.title };
    case SOVEREIGN_PIN_LAYERS.cluster:
      if (typeof p.cluster_id !== "number" || typeof p.point_count !== "number" || !(p.point_count >= 2)) return null;
      return { kind: "cluster", id: p.cluster_id, count: p.point_count, coordinates };
    default:
      return null;
  }
}

export function sovereignPinKey(pin: SovereignPin) {
  switch (pin.kind) {
    case "event": return `event:${pin.slug}@${pin.startsAt}`;
    case "place": return `place:${pin.slug}`;
    case "landmark": return `landmark:${pin.id}`;
    case "cluster": return `cluster:${pin.id}`;
  }
}

export function sovereignPinLabel(pin: SovereignPin) {
  switch (pin.kind) {
    case "event": {
      const when = pin.dateOnly ? formatEventDate(pin.startsAt) : `${formatEventDate(pin.startsAt)}, ${formatEventTime(pin.startsAt)}`;
      return `${pin.title} · ${when}`;
    }
    case "place": return `${pin.name} · Place`;
    case "landmark": return `${pin.title} · Landmark`;
    case "cluster": return `${pin.count} places in this area`;
  }
}

/** Prefer actual ink hits. For a touch just off a pin, choose the nearest
 * center unless the nearest alternatives are within four CSS pixels of a tie. */
export function sovereignTapChoices(
  features: readonly RenderedPin[],
  point: Pixel,
  project: (coordinates: Coordinates) => Pixel,
  directHit: boolean,
): SovereignPin[] {
  const unique = new Map<string, { pin: SovereignPin; distance: number }>();
  for (const feature of features) {
    if (feature.geometry.type !== "Point") continue;
    const [lng, lat] = feature.geometry.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const pin = readPin(feature, [lng, lat]);
    if (!pin) continue;
    const pixel = project([lng, lat]);
    const distance = Math.hypot(pixel.x - point.x, pixel.y - point.y);
    if (!Number.isFinite(distance) || (!directHit && distance > TOUCH_PIN_RADIUS)) continue;
    const key = sovereignPinKey(pin);
    if (distance < (unique.get(key)?.distance ?? Infinity)) unique.set(key, { pin, distance });
  }
  const ordered = [...unique.values()].sort((a, b) => a.distance - b.distance);
  return ordered.filter(hit => directHit || hit.distance <= ordered[0].distance + 4).map(hit => hit.pin);
}
