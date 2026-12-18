import "server-only";

import type { z } from "zod";
import { PARKS, type polygon, validatedStateParkCapture } from "./mdStateParkCapture";

export const MAX_REFERENCE_AGE = 365 * 86_400_000;

// The two footprints occupy less than a tenth of a degree. Scale longitude
// by cos(latitude), use the same unit scale on both axes and put north above.
// Reserve the rightmost 16 units of a 144 × 200 viewBox for the north arrow.
function project(polygons: z.infer<typeof polygon>[]) {
  const points = polygons.flat(2);
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  const west = Math.min(...xs), east = Math.max(...xs);
  const south = Math.min(...ys), north = Math.max(...ys);
  const cos = Math.cos((north + south) / 2 * Math.PI / 180);
  const scale = Math.min(112 / ((east - west) * cos), 184 / (north - south));
  // One path per polygon prevents overlapping properties from cancelling.
  // Rings within a polygon share a path, preserving holes with evenodd fill.
  return polygons.map(rings => rings.map(ring =>
    "M" + ring.slice(0, -1).map(([lng, lat]) => {
      const x = 64 + (lng - (west + east) / 2) * cos * scale;
      const y = 100 - (lat - (north + south) / 2) * scale;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    }).join("L") + "Z",
  ).join(""));
}

/** A reviewed geographic snapshot, never a live access or operating signal. */
export function stateParkReference(
  place: { slug: string; name: string },
  asOf: Date,
  input?: unknown,
) {
  const park = PARKS.find(row => row.slug === place.slug && row.name === place.name);
  if (!park) return null;
  const reviewed = validatedStateParkCapture(input);
  if (!reviewed) return null;
  const { features, metadata } = reviewed;
  const age = asOf.getTime() - Date.parse(metadata.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > MAX_REFERENCE_AGE) return null;

  const selected = features.filter(f => park.ids.includes(f.properties.OBJECTID));
  const polygons = selected.flatMap(({ geometry: shape }) =>
    shape.type === "Polygon" ? [shape.coordinates] : shape.coordinates);
  return {
    ...metadata,
    manager: selected[0].properties.ManagedBy,
    parkUrl: park.link.replace(/^http:/, "https:"),
    paths: project(polygons),
  };
}
