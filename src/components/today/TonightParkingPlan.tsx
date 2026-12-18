import { SoldOutLabel } from "@/components/event/SoldOutLabel";
import Link from "next/link";
import { ArrowRight, CircleParking } from "lucide-react";

/**
 * Tonight's parking play — a quiet, self-hiding line on /today.
 *
 * When a crowd-drawing event is coming up downtown, the closest garage tends to
 * fill, so this names it and offers the backups: "Heading to [event]? Carroll
 * Creek Deck fills fast. Court Street and Church Street are good backups." It's
 * the predictive logic in lib/parking-forecast, surfaced on the page. A
 * PREDICTION ("fills fast"), never
 * a live count. Renders nothing when no qualifying event is near (the slot in
 * /today passes null then).
 */
export default function TonightParkingPlan({
  eventTitle,
  eventSlug,
  eventStartsAt,
  soldOut,
  primaryGarageName,
  alternatives,
}: {
  eventTitle: string;
  eventSlug: string;
  eventStartsAt: string;
  soldOut?: boolean;
  primaryGarageName: string;
  alternatives: string[];
}) {
  const eventTime = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(eventStartsAt));
  const backups =
    alternatives.length >= 2
      ? `${alternatives[0]} and ${alternatives[1]} are good backups.`
      : alternatives.length === 1
        ? `${alternatives[0]} is a good backup.`
        : "Arrive early or have a backup in mind.";
  return (
    <div className="mt-3">
      <div
        className="flex items-start gap-3 rounded-[var(--app-radius-lg)] border p-3.5"
        style={{
          borderColor: "var(--app-border)",
          background: "var(--app-bg-elevated)",
          boxShadow: "var(--app-elev-1), var(--app-edge), var(--app-hi)",
        }}
      >
        <span
          aria-hidden
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full"
          style={{
            background: "color-mix(in srgb, var(--app-brand) 14%, transparent)",
            color: "var(--app-brand-text)",
          }}
        >
          <CircleParking className="h-5 w-5" strokeWidth={2} aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="mb-1 flex flex-wrap items-center gap-1.5 font-mono text-caption font-semibold uppercase tracking-[0.1em]" style={{ color: "var(--app-ink-3)" }}>
            <span>Later today · {eventTime}</span>
            {soldOut && <SoldOutLabel />}
          </p>
          <p className="text-meta-lg leading-snug" style={{ color: "var(--app-ink-2)" }}>
            <span className="font-semibold" style={{ color: "var(--app-ink)" }}>
              Heading to{" "}
              <Link href={`/events/${eventSlug}`} style={{ color: "var(--app-link)" }}>
                {eventTitle}
              </Link>
              ?
            </span>{" "}
            {primaryGarageName} fills fast. {backups}{" "}
            <Link href="/parking" className="tap-44-y font-semibold whitespace-nowrap" style={{ color: "var(--app-link)" }}>
              Parking guide <ArrowRight aria-hidden className="ml-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={2.25} />
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
