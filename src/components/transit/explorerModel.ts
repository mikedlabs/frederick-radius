import TRANSIT from "@/data/transit.json";
import NETWORK from "@/data/transit-network.json";
import { CURRENT_TRANSIT_STOPS } from "@/lib/transit-static";
import { buildShape, pointAtArc, routesForStop, type Pt } from "./routeGeometry";

export type Frame = { width: number; height: number };
export type Camera = Pt & { zoom: number };
export type Pixel = { x: number; y: number };
export const MIN_ZOOM = 7.5;
export const MAX_ZOOM = 17;
const CITY = { lat: 39.4137, lng: -77.424 };
const DEG = Math.PI / 180;

// Local Web Mercator coordinates, in pixels at z14. Streets, variants and
// dots stay registered at every zoom, including without a WebGL context.
const WORLD = 512 * 2 ** 14;
const cityY = Math.asinh(Math.tan(CITY.lat * DEG));
export function project({ lat, lng }: Pt): Pixel {
  return {
    x: (lng - CITY.lng) / 360 * WORLD,
    y: (cityY - Math.asinh(Math.tan(lat * DEG))) / (2 * Math.PI) * WORLD,
  };
}

function unproject({ x, y }: Pixel): Pt {
  return {
    lng: CITY.lng + x * 360 / WORLD,
    lat: Math.atan(Math.sinh(cityY - y * 2 * Math.PI / WORLD)) / DEG,
  };
}

export function viewTransform(frame: Frame, camera: Camera) {
  const center = project(camera);
  const scale = 2 ** (camera.zoom - 14);
  const dx = frame.width / 2 - center.x * scale;
  const dy = frame.height / 2 - center.y * scale;
  return {
    scale, dx, dy,
    pixel: (p: Pt) => {
      const { x, y } = project(p);
      return { x: x * scale + dx, y: y * scale + dy };
    },
  };
}

type Variant = { id: string; points: number[][]; headsigns: string[]; directionIds: number[] };
const VARIANTS: Record<string, Variant[]> = NETWORK.shapeVariants;
export const LINES = TRANSIT.routes.map((route) => {
  const patterns = (VARIANTS[route.id] ?? []).filter((pattern) =>
    pattern.points.length > 1 && pattern.points.every(([lat, lng]) =>
      Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) < 85 && Math.abs(lng) <= 180),
  ).map((pattern) => {
    const shape = buildShape(pattern.points);
    const path = shape.pts.map((point, index) => {
      const { x, y } = project(point);
      return (index ? "L" : "M") + x.toFixed(2) + "," + y.toFixed(2);
    }).join("");
    return {
      id: pattern.id, shape, path,
      destination: pattern.headsigns.join(" / ") || route.name,
    };
  }).filter((pattern) => pattern.shape.total > 0);
  const destinations = Array.from(new Set(patterns.map((pattern) => pattern.destination))).join(" · ");
  // GTFS supplies route membership, not the service order for each variant.
  const stops = CURRENT_TRANSIT_STOPS.filter((stop) => routesForStop(stop.id).includes(route.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { ...route, patterns, destinations, stops };
}).filter((line) => line.patterns.length);
export type ExplorerLine = (typeof LINES)[number];
export const LINE_BY_ID = new Map(LINES.map((line) => [line.id, line]));

export function fitView(frame: Frame, line?: ExplorerLine, wholeCounty = false): Camera {
  if (!line && !wholeCounty) {
    const zoom = Math.log2(Math.min(frame.width / 870, frame.height / 620)) + 12.8;
    return { ...CITY, zoom: Math.max(11, Math.min(13.2, zoom)) };
  }
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const item of line ? [line] : LINES) {
    for (const { shape } of item.patterns) {
      for (const pt of shape.pts) {
        const { x, y } = project(pt);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  if (!Number.isFinite(left)) return { ...CITY, zoom: 12 };
  const span = Math.min(Math.max(1, frame.width - 116) / (right - left || 1),
    Math.max(1, frame.height - 80) / (bottom - top || 1));
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, 14 + Math.log2(span)));
  // Keep the line clear of the controls along the right side on phones.
  return {
    ...unproject({ x: (left + right) / 2 + 22 / (2 ** (zoom - 14)), y: (top + bottom) / 2 }),
    zoom,
  };
}

/** Reserve the edges, attribution and zoom controls for every tap target. */
export function markerFits({ x, y }: Pixel, frame: Frame): boolean {
  return x > 30 && x < frame.width - 30 && y > 25 && y < frame.height - 37
    && !(x > frame.width - 86 && y > frame.height - 192);
}

/** Live fixes keep their exact coordinates. Route numbers may move along
 * their own line to avoid investing the same tap in two different actions. */
export function labelLayout(frame: Frame, camera: Camera, occupied: Pixel[]) {
  const { pixel } = viewTransform(frame, camera);
  const placed = [...occupied];
  const labels: Array<{ line: ExplorerLine; point: Pixel }> = [];
  for (const line of LINES) {
    const shape = line.patterns[0].shape;
    for (const portion of [.42, .67, .25, .85, .12, .54, .96]) {
      const pt = pixel(pointAtArc(shape, portion * shape.total));
      if (!markerFits(pt, frame)
        || placed.some((pos) => Math.abs(pt.x - pos.x) < 66 && Math.abs(pt.y - pos.y) < 48)) continue;
      labels.push({ line, point: pt });
      placed.push(pt);
      break;
    }
  }
  return labels;
}

export function shiftView(camera: Camera, dx: number, dy: number): Camera {
  const { x, y } = project(camera);
  const scale = 2 ** (camera.zoom - 14);
  const next = unproject({ x: x + dx / scale, y: y + dy / scale });
  return { ...next, zoom: camera.zoom };
}
