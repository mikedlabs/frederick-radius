import { Protocol } from "pmtiles";
import type { FeatureCollection, Geometry } from "geojson";

type SpatialProviderKind = "mapbox" | "maplibre-pmtiles";
type SpatialAppearance = "dark" | "light";

export interface ViewportPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface FlyToCommand {
  center: [number, number];
  zoom?: number;
  minZoom?: number;
  pitch?: number;
  bearing?: number;
  duration?: number;
  essential?: boolean;
}

interface FitBoundsCommand {
  bounds: [[number, number], [number, number]] | [number, number, number, number];
  maxZoom?: number;
  duration?: number;
  extraPadding?: Partial<ViewportPadding>;
}

interface GeoJSONLayerSpec {
  id: string;
  type: "circle" | "symbol" | "fill" | "line" | "heatmap";
  filter?: unknown[];
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
  minzoom?: number;
  maxzoom?: number;
  beforeId?: string;
}

export interface SyncGeoJSONLayerOptions {
  sourceId: string;
  data: FeatureCollection<Geometry>;
  cluster?: boolean;
  clusterRadius?: number;
  clusterMaxZoom?: number;
  promoteId?: string;
  layers: ReadonlyArray<GeoJSONLayerSpec>;
}

/**
 * Minimal structural contract satisfied by both `mapboxgl.Map` and `maplibregl.Map`.
 * UI components talk strictly to `MapAdapter` rather than importing vendor SDKs.
 */
export interface UnderlyingGLMap {
  flyTo: (options: Record<string, unknown>) => unknown;
  easeTo: (options: Record<string, unknown>) => unknown;
  fitBounds: (
    bounds: [[number, number], [number, number]],
    options?: Record<string, unknown>,
  ) => unknown;
  setPadding?: (padding: ViewportPadding) => unknown;
  getZoom: () => number;
  getCenter: () => { lng: number; lat: number };
  isStyleLoaded?: () => boolean;
  getStyle?: () => { layers?: Array<{ id: string; type: string; "source-layer"?: string }> } | undefined;
  getSource: (id: string) => { setData?: (data: FeatureCollection<Geometry>) => void } | undefined;
  addSource: (id: string, source: Record<string, unknown>) => unknown;
  getLayer: (id: string) => unknown | undefined;
  addLayer: (layer: Record<string, unknown>, beforeId?: string) => unknown;
  setLayoutProperty?: (layerId: string, name: string, value: unknown) => unknown;
  setPaintProperty?: (layerId: string, name: string, value: unknown) => unknown;
  setFog?: (fog: Record<string, unknown> | null) => unknown;
}

const DEFAULT_PADDING: ViewportPadding = {
  top: 64,
  right: 16,
  bottom: 136,
  left: 16,
};

/** Commercial POI & highway-shield layer patterns stripped for editorial map clarity. */
const DECLUTTER_LAYER_PATTERNS: ReadonlyArray<RegExp> = [
  /^poi[-_]/i,
  /poi-label/i,
  /road[-_]number[-_]shield/i,
  /highway[-_]shield/i,
  /commercial/i,
  /golf/i,
];

let pmtilesProtocolRegistered = false;

/**
 * Register the sovereign Protomaps (`pmtiles://`) protocol once for MapLibre GL JS
 * fallback or zero-egress self-hosted vector tiles.
 */
export function ensurePMTilesProtocol(
  addProtocol?: (scheme: string, loadFn: Protocol["tile"]) => void,
): Protocol {
  const protocol = new Protocol();
  if (addProtocol && !pmtilesProtocolRegistered) {
    addProtocol("pmtiles", protocol.tile);
    pmtilesProtocolRegistered = true;
  }
  return protocol;
}

