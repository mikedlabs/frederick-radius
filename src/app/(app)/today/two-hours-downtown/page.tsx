import type { Metadata } from "next";
import { socialMetadata } from "@/lib/seo/social-metadata";
import LocalOutingGuide from "@/components/today/LocalOutingGuide";
import { downtownGuideForVisit } from "@/lib/today/local-outing-guides";

type DowntownPageProps = {
  searchParams: Promise<{ returnTo?: string | string[]; day?: string | string[] }>;
};

export async function generateMetadata({ searchParams }: DowntownPageProps): Promise<Metadata> {
  const { day } = await searchParams;
  const guide = downtownGuideForVisit(new Date(), day);
  const description = guide.summary ?? "A walkable downtown Frederick route along Carroll Creek.";
  return {
    title: `${guide.title} in Frederick`,
    description,
    alternates: { canonical: "/today/two-hours-downtown" },
    ...socialMetadata({
      title: `${guide.title} in Frederick`,
      description,
      url: "/today/two-hours-downtown",
    }),
  };
}

export default async function DowntownGuidePage({ searchParams }: DowntownPageProps) {
  const { returnTo, day } = await searchParams;
  return <LocalOutingGuide guide={downtownGuideForVisit(new Date(), day)} returnTo={returnTo} />;
}
