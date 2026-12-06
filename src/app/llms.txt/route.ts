import { NextResponse } from "next/server";
import { MUNICIPALITIES } from "@/data/municipalities";
import { incorporatedMunicipalities } from "@/lib/spatial/semanticZoomLayers";

export const revalidate = 3600;

export async function GET() {
  const towns = incorporatedMunicipalities();
  const unincorporated = MUNICIPALITIES.filter((m) => m.type === "unincorporated");
  const body = [
    "# Frederick Radius (https://frederickradius.app)",
    "",
    "> Hyper-local spatial discovery, verified venue hours, live events, and civic telemetry covering all 12 incorporated municipalities plus Urbana in Frederick County, Maryland.",
    "",
    "## Primary Surface URLs",
    "- [Now Intelligence](/today): Time-of-day ranked venues, events, NWS weather context, and county status.",
    "- [Spatial Instrument Map](/map): Interactive 100dvh WebGL map with 3-tier semantic zoom, parking walk rings, and Elastic Radius Fallback.",
    "- [Events Directory](/events): Verified community events, live music, markets, and civic meetings.",
    "- [Saved & Radius Loops](/my-radius): Personal saved places and multi-stop shareable itineraries (.ics export).",
    "- [Public Pulse JSON API](/api/v1/public/pulse): Rate-limited, structured county pulse, stream gauges, and municipal radar.",
    "",
    "## Covered Incorporated Municipalities (12)",
    ...towns.map(
      (t) =>
        `- [${t.name}](/m/${t.slug}): ${t.type} (est. ${t.est}, 2020 pop. ${t.population.toLocaleString()}) at (${t.centroid.lat}, ${t.centroid.lng}). ${t.fact}`,
    ),
    ...(unincorporated.length > 0
      ? [
          "",
          `## Covered Unincorporated Communities (${unincorporated.length})`,
          ...unincorporated.map(
            (t) =>
              `- [${t.name}](/m/${t.slug}): unincorporated community (est. ${t.est}, 2020 pop. ${t.population.toLocaleString()}) at (${t.centroid.lat}, ${t.centroid.lng}). ${t.fact}`,
          ),
        ]
      : []),
    "",
    "## Data Provenance & Agent Usage",
    "- Public endpoints enforce sliding-window rate limits and return canonical attribution.",
    "- Embeddable live neighborhood widgets are available at `/embed/{municipality-slug}`.",
    "",
  ].join("\n");

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
