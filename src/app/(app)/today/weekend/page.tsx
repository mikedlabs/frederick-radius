import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social-metadata";
import LocalOutingGuide from "@/components/today/LocalOutingGuide";
import { loadHolidayGuideStatus, loadWeekendEventSnapshot } from "@/lib/loaders/todayEventSnapshot";
import { weekendGuide } from "@/lib/today/local-outing-guides";

export const metadata: Metadata = {
  title: "This Weekend in Frederick County",
  description: "Find a few things worth doing this weekend in Frederick County, with times, places, and official event details.",
  alternates: { canonical: "/today/weekend" },
  ...socialMetadata({
    title: "This Weekend in Frederick County",
    description: "Find a few things worth doing this weekend in Frederick County, with times, places, and official event details.",
    url: "/today/weekend",
  }),
};

export const revalidate = 300;

export default async function WeekendGuidePage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const now = new Date();
  const [{ returnTo }, status, snapshot] = await Promise.all([searchParams, loadHolidayGuideStatus(now), loadWeekendEventSnapshot(now)]);

  return <LocalOutingGuide guide={weekendGuide(now, snapshot.unified, status)} returnTo={returnTo} />;
}
