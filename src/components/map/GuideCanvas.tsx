"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import { LngLatBounds, Map as StreetMap, NavigationControl } from "maplibre-gl";
import type { FeatureCollection, Geometry, Position } from "geojson";
import { getAppearance, subscribeAppearance } from "@/lib/appearance";
import { BRAND } from "@/lib/brand";
import { FREDERICK_FLAVOR } from "@/lib/map/frederickBasemapFlavor";
import { buildFrederickFlavorStyle } from "@/lib/map/frederickFlavorStyle";
import { FREDERICK_BROWSE_MIN_ZOOM, FREDERICK_COUNTY_BOUNDS, FREDERICK_MAX_ZOOM } from "./constants";
import { installFrederickMapLibreGlobals } from "./useFrederickFlavorStyle";

type Props = {
  data: FeatureCollection;
  selected: number | null;
  onPick: (index: number) => void;
  onUnavailable: () => void;
  anchor?: [number, number];
};

function* paths(shape: Geometry): Generator<Position[]> {
  switch (shape.type) {
    case "Point": yield [shape.coordinates]; break;
    case "MultiPoint": for (const point of shape.coordinates) yield [point]; break;
    case "LineString": yield shape.coordinates; break;
    case "Polygon":
    case "MultiLineString": yield* shape.coordinates; break;
    case "MultiPolygon": for (const rings of shape.coordinates) yield* rings; break;
    case "GeometryCollection": for (const part of shape.geometries) yield* paths(part);
  }
}

function extent(features: FeatureCollection["features"]) {
  const bounds = new LngLatBounds();
  for (const feature of features) {
    for (const path of paths(feature.geometry)) {
      for (const [lng, lat] of path) bounds.extend([lng, lat]);
    }
  }
  return bounds;
}

type Pixel = { x: number; y: number };

/** Resolve a phone tap against the rendered geometry, including the middle
 * of a segment. A tile's draw order is not a measure of proximity. */
function closest(map: StreetMap, point: Pixel): number | undefined {
  const { x, y } = point;
  const radius = 22;
  const area = map.queryRenderedFeatures([x, y], { layers: ["guide-area"] })[0];
  if (area) return area.properties.guideIndex;
  const hits = map.queryRenderedFeatures([[x - radius, y - radius], [x + radius, y + radius]], {
    layers: ["guide-line", "guide-point"],
  });
  let best = radius;
  let found: number | undefined;
  for (const hit of hits) {
    for (const path of paths(hit.geometry)) {
      let previous: Pixel | undefined;
      for (const [lng, lat] of path) {
        const end = map.project([lng, lat]);
        const start = previous ?? end;
        const dx = end.x - start.x, dy = end.y - start.y;
        const length2 = dx * dx + dy * dy;
        const t = length2 ? Math.max(0, Math.min(1, ((x - start.x) * dx + (y - start.y) * dy) / length2)) : 0;
        const distance = Math.hypot(x - start.x - t * dx, y - start.y - t * dy);
        if (distance <= best) {
          best = distance;
          found = hit.properties.guideIndex;
        }
        previous = end;
      }
    }
  }
  return found;
}

function shapeFilter(shape: "area" | "line" | "point", index?: number): NonNullable<Parameters<StreetMap["setFilter"]>[1]> {
  const geometry = shape === "area" ? "Polygon" : "Point";
  const operator = shape === "line" ? "!=" : "==";
  return index === undefined ? [operator, ["geometry-type"], geometry]
    : ["all", [operator, ["geometry-type"], geometry], ["==", ["get", "guideIndex"], index]];
}

