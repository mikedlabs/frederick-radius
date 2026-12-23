import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { MARC_STATIONS } from "../src/data/marc-stations";
import {
  assertTransitValidation,
  isSnapshotAgeIssue,
  validateFrederickTransitArtifacts,
  validateMarcScheduleArtifact,
  type TransitValidationIssue,
} from "./lib/transit-data-validation";

function json(path: string): unknown {
  return JSON.parse(readFileSync(join(process.cwd(), path), "utf8"));
}

/**
 * `--frederick` and `--marc` run on the file a collector just built, so an old
 * or ended schedule fails there. `--all` runs on every pull request, where
 * passing days are not a defect in the change. It prints age as a warning, and
 * production data health reports it.
 */
export function validateCommittedTransit(mode: string, now = new Date()): void {
  if (!["--all", "--frederick", "--marc"].includes(mode)) {
    throw new Error(
      "Usage: npm run validate:transit-data -- [--all|--frederick|--marc]",
    );
  }

  const check = (label: string, issues: TransitValidationIssue[]) => {
    const warnings = mode === "--all" ? issues.filter(isSnapshotAgeIssue) : [];
    for (const { code, path, message } of warnings) {
      console.warn(`${label} needs a newer download: [${code}] ${path}: ${message}`);
    }
    assertTransitValidation(
      label,
      issues.filter((issue) => !warnings.includes(issue)),
    );
    console.log(`${label} data validation passed.`);
  };

  if (mode === "--all" || mode === "--frederick") {
    check(
      "Frederick TransIT",
      validateFrederickTransitArtifacts(
        {
          transit: json("src/data/transit.json"),
          network: json("src/data/transit-network.json"),
          trips: json("src/data/transit-trips.json"),
        },
        now,
      ),
    );
  }

  if (mode === "--all" || mode === "--marc") {
    check(
      "MARC schedule",
      validateMarcScheduleArtifact(
        json("src/data/marc-schedule.json"),
        MARC_STATIONS.flatMap((station) => [
          { id: station.stopIds.eb, lat: station.lat, lng: station.lng },
          { id: station.stopIds.wb, lat: station.lat, lng: station.lng },
        ]),
        now,
      ),
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  validateCommittedTransit(process.argv[2] ?? "--all");
}
