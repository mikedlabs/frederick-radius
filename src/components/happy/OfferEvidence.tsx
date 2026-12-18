import FreshnessChip from "@/components/ui/FreshnessChip";
import SourceChip from "@/components/ui/SourceChip";
import { offerSource, type OfferEvidence as Evidence } from "@/lib/offer-confidence";

export default function OfferEvidence({
  note, subject, now,
}: { note: Evidence; subject: "Happy hour" | "Special"; now: Date }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <SourceChip label={offerSource(note.source_url) ?? "Source unknown"} />
      <FreshnessChip iso={note.last_verified} subject={subject} compact nowMs={now.getTime()} />
    </span>
  );
}
