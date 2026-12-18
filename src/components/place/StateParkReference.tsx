import "server-only";

import { ArrowUpRight, ChevronDown } from "lucide-react";
import FreshnessChip from "@/components/ui/FreshnessChip";
import SourceChip from "@/components/ui/SourceChip";
import { stateParkReference, MAX_REFERENCE_AGE } from "@/lib/integrations/mdStateParks";

export default function StateParkReference({ place, asOf }: {
  place: { slug: string; name: string };
  asOf: Date;
}) {
  const land = stateParkReference(place, asOf);
  if (!land) return null;

  const date = new Date(land.observedAt).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York",
  });

  return (
    <details className="group @container/park max-w-[45rem] border-t [overflow-wrap:anywhere]" style={{ borderColor: "var(--app-border)" }}>
      <summary
        className="tap-44 flex min-h-11 cursor-pointer list-none items-center gap-2 text-small font-semibold [&::-webkit-details-marker]:hidden"
        style={{ color: "var(--app-link)" }}
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2">
          <span>State park outline</span>
          <time dateTime={land.observedAt} className="text-meta font-normal" style={{ color: "var(--app-ink-2)" }}>
            {date}
          </time>
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <figure className="grid grid-cols-1 items-center gap-4 @xs/park:grid-cols-[min(36%,10rem)_minmax(0,1fr)]">
        <svg
          role="img"
          aria-label={`State-owned portions of ${place.name} in Frederick County. North is up.`}
          viewBox="0 0 144 200"
          className="h-auto w-full max-w-40 justify-self-center"
          style={{ color: "var(--app-forest-text)", background: "var(--app-bg-sunken)" }}
        >
          <g fill="currentColor" fillOpacity="0.25" fillRule="evenodd" stroke="currentColor" strokeLinejoin="round">
            {land.paths.map(path => <path key={path} d={path} vectorEffect="non-scaling-stroke" />)}
          </g>
          <g aria-hidden fill="currentColor">
            <text x="129" y="19" textAnchor="middle" fontSize="14" fontWeight="600">N</text>
            <path d="M129 24l-5 14 5-3 5 3Z" />
          </g>
        </svg>
        <figcaption className="min-w-0 text-small leading-snug" style={{ color: "var(--app-ink-2)" }}>
          <p>The {land.manager} manages this land.</p>
          <a className="inline-flex min-h-11 max-w-full items-center gap-1 font-semibold" style={{ color: "var(--app-link)" }} href={land.parkUrl}>
            Official park page <ArrowUpRight aria-hidden className="size-4 shrink-0" />
          </a>
          <p className="text-meta-lg">General reference only. This outline cannot confirm public access, parcel lines or survey boundaries.</p>
        </figcaption>
      </figure>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 text-meta" style={{ color: "var(--app-ink-2)" }}>
        <a href={land.source} className="inline-flex min-h-11 items-center underline underline-offset-2">
          <SourceChip label={land.credit} />
        </a>
        <FreshnessChip subject="Feed" compact nowMs={asOf.getTime()} maxAgeMs={MAX_REFERENCE_AGE} iso={land.observedAt} />
        <a className="inline-flex min-h-11 items-center underline underline-offset-2" href={land.metadataUrl}>Layer metadata</a>
      </div>
    </details>
  );
}
