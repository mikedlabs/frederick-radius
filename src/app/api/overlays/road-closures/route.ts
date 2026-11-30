import {
  getMarylandPlannedRoadClosuresFrederick,
  getMarylandRoadClosuresFrederick,
  marylandRoadClosuresGeoJson,
  mergeMarylandRoadClosures,
} from "@/lib/integrations/md-road-closures";
import {
  geoJsonOverlayResponse,
  unavailableOverlayResponse,
} from "../_response";

export const runtime = "nodejs";
export const revalidate = 60;

export async function GET(request: Request) {
  const [active, planned] = await Promise.all([
    getMarylandRoadClosuresFrederick({
      revalidateSeconds: revalidate,
    }),
    getMarylandPlannedRoadClosuresFrederick({
      revalidateSeconds: 300,
    }),
  ]);
  if (
    active.availability === "unavailable" ||
    active.coverage === "none" ||
    (active.coverage !== "complete" && active.data.length === 0)
  ) {
    // A partial zero on active closures cannot establish that Frederick has no
    // closures. Keep the response retryable and non-cacheable instead of
    // publishing false calm.
    return unavailableOverlayResponse(
      "Official Maryland road closures are temporarily unavailable.",
    );
  }
  const snapshot = mergeMarylandRoadClosures(active, planned);

  return geoJsonOverlayResponse(
    request,
    marylandRoadClosuresGeoJson(snapshot),
    snapshot.availability === "stale" ? 15 : revalidate,
    {
      checkedAt: snapshot.checkedAt,
      ...(snapshot.sourceAsOf ? { sourceAsOf: snapshot.sourceAsOf } : {}),
      status: snapshot.availability,
      coverage:
        snapshot.coverage === "complete" ? "complete" : "partial",
    },
  );
}
