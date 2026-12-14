import { NextResponse } from "next/server";
import { EVENT_BY_SLUG } from "@/data/events";
import { eventCalendarInput } from "@/lib/events/calendar";
import { buildIcs } from "@/lib/ics";

export const dynamic = "force-static";
export const revalidate = 3600;

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = EVENT_BY_SLUG[slug];
  if (!event) return new NextResponse("Not found", { status: 404 });

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL ?? "https://frederickradius.app";
  const ics = buildIcs(eventCalendarInput(event, baseUrl));

  return new NextResponse(ics, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="${event.slug}.ics"`,
    },
  });
}

export async function generateStaticParams() {
  return Object.keys(EVENT_BY_SLUG).map((slug) => ({ slug }));
}