function localStyle(origin: string, dark: boolean, data: FeatureCollection, anchor?: [number, number]) {
  const style = buildFrederickFlavorStyle(origin, { pois: false, dark });
  const palette = BRAND.colors;
  const base = dark ? FREDERICK_FLAVOR.water : palette.creek;
  const signal = dark ? palette.darkLink : palette.signalVermilionPress;
  const stroke = dark ? palette.darkCanvas : palette.daylightSurface;
  style.sources.guide = { type: "geojson", data };
  for (const active of [false, true]) {
    const prefix = active ? "focus" : "guide";
    const color = active ? signal : base;
    const index = active ? -1 : undefined;
    style.layers.push(
      { id: `${prefix}-area`, source: "guide", type: "fill",
        filter: shapeFilter("area", index),
        paint: { "fill-color": color, "fill-opacity": active ? 0.42 : 0.2 } },
      { id: `${prefix}-line`, source: "guide", type: "line",
        filter: shapeFilter("line", index),
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": color, "line-width": active ? 5 : 2.5 } },
      { id: `${prefix}-point`, source: "guide", type: "circle",
        filter: shapeFilter("point", index),
        paint: { "circle-color": color, "circle-radius": active ? 10 : 6,
          "circle-stroke-color": stroke, "circle-stroke-width": 2 } },
    );
  }
  if (anchor) {
    style.sources.station = { type: "geojson", data: { type: "Point", coordinates: anchor } };
    style.layers.push({ id: "station", type: "circle", source: "station",
      paint: { "circle-radius": 8, "circle-color": palette.instrumentAmber,
        "circle-stroke-color": stroke, "circle-stroke-width": 3 } });
  }
  return style;
}

export default function GuideCanvas({ data, selected, onPick, onUnavailable, anchor }: Props) {
  const dark = useSyncExternalStore(subscribeAppearance, getAppearance, () => "dark") === "dark";
  const host = useRef<HTMLDivElement>(null);
  const focus = useRef<((index: number | null) => void) | null>(null);
  const current = useEffectEvent(() => selected);
  const pick = useEffectEvent(onPick);
  const unavailable = useEffectEvent(onUnavailable);
  const [lng, lat] = anchor ?? [];

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const origin = window.location.origin;
    const station: [number, number] | undefined = lng === undefined || lat === undefined ? undefined : [lng, lat];
    const all = extent(data.features);
    if (station) all.extend(station);
    const whole = all.isEmpty() ? new LngLatBounds(FREDERICK_COUNTY_BOUNDS) : all;
    const padding = { top: 30, bottom: 54, left: 26, right: 64 };
    let map: StreetMap;
    try {
      installFrederickMapLibreGlobals(origin);
      map = new StreetMap({
        container: node, style: localStyle(origin, dark, data, station),
        bounds: whole, fitBoundsOptions: { padding, maxZoom: 16 },
        minZoom: FREDERICK_BROWSE_MIN_ZOOM, maxZoom: FREDERICK_MAX_ZOOM,
        attributionControl: false, cooperativeGestures: true,
        dragRotate: false, touchPitch: false, pitchWithRotate: false, maxPitch: 0,
      });
    } catch {
      unavailable();
      return;
    }
    map.addControl(new NavigationControl({ showCompass: false }), "top-right");
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.getCanvas().setAttribute("aria-label", "Frederick County map. Use arrow keys to pan or choose a record from the list.");
    let disposed = false;
    let ready = false;
    const failed = () => { if (!disposed) unavailable(); };
    const watchdog = window.setTimeout(failed, 18_000);
    const frame = (index: number | null, animate: boolean) => {
      const feature = index === null ? null : data.features[index];
      const target = feature ? extent([feature]) : whole;
      if (target.isEmpty() || !node.clientWidth || !node.clientHeight) return;
      map.fitBounds(target, { padding, maxZoom: feature ? 17 : 16, linear: true,
        duration: animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 320 : 0 });
    };
    const select = (index: number | null) => {
      for (const kind of ["area", "line", "point"] as const) {
        map.setFilter(`focus-${kind}`, shapeFilter(kind, index ?? -1));
      }
      frame(index, ready);
    };
    map.on("load", () => {
      window.clearTimeout(watchdog);
      if (current() !== null) select(current());
      ready = true;
      focus.current = select;
    });
    map.on("click", ({ point }) => {
      if (!ready) return;
      const index = closest(map, point);
      if (index !== undefined && Number.isInteger(index) && data.features[index]) pick(index);
    });
    map.on("webglcontextlost", failed);
    map.on("error", event => { if ("sourceId" in event && event.sourceId && !ready) failed(); });
    const observer = new ResizeObserver(() => {
      if (disposed) return;
      map.resize();
      frame(current(), false);
    });
    observer.observe(node);
    return () => {
      disposed = true;
      focus.current = null;
      window.clearTimeout(watchdog);
      observer.disconnect();
      map.remove();
    };
  }, [dark, data, lng, lat]);

  useEffect(() => { focus.current?.(selected); }, [selected]);
  return <div ref={host} style={{ position: "absolute", inset: 0 }} />;
}
