import type { Place } from "@/data/places";
import FreshnessChip from "@/components/ui/FreshnessChip";
import SourceChip from "@/components/ui/SourceChip";

export type HoursEvidenceFields = Pick<Place, "hours_source" | "hours_updated_at" | "hours_verified">;
const sources = {
  google_places: "Google",
  osm: "OpenStreetMap",
  manual_override: "Frederick Radius",
  first_party: "Official schedule",
} as const;

/** A schedule's evidence stays separate from its listing and photo credits. */
export default function HoursEvidence({ place }: { place: HoursEvidenceFields }) {
  if (!place.hours_verified || !place.hours_updated_at) return null;
  return (
    <span data-hours-evidence className="inline-flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-xs leading-snug"
      style={{ color: "var(--app-ink-3)" }}>
      <SourceChip label={place.hours_source ? sources[place.hours_source] : "Posted schedule"} />
      <FreshnessChip subject="Hours" compact iso={place.hours_updated_at} />
    </span>
  );
}
