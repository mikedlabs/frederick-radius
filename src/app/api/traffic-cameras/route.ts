/**
 * Frederick-County CHART traffic cameras for the map's Cameras layer. Wraps
 * getChartCameras() (locations + live-video URLs, county-filtered) so the
 * client fetches a small list without the feed parsing in the bundle. Returns
 * 503 with no-store when CHART is unreachable so a transient outage is never
 * cached empty for an hour.
 *
 *   GET /api/traffic-cameras -> { cameras: TrafficCamera[] }
 */
import { NextResponse } from "next/server";
import { getChartCameras } from "@/lib/integrations/chartCameras";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEALTHY_CACHE = "public, s-maxage=1800, max-age=1800, stale-while-revalidate=3600";
const UNAVAILABLE_CACHE = "private, no-store, max-age=0";

export async function GET() {
  try {
    const cameras = await getChartCameras();
    return NextResponse.json(
      { cameras },
      { headers: { "Cache-Control": HEALTHY_CACHE } },
    );
  } catch (error) {
    console.warn("[traffic-cameras] CHART unavailable", error);
    return NextResponse.json(
      { cameras: [], error: "unavailable" },
      { status: 503, headers: { "Cache-Control": UNAVAILABLE_CACHE } },
    );
  }
}
