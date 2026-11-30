import { isValidCoord } from "@/lib/geo";
import type { MapLineFC } from "@/components/map/types";
import {
  geoJsonOverlayResponse,
  unavailableOverlayResponse,
} from "../_response";

export const runtime = "nodejs";
export const revalidate = 604_800;

const SOURCE_URL =
  "https://mdgeodata.md.gov/imap/rest/services/Transportation/MD_MDOTSHAParkandRideFacilities/MapServer/0/query";

function clean(value: unknown, maxLength = 160): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text ? text.slice(0, maxLength) : undefined;
}

export async function GET(request: Request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const url = new URL(SOURCE_URL);
    url.searchParams.set("where", "1=1");
    url.searchParams.set(
      "outFields",
      "OBJECTID,SIGNED_NAME,LOCATION,EXIT_NUMBER,LOT_STATUS,TOTAL_ELECTRIC_STATIONS",
    );
    url.searchParams.set("returnGeometry", "true");
    url.searchParams.set("outSR", "4326");
    url.searchParams.set("f", "geojson");

    const res = await fetch(url.toString(), {
      headers: {
        Accept: "application/geo+json, application/json",
        "User-Agent": "FrederickRadius/1.0 (+https://frederickradius.app)",
      },
      signal: controller.signal,
      next: { revalidate },
    });
    if (!res.ok) {
      return unavailableOverlayResponse(
        "MDOT SHA Park & Ride lots are temporarily unavailable.",
      );
    }
    const raw = (await res.json().catch(() => null)) as {
      features?: Array<{
        id?: unknown;
        geometry?: { type?: unknown; coordinates?: unknown };
        properties?: Record<string, unknown>;
      }>;
    } | null;
    if (!Array.isArray(raw?.features)) {
      return unavailableOverlayResponse(
        "MDOT SHA Park & Ride lots returned an unexpected format.",
      );
    }

    const features: MapLineFC["features"] = [];
    for (const feat of raw.features) {
      if (feat?.geometry?.type !== "Point" || !Array.isArray(feat.geometry.coordinates)) {
        continue;
      }
      const lng = Number(feat.geometry.coordinates[0]);
      const lat = Number(feat.geometry.coordinates[1]);
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || !isValidCoord({ lng, lat })) {
        continue;
      }
      const p = feat.properties ?? {};
      const name = clean(p.SIGNED_NAME, 120) ?? clean(p.LOCATION, 120);
      if (!name) continue;
      const exitNum = clean(p.EXIT_NUMBER, 32);
      const evStations = Number(p.TOTAL_ELECTRIC_STATIONS);
      const status = clean(p.LOT_STATUS, 40);
      const summary = [
        exitNum ? `Exit ${exitNum}` : null,
        status ? `Status: ${status}` : null,
        Number.isFinite(evStations) && evStations > 0
          ? `${evStations} EV charger${evStations === 1 ? "" : "s"}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ");

      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lng, lat] },
        properties: {
          id: `md-park-ride-${String(p.OBJECTID ?? feat.id ?? features.length + 1)}`,
          name,
          popup_label: "MDOT SHA Park & Ride lot",
          address: clean(p.LOCATION, 160),
          summary: summary || "Free commuter Park & Ride lot maintained by MDOT SHA",
          source_label: "Maryland MD iMAP / MDOT SHA",
          source_url:
            "https://roads.maryland.gov/mdotsha/pages/index.aspx?PageId=229",
        },
      });
    }

    if (features.length === 0) {
      return unavailableOverlayResponse(
        "MDOT SHA Park & Ride lots are temporarily unavailable.",
      );
    }

    return geoJsonOverlayResponse(
      request,
      { type: "FeatureCollection", features },
      revalidate,
    );
  } catch {
    return unavailableOverlayResponse(
      "MDOT SHA Park & Ride lots are temporarily unavailable.",
    );
  } finally {
    clearTimeout(timer);
  }
}
