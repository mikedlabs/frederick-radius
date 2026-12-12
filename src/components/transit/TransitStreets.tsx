"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import { Map as StreetMap } from "maplibre-gl";
import { FREDERICK_BROWSE_MAX_BOUNDS } from "@/components/map/constants";
import { installFrederickMapLibreGlobals } from "@/components/map/useFrederickFlavorStyle";
import { getAppearance, subscribeAppearance } from "@/lib/appearance";
import { buildFrederickFlavorStyle } from "@/lib/map/frederickFlavorStyle";
import { MAX_ZOOM, MIN_ZOOM, type Camera } from "./explorerModel";

type Props = {
  camera: Camera;
  onMove: (camera: Camera) => void;
  onUnavailable: () => void;
};

/** This is only a street underlay. The official lines and the whole route
 * browser remain usable if local tiles, the worker or WebGL are unavailable. */
export default function TransitStreets({ camera, onMove, onUnavailable }: Props) {
  const dark = useSyncExternalStore(subscribeAppearance, getAppearance, () => "dark") === "dark";
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<StreetMap | null>(null);
  const view = useRef(camera);
  const applying = useRef(false);
  const moved = useEffectEvent(onMove);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const origin = window.location.origin;
    const initial = view.current;
    let map: StreetMap;
    try {
      installFrederickMapLibreGlobals(origin);
      map = new StreetMap({
        container: node,
        style: buildFrederickFlavorStyle(origin, { pois: false, dark }),
        center: [initial.lng, initial.lat], zoom: initial.zoom,
        minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM,
        attributionControl: false,
        dragRotate: false, touchPitch: false, pitchWithRotate: false, maxPitch: 0,
        cooperativeGestures: true,
      });
    } catch {
      onUnavailable();
      return;
    }
    instance.current = map;
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.getCanvas().setAttribute("aria-label", "Frederick County streets. Use the arrow keys to pan.");
    const resize = new ResizeObserver(() => {
      applying.current = true;
      try { map.resize(); } finally { applying.current = false; }
    });
    resize.observe(node);
    // loaded() also turns false when new tiles are pending after a pan.
    let initialLoadComplete = false;
    const watchdog = window.setTimeout(() => {
      if (!initialLoadComplete) onUnavailable();
    }, 18_000);
    map.on("load", () => {
      initialLoadComplete = true;
      window.clearTimeout(watchdog);
    });
    map.on("webglcontextlost", onUnavailable);
    map.on("error", (event) => {
      if (!initialLoadComplete && "sourceId" in event && event.sourceId) onUnavailable();
    });
    map.on("move", () => {
      if (applying.current) return;
      const { lat, lng } = map.getCenter();
      // Constrain the center only. Constraining the whole viewport would
      // silently override the requested zoom on wide and short devices.
      const [[west, south], [east, north]] = FREDERICK_BROWSE_MAX_BOUNDS;
      moved({ lat: Math.max(south, Math.min(north, lat)), lng: Math.max(west, Math.min(east, lng)), zoom: map.getZoom() });
    });
    return () => {
      window.clearTimeout(watchdog);
      resize.disconnect();
      instance.current = null;
      map.remove();
    };
  }, [dark, onUnavailable]);

  useEffect(() => {
    view.current = camera;
    const map = instance.current;
    if (!map) return;
    const { lat, lng, zoom } = camera;
    const current = map.getCenter();
    if (Math.abs(current.lat - lat) < 1e-8 && Math.abs(current.lng - lng) < 1e-8
        && Math.abs(map.getZoom() - zoom) < 1e-7) return;
    applying.current = true;
    try {
      map.jumpTo({ center: [lng, lat], zoom });
    } finally {
      applying.current = false;
    }
  }, [camera]);
  return <div ref={host} style={{ position: "absolute", inset: 0 }} />;
}
