import { DARK, layers, type Flavor } from "@protomaps/basemaps";
import type * as maplibregl from "maplibre-gl";
import { FREDERICK_FLAVOR } from "@/lib/map/frederickBasemapFlavor";

/**
 * High-legibility Obsidian Studio Dark vector cartography for Frederick County.
 * Roads, creeks, parks, and town labels maintain strong visual separation so
 * streets and geography are immediately readable at every zoom level.
 */
const FREDERICK_OBSIDIAN_FLAVOR: Flavor = {
  ...DARK,
  background: "#0B0E14",
  earth: "#11151E",
  water: "#16293D",
  ocean_label: "#7EB2D6",
  park_a: "#14241C",
  park_b: "#122019",
  wood_a: "#13221A",
  wood_b: "#101D16",
  buildings: "#1A202C",
  highway: "#3B475E",
  highway_casing_early: "#222938",
  highway_casing_late: "#222938",
  major: "#2E384B",
  major_casing_early: "#1A202C",
  major_casing_late: "#1A202C",
  minor_a: "#232B3A",
  minor_b: "#1F2633",
  minor_casing: "#151A24",
  minor_service: "#1B212D",
  minor_service_casing: "#131720",
  link: "#2B3446",
  link_casing: "#181E29",
  other: "#1C222E",
  bridges_highway: "#43516B",
  bridges_major: "#333E54",
  railway: "#2F394A",
  boundaries: "#4B566B",
  city_label: "#F5F6FA",
  city_label_halo: "#0B0E14",
  state_label: "#9DA7B8",
  state_label_halo: "#0B0E14",
  subplace_label: "#CBD2DF",
  subplace_label_halo: "#0B0E14",
  roads_label_major: "#CBD2DF",
  roads_label_major_halo: "#0B0E14",
  roads_label_minor: "#99A3B5",
  roads_label_minor_halo: "#0B0E14",
};

/**
 * The Frederick Radius basemap style, fully self-hosted (task #36).
 *
 * Tiles come from the county PMTiles extract in /public/basemap — a
 * 30 MB static file covering Frederick County plus a margin, zooms
 * 0–15, cut from the same Protomaps build the bench judged. Sprites
 * and glyphs are reviewed promoted artifacts beside the tiles. No Mapbox token, no per-load billing,
 * no third-party fetch from the browser.
 *
 * Shared by the bench pane and the full-screen preview so the judged
 * style and the felt style can never drift apart.
 */
const COUNTY_TILES_PATH = "/basemap/frederick-county.pmtiles";

/**
 * MapLibre v6 boots its tile worker from `new Worker(new URL(...))`
 * relative to its own module. Turbopack does not rewrite that pattern,
 * so the worker was constructed with an EMPTY url and died silently:
 * the map painted its background, issued the one main-thread TileJSON
 * read, and never requested a tile (tile fetching lives in the worker).
 * That was the bench's invisible-flavor bug. The worker and its shared
 * chunk are vendored in /public/basemap (version-locked to the
 * maplibre-gl in package.json; re-copy both files from
 * node_modules/maplibre-gl/dist when upgrading), and every flavor
 * surface must call this before constructing a map.
 */
export function ensureMapLibreWorker(
  maplibregl: { setWorkerUrl: (url: string) => void },
  origin: string,
): void {
  maplibregl.setWorkerUrl(`${origin}/basemap/maplibre-gl-worker.mjs`);
}

/**
 * The only font stacks the app may name in a symbol layer.
 *
 * Glyphs are vendored per stack per unicode range (scripts/fetch-basemap.mjs),
 * so a `text-font` naming anything else 404s at
 * /basemap/fonts/<stack>/<range>.pbf. MapLibre does not fail loudly on that:
 * it logs a warning and falls back to rendering each codepoint with the
 * browser's local font, which produces labels that are subtly wrong in
 * weight, spacing, and vertical rhythm rather than labels that are missing.
 * The layers carried Mapbox's "DIN Pro Medium" and the implicit
 * "Open Sans Regular" default across the swap and did exactly that.
 *
 * A layer with NO text-font also lands here, since the spec's default is
 * Open Sans. Every symbol layer must set one of these two explicitly.
 */
export const MAP_LABEL_FONT_MEDIUM = ["Noto Sans Medium"];
export const MAP_LABEL_FONT_REGULAR = ["Noto Sans Regular"];

/**
 * Layers the PRODUCT surfaces drop.
 *
 * Every Frederick Radius map draws its own pins — places, events, buses,
 * trains — and those are the points of interest. A basemap POI dot for the
 * same restaurant sits underneath the app's pin and reads as a second,
 * unexplained marker; house numbers do nothing but add noise at the zooms
 * where pins cluster. The Mapbox palette pass suppressed exactly these
 * (`poi`, `transit`, `airport`, address labels) and kept place names and
 * road wayfinding, so the MapLibre flavor keeps the same contract.
 *
 * The judging bench opts back IN (`{ pois: true }`): it compares this flavor
 * against stock Mapbox light, and stripping one pane's labels would make
 * that comparison a lie.
 */
const PRODUCT_SUPPRESSED_LAYERS = new Set(["pois", "address_label"]);

export function buildFrederickFlavorStyle(
  origin: string,
  { pois = false, dark = false }: { pois?: boolean; dark?: boolean } = {},
): maplibregl.StyleSpecification {
  // Cast bridges the duplicated @maplibre/maplibre-gl-style-spec package
  // (one copy under maplibre-gl, one under @protomaps/basemaps) —
  // identical spec, nominally distinct types.
  const activeFlavor = dark ? FREDERICK_OBSIDIAN_FLAVOR : FREDERICK_FLAVOR;
  const flavorLayers = layers("protomaps", activeFlavor, {
    lang: "en",
  }) as unknown as maplibregl.LayerSpecification[];
  return {
    version: 8,
    glyphs: `${origin}/basemap/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/basemap/sprites/v4/light`,
    sources: {
      protomaps: {
        type: "vector",
        url: `pmtiles://${origin}${COUNTY_TILES_PATH}`,
        attribution:
          '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org">OpenStreetMap</a>',
      },
    },
    layers: pois
      ? flavorLayers
      : flavorLayers.filter((layer) => !PRODUCT_SUPPRESSED_LAYERS.has(layer.id)),
  };
}
