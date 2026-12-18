import type { ReactNode } from "react";
import { Chip } from "./Chip";

/** Plain source text. Safe inside a link or button and never a verification badge. */
export default function SourceChip({
  label, explanation, children, tone = "inherit", ...attributes
}: {
  label: string;
  title?: string;
  className?: string;
  children?: ReactNode;
  tone?: "inherit" | "neutral";
  explanation?: string;
  "data-trust-label"?: boolean;
}) {
  const source = label.trim();
  if (!source) return null;
  return (
    <Chip {...attributes} data-source-chip tone={tone}>
      {children}{source}
      {explanation && <span className="sr-only">. {explanation}</span>}
    </Chip>
  );
}