export const SPATIAL_THEME_PALETTES = {
  dark: {
    background: "#090A0C",
    land: "#090A0C",
    park: "#0D1411",
    water: "#05070A",
    roadMajor: "#1C2028",
    roadMinor: "#13161C",
    boundary: "rgba(255, 255, 255, 0.14)",
    labelPrimary: "#EAEAE6",
    labelHalo: "#090A0C",
    signalAccent: "#FF4F17",
    amberAccent: "#F59E0B",
  },
  light: {
    background: "#F6F5F1",
    land: "#F6F5F1",
    park: "#E6ECE4",
    water: "#D9E4EC",
    roadMajor: "#FFFFFF",
    roadMinor: "#EAE6DD",
    boundary: "rgba(17, 17, 17, 0.16)",
    labelPrimary: "#111111",
    labelHalo: "#F6F5F1",
    signalAccent: "#FF4F17",
    amberAccent: "#D97706",
  },
} as const;

export function normalizeBoundsTuple(
  bounds: [[number, number], [number, number]] | [number, number, number, number],
): [[number, number], [number, number]] {
  if (Array.isArray(bounds[0])) {
    return bounds as [[number, number], [number, number]];
  }
  const [west, south, east, north] = bounds as [number, number, number, number];
  return [
    [west, south],
    [east, north],
  ];
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export class MapAdapter {
  private map: UnderlyingGLMap | null = null;
  private padding: ViewportPadding = { ...DEFAULT_PADDING };
  public readonly provider: SpatialProviderKind;

  constructor(map: UnderlyingGLMap | null = null, provider: SpatialProviderKind = "mapbox") {
    this.map = map;
    this.provider = provider;
  }

  attach(map: UnderlyingGLMap | null): void {
    this.map = map;
    if (map) {
      this.applyPaddingToMap(false);
    }
  }

  isAttached(): boolean {
    return this.map !== null;
  }

  getViewportPadding(): ViewportPadding {
    return { ...this.padding };
  }

  /**
   * Synchronize camera padding with the live mobile sheet snap height or
   * desktop 420px Command Deck width so pins never land behind UI chrome.
   */
  setViewportPadding(next: Partial<ViewportPadding>, animate = false): ViewportPadding {
    const merged: ViewportPadding = {
      top: Math.max(0, Math.round(next.top ?? this.padding.top)),
      right: Math.max(0, Math.round(next.right ?? this.padding.right)),
      bottom: Math.max(0, Math.round(next.bottom ?? this.padding.bottom)),
      left: Math.max(0, Math.round(next.left ?? this.padding.left)),
    };
    const unchanged =
      merged.top === this.padding.top &&
      merged.right === this.padding.right &&
      merged.bottom === this.padding.bottom &&
      merged.left === this.padding.left;
    this.padding = merged;
    if (!unchanged) {
      this.applyPaddingToMap(animate);
    }
    return this.getViewportPadding();
  }

  private applyPaddingToMap(animate: boolean): void {
    if (!this.map) return;
    if (!animate && typeof this.map.setPadding === "function") {
      try {
        this.map.setPadding({ ...this.padding });
        return;
      } catch {
        // Fall through to easeTo on adapters without setPadding.
      }
    }
    this.map.easeTo({
      padding: { ...this.padding },
      duration: animate && !prefersReducedMotion() ? 220 : 0,
      essential: true,
    });
  }

  /**
   * Fly camera to target coordinates while honoring active sheet/deck padding.
   */
  flyTo(command: FlyToCommand): void {
    if (!this.map) return;
    const duration = prefersReducedMotion() ? 0 : (command.duration ?? 680);
    this.map.flyTo({
      center: command.center,
      zoom: command.zoom ?? Math.max(this.map.getZoom(), command.minZoom ?? 13.5),
      pitch: command.pitch ?? 0,
      bearing: command.bearing ?? 0,
      padding: { ...this.padding },
      duration,
      curve: 1.28,
      essential: command.essential ?? true,
    });
  }

  /**
   * Fit bounding box inside the unobstructed canvas region.
   */
  fitBounds(command: FitBoundsCommand): void {
    if (!this.map) return;
    const effectivePadding: ViewportPadding = {
      top: this.padding.top + (command.extraPadding?.top ?? 16),
      right: this.padding.right + (command.extraPadding?.right ?? 16),
      bottom: this.padding.bottom + (command.extraPadding?.bottom ?? 16),
      left: this.padding.left + (command.extraPadding?.left ?? 16),
    };
    const duration = prefersReducedMotion() ? 0 : (command.duration ?? 640);
    this.map.fitBounds(normalizeBoundsTuple(command.bounds), {
      padding: effectivePadding,
      maxZoom: command.maxZoom ?? 15,
      duration,
      essential: true,
    });
  }

  /**
   * Idempotently mount or update a GPU-accelerated GeoJSON source + symbol/circle/fill/line layers.
   * Zero HTML DOM `<Marker>` nodes are created.
   */
  syncGeoJSONLayer(options: SyncGeoJSONLayerOptions): boolean {
    if (!this.map) return false;
    if (typeof this.map.isStyleLoaded === "function" && !this.map.isStyleLoaded()) {
      return false;
    }

    const existing = this.map.getSource(options.sourceId);
    if (existing && typeof existing.setData === "function") {
      existing.setData(options.data);
    } else if (!existing) {
      this.map.addSource(options.sourceId, {
        type: "geojson",
        data: options.data,
        ...(options.cluster
          ? {
              cluster: true,
              clusterRadius: options.clusterRadius ?? 42,
              clusterMaxZoom: options.clusterMaxZoom ?? 13,
            }
          : {}),
        ...(options.promoteId ? { promoteId: options.promoteId } : {}),
      });
    }

    for (const spec of options.layers) {
      if (!this.map.getLayer(spec.id)) {
        const layerDef: Record<string, unknown> = {
          id: spec.id,
          type: spec.type,
          source: options.sourceId,
        };
        if (spec.filter) layerDef.filter = spec.filter;
        if (spec.layout) layerDef.layout = spec.layout;
        if (spec.paint) layerDef.paint = spec.paint;
        if (typeof spec.minzoom === "number") layerDef.minzoom = spec.minzoom;
        if (typeof spec.maxzoom === "number") layerDef.maxzoom = spec.maxzoom;
        this.map.addLayer(layerDef, spec.beforeId);
      }
    }
    return true;
  }

  /**
   * Apply Obsidian Studio Dark or Editorial Daylight cartographic styling and
   * suppress commercial POI / highway-shield noise so civic & local venues pop.
   */
  setThemeStyle(appearance: SpatialAppearance): void {
    if (!this.map) return;
    const palette = SPATIAL_THEME_PALETTES[appearance];

    if (typeof this.map.setFog === "function") {
      try {
        this.map.setFog(
          appearance === "dark"
            ? {
                color: palette.background,
                "high-color": "#0F131A",
                "horizon-blend": 0.04,
              }
            : null,
        );
      } catch {
        // MapLibre styles without fog ignore gracefully.
      }
    }

    const style = this.map.getStyle?.();
    if (!style?.layers) return;

    for (const layer of style.layers) {
      const id = layer.id;
      const shouldHide = DECLUTTER_LAYER_PATTERNS.some((pattern) => pattern.test(id));
      if (shouldHide && !id.startsWith("fr-")) {
        try {
          this.map.setLayoutProperty?.(id, "visibility", "none");
        } catch {
          // Ignore non-layout layers.
        }
        continue;
      }

      if (layer.type === "background") {
        try {
          this.map.setPaintProperty?.(id, "background-color", palette.background);
        } catch {
          // Ignore locked background properties.
        }
      } else if (layer.type === "fill" && /water/i.test(id) && !id.startsWith("fr-")) {
        try {
          this.map.setPaintProperty?.(id, "fill-color", palette.water);
        } catch {
          // Ignore expression-locked layers.
        }
      } else if (layer.type === "fill" && /(park|landuse|green|wood)/i.test(id) && !id.startsWith("fr-")) {
        try {
          this.map.setPaintProperty?.(id, "fill-color", palette.park);
        } catch {
          // Ignore expression-locked layers.
        }
      }
    }
  }
}
