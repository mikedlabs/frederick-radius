/**
 * Map-surface types shared across the AppMap shell, the popups, and
 * (eventually) any pin / deck modules carved off the orchestration
 * file. Extracted from AppMap.tsx to keep that file readable and to
 * let downstream files import a type without pulling in the whole
 * 2,500-line component.
 *
 * Nothing here changes at runtime — these are interfaces only.
 */
import type { Place } from "@/data/places";
import type { PlaceCardData } from "@/lib/loaders/places";
import type { OsmPlace } from "@/lib/integrations/overpass";
import type { SourceConfidence } from "@/lib/provenance";

/** Minimal GeoJSON line FeatureCollection (decoupled from the feeds). */
export type MapLineFC = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: unknown;
    properties: Record<string, unknown>;
  }>;
};

export const EMPTY_LINE_FC: MapLineFC = {
  type: "FeatureCollection",
  features: [],
};

/**
 * Public WZDx work-zone geometry, reduced to the facts the map can explain.
 * The server adapter owns the provider schema; the browser never receives the
 * statewide feed or unreviewed provider fields.
 */
export type RoadWorkZoneFC = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    id?: string | number;
    geometry: unknown;
    properties: {
      id: string;
      road: string;
      title: string;
      detail?: string;
      laneImpact?: string;
      status?: string;
      /** Machine-readable lifecycle used to keep scheduled work visually and
       * semantically distinct from an impact that is current now. */
      lifecycle?: "current" | "scheduled";
      impactKind?: "closure" | "limited" | "work-zone";
      startAt?: string;
      endAt?: string;
      updatedAt?: string;
      checkedAt?: string;
      crossStreets?: string;
      sourceLabel?: string;
      sourceUrl: string;
    };
  }>;
};

export const EMPTY_ROAD_WORK_ZONE_FC: RoadWorkZoneFC = {
  type: "FeatureCollection",
  features: [],
};

/**
 * Static County flood context. These shapes mark known risk areas and physical
 * warning infrastructure; `currentStatus` is deliberately fixed so the map
 * can never turn historical context into a live flood claim.
 */
export type FloodContextFC = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    id?: string | number;
    geometry: unknown;
    properties: {
      id: string;
      kind: "mapped_high_water_area" | "warning_sign" | "past_water_rescue";
      title: string;
      creek?: string;
      currentStatus: "Not a live flooding report";
      sourceUrl: string;
    };
  }>;
};

export const EMPTY_FLOOD_CONTEXT_FC: FloodContextFC = {
  type: "FeatureCollection",
  features: [],
};

/** Current County SnowCommand route-operation reports. */
export type SnowRouteFC = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    id?: string | number;
    geometry: unknown;
    properties: {
      id: string;
      district?: string;
      reportedStatus:
        | "clear"
        | "narrow_clear"
        | "emergency_access"
        | "closed"
        | "unknown";
      observedAt?: string;
      roadSafety: "not_established";
      sourceUrl: string;
    };
  }>;
};

export const EMPTY_SNOW_ROUTE_FC: SnowRouteFC = {
  type: "FeatureCollection",
  features: [],
};

export type CivicPin = {
  kind: "traffic" | "issue";
  lng: number;
  lat: number;
  label: string;
};

/**
 * Historic-cemetery pin (fcCemeteries.getHistoricCemeteries) — the
 * opt-in heritage overlay. Slim by design: name + locale + the county's
 * own located/approximate flag, nothing else rides the flight payload.
 */
export type CemeteryPin = {
  id: string;
  name: string;
  place?: string;
  approximate: boolean;
  lng: number;
  lat: number;
};

/**
 * Compact shape we render as an event pin on the map. Server-fetched on
 * /map/page.tsx from allUpcoming() and filtered to the next 48 hours so
 * the layer reads as "what's happening soon" instead of "all events
 * ever." Event markers deliberately carry category identity instead of raw
 * remote photography: a 36px map marker has no legal, readable place for
 * image attribution.
 */
export type EventPin = {
  /** Canonical source town, never inferred from the camera or centroid. */
  municipality?: string;
  slug: string;
  title: string;
  /** Source-supplied presenter, kept separate from the canonical title. */
  presenter?: string;
  starts_at: string;
  ends_at?: string;
  is_all_day?: boolean;
  venue_name: string;
  /** The venue's PLACE slug when the event is hosted at a known place —
   *  the join key that lets a place's peek card say "live music here
   *  tonight" (map cross-join, 2026-07-17 audit). */
  venue_place_slug?: string;
  lng: number;
  lat: number;
  category: string;
  category_color?: string;
  published_time?: "date" | "start" | "range";
  status?: "scheduled" | "cancelled" | "postponed";
  /** Compact provenance for the selected-place "what is on here" cue.
   * Omitted on older/embedded pin callers; the map then makes no trust claim. */
  source_label?: string;
  source_url?: string;
  source_confidence?: SourceConfidence;
  source_verified?: boolean;
  verified_at?: string;
  verification_expires_at?: string;
};

type FoodTruckMapPinBase = {
  /** Unique availability record. A truck can have more than one future stop. */
  id: string;
  slug: string;
  name: string;
  cuisine: string;
  lat: number;
  lng: number;
  href: string;
};

/** Food-truck map truth. Only `operator-live` may be styled or described as
 * live; a published stop remains a plan until an operator confirms arrival. */
export type FoodTruckMapPin = FoodTruckMapPinBase & (
  | {
      availability: "operator-live";
      spot?: string;
      note?: string;
      startedAt: string;
      expiresAt: string;
      sourceName: "Operator live beacon";
      sourceUrl: string;
    }
  | {
      availability: "published-stop";
      venueName: string;
      municipality?: string;
      startedAt: string;
      expiresAt?: string;
      sourceName: string;
      sourceUrl: string;
      sourceConfidence: "vendor" | "venue" | "organizer";
    }
);

