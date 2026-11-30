import type { Place } from "@/data/places";
import { isScheduleEvidenceCurrent } from "@/lib/hours";
import { FCPL_BRANCHES, FCPL_CLOSURES_URL } from "@/lib/official-hours";

type HoursProvenanceInput = Pick<Place, "hours" | "hours_source" | "hours_updated_at">;

const SOURCE_LABELS = {
  google_places: "Google",
  first_party: "the official source",
  osm: "OpenStreetMap",
  manual_override: "the Frederick Radius team",
} as const;

const observedDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric",
});
const observedTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hour12: true,
});
const CLOCK_SKEW_MS = 5 * 60_000;

function observationTime(iso: string | undefined, nowMs: number): number | undefined {
  // Require an actual zoned timestamp, not a date or a host-local time.
  if (!iso) return undefined;
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
  if (!match) return undefined;
  const day = Date.parse(match[1]);
  const time = Date.parse(iso);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]
    || !Number.isFinite(time) || !Number.isFinite(nowMs) || time > nowMs + CLOCK_SKEW_MS) return undefined;
  return time;
}

function resolveHoursSource(place: HoursProvenanceInput): { source: string; iso: string | undefined } | null {
  const official = place.hours?._official;
  const knownLibrary = official && official.kind !== "merchant"
    && official.closures_url === FCPL_CLOSURES_URL
    && FCPL_BRANCHES.some(([slug, path]) => official.slug === slug
      && official.source_url === `https://www.fcpl.org/branches-hours/${path}`);
  const source = official
    ? official.source_name?.trim() || (knownLibrary ? "Frederick County Public Libraries" : SOURCE_LABELS.first_party)
    : place.hours_source ? SOURCE_LABELS[place.hours_source] : undefined;
  if (!source) return null;
  // An invalid official observation must not borrow another source's newer date.
  return { source, iso: official ? official.observed_at : place.hours_updated_at };
}

/** Name the evidence's actual source and observation, without renewing its age. */
export function placeHoursProvenance(place: HoursProvenanceInput, nowMs: number = Date.now()): string | undefined {
  const resolved = resolveHoursSource(place);
  if (!resolved) return undefined;
  const timestamp = observationTime(resolved.iso, nowMs);
  if (timestamp === undefined) return `Hours from ${resolved.source}.`;
  const date = new Date(timestamp);
  return `Hours from ${resolved.source}, observed ${observedDate.format(date)} at ${observedTime.format(date)} ET.`;
}

export type HoursVerificationStamp = {
  verified: boolean;
  label: string;
};

/**
 * Field-guide verification stamp for a place's hours:
 * - "Verified [date] via [source]" when hours are verified with a known source and date
 * - "Verified via [source]" when verified without a valid observation date
 * - "Unverified, call ahead" whenever hours are unchecked or expired
 */
export function placeHoursVerificationLabel(
  place: HoursProvenanceInput,
  verified: boolean,
  nowMs: number = Date.now(),
): HoursVerificationStamp {
  if (!verified) {
    return { verified: false, label: "Unverified, call ahead" };
  }
  if (place.hours && !isScheduleEvidenceCurrent(place.hours, new Date(nowMs))) {
    return { verified: false, label: "Unverified, call ahead" };
  }
  const resolved = resolveHoursSource(place);
  if (!resolved) {
    return { verified: false, label: "Unverified, call ahead" };
  }
  const timestamp = observationTime(resolved.iso, nowMs);
  if (timestamp === undefined) {
    return { verified: true, label: `Verified via ${resolved.source}` };
  }
  return {
    verified: true,
    label: `Verified ${observedDate.format(new Date(timestamp))} via ${resolved.source}`,
  };
}
