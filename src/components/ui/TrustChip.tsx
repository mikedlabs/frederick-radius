import SourceChip from "./SourceChip";
import { TRUST_COLOR, type TrustSignal } from "@/lib/trust";

/**
 * One trust primitive, rendered the same everywhere. A colored dot
 * carries the level, the label names it, the basis is the tooltip and
 * (in detail mode) a visible line. Presentational and dependency-free,
 * so it works in server and client components alike.
 */
export default function TrustChip({
  signal,
  detail = false,
  className = "",
}: {
  signal: TrustSignal;
  /** Detail surfaces also show the basis and freshness as text. */
  detail?: boolean;
  className?: string;
}) {
  const color = TRUST_COLOR[signal.level];
  const aria = `Source ${signal.label}. ${signal.basis}${
    signal.checked ? `. ${signal.checked}` : ""
  }`;

  const source = (
    <SourceChip data-trust-label label={signal.label} tone="neutral">
      <span aria-hidden className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ background: color }} />
    </SourceChip>
  );

  if (!detail) {
    return (
      <span className={className} title={signal.basis} aria-label={aria}>
        {source}
      </span>
    );
  }

  return (
    <span className={`inline-flex flex-col gap-1 ${className}`} aria-label={aria}>
      {source}
      <span className="text-caption leading-snug" style={{ color: "var(--app-ink-3)" }}>
        {signal.basis}
        {signal.checked ? ` · ${signal.checked}` : ""}
      </span>
    </span>
  );
}
