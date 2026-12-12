import { useId } from "react";
import TRANSIT from "@/data/transit.json";
import type { LineFC } from "@/lib/integrations/transitFrederick";

const COLORS = new Map(TRANSIT.routes.map((route) => [route.id, route.color]));
const WIDTH = 640;
const HEIGHT = 220;
const PADDING = 18;
// Sub-pixel GTFS shape vertices (<0.75 SVG units apart on a 220px-tall diagram)
// inflate /transit HTML without adding visible detail.
const MIN_STEP_SQ = 0.75 * 0.75;

function fmtCoord(value: number): string {
  return String(Number(value.toFixed(1)));
}

type PreviewLine = { routeId: string; color: string; path: string };

/** A bounded north-up diagram of the same committed lines passed to the map.
 * No streets, live markers, inferred stop locations, network or device access. */
export function buildTransitNetworkPreview(shapes: LineFC, width = WIDTH): PreviewLine[] {
  if (shapes.source !== "official-gtfs" || shapes.features.length > 128) return [];
  const lines: Array<{ routeId: string; color: string; points: number[][] }> = [];
  let pointCount = 0;
  for (const feature of shapes.features) {
    const routeId = feature.properties.routeId;
    const color = typeof routeId === "string" ? COLORS.get(routeId) : undefined;
    if (typeof routeId !== "string" || !color || !/^#[0-9a-f]{6}$/i.test(color)) continue;
    const geometry = feature.geometry as { type?: unknown; coordinates?: unknown } | null;
    if (geometry?.type !== "LineString" || !Array.isArray(geometry.coordinates)) continue;
    const coordinates: unknown[] = geometry.coordinates;
    pointCount += coordinates.length;
    if (pointCount > 32_768) return [];
    // Reject the complete broken line rather than joining across a missing fix.
    if (coordinates.length < 2 || coordinates.some((point) => !Array.isArray(point)
      || point.length < 2 || typeof point[0] !== "number" || !Number.isFinite(point[0]) || Math.abs(point[0]) > 180
      || typeof point[1] !== "number" || !Number.isFinite(point[1]) || Math.abs(point[1]) > 90)) continue;
    lines.push({ routeId, color, points: coordinates as number[][] });
  }
  if (lines.length === 0) return [];
  let west = Infinity; let east = -Infinity; let south = Infinity; let north = -Infinity;
  for (const line of lines) for (const [lng, lat] of line.points) {
    west = Math.min(west, lng); east = Math.max(east, lng);
    south = Math.min(south, lat); north = Math.max(north, lat);
  }
  const longitudeScale = Math.cos(((south + north) / 2) * Math.PI / 180);
  const spanX = (east - west) * longitudeScale;
  const spanY = north - south;
  if (Math.max(spanX, spanY) <= 0) return [];
  const scale = Math.min((width - PADDING * 2) / (spanX || Number.MIN_VALUE), (HEIGHT - PADDING * 2) / (spanY || Number.MIN_VALUE));
  const centerX = (west + east) / 2;
  const centerY = (south + north) / 2;
  return lines.map(({ routeId, color, points }) => {
    const segments: string[] = [];
    let lastX = 0;
    let lastY = 0;
    const lastIndex = points.length - 1;
    for (let index = 0; index <= lastIndex; index += 1) {
      const [lng, lat] = points[index];
      const x = (lng - centerX) * longitudeScale * scale + width / 2;
      const y = (centerY - lat) * scale + HEIGHT / 2;
      if (index === 0) {
        segments.push(`M${fmtCoord(x)},${fmtCoord(y)}`);
        lastX = x;
        lastY = y;
        continue;
      }
      const dx = x - lastX;
      const dy = y - lastY;
      if (index === lastIndex || dx * dx + dy * dy >= MIN_STEP_SQ) {
        segments.push(`L${fmtCoord(x)},${fmtCoord(y)}`);
        lastX = x;
        lastY = y;
      }
    }
    return { routeId, color, path: segments.join(" ") };
  });
}

export default function TransitNetworkPreview({ shapes, compact = false }: { shapes: LineFC; compact?: boolean }) {
  const idPrefix = useId();
  const width = compact ? HEIGHT : WIDTH;
  const lines = buildTransitNetworkPreview(shapes, width);
  if (lines.length === 0) return null;
  return <div className="w-full">
    <svg aria-hidden="true" focusable="false" viewBox={`0 0 ${width} ${HEIGHT}`} className={compact ? "block h-full w-full" : "mx-auto block h-44 w-full max-w-xl"} data-transit-static-network={compact ? undefined : true}>
      <defs>
        {lines.map((line, index) => (
          <path
            key={`${line.routeId}:${index}`}
            id={`${idPrefix}-${index}`}
            d={line.path}
            vectorEffect={compact ? "non-scaling-stroke" : undefined}
          />
        ))}
      </defs>
      {lines.map((line, index) => <g key={`${line.routeId}:${index}`} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <use href={`#${idPrefix}-${index}`} stroke="var(--app-ink)" strokeOpacity=".12" strokeWidth={compact ? 2.5 : 5} />
        <use href={`#${idPrefix}-${index}`} stroke={line.color} strokeWidth={compact ? 1.4 : 3} />
      </g>)}
    </svg>
    {!compact && <p className="text-[11px] font-medium" style={{ color: "var(--app-ink-2)" }}>Official route diagram · not live</p>}
  </div>;
}
