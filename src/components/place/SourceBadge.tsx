import { CheckCircle2, Users, Database, NotebookPen } from "lucide-react";
import type { PlaceCardData } from "@/lib/loaders/places";
import SourceChip from "@/components/ui/SourceChip";

export type SourceBadgeTier = "reviewed" | "checked" | "community" | "official";

export function sourceBadgeTier(place: Pick<PlaceCardData, "source" | "is_verified" | "google_verified">): SourceBadgeTier | null {
  // A seed/manual record was selected or edited in Radius. That does not mean
  // every current business fact was independently hand-verified.
  if (place.source === "seed" || place.source === "manual") return "reviewed";
  // "Official source" — government / county GIS imports. The qualifier is
  // important: it describes the record's source, not this app's status.
  if (place.source === "arcgis" || place.source === "fc-gis") return "official";
  // A source match/check is explicitly weaker than an approved owner claim.
  if (place.is_verified && place.google_verified) return "checked";
  // "Community" — DFP / scraped / discovered. Real but not curated.
  // "discovered" keeps the community badge it always rendered with; the
  // trust change lives in the provenance confidence, not the badge.
  if (place.source === "dfp" || place.source === "google" || place.source === "discovered") return "community";
  return null;
}

export const SOURCE_BADGE_META: Record<SourceBadgeTier, { label: string; color: string; icon: typeof CheckCircle2; explanation: string }> = {
  // The visible labels make the claim legible without hover. Each explanation
  // is also included as screen-reader text instead of relying on `title`.
  //
  // Colors are the text-role tokens, because every use here is a label or a
  // glyph: they equal the brand and semantic fills on the light shell and lift
  // to a readable foreground in the dark appearance. Forest shares its value
  // with --app-positive, and Creek with --app-civic.
  //
  // "Reviewed" means a person at Radius selected or edited the record, so it
  // takes the field-note glyph. It must not take a check (the stronger
  // "checked" tier owns that claim) or a sparkle (that reads as generated).
  reviewed:  { label: "Radius reviewed", color: "var(--app-link)", icon: NotebookPen, explanation: "Selected or edited by Frederick Radius; current details can still change." },
  checked:   { label: "Checked at source", color: "var(--app-forest-text)", icon: CheckCircle2, explanation: "Basic details were checked against a source. This is not owner verification." },
  community: { label: "Community source", color: "var(--app-cool-text)", icon: Users, explanation: "Submitted by a local or assembled from a community or mapping source; check important details." },
  official:  { label: "Official source", color: "var(--app-cool-text)", icon: Database, explanation: "Imported from a government source. The source agency does not operate or endorse Frederick Radius." },
};

export function sourceBadgeMeta(
  place: Pick<PlaceCardData, "source" | "is_verified" | "google_verified">,
) {
  const tier = sourceBadgeTier(place);
  return tier ? { tier, ...SOURCE_BADGE_META[tier] } : null;
}

/** A record source and its basis share one plain label at both sizes. */
export default function SourceBadge({
  place,
  size = "sm",
}: {
  place: PlaceCardData;
  size?: "sm" | "md";
}) {
  const meta = sourceBadgeMeta(place);
  if (!meta) return null;
  const Icon = meta.icon;
  return (
    <SourceChip label={meta.label} explanation={meta.explanation} tone="neutral">
      <Icon
        className={size === "md" ? "h-3.5 w-3.5 shrink-0" : "h-3 w-3 shrink-0"}
        strokeWidth={2.25}
        style={{ color: meta.color }}
        aria-hidden
      />
    </SourceChip>
  );
}
