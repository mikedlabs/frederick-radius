import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";
import snapshot from "@/data/md-state-parks.geojson.json";

const PARKS = [
  {
    slug: "cunningham-falls-state-park-thurmont",
    name: "Cunningham Falls State Park",
    dnrName: "CUNNINGHAM FALLS SP",
    ids: [156, 441, 496],
    link: "http://dnr.maryland.gov/publiclands/pages/western/cunningham.aspx",
  },
  {
    slug: "gambrill-state-park-middletown",
    name: "Gambrill State Park",
    dnrName: "GAMBRILL SP",
    ids: [162, 486],
    link: "http://dnr.maryland.gov/publiclands/pages/western/gambrill.aspx",
  },
];

const MAX_REFERENCE_AGE = 365 * 86_400_000;
const point = z.tuple([z.number(), z.number()]);
const polygon = z.array(z.array(point).min(4).max(300)).min(1).max(12);
const capture = z.object({
  type: z.literal("FeatureCollection"),
  metadata: z.object({
    source: z.literal("https://mdgeodata.md.gov/imap/rest/services/Environment/MD_ProtectedLands/FeatureServer/0"),
    credit: z.literal("State of Maryland · MD iMAP · Department of Natural Resources"),
    metadataUrl: z.literal("/data/md-imap/dnr-lands-metadata.xml"),
    observedAt: z.literal("2026-12-18T16:05:14Z"),
    originalSha256: z.literal("c9658864c3b364f94f0b17cdafb34488b57ff8f8cfbab318cec8e1886bf26e44"),
    metadataSha256: z.literal("f0db00ca6ec8efeac83133a080827cfa5061b3bfc050c8b634a8acdd4be2329a"),
  }),
  features: z.array(z.object({
    type: z.literal("Feature"),
    properties: z.object({
      OBJECTID: z.number().int(), DNRName: z.string(), WebLink: z.string().nullable(),
      DNRType: z.literal("DNR Owned Property"), ManagedBy: z.literal("Maryland Park Service"),
      County: z.literal("Frederick"), DESIG: z.literal("SP"), LandIntere: z.literal("OWN"),
    }),
    geometry: z.discriminatedUnion("type", [
      z.object({ type: z.literal("Polygon"), coordinates: polygon }),
      z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(polygon).min(1).max(16) }),
    ]),
  })).length(5),
});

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
  input: unknown = snapshot,
) {
  const park = PARKS.find(row => row.slug === place.slug && row.name === place.name);
  if (!park) return null;
  const parsed = capture.safeParse(input);
  if (!parsed.success) return null;
  const { features, metadata } = parsed.data;
  const age = asOf.getTime() - Date.parse(metadata.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > MAX_REFERENCE_AGE) return null;

  // Pin the exact reviewed generalized rings to their feature IDs. Neither a
  // valid-looking partial geometry nor a swapped pair earns the attribution.
  features.sort((a, b) => a.properties.OBJECTID - b.properties.OBJECTID);
  const geometry = features.map(f => [f.properties.OBJECTID, f.geometry.type, f.geometry.coordinates]);
  const digest = createHash("sha256").update(JSON.stringify(geometry)).digest("hex");
  if (digest !== "64c5fabc5609aae81e848a42462f7b7d4fa4de74abe3f8b287c02816424de102") return null;
  for (const { properties } of features) {
    const owner = PARKS.find(row => row.ids.includes(properties.OBJECTID));
    // DNR lists no URL for 486. Only 162 supplies Gambrill's official link.
    if (!owner || properties.DNRName !== owner.dnrName ||
        properties.WebLink !== (properties.OBJECTID === 486 ? null : owner.link)) return null;
  }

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
