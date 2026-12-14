import EventImageAttribution from "@/components/event/EventImageAttribution";
import type { EventCardVisual } from "@/components/event/eventVisuals";
import PhotoCreditLine from "@/components/place/PhotoCreditLine";
import { eventPhotoCredit } from "@/lib/curated-photo-source";

export default function EventVisualCredit({
  visual,
  overlay = false,
  compact = false,
  discloseLicense = false,
  listedVenue,
  className = "",
}: {
  visual: EventCardVisual;
  overlay?: boolean;
  compact?: boolean;
  discloseLicense?: boolean;
  listedVenue?: string | null;
  className?: string;
}) {
  if (visual.licensedCredit && discloseLicense) {
    const credit = eventPhotoCredit(visual.licensedCredit);
    return <details data-event-photo-credit data-event-licensed-credit data-overview-photo-rights className={className}>
      <summary aria-label={`${visual.caption}. Photo by ${credit.author}, ${credit.license}. View photo credits`}>
        <span>{visual.caption}</span>
        <span data-rights-byline>{credit.author} · {credit.license}</span>
      </summary>
      <PhotoCreditLine credit={credit} />
    </details>;
  }
  if (visual.licensedCredit) {
    return <div data-event-photo-credit data-event-licensed-credit
      className={`break-words text-xs leading-snug ${className}`}
      style={{ color: overlay ? "rgba(255,255,255,0.94)" : "var(--app-ink-3)" }}
    >
      <span className="block font-semibold">{visual.caption}</span>
      <PhotoCreditLine credit={eventPhotoCredit(visual.licensedCredit)} />
    </div>;
  }
  if (visual.attribution) {
    return (
      <EventImageAttribution
        attribution={visual.attribution}
        overlay={overlay}
        compact={compact}
        className={className}
      />
    );
  }

  // Exact, uncredited venue pictures do not need a second address line.
  // Preserve the full caption for archival views, providers and licenses.
  const venue = listedVenue?.split(" · ")[0]?.trim();
  const repeatsVenue = visual.presentation === "photo" && !visual.sourceHref && venue &&
    visual.caption === `Venue · ${venue}`;
  return (
    <div
      data-event-photo-credit
      className={`${compact ? "text-[0.6875rem] leading-snug" : "text-xs leading-snug"} ${className}`}
      style={{ color: overlay ? "rgba(255,255,255,0.94)" : "var(--app-ink-3)" }}
    >
      {visual.sourceHref ? (
        <a
          href={visual.sourceHref}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={0}
          className="tap-44-y inline-flex min-h-11 items-center font-semibold underline underline-offset-2"
        >
          {visual.caption}
        </a>
      ) : (
        <span className="font-semibold">{repeatsVenue ? "Venue photo" : visual.caption}</span>
      )}
    </div>
  );
}
