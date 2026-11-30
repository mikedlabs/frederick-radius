import type { FeatureCollection, LineString } from "geojson";
import { haversineMeters, type LngLat } from "@/lib/geo";
import { WALKING_METERS_PER_MINUTE } from "@/lib/spatial/semanticZoomLayers";

interface LoopStopItem {
  slug: string;
  name: string;
  category: string;
  municipality: string;
  address?: string;
  geom: LngLat;
}

interface ComputedLoopLeg {
  fromSlug: string;
  toSlug: string;
  distanceMeters: number;
  walkMinutes: number;
  driveMinutes: number;
  modeLabel: string;
}

export interface ComputedRadiusLoop {
  title: string;
  slugs: string[];
  stops: LoopStopItem[];
  legs: ComputedLoopLeg[];
  totalWalkMinutes: number;
  shareParam: string;
  routeGeoJSON: FeatureCollection<LineString>;
}

interface CuratedRadiusLoopPreset {
  id: string;
  title: string;
  subtitle: string;
  municipality: string;
  stopSlugs: ReadonlyArray<string>;
}

export const CURATED_RADIUS_LOOPS: ReadonlyArray<CuratedRadiusLoopPreset> = [
  {
    id: "downtown-morning-creek",
    title: "Market Street Coffee & Carroll Creek Loop",
    subtitle: "Roaster espresso, canal promenade, and downtown arts.",
    municipality: "frederick",
    stopSlugs: ["ibiza-cafe-frederick", "delaplaine-arts-center-frederick", "baker-park-frederick"],
  },
  {
    id: "brunswick-towpath-rail",
    title: "Brunswick Rail & Potomac Towpath Loop",
    subtitle: "Historic church cafe, C&O Canal overlook, and taproom.",
    municipality: "brunswick",
    stopSlugs: ["beans-in-the-belfry-brunswick", "smoketown-brewing-station-brunswick"],
  },
];

export function parseLoopParam(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const clean = part.trim().toLowerCase();
    if (!/^[a-z0-9-]{2,120}$/.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

export function serializeLoopParam(slugs: ReadonlyArray<string>): string {
  return slugs.slice(0, 6).join(",");
}

export function buildRadiusLoop(
  stops: ReadonlyArray<LoopStopItem>,
  title = "Frederick Radius Loop",
): ComputedRadiusLoop {
  const capped = stops.slice(0, 6);
  const legs: ComputedLoopLeg[] = [];
  let totalWalkMinutes = 0;

  for (let i = 0; i < capped.length - 1; i += 1) {
    const a = capped[i]!;
    const b = capped[i + 1]!;
    const straightM = haversineMeters(a.geom, b.geom);
    const streetM = Math.round(straightM * 1.24);
    const walkMinutes = Math.max(1, Math.round(streetM / WALKING_METERS_PER_MINUTE));
    const driveMinutes = Math.max(2, Math.round(streetM / 950));
    totalWalkMinutes += walkMinutes;
    legs.push({
      fromSlug: a.slug,
      toSlug: b.slug,
      distanceMeters: streetM,
      walkMinutes,
      driveMinutes,
      modeLabel:
        walkMinutes <= 18
          ? `${walkMinutes} min walk`
          : `${driveMinutes} min drive`,
    });
  }

  const routeGeoJSON: FeatureCollection<LineString> = {
    type: "FeatureCollection",
    features:
      capped.length >= 2
        ? [
            {
              type: "Feature",
              geometry: {
                type: "LineString",
                coordinates: capped.map((s) => [s.geom.lng, s.geom.lat]),
              },
              properties: {
                title,
                stopCount: capped.length,
              },
            },
          ]
        : [],
  };

  return {
    title,
    slugs: capped.map((s) => s.slug),
    stops: [...capped],
    legs,
    totalWalkMinutes,
    shareParam: serializeLoopParam(capped.map((s) => s.slug)),
    routeGeoJSON,
  };
}

function formatIcsUtcTimestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * Generates an RFC 5545 compliant `.ics` calendar itinerary with sequential stops.
 */
export function buildRadiusLoopIcs(
  loop: ComputedRadiusLoop,
  startAt: Date = new Date(Date.now() + 3_600_000),
): string {
  const dtStamp = formatIcsUtcTimestamp(new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Frederick Radius//Radius Loops 2.0//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  let cursorMs = startAt.getTime();
  loop.stops.forEach((stop, index) => {
    const stopStart = new Date(cursorMs);
    const dwellMs = 45 * 60_000;
    const stopEnd = new Date(cursorMs + dwellMs);
    const leg = loop.legs[index];
    const travelMs = leg ? (leg.walkMinutes <= 18 ? leg.walkMinutes : leg.driveMinutes) * 60_000 : 0;
    cursorMs = stopEnd.getTime() + travelMs;

    lines.push(
      "BEGIN:VEVENT",
      `UID:loop-${stop.slug}-${index + 1}@frederickradius.app`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${formatIcsUtcTimestamp(stopStart)}`,
      `DTEND:${formatIcsUtcTimestamp(stopEnd)}`,
      `SUMMARY:${escapeIcsText(`Stop ${index + 1}: ${stop.name}`)}`,
      `LOCATION:${escapeIcsText(stop.address || `${stop.name}, Frederick County, MD`)}`,
      `DESCRIPTION:${escapeIcsText(
        `${loop.title} (${index + 1}/${loop.stops.length}). Open live status at https://frederickradius.app/places/${stop.slug}`,
      )}`,
      "END:VEVENT",
    );
  });

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
