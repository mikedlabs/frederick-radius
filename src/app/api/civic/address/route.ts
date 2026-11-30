import { NextResponse } from "next/server";
import { isValidCoord, type LngLat } from "@/lib/geo";
import { lookupOfficialCountyAddress } from "@/lib/ingest/fc-address-lookup";
import { lookupMyAddressCivic } from "@/lib/integrations/my-address-civic";
import {
  MAPBOX_GEOCODING_ENABLED,
  MAPBOX_SERVER_HEADERS,
  MAPBOX_SERVER_TOKEN,
} from "@/lib/mapbox-server";

export const runtime = "nodejs";

const FREDERICK_BBOX = "-77.72,39.21,-77.10,39.72";

async function geocodeAddressFallback(
  query: string,
): Promise<{ coords: LngLat; label: string } | null> {
  if (!MAPBOX_GEOCODING_ENABLED || !MAPBOX_SERVER_TOKEN) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_000);
  try {
    const q = /maryland|\bmd\b/i.test(query) ? query : `${query}, Frederick County, MD`;
    const url = new URL("https://api.mapbox.com/search/geocode/v6/forward");
    url.searchParams.set("q", q);
    url.searchParams.set("country", "US");
    url.searchParams.set("bbox", FREDERICK_BBOX);
    url.searchParams.set("limit", "1");
    url.searchParams.set("access_token", MAPBOX_SERVER_TOKEN);
    const res = await fetch(url.toString(), {
      headers: MAPBOX_SERVER_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: { full_address?: string; name?: string };
      }>;
    } | null;
    const feat = data?.features?.[0];
    const coords = feat?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;
    const point: LngLat = { lng: Number(coords[0]), lat: Number(coords[1]) };
    if (!isValidCoord(point)) return null;
    return {
      coords: point,
      label: feat?.properties?.full_address || feat?.properties?.name || query,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawLat = searchParams.get("lat");
  const rawLng = searchParams.get("lng");
  const rawQuery = (searchParams.get("q") ?? "").trim().slice(0, 180);

  let coords: LngLat | null = null;
  let label: string | null = null;

  if (rawLat != null && rawLng != null) {
    const lat = Number(rawLat);
    const lng = Number(rawLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isValidCoord({ lat, lng })) {
      return NextResponse.json(
        { error: "Location is outside Frederick County, Maryland." },
        { status: 400 },
      );
    }
    coords = { lat, lng };
    label = rawQuery || "Your current location";
  } else if (rawQuery.length >= 4) {
    const countyMatch = await lookupOfficialCountyAddress(rawQuery, {
      timeoutMs: 3_000,
    });
    if (countyMatch.status === "match" && isValidCoord(countyMatch.coordinate)) {
      coords = countyMatch.coordinate;
      label = countyMatch.officialAddress || countyMatch.normalizedAddress || rawQuery;
    } else {
      const fallback = await geocodeAddressFallback(rawQuery);
      if (fallback) {
        coords = fallback.coords;
        label = fallback.label;
      }
    }
  } else {
    return NextResponse.json(
      { error: "Enter a Frederick County street address or share your location." },
      { status: 400 },
    );
  }

  if (!coords) {
    return NextResponse.json(
      {
        error:
          "Could not match that address in Frederick County. Try including a street number and road name, like 101 N Court St, Frederick.",
      },
      { status: 404 },
    );
  }

  const report = await lookupMyAddressCivic(coords, { label });
  return NextResponse.json(report, {
    status: 200,
    headers: {
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
