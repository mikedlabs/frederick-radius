import { isInFrederickCountyArea } from "@/lib/geo";
import { cityMobilityViewportQuery } from "@/lib/map/cityMobility";
import { OVERLAYS, type OverlayKey } from "@/lib/overlays";

const GUIDES = [
  "planning", "cultural-assets", "rustic-roads", "bikeways", "park-and-ride", "mobility",
] as const satisfies readonly OverlayKey[];

export type GuideKey = (typeof GUIDES)[number];

export function isGuideKey(key: string | null): key is GuideKey {
  return GUIDES.some((guide) => guide === key);
}

type GuideRecord = {
  name: string;
  detail: string;
  status?: string;
  source?: string;
  href?: string;
  date?: string;
};

export type GuideData = {
  data: GeoJSON.FeatureCollection;
  records: GuideRecord[];
  anchor?: [number, number];
  partial: boolean;
  stale: boolean;
  checkedAt?: string;
};

type Fields = Record<string, unknown>;

function fields(value: unknown): value is Fields {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function detail(...values: unknown[]): string {
  return [...new Set(values.map(text).filter(Boolean))].join(" · ");
}

// A cultural asset's own website need not belong to the public authority.
const OFFICIAL_HOSTS = new Set([
  "spires.cityoffrederick.com",
  "www.cityoffrederickmd.gov",
  "planningandpermitting.frederickcountymd.gov",
  "fcgis.frederickcountymd.gov",
  "www.frederickcountymd.gov",
  "roads.maryland.gov",
]);

function officialUrl(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw || !/^https:\/\//i.test(raw) || /[\s\\]/.test(raw)) return;
  try {
    const url = new URL(raw);
    if (!url.username && !url.password && !url.port && OFFICIAL_HOSTS.has(url.hostname)) {
      return url.href;
    }
  } catch {
    return;
  }
}

function iso(value: unknown): string | undefined {
  const raw = text(value);
  if (raw && /^\d{4}-\d\d-\d\dT/.test(raw) && Number.isFinite(Date.parse(raw))) return raw;
}

function planningDate(p: Fields): string | undefined {
  const milestone = iso(p.milestone_at);
  const updated = milestone ?? iso(p.source_updated_at);
  if (!updated) return;
  // County milestone dates are calendar dates represented as UTC midnight.
  const date = new Date(updated).toLocaleDateString("en-US", {
    dateStyle: "medium", timeZone: milestone ? "UTC" : "America/New_York",
  });
  return milestone ? `Milestone date · ${date}` : `Source updated · ${date}`;
}

function record(key: GuideKey, p: Fields, sources: Fields): GuideRecord | undefined {
  const name = text(p.name);
  if (!name) return;
  if (key === "mobility") {
    const sidewalk = p.mobility_kind === "sidewalk";
    if (
      (!sidewalk && p.mobility_kind !== "path") ||
      p.source_id !== (sidewalk ? "cof_sidewalks" : "cof_path_plan") ||
      p.status !== "EXISTING" || p.routing_role !== "network" || p.routing_eligible !== true
    ) return;
    const source = sidewalk ? sources.sidewalks : sources.paths;
    if (fields(source) && source.status === "unavailable") return;
    const width = typeof p.width_ft === "number" && Number.isFinite(p.width_ft) && p.width_ft > 0
      ? `${p.width_ft} ft wide` : undefined;
    return {
      name,
      detail: detail(sidewalk ? "Existing sidewalk" : "Existing path", p.surface_type, width),
      source: sidewalk ? "City of Frederick sidewalk inventory" : "City of Frederick Path Plan",
      href: fields(source) ? officialUrl(source.sourceUrl) : undefined,
    };
  }

  const common = {
    name,
    source: text(p.source_label),
    href: officialUrl(p.details_url) ?? officialUrl(p.source_url),
  };
  if (key === "planning") {
    // The overlay normalizer distinguishes review completion from approval.
    // Never reconstruct this from lifecycle, milestone, summary or raw status.
    const status = text(p.status_label);
    if (!status) return;
    return {
      ...common,
      status,
      detail: detail(
        p.application_type, p.record_type, p.permit_id, p.reference_id,
        p.review_body, p.address, p.milestone, p.summary,
      ) || text(p.popup_label) || "",
      date: planningDate(p),
    };
  }
  return {
    ...common,
    detail: detail(
      key === "cultural-assets" ? p.popup_label : undefined, p.address, p.municipality, p.summary,
    ) || text(p.popup_label) || "",
  };
}

function position(p: unknown): p is GeoJSON.Position {
  return Array.isArray(p) && p.length === 2 && isInFrederickCountyArea(p[0], p[1]);
}

function same(a: GeoJSON.Position, b: GeoJSON.Position): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function line(points: unknown): points is GeoJSON.Position[] {
  return Array.isArray(points) && points.length >= 2 && points.every(position) &&
    points.some((p) => !same(p, points[0]));
}

function polygon(rings: unknown): rings is GeoJSON.Position[][] {
  return Array.isArray(rings) && rings.length > 0 && rings.every((ring) => {
    if (!line(ring) || ring.length < 4 || !same(ring[0], ring[ring.length - 1])) return false;
    const [x, y] = ring[0];
    return ring.some(([a, b], i) => {
      const [c, d] = ring[i + 1] ?? ring[0];
      return (a - x) * (d - y) !== (b - y) * (c - x);
    });
  });
}

function geometry(key: GuideKey, value: unknown): GeoJSON.Geometry | undefined {
  if (!fields(value)) return;
  const { type, coordinates } = value;
  if (key === "planning" || key === "park-and-ride" || key === "cultural-assets") {
    if (type === "Point" && position(coordinates)) return { type, coordinates };
    if (key !== "planning") return;
    if (type === "Polygon" && polygon(coordinates)) return { type, coordinates };
    if (type === "MultiPolygon" && Array.isArray(coordinates) &&
        coordinates.length && coordinates.every(polygon)) return { type, coordinates };
    return;
  }
  if (type === "LineString" && line(coordinates)) return { type, coordinates };
  if (type === "MultiLineString" && Array.isArray(coordinates) &&
      coordinates.length && coordinates.every(line)) return { type, coordinates };
}

async function station(): Promise<[number, number]> {
  const { CURRENT_TRANSIT_STOPS } = await import("@/lib/transit-static");
  const stop = CURRENT_TRANSIT_STOPS.find((s) => s.id === "162847");
  if (!stop || stop.name !== "Transit Center - MARC Train Station" ||
      stop.lng !== -77.40566 || stop.lat !== 39.41171) {
    throw new Error("Transit Center location needs review");
  }
  return [stop.lng, stop.lat];
}

export async function loadGuide(key: GuideKey, signal: AbortSignal): Promise<GuideData> {
  const overlay = OVERLAYS.find((item) => item.key === key && item.ready);
  if (!overlay || !isGuideKey(key)) throw new Error("Unknown guide");
  let url = overlay.endpoint;
  let anchor: GuideData["anchor"];
  if (key === "mobility") {
    anchor = await station();
    const [lng, lat] = anchor;
    const bbox = cityMobilityViewportQuery({
      west: lng - 0.007, east: lng + 0.007, south: lat - 0.005, north: lat + 0.005,
    }, 15);
    if (!bbox) throw new Error("Invalid station area");
    url += `?bbox=${encodeURIComponent(bbox)}&detail=network`;
  }

  signal.throwIfAborted();
  const response = await fetch(url, { signal, redirect: "error" });
  if (!response.ok) throw new Error("Guide unavailable");
  const body: unknown = await response.json();
  if (!fields(body) || body.type !== "FeatureCollection" || !Array.isArray(body.features)) {
    throw new Error("Invalid guide response");
  }
  const radius = key === "mobility" && fields(body.radius) ? body.radius : {};
  const sources = fields(radius.sources) ? radius.sources : {};
  const status = response.headers.get("X-Radius-Source-Status");
  if (status === "unavailable" || radius.status === "unavailable") throw new Error("Guide unavailable");
  const result: GuideData = {
    data: { type: "FeatureCollection", features: [] },
    records: [],
    anchor,
    checkedAt: iso(response.headers.get("X-Radius-Source-Checked-At")) ?? iso(radius.checkedAt),
    partial: response.headers.get("X-Radius-Source-Coverage") === "partial" || radius.coverage === "partial",
    stale: status === "stale" || radius.status === "stale",
  };
  // The aggregate can be current even while one network source is stale.
  for (const source of [sources.sidewalks, sources.paths]) {
    if (!fields(source)) continue;
    if (source.status === "stale") result.stale = true;
    if (source.status === "unavailable" || source.coverage === "partial") result.partial = true;
  }
  for (const feature of body.features) {
    const p = fields(feature) && feature.type === "Feature" && fields(feature.properties)
      ? feature.properties : undefined;
    // Deliberate exclusions do not indicate a failed source.
    if (key === "mobility" && p && (p.mobility_kind === "ramp" ||
        (p.mobility_kind === "path" && ["PLANNED", "PROPOSED", "DEV", "UNKNOWN"].includes(String(p.status))))) continue;
    const row = p && record(key, p, sources);
    const shape = row && geometry(key, feature.geometry);
    if (!row || !shape) {
      result.partial = true;
      continue;
    }
    if (p?.source_status === "stale") result.stale = true;
    const guideIndex = result.records.length;
    result.data.features.push({ type: "Feature", geometry: shape, properties: { guideIndex } });
    result.records.push(row);
  }
  return result;
}
