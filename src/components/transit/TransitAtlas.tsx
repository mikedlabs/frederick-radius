"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { BusFront, Crosshair, Minus, Plus, Scan } from "lucide-react";
import { readableTextOn } from "@/lib/color/readableText";
import { requestTransitStopFocus } from "@/lib/transit-focus";
import { pointAtArc } from "./routeGeometry";
import {
  fitView, labelLayout, LINE_BY_ID, LINES, MAX_ZOOM, MIN_ZOOM, shiftView, viewTransform,
  type Camera, type ExplorerLine, type Frame, type Pixel,
} from "./explorerModel";
import type { LiveVehicle } from "./useLiveVehicles";
import styles from "./TransitExplorer.module.css";

const INITIAL_FRAME: Frame = { width: 760, height: 480 };
const Streets = dynamic(() => import("./TransitStreets"), { ssr: false });

export function lineInk(line: ExplorerLine): CSSProperties {
  return { "--line": line.color, "--line-ink": readableTextOn(line.color) } as CSSProperties;
}

type Props = {
  line?: ExplorerLine;
  patternIndex: number;
  preview: number | null;
  vehicles: LiveVehicle[];
  following?: LiveVehicle;
  wholeCounty: boolean;
  reset: number;
  onChoose: (line: ExplorerLine, vehicleId?: string) => void;
  onRelease: () => void;
};

const Lines = memo(function Lines({ line, patternIndex }: Pick<Props, "line" | "patternIndex">) {
  const visible = line ? [line] : [...LINES].sort((a, b) =>
    Number(b.name.includes("Shuttle")) - Number(a.name.includes("Shuttle")));
  return <>{visible.map((item) => {
    const patterns = item.patterns;
    const selected = patterns[patternIndex];
    return <g key={item.id} className={!line && item.name.includes("Shuttle") ? styles.shuttle : undefined} style={lineInk(item)} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {line && patterns.map((pattern) => pattern !== selected &&
        <path key={pattern.id} d={pattern.path} className={styles.returnPath}
          vectorEffect="non-scaling-stroke" />)}
      {(line ? [selected] : patterns).map((pattern) => <g key={pattern.id}>
        <path d={pattern.path} vectorEffect="non-scaling-stroke" className={styles.casing} />
        <path d={pattern.path} vectorEffect="non-scaling-stroke" className={styles.linePath} />
      </g>)}
    </g>;
  })}</>;
});

function position({ x, y }: Pixel) {
  return { left: x, top: y };
}

function conflicts(p: Pixel, others: Pixel[], gap = 60) {
  return others.some((other) => Math.abs(other.x - p.x) < gap && Math.abs(other.y - p.y) < 44);
}

function visible(p: Pixel, frame: Frame) {
  return p.x > 30 && p.x < frame.width - 30 && p.y > 22 && p.y < frame.height - 36
    && !(p.x > frame.width - 86 && p.y > frame.height - 192);
}

