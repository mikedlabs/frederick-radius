import SourceChip from "@/components/ui/SourceChip";
import FreshnessChip from "@/components/ui/FreshnessChip";
import { sourceTimeMs } from "@/lib/source-time";
import { eventCheckMaxAge } from "@/lib/events/decision-verification";
import { eventCredit, type EventCredit } from "@/lib/events/source-label";

type EventEvidenceProps = {
  event: Parameters<typeof eventCredit>[0] & { starts_at: string };
  nowMs?: number;
};

/** Kept inline so event links and map buttons have no nested controls. */
export function EventEvidence({ event, nowMs }: EventEvidenceProps) {
  return <EventCreditLine {...eventCredit(event)} startsAt={event.starts_at} nowMs={nowMs} />;
}

export function EventCreditLine({ sourceLabel, checkedAt, startsAt, nowMs }: EventCredit & {
  startsAt?: string;
  nowMs?: number;
}) {
  const seen = sourceTimeMs(checkedAt);
  const usableCheck = Number.isFinite(seen) && (nowMs === undefined || (Number.isFinite(nowMs) && seen <= nowMs));
  return (
    <span data-event-credit className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 whitespace-normal text-xs leading-snug [overflow-wrap:anywhere]" style={{ color: "var(--app-ink-2)" }}>
      <SourceChip label={typeof sourceLabel === "string" && sourceLabel.trim() ? sourceLabel : "Source unavailable"} />
      {usableCheck ? (
        <FreshnessChip iso={checkedAt ?? undefined} subject="Event" compact nowMs={nowMs}
          eventStartsAt={startsAt} maxAgeMs={eventCheckMaxAge(startsAt, nowMs)} />
      ) : <span>Check time with organizer</span>}
    </span>
  );
}
