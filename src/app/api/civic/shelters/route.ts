import { NextResponse } from "next/server";
import { getCountyEmergencyShelters } from "@/lib/integrations/fc-public-safety";

export const runtime = "nodejs";
export const revalidate = 3600;

export async function GET() {
  const shelters = await getCountyEmergencyShelters();
  return NextResponse.json(
    { shelters, count: shelters.length },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    },
  );
}
