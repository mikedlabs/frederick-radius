import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { hasDisplayableHours, type HoursAvailabilityPlace } from "@/lib/hours-availability";
import { isHoursFresh } from "@/lib/hours-freshness";
import { validateMerchantHoursArtifact } from "@/lib/merchant-hours";
import { validateOfficialHoursArtifact } from "@/lib/official-hours";
import type { ListingHoursInput, HoursState } from "./lib/listing-maintenance";

type Inputs = ListingHoursInput & { googleObservations: readonly (string | undefined)[] | null };

/** No photo/contact audit, network reads, exports or refresh of source timestamps. */
export async function summarizeHours(input: Inputs) {
  const { hoursMaintenance } = await import("./lib/listing-maintenance");
  const { places, asOf, googleObservations } = input;
  if (!Number.isFinite(asOf.getTime()) || !places.length) throw new Error("Missing catalog or clock");
  const counts: Record<HoursState, number> = { current: 0, qualified_current: 0, stale: 0, unknown: 0, needs_review: 0 };
  const seen = new Set<string>();
  let expiring = 0;
  for (const place of places) {
    if (!place.slug || seen.has(place.slug)) throw new Error("Missing or duplicate public identity");
    seen.add(place.slug);
    const hours = hoursMaintenance(place, input);
    // An accepted schedule must also pass the app's current public display gate.
    if ((hours.state === "current" || hours.state === "qualified_current")
      && !hasDisplayableHours(place as HoursAvailabilityPlace, asOf)) {
      counts.needs_review++;
      continue;
    }
    counts[hours.state]++;
    if (hours.expiring_within_48h) expiring++;
  }
  return {
    ...counts, total: places.length, expiring,
    google: googleObservations && {
      total: googleObservations.length,
      fresh: googleObservations.filter(stamp => isHoursFresh(stamp, asOf)).length,
    },
  };
}

export function writeJobSummary(text: string) {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n\n");
    } catch {
      console.warn("Job summary unavailable. See the log for coverage.");
    }
  }
}

async function readInputs(now: Date) {
  const { loadListingHours } = await import("./listing-maintenance-report");
  const input = loadListingHours(now);
  validateMerchantHoursArtifact(input.merchantHours);
  validateOfficialHoursArtifact(input.officialHours);
  if (!input.websiteHours) throw new Error("Invalid website hours");
  return input;
}

export async function reportHoursCoverage(load: (now: Date) => Inputs | Promise<Inputs> = readInputs) {
  const now = new Date();
  const eligible = process.env.HOURS_STEWARD_ELIGIBLE;
  const gate = eligible === "true" ? "eligible" : eligible === "false" ? "held" : "unknown";
  const lines = [
    `### Public hours in this checkout · ${now.toISOString()}`,
    `- Google snapshot pull gate: ${gate}. Live cron runs and database writes: unknown.`,
  ];
  try {
    const h = await summarizeHours(await load(now));
    lines.push(
      `- Ordinary current: ${h.current}/${h.total}. Display-only: ${h.qualified_current}. Expiring within 48 hours across both: ${h.expiring}.`,
      `- Stale: ${h.stale}. Unknown: ${h.unknown}. Needs review: ${h.needs_review}.`,
      h.google
        ? `- Google observations matched to public identities: ${h.google.total}. Within seven days: ${h.google.fresh}.`
        : "- Google observations unknown. Snapshot row count failed validation.",
    );
  } catch {
    // Keep the existing feed and collection failure policies independent of reporting.
    lines.push("- Hours coverage and Google observations unknown. Checkout inputs could not be loaded or validated.");
  }
  writeJobSummary(lines.join("\n"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void reportHoursCoverage();
}
