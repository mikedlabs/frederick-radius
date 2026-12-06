import Link from "next/link";
import { ParkingCircle } from "lucide-react";
import { showHolidayParking } from "@/data/parking-garages";
import { nearestDowntownGarageWalk } from "@/lib/parking-walk";
import type { LngLat } from "@/lib/geo";

/**
 * Compact, deterministic downtown parking guidance for non-garage venues within
 * walking range of the five City of Frederick garages. Renders nothing outside
 * downtown or for parking listings themselves.
 */
export default function DowntownGarageLine({
  place,
  compact = false,
  now,
}: {
  place: { slug: string; category?: string; geom?: LngLat | null };
  compact?: boolean;
  now?: Date;
}) {
  const walk = nearestDowntownGarageWalk(place);
  if (!walk) return null;

  const holidayFree = now ? showHolidayParking(now) : false;

  return (
    <div
      data-downtown-garage-walk
      className={
        compact
          ? "mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] leading-snug"
          : "flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t pt-3 text-[14.5px] leading-relaxed"
      }
      style={{
        borderColor: compact ? undefined : "var(--app-border)",
        color: "var(--app-ink-2)",
      }}
    >
      <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: "var(--app-ink)" }}>
        <ParkingCircle
          className="h-4 w-4 shrink-0"
          strokeWidth={1.75}
          aria-hidden
          style={{ color: "var(--app-cool-text)" }}
        />
        <span>{walk.primary.name}</span>
      </span>
      <span className="font-mono tabular-nums" style={{ color: "var(--app-ink-2)" }}>
        {walk.primary.walkMinutes} min walk
      </span>
      {!compact && walk.backup && (
        <span style={{ color: "var(--app-ink-3)" }}>
          · Backup: {walk.backup.name} ({walk.backup.walkMinutes} min)
        </span>
      )}
      {holidayFree && (
        <span style={{ color: "var(--app-ink-3)" }}>
          · Free holiday weekends
        </span>
      )}
      <Link
        prefetch={false}
        href="/parking#garage-basics-heading"
        className="tap-44 inline-flex items-center font-semibold underline-offset-2 hover:underline"
        style={{ color: "var(--app-link)" }}
      >
        Garage rates
      </Link>
    </div>
  );
}
