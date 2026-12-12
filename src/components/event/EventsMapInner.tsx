"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import MapGL, { AttributionControl, Marker, NavigationControl, type MapRef } from "react-map-gl/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { installFrederickMapLibreGlobals } from "@/components/map/useFrederickFlavorStyle";
import { getAppearance, subscribeAppearance } from "@/lib/appearance";
import { FREDERICK_CENTER, isValidCoord } from "@/lib/geo";
import { buildFrederickFlavorStyle } from "@/lib/map/frederickFlavorStyle";
import { groupCamera, layoutEventPins, MAX_EVENT_ZOOM, type PinGroup, type EventLocation } from "./eventPinLayout";
import styles from "./EventsMap.module.css";

export type EventPin = {
  id: string;
  ordinal: number;
  slug: string;
  title: string;
  geom: { lat: number; lng: number };
  category: string;
  venue_name?: string;
};

export type EventsMapProps = {
  events: EventPin[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

function groupPins(events: EventPin[]): EventLocation[] {
  const locations = new Map<string, EventLocation>();
  for (const event of events) {
    if (!isValidCoord(event.geom)) continue;
    const key = `${event.geom.lng},${event.geom.lat}`;
    const location = locations.get(key);
    if (location) location.pins.push(event);
    else locations.set(key, { key, pins: [event] });
  }
  return [...locations.values()];
}

function LocationMarker({ group, selectedId, onSelect, expand }: {
  group: PinGroup;
  selectedId: string | null;
  onSelect: (id: string) => void;
  expand: ((group: PinGroup) => void) | null;
}) {
  const clustered = group.locations.length > 1;
  const canZoom = clustered && expand !== null;
  // Extremely close doors can still share a target at the maximum zoom.
  // In that case cycle all their performances in the order of the agenda.
  const pins = clustered && !canZoom
    ? group.locations.flatMap(item => item.pins).sort((a, b) => a.ordinal - b.ordinal)
    : group.anchor.pins;
  const activeIndex = pins.findIndex(pin => pin.id === selectedId);
  const shown = pins[Math.max(activeIndex, 0)];
  const next = pins[(activeIndex + 1) % pins.length];
  const title = `Event ${shown.ordinal}: ${shown.title}`;
  const label = canZoom
    ? `Zoom in on ${group.count} events at ${group.locations.length} locations.${activeIndex >= 0 ? " Selected: " + shown.title : ""}`
    : pins.length === 1 ? title
      : `${title}. ${pins.length} events ${clustered ? "nearby" : "here"}. Select event ${next.ordinal}: ${next.title}.`;
  return (
    <Marker longitude={shown.geom.lng} latitude={shown.geom.lat} anchor="center"
      style={{ zIndex: activeIndex >= 0 ? 2 : 1 }}>
      <button type="button" className={styles.pin} aria-label={label} aria-pressed={activeIndex >= 0}
        data-event-map-marker={shown.id} data-event-map-cluster={canZoom ? group.locations.length : undefined}
        onClick={() => canZoom ? expand(group) : onSelect(next.id)}>
        {canZoom ? (
          <span className={styles.cluster} aria-hidden="true">{group.count}<span>+</span></span>
        ) : (
          <>
            <span className={styles.number} aria-hidden="true">{shown.ordinal}</span>
            {pins.length > 1 && <span className={styles.count} aria-hidden="true">×{pins.length}</span>}
          </>
        )}
      </button>
    </Marker>
  );
}

const INITIAL_VIEW = { longitude: FREDERICK_CENTER.lng, latitude: FREDERICK_CENTER.lat, zoom: 10 };
const MAP_SIZE = { width: "100%", height: "100%" };
const LOAD_DEADLINE_MS = 15_000;

function Canvas({ locations, selectedId, onSelect, onFailure }: Pick<EventsMapProps, "selectedId" | "onSelect"> & {
  locations: EventLocation[];
  onFailure: () => void;
}) {
  const mapRef = useRef<MapRef>(null);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(INITIAL_VIEW.zoom);
  const [bearing, setBearing] = useState(0);
  const groups = useMemo(() => layoutEventPins(locations, zoom, selectedId, bearing),
    [locations, zoom, selectedId, bearing]);
  const expand = (group: PinGroup) => {
    const map = mapRef.current;
    if (!map) return;
    const { clientWidth, clientHeight } = map.getCanvas();
    // Give the top-right zoom buttons and bottom attribution room even
    // when the group fills a shallow phone. The offset is not persistent.
    map.easeTo({ ...groupCamera(group, zoom, clientWidth, clientHeight), duration: 0, offset: [-26, -26] });
  };
  const appearance = useSyncExternalStore(subscribeAppearance, getAppearance, () => "dark");
  const style = useMemo(() => {
    const origin = window.location.origin;
    installFrederickMapLibreGlobals(origin);
    return buildFrederickFlavorStyle(origin, { dark: appearance === "dark" });
  }, [appearance]);
  const points = locations.map(location => location.pins[0].geom);
  const west = Math.min(...points.map(p => p.lng)), east = Math.max(...points.map(p => p.lng));
  const south = Math.min(...points.map(p => p.lat)), north = Math.max(...points.map(p => p.lat));

  // Only a changed extent or container size reframes the map. Selecting a
  // different performance at the same venue leaves a visitor's camera alone.
  const fitLocations = useCallback(() => {
    const map = mapRef.current;
    if (!map || !Number.isFinite(west)) return;
    map.fitBounds([[west, south], [east, north]], {
      maxZoom: 14.5, padding: { left: 39, top: 39, right: 91, bottom: 91 }, duration: 0,
    });
  }, [west, east, south, north]);

  useEffect(() => {
    if (!ready) {
      const timeout = window.setTimeout(onFailure, LOAD_DEADLINE_MS);
      return () => window.clearTimeout(timeout);
    }
    const canvas = mapRef.current?.getCanvas();
    canvas?.addEventListener("webglcontextlost", onFailure);
    return () => canvas?.removeEventListener("webglcontextlost", onFailure);
  }, [ready, onFailure]);

  useEffect(() => { if (ready) fitLocations(); }, [ready, fitLocations]);

  const active = locations.find(location => location.pins.some(pin => pin.id === selectedId))?.pins[0].geom;
  const longitude = active?.lng, latitude = active?.lat;
  const revealSelection = useCallback(() => {
    const map = mapRef.current;
    if (!map || longitude === undefined || latitude === undefined) return;
    const point = map.project([longitude, latitude]);
    const canvas = map.getCanvas();
    const { clientWidth: width, clientHeight: height } = canvas;
    const frame = canvas.getBoundingClientRect();
    const controls = canvas.closest(".maplibregl-map")?.querySelectorAll(".maplibregl-ctrl-group, .maplibregl-ctrl-attrib");
    const obscuredByControls = controls && Array.from(controls).some(control => {
      const rect = control.getBoundingClientRect();
      const x = frame.left + point.x, y = frame.top + point.y;
      return x + 27 > rect.left && x - 27 < rect.right && y + 25 > rect.top && y - 25 < rect.bottom;
    });
    if (point.x < 28 || point.y < 28 || point.x > width - 28 || point.y > height - 28 || obscuredByControls) {
      map.jumpTo({ center: [longitude, latitude] });
    }
  }, [longitude, latitude]);

  useEffect(() => { if (ready) revealSelection(); }, [ready, revealSelection, selectedId, fitLocations]);

  return (
    <MapGL ref={mapRef} initialViewState={INITIAL_VIEW} mapStyle={style} style={MAP_SIZE}
      attributionControl={false} dragRotate={false} touchPitch={false} renderWorldCopies={false}
      maxZoom={MAX_EVENT_ZOOM} maxPitch={0}
      onZoom={event => setZoom(event.viewState.zoom)}
      onRotate={event => setBearing(event.viewState.bearing)}
      onLoad={() => setReady(true)}
      onResize={() => {
        if (ready) { fitLocations(); revealSelection(); }
      }}
      onError={event => {
        // Late individual glyph and tile failures can recover inside the map.
        if (!ready || /webgl|context lost|style.*(?:failed|error)/i.test(event.error.message)) onFailure();
      }}>
      <AttributionControl compact position="bottom-right" />
      <NavigationControl position="top-right" showCompass={false} />
      {ready && groups.map(group => (
        <LocationMarker key={group.anchor.key} group={group} selectedId={selectedId}
          onSelect={onSelect} expand={zoom >= MAX_EVENT_ZOOM - .001 ? null : expand} />
      ))}
    </MapGL>
  );
}

export default function EventsMapInner({ events, selectedId, onSelect }: EventsMapProps) {
  const locations = useMemo(() => groupPins(events), [events]);
  const [failed, setFailed] = useState(false);
  const onFailure = useCallback(() => setFailed(true), []);
  if (!locations.length) return <div className={styles.message} role="status">No events in this view have a confirmed map location.</div>;
  if (failed) return (
    <div className={styles.message} role="status">
      <p>The map couldn’t load. You can still choose an event from the list.</p>
      <button type="button" className={styles.retry} onClick={() => setFailed(false)}>Retry map</button>
    </div>
  );
  return <Canvas locations={locations} selectedId={selectedId} onSelect={onSelect} onFailure={onFailure} />;
}