export default function TransitAtlas({
  line, patternIndex, preview, vehicles, following, wholeCounty, onChoose, onRelease, reset,
}: Props) {
  const canvas = useRef<HTMLDivElement>(null);
  const [measured, setFrame] = useState<Frame | null>(null);
  const frame = measured ?? INITIAL_FRAME;
  const [moved, setMoved] = useState<{ camera: Camera; reset: number } | null>(null);
  const manual = moved?.reset === reset ? moved.camera : null;
  const [diagram, setDiagram] = useState(false);
  const onUnavailable = useCallback(() => setDiagram(true), []);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observe = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setFrame({ width, height });
    });
    observe.observe(element);
    return () => observe.disconnect();
  }, []);
  const fitted = useMemo(() => fitView(frame, line, wholeCounty), [frame, line, wholeCounty]);
  const camera = following
    ? { lng: following.lng, lat: following.lat, zoom: Math.max(13.6, manual?.zoom ?? fitted.zoom) }
    : manual ?? fitted;
  const { pixel, dx, dy, scale } = viewTransform(frame, camera);
  const pattern = line?.patterns[patternIndex];
  const trace = pattern && preview != null
    ? pixel(pointAtArc(pattern.shape, pattern.shape.total * preview / 100)) : null;
  const onMove = useCallback((next: Camera) => {
    setMoved({ camera: next, reset });
    onRelease();
  }, [onRelease, reset]);

  // Keep every fix exact. Drivers at the same curb remain individually
  // available in the route's bus picker rather than overlapping hit targets.
  const placed: Pixel[] = [];
  const fixes = (following ? [following, ...vehicles.filter((v) => v !== following)] : vehicles)
    .flatMap((bus) => {
      const route = LINE_BY_ID.get(bus.routeId ?? "");
      const point = pixel(bus);
      if (!route || !visible(point, frame) || conflicts(point, placed)) return [];
      placed.push(point);
      return [{ bus, point, route }];
    });
  const labels = !measured || line ? [] : labelLayout(frame, camera, placed).filter(({ line: item }) => !fixes.some(({ route }) => route.id === item.id));
  const stops = line?.stops.flatMap((stop) => {
    const point = pixel(stop);
    if (!visible(point, frame) || conflicts(point, placed, 52)) return [];
    placed.push(point);
    const nearby = camera.zoom < MAX_ZOOM && line.stops.some((other) =>
      other.id !== stop.id && conflicts(pixel(other), [point], 23) && Math.abs(pixel(other).y - point.y) < 23);
    return [{ point, stop, nearby }];
  });
  return <div className={styles.atlas} data-city={!line && !wholeCounty} data-transit-atlas={diagram ? "diagram" : "county"} ref={canvas}
    role="group" aria-label="Frederick County bus routes"
    onKeyDown={(event) => {
      if (!diagram) return;
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!arrow) return;
      event.preventDefault();
      onMove(shiftView(camera, arrow[0] * 60, arrow[1] * 60));
    }}>
    {!diagram && <Streets camera={camera} onMove={onMove} onUnavailable={onUnavailable} />}
    <svg className={styles.overlay} aria-hidden="true" width="100%" height="100%" focusable="false"
      viewBox={`0 0 ${frame.width} ${frame.height}`} preserveAspectRatio="xMidYMid slice">
      <g transform={`translate(${dx} ${dy}) scale(${scale})`}>
        <Lines line={line} patternIndex={patternIndex} />
      </g>
      {line?.stops.map((stop) => {
        const { x, y } = pixel(stop);
        return <circle key={stop.id} cx={x} cy={y} r={camera.zoom > 13 ? 4.1 : 3.2}
          className={styles.stopDot} />;
      })}
    </svg>
    {stops?.map(({ point, stop, nearby }) => <button key={stop.id} type="button" className={styles.stopHit}
      style={position(point)} aria-label={nearby ? `Zoom in near ${stop.name}` : `See arrivals at ${stop.name}`} title={stop.name}
      onClick={() => nearby
        ? onMove({ lat: stop.lat, lng: stop.lng, zoom: Math.min(MAX_ZOOM, camera.zoom + 2) })
        : requestTransitStopFocus({ stopId: stop.id, selectForRider: true })} />)}
    {labels.map(({ point, line: item }) =>
      <button key={item.id} type="button" className={styles.label} style={{ ...position(point), ...lineInk(item) }}
        aria-label={`Show stops on ${item.name}`} onClick={() => onChoose(item)}>
        <span>{item.short}</span>
      </button>)}
    {fixes.map(({ point, route, bus }) =>
      <button key={bus.vehicleId} type="button" className={styles.vehicle} style={{ ...position(point), ...lineInk(route) }}
        aria-label={`Follow ${route.name} bus ${bus.vehicleId}`} aria-pressed={following === bus}
        onClick={() => following === bus ? onRelease() : onChoose(route, bus.vehicleId)}>
        <span><BusFront size={14} strokeWidth={2.4} aria-hidden />{route.short}</span>
      </button>)}
    {trace && <span data-route-trace="" className={styles.trace} style={position(trace)} aria-hidden>
      <Crosshair size={20} />
    </span>}
    <div className={styles.controls}>
      <button type="button" aria-label="Fit routes" title="Fit routes"
        onClick={() => { onRelease(); setMoved(null); }}><Scan size={19} aria-hidden /></button>
      <button type="button" aria-label="Zoom in" disabled={camera.zoom >= MAX_ZOOM}
        onClick={() => onMove({ ...camera, zoom: Math.min(MAX_ZOOM, camera.zoom + 1) })}><Plus size={19} aria-hidden /></button>
      <button type="button" aria-label="Zoom out" disabled={camera.zoom <= MIN_ZOOM}
        onClick={() => onMove({ ...camera, zoom: Math.max(MIN_ZOOM, camera.zoom - 1) })}><Minus size={19} aria-hidden /></button>
    </div>
    {diagram ? <span className={styles.credit}>TransIT route diagram · Streets unavailable</span> :
      <a className={styles.credit} href="https://www.openstreetmap.org/copyright" target="_blank"
        rel="noopener noreferrer">Protomaps · © OpenStreetMap</a>}
  </div>;
}
