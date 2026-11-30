import { isValidCoord } from "@/lib/geo";
import type { MapLineFC } from "@/components/map/types";
import {
  geoJsonOverlayResponse,
  unavailableOverlayResponse,
} from "../_response";

export const runtime = "nodejs";
export const revalidate = 86_400;

const SOURCE_URL =
  "https://spires.cityoffrederick.com/arcgis/rest/services/CulturalAssets/MapServer/0/query";

function clean(value: unknown, maxLength = 240): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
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
      "OBJECTID,Name,Type,Discipline1,Address,ZipCode,Website,Notes",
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
        "City of Frederick cultural assets are temporarily unavailable.",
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
        "City of Frederick cultural assets returned an unexpected format.",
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
      const name = clean(p.Name, 140);
      if (!name) continue;
      const discipline = clean(p.Discipline1, 60);
      const kind = clean(p.Type, 60);
      const website = clean(p.Website, 240);
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lng, lat] },
        properties: {
          id: `cof-cultural-${String(p.OBJECTID ?? feat.id ?? features.length + 1)}`,
          name,
          popup_label: [kind, discipline].filter(Boolean).join(" · ") || "City cultural asset",
          address: clean(p.Address, 160),
          summary: clean(p.Notes, 260),
          details_url: website && /^https?:\/\//i.test(website) ? website : undefined,
          source_label: "City of Frederick SpiresGIS",
          source_url: "https://spires.cityoffrederick.com/arcgis/rest/services/CulturalAssets/MapServer",
        },
      });
    }

    if (features.length === 0) {
      return unavailableOverlayResponse(
        "City of Frederick cultural assets are temporarily unavailable.",
      );
    }

    return geoJsonOverlayResponse(
      request,
      { type: "FeatureCollection", features },
      revalidate,
    );
  } catch {
    return unavailableOverlayResponse(
      "City of Frederick cultural assets are temporarily unavailable.",
    );
  } finally {
    clearTimeout(timer);
  }
}