import type { TimeMode } from "./dockCaption";

/**
 * BrowseDockInfo — the URL-driven browse view state + the counts the
 * map dock's panes and caption read. Computed by BrowseMapClient (which
 * owns the ?intent/?sub/?open/?t interpretation and the unfiltered
 * pools), threaded through AppMapClient → AppMap → MapDock. Present
 * only on /map browse; embeds (SavedList) never pass it, so they never
 * grow a dock.
 */
export type BrowseDockInfo = {
  intentKey?: string;
  subKey?: string;
  /** ?open=now — places collapsed to verifiably open right now. */
  openNow: boolean;
  /** How many places in the current intent/sub pool are open now
   *  (computed BEFORE the open filter, so the When pane can offer it). */
  openNowCount: number;
  /** False when too little of the current place catalog has trustworthy
   *  hours to support an honest Open now filter. */
  openNowAvailable?: boolean;
  /** Plain-language explanation shown on the disabled control. */
  openNowUnavailableLabel?: string;
  /** ?deals=today — places collapsed to those running a verified special
   *  today (todaysDeals slug set, shipped server-side). */
  dealsOn: boolean;
  /** How many places in the current pool run a special today (computed
   *  BEFORE the deals filter, same convention as openNowCount). */
  dealsTodayCount: number;
  /** ?music=tonight — the event layer collapsed to tonight's confirmed
   *  live-music shows (same filter as /live-music). */
  musicTonight: boolean;
  /** Tonight's confirmed show count (offered before you commit). */
  musicTonightCount: number;
  /** The active event window (explicit ?t=, or the time-aware default). */
  timeMode: TimeMode;
  /** True only when ?t= is explicitly in the URL — the default pick is
   *  never "dirt" the × would clear. */
  timeModeExplicit: boolean;
  /** Full unfiltered place count (the "Everything" chip). */
  everythingCount: number;
  /** Per-intent place counts over the unfiltered pool. */
  intentCounts: Record<string, number>;
  /** Per-sub counts, scoped to the active parent intent. */
  subCounts: Record<string, number>;
  /** Mappable-event counts per window (drives chip counts + default). */
  eventWindowCounts: Partial<Record<TimeMode, number>>;
};

/** A TransIT bus stop from the committed static GTFS snapshot. The GTFS
 *  stop_id is load-bearing: realtime TripUpdates use the same id, so dropping
 *  it here makes a map stop impossible to connect to honest live arrivals. */
export type TransitStopPin = { id: string; name: string; lng: number; lat: number };

/** A MARC station pin with its next scheduled trains (server-computed
 *  from the committed GTFS schedule at render; shown as clock times so
 *  ISR staleness cannot lie). */
export type MarcStationPin = {
  name: string;
  lng: number;
  lat: number;
  /** Null when the dated MARC schedule cannot be verified. */
  departures: Array<{ clock: string; headsign: string }> | null;
};

/** Map selection union. Discriminated by `_kind`. */
export type SelectedOsm = OsmPlace & { _kind: "osm" };
export type SelectedPlace = Place & { _kind: "place" };
export type Selected = SelectedOsm | SelectedPlace | null;


/**
 * MapPinPlace — the fields a curated place needs ON THE MAP, and nothing else.
 *
 * /map used to inline ~1,700 FULL decorated records into the RSC payload
 * (measured live: 3.65MB HTML, 3.58MB of it one flight script, ~596KB br on
 * the wire, re-parsed on the main thread every visit). Pins + filters + the
 * dedupe index only touch the fields below (~15% of a full record); the
 * PlaceSheet is the sole full-data consumer and hydrates on demand from the
 * cached /api/places/by-slugs route. PlaceCardData satisfies this type
 * structurally, so callers that already hold full records (SavedList, radius
 * mode) pass them unchanged.
 *
 * If AppMap starts reading a new place field, add it HERE and to slimPlace in
 * map/page.tsx — TypeScript will catch the read, the payload check won't.
 */
export type MapPinPlace = { hoursExpires?: string } & Pick<
  PlaceCardData,
  | "slug"
  | "name"
  | "category"
  | "subcategories"
  | "geom"
  | "open_status"
  | "hours_verified"
  | "hours_source"
  | "hours_updated_at"
  | "is_verified"
  | "field_notes"
  | "source"
  | "municipality"
  // Read by cuisinesOf via the cuisine sub-intent matchers (IntentMatchable).
  | "short_blurb"
  | "primary_type"
> &
  // OPTIONAL on pins (payload audit 2026-07-02): slimPlace stops shipping
  // these ~107 KB — their only map read is AppMap's DedupeRecord, where the
  // isSamePlace id-equality branch can never fire against OSM records (the
  // OSM side never has a Google id). Full PlaceCardData records (SavedList,
  // radius) still carry them and still satisfy this type.
  Partial<Pick<PlaceCardData, "google_place_id" | "feature_score">> & {
    distance_m?: number;
    /** The street line of a place that shares its name and town with another
     *  one ("2060 Yellow Springs Rd"), printed where the town would be so two
     *  rows never read identically. Absent on every other pin, so it costs
     *  the county payload about a dozen short strings. */
    name_detail?: string;
  };

/** A tapped bare spot on the canvas (or a temporary search result pin) —
 *  the "At this spot" selection. Extracted from AppMap (#77) so the
 *  selection-surfaces child can type its props without a circular import. */
export type MapSpotSelection = { lng: number; lat: number } & {
  label?: string;
  temporary?: boolean;
  attribution?: string;
};

/** A municipality tapped through its boundary/label — the town peek. */
export type CivicTownSelection = {
  name: string;
  slug: string;
  lng: number;
  lat: number;
};
