import { Chip } from "./Chip";
import { Fragment, type CSSProperties } from "react";

/**
 * ReasonChip: the small "why this is shown" label that lives on
 * place and event cards. Per Brand Book No. 01 + the master UI
 * brief: each card should help the visitor make a decision, not
 * just describe the record. Reasons do the deciding-context work in
 * a single horizontal line.
 *
 * Plain tool: a reason only labels why a record is shown. It is not a
 * status badge or a filter, so it renders as plain small text with no
 * fill, ring, corner or capsule. The open cue keeps a small status dot
 * in its own hue; every label uses a readable ink in either appearance.
 *
 * The tone remains available as a data attribute for all six cases.
 *
 * Capped at 3 per card by the producers (placeReasons / eventReasons)
 * so a card never reads as a list of labels.
 */
export type ReasonTone =
  | "open"
  | "near"
  | "verified"
  | "free"
  | "rated"
  | "neutral";

export default function ReasonChip({
  label,
  tone = "neutral",
  className = "",
  style,
}: {
  label: string;
  tone?: ReasonTone;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <Chip data-reason-tone={tone} className={className} style={style}>
      {tone === "open" && (
        <span aria-hidden className="inline-block h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: "var(--state-open)" }} />
      )}
      {label}
    </Chip>
  );
}

/**
 * Compact line of reasons: handles spacing, the middle-dot separators and
 * ARIA so consumers don't have to. Use with any helper that returns an
 * array of {label, tone}.
 */
export function ReasonChipRow({
  reasons,
  className = "",
  ariaLabel,
}: {
  reasons: Array<{ label: string; tone: ReasonTone }>;
  className?: string;
  ariaLabel?: string;
}) {
  if (reasons.length === 0) return null;
  return (
    <span
      className={`inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${className}`}
      aria-label={ariaLabel ?? "Reasons this is shown"}
    >
      {reasons.map((r, i) => (
        <Fragment key={`${r.label}-${i}`}>
          {i > 0 && <span aria-hidden style={{ color: "var(--app-ink-3)" }}>·</span>}
          <ReasonChip label={r.label} tone={r.tone} />
        </Fragment>
      ))}
    </span>
  );
}
