import { Chip } from "@/components/ui/Chip";
import { NotebookPen } from "lucide-react";

/**
 * FieldNoteTag: the small, legible "this place has source-linked local notes"
 * mark (the moat, surfaced), so a browse row, the place sheet and the map
 * popup all flag which places carry a happy-hour note, deal, parking
 * note or insider tip.
 *
 * The title explains what is inside. The icon is decorative.
 */
export default function FieldNoteTag({
  compact = false,
  className = "",
}: {
  /** Tighter sizing for dense rows (tile/grid cards, popups). */
  compact?: boolean;
  className?: string;
}) {
  return (
    <Chip
      data-field-note-tag
      title="Source-linked local notes on file: happy hour, a deal, parking, or an insider tip"
      size={compact ? "sm" : "md"}
      className={className}
      tone="brand"
    >
      <NotebookPen className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} strokeWidth={2.25} aria-hidden />
      Field notes
    </Chip>
  );
}
