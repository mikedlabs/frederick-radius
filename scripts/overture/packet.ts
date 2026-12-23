import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { PLACES } from "../../src/data/places";
import { buildOvertureReview } from "../../src/lib/overture/review";
import { dataReleaseId } from "../lib/data-release-version.mjs";
import { loadDataRelease } from "../lib/data-release.mjs";

function digest(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function privateDirectory(dir: string) {
  const directory = realpathSync(dir);
  const path = relative(realpathSync(process.cwd()), directory);
  if (path !== ".." && !path.startsWith("../") && !isAbsolute(path)) {
    throw new Error("Save Overture reviews outside the checkout.");
  }
  return directory;
}

function rows(bytes: Buffer): unknown[] {
  const data = JSON.parse(bytes.toString("utf8"));
  if (data?.type !== "FeatureCollection" || !Array.isArray(data.features) || !data.features.length) {
    throw new Error("Expected a nonempty Places FeatureCollection.");
  }
  return data.features;
}

export function validatePacket(input: Buffer, receipt: Record<string, unknown>, now = Date.now()) {
  const { release, observed, source, credit, licenses, bbox, sha256, extractorSha256 } = receipt;
  if (receipt.format !== 1 || typeof release !== "string" || !/^20\d\d-\d\d-\d\d\.\d+$/.test(release)
      || source !== `s3://overturemaps-us-west-2/release/${release}/theme=places/type=place/*`
      || credit !== "Data: Overture Maps Foundation"
      || !Array.isArray(licenses) || !licenses.includes("https://cdla.dev/permissive-2-0/")
      || !licenses.includes("https://www.apache.org/licenses/LICENSE-2.0")
      || receipt.attribution !== "https://docs.overturemaps.org/attribution/"
      || JSON.stringify(bbox) !== "[-77.7,39.265,-77.13,39.745]"
      || typeof observed !== "string" || !Number.isFinite(Date.parse(observed))
      || Date.parse(observed) > now || !(Date.parse(release.slice(0, 10)) <= Date.parse(observed))
      || sha256 !== digest(input)
      || typeof extractorSha256 !== "string" || !/^[a-f0-9]{64}$/.test(extractorSha256)) {
    throw new Error("Missing or inconsistent Overture capture evidence.");
  }
  const features = rows(input);
  if (receipt.rows !== features.length) throw new Error("Overture feature count mismatch.");
  return features;
}

function catalogInputs() {
  const catalog = readFileSync("src/data/places-client.json");
  const overrides = readFileSync("src/data/places-overrides.json");
  const version = dataReleaseId(loadDataRelease());
  // Keep the full, pre-filter catalog separate from public contact/status targets.
  const knownPlaces = PLACES.map(({ slug, name, geom }) => ({ slug, name, geom }));
  return {
    identity: {
      version, catalogSha256: digest(catalog), overridesSha256: digest(overrides),
      knownPlacesSha256: digest(Buffer.from(JSON.stringify(knownPlaces))),
    },
    knownPlaces,
    catalog: JSON.parse(catalog.toString("utf8")),
    overrides: JSON.parse(overrides.toString("utf8")),
  };
}

function replay(directory: string) {
  const receipt = JSON.parse(readFileSync(join(directory, "receipt.json"), "utf8"));
  const features = validatePacket(readFileSync(join(directory, "places.geojson")), receipt);
  const { identity, ...inputs } = catalogInputs();
  return { reviewOnly: true, receipt, identity, ...buildOvertureReview({ features, ...inputs }) };
}

/** The aggregate version can change on a transit-only promotion. Everything else must replay exactly. */
export function validateReview(saved: unknown, expected: ReturnType<typeof replay>) {
  const version = (saved as { identity?: { version?: unknown } } | null)?.identity?.version;
  if (typeof version !== "string" || !/^sha256:[a-f0-9]{64}$/.test(version)) {
    throw new Error("Missing Overture review data version.");
  }
  const normalized = JSON.parse(JSON.stringify({ ...expected, identity: { ...expected.identity, version } }));
  if (!isDeepStrictEqual(saved, normalized)) {
    throw new Error("Overture review differs from replay. Reconcile the retained originals in a new private directory.");
  }
  return version;
}

/** A private queue is a set of leads, never input to the application build. */
export function reviewPacket(dir: string) {
  const directory = privateDirectory(dir);
  const packet = replay(directory);
  writeFileSync(join(directory, "review.json"), JSON.stringify(packet, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  console.log("Overture", packet.receipt.release, "review only", packet.counts);
}

/** Legacy unreceipted downloads have no authority for a patch or status change. */
export function discoverOnly(file: string) {
  const input = realpathSync(file);
  const directory = privateDirectory(dirname(input));
  const { catalog, overrides, knownPlaces } = catalogInputs();
  const { counts, netNew } = buildOvertureReview({ features: rows(readFileSync(input)), catalog, overrides, knownPlaces });
  writeFileSync(resolve(directory, "discovery.json"), JSON.stringify({
    reviewOnly: true, unverified: true, credit: "Data: Overture Maps Foundation", netNew,
  }, null, 2), { flag: "wx", mode: 0o600 });
  console.log("Net-new leads only. Missing release receipt.", counts.netNew);
}

/** Read only. No Overture file can set a business status, hours or a check date. */
export function showOvertureReview(dir: string) {
  const directory = privateDirectory(dir);
  const saved = JSON.parse(readFileSync(join(directory, "review.json"), "utf8"));
  const packet = replay(directory);
  const version = validateReview(saved, packet);
  if (version !== packet.identity.version) {
    console.log("Catalog and overrides unchanged across releases", version, packet.identity.version);
  }
  console.log("Data: Overture Maps Foundation", packet.receipt.release, packet.receipt.observed, packet.counts);
  for (const name of ["contacts", "statusSignals", "geocodeSuspects", "netNew"] as const) {
    const list = packet[name];
    console.log(name, list.length, "in review.json");
    for (const item of list.slice(0, 8)) {
      const match = "slug" in item ? item : null;
      console.log(JSON.stringify([match?.slug, item.gersId, match?.distanceM, item.operatingStatus, item.featureIndex]));
    }
  }
  console.log("Review each source independently. Only missing, corroborated contacts may enter places-overrides.json.");
}
